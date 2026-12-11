"""Tests for the importer: parsing, matching and the numbers.

Run (from the project folder):
    docker compose run --rm importer python -m unittest -v
or without Docker:
    cd importer && python3 -m unittest -v

The tests use their own small config and invented sample files, so they don't
depend on config/*.toml or on real data.
"""

import csv
import json
import os
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

import datasets
import fake_data
import importer
import sap_parse

COLUMNS = """
[zarolt]
jelzok = ["ZÁROLT"]

[vevok]
felismeres = ["id", "name"]
[vevok.oszlopok]
id = "Vevő"
name = "Név"
search_term = "Keresőfogalom"
account_manager = "Ügyintéző"
currency = "Pn"

[szamlak]
felismeres = ["id", "customer_id", "date", "net"]
negativ_tipusok = ["Jóváírás"]
[szamlak.oszlopok]
doc_id = "V_BelegKopf_Obj"
id = "BizSz"
customer_id = "Vevő"
date = "Bizonylatdátum"
net = "Végösszeg"
gross = "Br. végösszeg"
currency = "Pn"
kind = "SzlT"
"""
CODES = """
[penznemek]
"0" = "HUF"
"1" = "EUR"
"""


class Base(unittest.TestCase):
    """Shared setup and helpers (no tests of its own)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        (self.dir / "oszlopok.toml").write_text(COLUMNS, encoding="utf-8")
        (self.dir / "kodlistak.toml").write_text(CODES, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, header, rows, delimiter="\t", encoding="cp1250"):
        path = self.dir / name
        with open(path, "w", encoding=encoding, newline="") as f:
            w = csv.writer(f, delimiter=delimiter)
            w.writerow(header)
            w.writerows(rows)
        return path

    def customers(self, rows):
        return self.write("vevok.csv", ["Vevő", "Név", "Keresőfogalom", "Ügyintéző", "Pn"], rows)

    def invoices(self, rows):
        # the real invoice export is comma-separated UTF-8
        return self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT"],
                          rows, delimiter=",", encoding="utf-8")

    def build(self, *paths):
        return importer.build(list(paths), self.cfg)



class ImporterTest(Base):
    # ---- parsing ----

    def test_hungarian_numbers_and_dates(self):
        self.assertEqual(sap_parse.parse_number("1.234.567,89"), Decimal("1234567.89"))
        self.assertEqual(sap_parse.parse_number("1 234 567,89"), Decimal("1234567.89"))
        self.assertEqual(sap_parse.parse_number("12,5-"), Decimal("-12.5"))
        self.assertIsNone(sap_parse.parse_number(""))
        self.assertEqual(sap_parse.parse_date("2026.06.08"), "2026-06-08")
        self.assertEqual(sap_parse.parse_date("2026. 06. 08."), "2026-06-08")
        self.assertEqual(sap_parse.parse_date("20260608"), "2026-06-08")
        self.assertEqual(sap_parse.parse_date("08.06.2026"), "2026-06-08")
        self.assertIsNone(sap_parse.parse_date("00000000"))
        with self.assertRaises(ValueError):
            sap_parse.parse_date("2026.13.45")

    # ---- matching ----

    def test_customer_numbers_match_regardless_of_leading_zeros(self):
        c = self.customers([["0003000048", "Alfa Kft.", "ALFA", "Kiss Zoltán", "0"]])
        i = self.invoices([["d1", "5", "3000048", "2026.06.08", "1.000,00", "1.270,00", "0", "Számla"]])
        data, sources, warnings = self.build(c, i)
        self.assertEqual(len(data["invoices"]), 1)
        self.assertEqual(data["invoices"][0]["customer_id"], "0003000048")  # the customer export's spelling
        self.assertEqual(sources["invoices"]["unmatched"], 0)
        self.assertEqual(warnings, [])

    def test_unknown_customer_is_reported(self):
        c = self.customers([["3000001", "Alfa Kft.", "ALFA", "", "0"]])
        i = self.invoices([["d1", "5", "3999999", "2026.06.08", "100,00", "127,00", "0", "Számla"]])
        data, sources, warnings = self.build(c, i)
        self.assertEqual(sources["invoices"]["unmatched"], 1)
        self.assertTrue(any("unknown customer 3999999" in w for w in warnings))
        # not counted in the control totals the page compares against
        self.assertEqual(importer.control_totals(data)["invoices_by_currency"], {})

    def test_manager_spellings_are_one_person(self):
        c = self.customers([
            ["1", "A Kft.", "A", "Kovács Péter", "0"],
            ["2", "B Kft.", "B", "Kovács Péter", "0"],
            ["3", "C Kft.", "C", "KOVÁCS  PÉTER ", "0"],
            ["4", "D Kft.", "D", "Nagy Eszter", "0"],
        ])
        data, sources, warnings = self.build(c)
        self.assertEqual({x["account_manager"] for x in data["customers"]}, {"Kovács Péter", "Nagy Eszter"})
        self.assertEqual(sources["customers"]["managers"], 2)
        self.assertTrue(any("treated as 'Kovács Péter'" in w for w in warnings))

    def test_blocked_customers_and_their_invoices_are_dropped(self):
        c = self.customers([
            ["1", "Alfa Kft.", "ALFA", "", "0"],
            ["2", "Zárolt - Beta Kft.", "BETA", "", "0"],   # marker in the name
            ["3", "Gamma Kft.", "*ZAROLT*", "", "0"],       # marker in the search term, no accent
        ])
        i = self.invoices([
            ["d1", "5", "1", "2026.06.08", "100,00", "127,00", "0", "Számla"],
            ["d2", "6", "2", "2026.06.08", "200,00", "254,00", "0", "Számla"],
            ["d3", "7", "3", "2026.06.08", "300,00", "381,00", "0", "Számla"],
        ])
        data, sources, _ = self.build(c, i)
        self.assertEqual([x["id"] for x in data["customers"]], ["1"])
        self.assertEqual([x["id"] for x in data["invoices"]], ["5"])
        self.assertEqual(sources["customers"]["skipped_blocked"], 2)
        self.assertEqual(sources["invoices"]["skipped_blocked"], 2)

    # ---- invoices and numbers ----

    def test_duplicate_rows_count_once_and_conflicts_are_reported(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        row = ["d1", "5", "1", "2026.06.08", "795.600,00", "1.010.412,00", "0", "Számla"]
        conflict = ["d2", "7", "1", "2026.06.08", "100,00", "127,00", "0", "Számla"]
        i = self.invoices([row, row, row, conflict, conflict[:4] + ["999,00", "999,00", "0", "Számla"]])
        data, sources, warnings = self.build(c, i)
        self.assertEqual(len(data["invoices"]), 2)
        self.assertEqual(sources["invoices"]["duplicates_merged"], 2)
        self.assertTrue(any("appears again with different values" in w for w in warnings))
        # the first copy of a conflicting invoice is kept
        self.assertEqual(sorted(x["net"] for x in data["invoices"]), [100, 795600])

    def test_credit_notes_count_negative(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        i = self.invoices([
            ["d1", "5", "1", "2026.06.08", "1.000,00", "1.270,00", "0", "Számla"],
            ["d2", "6", "1", "2026.06.09", "200,00", "254,00", "0", "Jóváírás"],   # positive in the export
            ["d3", "7", "1", "2026.06.10", "50,00-", "63,50-", "0", "jóváírás"],   # already negative, other case
        ])
        data, sources, _ = self.build(c, i)
        nets = {x["id"]: x["net"] for x in data["invoices"]}
        self.assertEqual(nets, {"5": 1000, "6": -200, "7": -50})
        self.assertTrue(all(x.get("credit") for x in data["invoices"] if x["id"] in ("6", "7")))
        self.assertEqual(sources["invoices"]["kinds"], {"Számla": 1, "Jóváírás": 1, "jóváírás": 1})

    def test_control_totals_are_exact_and_per_currency(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"], ["2", "Beta GmbH", "BETA", "", "1"]])
        i = self.invoices([
            ["d1", "1", "1", "2026.01.02", "0,10", "0,13", "0", "Számla"],
            ["d2", "2", "1", "2026.01.03", "0,20", "0,25", "0", "Számla"],
            ["d3", "3", "1", "2026.01.04", "1.234.567,89", "1.567.901,22", "0", "Számla"],
            ["d4", "4", "2", "2026.01.05", "2.414,16", "2.414,16", "1", "Számla"],
            ["d5", "5", "2", "2026.01.06", "14,16", "14,16", "1", "Jóváírás"],
        ])
        data, _, _ = self.build(c, i)
        checks = importer.control_totals(data)
        # 0,10 + 0,20 + 1 234 567,89 = 1 234 568,19 exactly (no float error), EUR 2 414,16 − 14,16
        self.assertEqual(checks["net_cents_by_currency"], {"HUF": 123456819, "EUR": 240000})
        self.assertEqual(checks["invoices_by_currency"], {"HUF": 3, "EUR": 2})

    def test_every_invoice_row_is_accounted_for(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"], ["2", "ZÁROLT Beta", "BETA", "", "0"]])
        i = self.invoices([
            ["d1", "1", "1", "2026.01.02", "100,00", "127,00", "0", "Számla"],
            ["d1", "1", "1", "2026.01.02", "100,00", "127,00", "0", "Számla"],   # duplicate
            ["d2", "2", "2", "2026.01.02", "100,00", "127,00", "0", "Számla"],   # blocked customer
            ["d3", "", "1", "2026.01.02", "100,00", "127,00", "0", "Számla"],    # no invoice number
            ["d4", "4", "9", "2026.01.02", "100,00", "127,00", "0", "Számla"],   # unknown customer (kept, reported)
        ])
        _, sources, _ = self.build(c, i)
        s = sources["invoices"]
        self.assertEqual(s["raw_rows"], s["rows"] + s["offers"] + s["skipped_rows"] + s["skipped_types"] + s["skipped_blocked"] + s["duplicates_merged"])
        self.assertEqual((s["rows"], s["skipped_rows"], s["skipped_blocked"], s["duplicates_merged"], s["unmatched"]), (2, 1, 1, 1, 1))

    def test_fake_exports_import_cleanly(self):
        cfg = datasets.load_config(Path(os.environ.get("CONFIG_DIR", Path(__file__).resolve().parent.parent / "config")))
        files = fake_data.write_all(self.dir, cfg)
        data, sources, warnings = importer.build(files, cfg)
        self.assertEqual(warnings, [])
        s = sources["invoices"]
        self.assertEqual(s["raw_rows"], s["rows"] + s["offers"] + s["skipped_rows"] + s["skipped_types"] + s["skipped_blocked"] + s["duplicates_merged"])
        self.assertGreater(s["offers"], 0)
        self.assertTrue(set(s["types"]) >= {"R", "L", "A"})
        self.assertGreater(s["duplicates_merged"], 0)
        self.assertTrue(all(x["net"] < 0 for x in data["invoices"] if x.get("credit")))



class PeriodConfigTest(Base):
    """config/idoszakok.toml: fiscal year start and shared periods."""

    def periods(self, text):
        (self.dir / "idoszakok.toml").write_text(text, encoding="utf-8")
        return datasets.load_config(self.dir)["periods"]

    def test_missing_file_means_calendar_year_and_no_shared_periods(self):
        self.assertEqual(datasets.load_config(self.dir)["periods"], {"fiscal_start": 1, "shared": []})

    def test_shared_periods_and_fiscal_start(self):
        p = self.periods('uzleti_ev_kezdete = 7\n[[idoszak]]\nnev = "2026 szezon"\nkezdete = 2026-03-01\nvege = 2026-09-30\n'
                         '[[idoszak]]\nnev = "Ősz"\nkezdete = "2026.09.01"\nvege = "2026.11.30"\n')
        self.assertEqual(p["fiscal_start"], 7)
        self.assertEqual([(x["name"], x["from"], x["to"]) for x in p["shared"]],
                         [("2026 szezon", "2026-03-01", "2026-09-30"), ("Ősz", "2026-09-01", "2026-11-30")])

    def test_mistakes_are_reported(self):
        for text in ("uzleti_ev_kezdete = 13\n", '[[idoszak]]\nnev = "X"\nkezdete = 2026-05-01\nvege = 2026-04-01\n',
                     '[[idoszak]]\nnev = "X"\nkezdete = "tavasz"\nvege = 2026-04-01\n', '[[idoszak]]\nkezdete = 2026-05-01\n'):
            with self.assertRaises(datasets.ConfigError):
                self.periods(text)


class DocumentTypeTest(Base):
    """The real export mixes invoices, offers, delivery notes … in one file;
    only the BF column tells them apart."""

    def setUp(self):
        super().setUp()
        cols = COLUMNS.replace('kind = "SzlT"', 'kind = "SzlT"\norigin = "BF"\nclerk = "Ügyintéző"').replace(
            'negativ_tipusok = ["Jóváírás"]', 'negativ_tipusok = ["Jóváírás"]\nszamla_bf = ["R", "VFP"]\najanlat_bf = ["A"]')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        (self.dir / "kodlistak.toml").write_text(CODES + '\n[ugyintezok]\n"csikos.tamas" = "Csikós Tamás"\n', encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)

    def docs(self, rows):
        return self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT", "BF", "Ügyintéző"],
                          rows, delimiter=",", encoding="utf-8")

    def test_only_invoice_types_count_as_sales(self):
        # customer 3000146 from the real sample: each invoice (R) has a delivery note (L) for the same amount
        c = self.customers([["3000146", "Alfa Kft.", "ALFA", "Csikós Tamás", "0"]])
        d = self.docs([
            ["d1", "187", "3000146", "2026.08.19", "39.850,00", "50.610,00", "0", "Számla", "L", "csikos.tamas"],
            ["d2", "11000200", "3000146", "2026.08.19", "39.850,00", "50.610,00", "0", "Számla", "R", "csikos.tamas"],
            ["d3", "971", "3000146", "2026.11.02", "39.850,00", "50.610,00", "0", "Számla", "L", "csikos.tamas"],
            ["d4", "11001355", "3000146", "2026.11.02", "39.850,00", "50.610,00", "0", "Számla", "R", "csikos.tamas"],
            ["d5", "13", "3000146", "2026.08.19", "1.000,00", "1.270,00", "0", "Számla", "VFP", "csikos.tamas"],
            ["d6", "86", "3000146", "2026.08.28", "500,00", "500,00", "0", "Számla", "U", "csikos.tamas"],
            ["d7", "19", "3000146", "2026.06.19", "30.102.880,00", "30.102.880,00", "0", "Számla", "A", "csikos.tamas"],
        ])
        data, sources, warnings = self.build(c, d)
        self.assertEqual(sorted(i["id"] for i in data["invoices"]), ["11000200", "11001355", "13"])
        self.assertEqual(sum(i["gross"] for i in data["invoices"] if i["origin"] == "R"), 101220)  # proALPHA report: Aug + Nov 50 610
        self.assertEqual([o["id"] for o in data["offers"]], ["19"])                              # the offer is not an invoice
        s = sources["invoices"]
        self.assertEqual((s["rows"], s["offers"], s["skipped_types"]), (3, 1, 3))                # L, L, U skipped
        self.assertEqual(s["types"], {"L": 2, "R": 2, "VFP": 1, "U": 1, "A": 1})
        self.assertEqual(warnings, [])

    def test_foreign_invoices_get_an_exact_forint_value_from_their_rate(self):
        # rows from the real export: EUR invoices with Valutaárf.; HUF rows have rate 1
        cols = (self.dir / "oszlopok.toml").read_text(encoding="utf-8").replace('kind = "SzlT"', 'kind = "SzlT"\nrate = "Valutaárf."')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        c = self.customers([["1", "Alfa GmbH", "ALFA", "", "1"], ["2", "Beta Kft.", "BETA", "", "0"]])
        d = self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT", "BF", "Ügyintéző", "Valutaárf."], [
            ["d1", "11000126", "1", "2026.08.13", "12.844,89", "12.844,89", "1", "Számla", "R", "", "364,64"],
            ["d2", "11000127", "1", "2026.08.10", "3.136,16", "3.982,92", "1", "Számla", "R", "", "363,36"],
            ["d3", "11000128", "1", "2026.08.11", "100,00", "100,00", "1", "Jóváírás", "R", "", "363,36"],
            ["d4", "11000129", "2", "2026.08.12", "480.480,00", "610.210,00", "0", "Számla", "R", "", "1"],
            ["d5", "11000130", "1", "2026.08.14", "50,00", "50,00", "1", "Számla", "R", "", ""],     # no rate
        ], delimiter=",", encoding="utf-8")
        data, sources, warnings = self.build(c, d)
        inv = {i["id"]: i for i in data["invoices"]}
        self.assertEqual(inv["11000126"]["net_local"], 4683760.69)   # 12 844,89 x 364,64 = 4 683 760,6896
        self.assertEqual(inv["11000127"]["gross_local"], 1447233.81)  # 3 982,92 x 363,36 = 1 447 233,8112
        self.assertEqual(inv["11000128"]["net_local"], -36336)        # a credit note stays negative in HUF too
        self.assertIsNone(inv["11000129"].get("net_local"))              # HUF: the amount itself is the forint value
        self.assertIsNone(inv["11000130"].get("net_local"))
        self.assertEqual(sources["invoices"]["no_rate"], {"EUR": 1})
        # the warning names the invoice, and carries it so the page can link to it
        w = next(x for x in warnings if "no exchange rate" in x)
        self.assertEqual(w, "1 EUR invoices have no exchange rate (Valutaárf. empty): left out of the HUF totals: 11000130")
        self.assertEqual(w.refs, [{"t": "inv", "id": "11000130", "c": "1", "d": "2026-08-14", "cur": "EUR",
                                   "why": "no_rate", "rate": None}])
        self.assertNotIn("rate", inv["11000126"])
        # forint control total: 480 480 + 4 683 760,69 + 1 139 555,10 − 36 336 (the rate-less one counts 0)
        self.assertEqual(importer.control_totals(data)["net_huf_cents"], 48048000 + 468376069 + 113955510 - 3633600)

    def test_only_valutaarf_is_used_and_a_bad_one_is_named(self):
        cols = (self.dir / "oszlopok.toml").read_text(encoding="utf-8").replace('kind = "SzlT"', 'kind = "SzlT"\nrate = "Valutaárf."')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        c = self.customers([["1", "Alfa GmbH", "ALFA", "", "1"]])
        d = self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT", "BF", "Ügyintéző", "Valutaárf.", "ÉrtÁrf Áfa"], [
            ["d1", "1", "1", "2026.08.13", "100,00", "100,00", "1", "Számla", "R", "", "364,64", "999,99"],  # ÉrtÁrf Áfa is ignored
            ["d3", "3", "1", "2026.08.13", "100,00", "100,00", "1", "Számla", "R", "", "1", "364,64"],       # 1 for EUR: reported
            ["d4", "4", "1", "2026.08.13", "", "", "1", "Számla", "R", "", "", ""],                          # no amount: nothing to convert
        ], delimiter=",", encoding="utf-8")
        data, sources, warnings = self.build(c, d)
        inv = {i["id"]: i for i in data["invoices"]}
        self.assertEqual(inv["1"]["net_local"], 36464)
        self.assertIsNone(inv["3"].get("net_local"))
        w = [x for x in warnings if "left out of the HUF totals" in x]
        self.assertEqual(w, ["1 EUR invoices have exchange rate 1 (Valutaárf. = 1 for a foreign currency): left out of the HUF totals: 3"])
        self.assertEqual(w[0].refs[0]["rate"], 1)

    def test_clerk_user_names_are_paired_with_manager_names(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "Csikós Tamás", "0"]])
        d = self.docs([
            ["d1", "5", "1", "2026.06.08", "100,00", "127,00", "0", "Számla", "A", "csikos.tamas"],
            ["d2", "6", "1", "2026.06.09", "100,00", "127,00", "0", "Számla", "A", "CSIKOS.TAMAS"],
            ["d3", "7", "1", "2026.06.10", "100,00", "127,00", "0", "Számla", "A", "kzs"],
        ])
        data, _, _ = self.build(c, d)
        self.assertEqual([o["clerk"] for o in data["offers"]], ["Csikós Tamás", "Csikós Tamás", "kzs"])

    def test_unfinalized_invoices(self):
        cols = (self.dir / "oszlopok.toml").read_text(encoding="utf-8").replace(
            'kind = "SzlT"', 'kind = "SzlT"\ncancelled = "Sto"\ntax_date = "Teljesítés"\nopen_flag = "Nyitott"\ncreator = "Adatrögzítő"')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        c = self.customers([["1", "Alfa Kft.", "ALFA", "Csikós Tamás", "0"]])
        head = ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT", "BF", "Ügyintéző",
                "Sto", "Nyitott", "Teljesítés", "Adatrögzítő"]
        d = self.write("szamlak.csv", head, [
            ["d1", "11", "1", "2026.11.02", "100,00", "127,00", "0", "Számla", "R", "csikos.tamas", "Nem", "Igen", "2026.10.30", "kzs"],
            ["d2", "12", "1", "2026.11.03", "200,00", "254,00", "0", "Számla", "R", "csikos.tamas", "Nem", "Nem", "2026.11.03", "kzs"],
            ["d3", "13", "1", "2026.11.04", "50,00", "63,50", "0", "Jóváírás", "R", "", "Nem", "i", "", ""],      # no performance date
            ["d4", "14", "1", "2026.11.05", "70,00", "70,00", "0", "Számla", "R", "", "Igen", "Igen", "2026.11.05", "kzs"],  # cancelled
            ["d5", "15", "1", "2026.11.05", "70,00", "70,00", "0", "Számla", "A", "", "Nem", "Igen", "2026.11.05", "kzs"],   # an offer
        ], delimiter=",", encoding="utf-8")
        data, sources, warnings = self.build(c, d)
        self.assertEqual(data["drafts"], [
            {"id": "11", "customer_id": "1", "date": "2026-11-02", "perf": "2026-10-30", "creator": "kzs", "clerk": "Csikós Tamás",
             "net": 100, "gross": 127, "currency": "HUF", "net_local": None, "gross_local": None},
            {"id": "13", "customer_id": "1", "date": "2026-11-04", "perf": None, "creator": None, "clerk": None, "credit": True,
             "net": -50, "gross": -63.5, "currency": "HUF", "net_local": None, "gross_local": None}])
        self.assertNotIn("creator", data["invoices"][0])     # kept only on the unfinalized ones
        self.assertEqual(sorted(i["id"] for i in data["invoices"]), ["11", "12", "13", "14"])   # still counted as sales
        s = sources["invoices"]
        self.assertEqual((s["has_drafts"], s["drafts"], s["open_values"]), (True, 2, {"Igen": 2, "Nem": 1, "i": 1}))
        self.assertEqual([w for w in warnings if "unfinalized" in w], ["1 unfinalized invoices have no performance date (Teljesítés empty): "
                                                                        "their age counts from the document date: 13"])
        # the column reversed ("Véglegesítve"): the open values are the "no" ones
        cols = (self.dir / "oszlopok.toml").read_text(encoding="utf-8").replace('negativ_tipusok = ["Jóváírás"]', 'negativ_tipusok = ["Jóváírás"]\nnyitott_ertekek = ["Nem"]')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        data, _, _ = self.build(c, d)
        self.assertEqual([x["id"] for x in data["drafts"]], ["12"])

    def test_without_the_open_column_there_is_no_unfinalized_list(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        data, sources, _ = self.build(c, self.docs([["d1", "11", "1", "2026.11.02", "100,00", "127,00", "0", "Számla", "R", ""]]))
        self.assertNotIn("drafts", data)
        self.assertFalse(sources["invoices"]["has_drafts"])


if __name__ == "__main__":
    unittest.main()


class IsolationTest(Base):
    """A failing export only affects itself; switches in funkciok.toml."""

    def test_a_failing_invoice_export_does_not_stop_the_customers(self):
        from unittest import mock
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        i = self.invoices([["d1", "5", "1", "2026.06.08", "1.000,00", "1.270,00", "0", "Számla"]])
        with mock.patch("invoices.build_invoices", side_effect=RuntimeError("broken file")):
            data, sources, warnings = self.build(c, i)
        self.assertEqual(len(data["customers"]), 1)
        self.assertNotIn("invoices", data)
        self.assertEqual(sources["failed"], ["invoices"])
        self.assertIn("INVOICE EXPORT FAILED", warnings[0])

    def test_the_previous_invoices_are_kept_when_the_export_fails(self):
        from unittest import mock
        out = self.dir / "out"
        out.mkdir()
        old = {"customers": [], "invoices": {"fields": ["id", "net"], "rows": [["5", 1000]]}, "offers": []}
        (out / "data.json").write_text(json.dumps(old), encoding="utf-8")
        (out / "meta.json").write_text(json.dumps({"fake": False, "sources": {"invoices": {"file": "old.csv", "rows": 1}}}), encoding="utf-8")
        data, sources = {"customers": []}, {"failed": ["invoices"]}
        with mock.patch.object(importer, "OUT", out):
            importer.keep_previous(data, sources)
        self.assertEqual(data["invoices"], [{"id": "5", "net": 1000}])
        self.assertTrue(sources["invoices"]["kept_from_previous"])

    def test_feature_switches(self):
        (self.dir / "funkciok.toml").write_text("[funkciok]\nhavi_tabla = false\najanlatok = true\n", encoding="utf-8")
        self.assertEqual(datasets.load_config(self.dir)["features"], {"havi_tabla": False, "ajanlatok": True})
        (self.dir / "funkciok.toml").write_text('[funkciok]\nhavi_tabla = "nem"\n', encoding="utf-8")
        with self.assertRaises(datasets.ConfigError):
            datasets.load_config(self.dir)


class WarningLinkTest(Base):
    """Warnings about specific records name them (and carry them for links on the page)."""

    def test_customer_and_code_warnings_name_the_customers(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"], ["2", "", "BETA", "", "99"], ["2", "Beta dup", "B", "", "0"]])
        data, _, warnings = self.build(c)
        no_name = next(w for w in warnings if "no name" in w)
        self.assertEqual(no_name.refs, [{"t": "cust", "id": "2"}])
        dup = next(w for w in warnings if "duplicate customer" in w)
        self.assertEqual(dup.refs, [{"t": "cust", "id": "2"}])
        code = next(w for w in warnings if "code 99" in w)
        self.assertTrue(code.endswith(": 2"), code)
        self.assertEqual(code.refs, [{"t": "cust", "id": "2"}])

    def test_unreadable_value_names_its_invoice(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        i = self.invoices([["d1", "5", "1", "2026.06.08", "abc", "1,00", "0", "Számla"]])
        _, _, warnings = self.build(c, i)
        w = next(x for x in warnings if "line 2" in x)
        self.assertIn("(document 5)", w)
        self.assertEqual(w.refs[0]["id"], "5")
        self.assertEqual(w.refs[0]["c"], "1")


class ColumnCheckTest(Base):
    """Missing or doubtful values in the columns that feed the figures are reported, naming the invoices."""

    def setUp(self):
        super().setUp()
        cols = COLUMNS.replace('kind = "SzlT"', 'kind = "SzlT"\nnet_check = "Nettó telj.összeg"\ngross_check = "Bruttó telj.összeg"')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)

    def docs(self, rows):
        return self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT",
                                          "Nettó telj.összeg", "Bruttó telj.összeg"], rows, delimiter=",", encoding="utf-8")

    def test_amount_checks(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        d = self.docs([
            ["d1", "1", "1", "2026.06.08", "100,00", "127,00", "0", "Számla", "100,00", "127,00"],   # fine
            ["d2", "2", "1", "2026.06.08", "", "127,00", "0", "Számla", "100,00", "127,00"],         # empty Végösszeg -> Nettó telj.
            ["d3", "3", "1", "2026.06.08", "90,00", "127,00", "0", "Számla", "100,00", "127,00"],    # differs
            ["d4", "4", "1", "", "100,00", "127,00", "0", "Számla", "100,00", "127,00"],             # no date
            ["d5", "5", "1", "2026.06.08", "100,00", "127,00", "", "Számla", "100,00", "127,00"],    # no currency
        ])
        data, _, warnings = self.build(c, d)
        inv = {i["id"]: i for i in data["invoices"]}
        self.assertEqual(inv["2"]["net"], 100)
        self.assertEqual(inv["3"]["net"], 90)
        self.assertNotIn("net_check", inv["1"])
        text = lambda key: next(w for w in warnings if key in w)
        self.assertTrue(text("Végösszeg is empty").endswith(": 2"))
        self.assertEqual(text("differs from Nettó").refs[0]["id"], "3")
        self.assertIn("Végösszeg: 90", text("differs from Nettó").refs[0]["note"])
        self.assertTrue(text("no document date").endswith(": 4"))
        self.assertTrue(text("no currency").endswith(": 5"))
        self.assertEqual(len([w for w in warnings if "invoices:" in w]), 4)

    def test_wrong_or_empty_columns(self):
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        rows = [[f"d{n}", str(n), "1", "2026.06.08", "x", "1,00", "0", "Számla", "", ""] for n in range(1, 9)]
        _, _, warnings = self.build(c, self.docs(rows))
        many = next(w for w in warnings if "unreadable values" in w)
        self.assertIn("Végösszeg: 8 unreadable values", many)
        self.assertEqual(len(many.refs), 8)
        self.assertTrue(any("Nettó telj.összeg is empty in every row" in w for w in warnings))


class PrimaryColumnTest(Base):
    """As configured now: Nettó / Bruttó telj.összeg are the amounts, Végösszeg / Br. végösszeg the checks."""

    def test_telj_columns_are_primary(self):
        cols = COLUMNS.replace('net = "Végösszeg"', 'net = "Nettó telj.összeg"').replace('gross = "Br. végösszeg"', 'gross = "Bruttó telj.összeg"').replace(
            'kind = "SzlT"', 'kind = "SzlT"\nnet_check = "Végösszeg"\ngross_check = "Br. végösszeg"')
        (self.dir / "oszlopok.toml").write_text(cols, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        c = self.customers([["1", "Alfa Kft.", "ALFA", "", "0"]])
        d = self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT",
                                       "Nettó telj.összeg", "Bruttó telj.összeg"], [
            ["d1", "1", "1", "2026.06.08", "100,00", "127,00", "0", "Számla", "100,00", "127,00"],
            ["d2", "2", "1", "2026.06.08", "100,00", "127,00", "0", "Számla", "", ""],           # telj empty -> Végösszeg
            ["d3", "3", "1", "2026.06.08", "90,00", "127,00", "0", "Számla", "100,00", "127,00"],  # telj wins, reported
        ], delimiter=",", encoding="utf-8")
        data, _, warnings = self.build(c, d)
        inv = {i["id"]: i for i in data["invoices"]}
        self.assertEqual((inv["1"]["net"], inv["2"]["net"], inv["3"]["net"]), (100, 100, 100))
        self.assertEqual(inv["2"]["gross"], 127)
        self.assertIn("1 invoices: Nettó telj.összeg is empty, Végösszeg used instead: 2", warnings)
        self.assertIn("1 invoices: Nettó telj.összeg differs from Végösszeg (Nettó telj.összeg used): 3", warnings)


OP_COLUMNS = """
[nyitott_tetelek]
felismeres = ["op_id", "account", "id", "amount"]
[nyitott_tetelek.oszlopok]
op_id = "FO_OP_Obj"
account = "FkviSzla"
id = "BizSz"
date = "Bizonylatdátum"
amount = "NyT-összeg"
amount_huf = "NyT-össz SP"
currency = "Pn"
settled = "Kiegyenl."
remark = "Észrevétel1"
[fizetesi_hataridok]
felismeres = ["op_id", "term_id", "due", "amount"]
felszolitas_napok = 10
[fizetesi_hataridok.oszlopok]
op_id = "FO_OP_Obj"
term_id = "FO_ZahlZiel_Obj"
due = "FizHatIdő"
dunning_due = "Felszólítás-esed."
amount = "Részösszeg"
paid = "Fizetett"
discount = "Fizetett skontó"
amount_huf = "Részösszeg SP"
paid_huf = "Fizetett SP"
discount_huf = "Fiz. skontó SP"
settled = "Kiegyenl."
dunning_level = "FsSz"
blocked = "Zárolt összeg"
"""


class ReceivablesTest(Base):
    """Open items + payment terms, joined by FO_OP_Obj; checked against proALPHA for customers 3000366 and 3000138."""

    def setUp(self):
        super().setUp()
        cols = COLUMNS.replace('kind = "SzlT"', 'kind = "SzlT"\ncorrected_by = "Helyesb. infó"')
        (self.dir / "oszlopok.toml").write_text(cols + OP_COLUMNS, encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)

    def exports(self, items, terms, items_header=None):
        # the real exports are ;-separated
        i = self.write("fo_op_nyitott.csv", items_header or ["Kiegyenl.", "BizSz", "Bizonylatdátum", "Észrevétel1", "NyT-össz SP", "FO_OP_Obj", "NyT-összeg",
                                                             "FkviSzla", "Pn", "PFÁ", "PFÁ"], items, delimiter=";", encoding="utf-8")
        t = self.write("fo_zahlziel_fizhat.csv", ["Kiegyenl.", "Részösszeg SP", "Fizetett SP", "FO_OP_Obj", "FO_ZahlZiel_Obj", "Részösszeg", "Fizetett",
                                                  "Fizetett skontó", "Zárolt összeg", "Felszólítás-esed.", "FsSz", "FizHatIdő", "Fiz. skontó SP"],
                       terms, delimiter=";", encoding="utf-8")
        return i, t

    def test_open_items(self):
        c = self.customers([["3000366", "Alfa GmbH", "ALFA", "Kiss Anna", "1"], ["3000138", "Beta GmbH", "BETA", "", "1"]])
        i, t = self.exports([
            ["", "234", "2026.03.30", "", "4.686.024,73", "OP1", "12.031,49", "3000366", "1", "", ""],        # overdue since 29 Jul
            ["", "571", "2026.07.30", "", "3.933.684,21", "OP2", "10.862,93", "3000366", "1", "", ""],        # overdue since 28 Nov
            ["2026.11.09", "560", "2026.07.27", "", "100.000,00", "OP3", "270,00", "3000366", "1", "", ""],   # paid
            ["", "11000137", "2026.08.13", "", "1.715.186,00", "OP4", "4.703,78", "3000138", "1", "", ""],    # partly paid
            ["", "12000014", "2026.09.01", "", "-5.150,00", "OP5", "-14,20", "3000138", "1", "", ""],         # credit note
            ["", "51000444", "2026.10.08", "", "707.249,00", "OP6", "1.930,00", "4001327", "1", "", ""],      # supplier: left out
            ["", "12", "2026.01.20", "", "2.012.376,00", "OP7", "5.214,52", "389999", "1", "", ""],           # clearing account: left out
            ["", "999", "2026.10.01", "", "1.000,00", "OP8", "1.000,00", "3000138", "0", "", ""],             # nothing left, no settle date
        ], [
            ["", "4.686.024,73", "0", "OP1", "Z1", "12.031,49", "0", "0", "0", "2026.08.08", "", "2026.07.29", "0"],
            ["", "3.933.684,21", "0", "OP2", "Z2", "10.862,93", "0", "0", "0", "", "", "2026.11.28", "0"],    # dunning date empty -> due + 10
            ["2026.11.09", "100.000,00", "100.000,00", "OP3", "Z3", "270,00", "270,00", "0", "0", "", "", "2026.11.07", "0"],
            ["", "1.715.186,00", "93.986,00", "OP4", "Z4", "4.703,78", "257,75", "0", "0", "2026.11.10", "", "2026.10.31", "0"],
            ["", "-5.150,00", "0", "OP5", "Z5", "-14,20", "0", "0", "0", "", "", "2026.12.31", "0"],
            ["", "707.249,00", "0", "OP6", "Z6", "1.930,00", "0", "0", "0", "", "", "2026.11.07", "0"],
            ["", "2.012.376,00", "0", "OP7", "Z7", "5.214,52", "0", "0", "0", "", "", "2026.01.20", "0"],
            ["", "1.000,00", "1.000,00", "OP8", "Z8", "1.000,00", "1.000,00", "0", "0", "", "", "2026.10.15", "0"],
            ["", "5,00", "0", "OP-missing", "Z9", "5,00", "0", "0", "0", "", "", "2026.10.15", "0"],          # no open item
        ])
        data, sources, warnings = self.build(self.customers([["3000366", "Alfa GmbH", "ALFA", "Kiss Anna", "1"], ["3000138", "Beta GmbH", "BETA", "", "1"]]), i, t)
        rows = {r["id"]: r for r in data["receivables"]}
        self.assertEqual(sorted(rows), ["11000137", "12000014", "234", "571"])
        self.assertEqual(rows["12000014"]["open"], -14.2)                                  # a negative item stays
        self.assertEqual(rows["12000014"]["doc"], "unknown")                               # no invoice export to tell what it is
        self.assertEqual((rows["234"]["due"], rows["234"]["dunning_due"], rows["234"]["open"], rows["234"]["open_huf"]),
                         ("2026-07-29", "2026-08-08", 12031.49, 4686024.73))
        self.assertEqual(rows["571"]["dunning_due"], "2026-12-08")                           # 28 Nov + 10 days
        self.assertEqual((rows["11000137"]["open_huf"], rows["11000137"]["partly"]), (1621200, True))   # 1 715 186 − 93 986
        self.assertEqual(rows["234"]["currency"], "EUR")
        s = sources["receivables"]
        self.assertEqual((s["rows"], s["other_accounts"], s["kinds"]["unknown"]["n"], s["kinds"]["unknown"]["negative"]), (4, 2, 4, 1))
        self.assertTrue(any("1 payment terms have no open item" in w for w in warnings))
        self.assertEqual(importer.control_totals(data)["receivables_huf_cents"], 468602473 + 393368421 + 162120000 - 515000)

    def test_kinds_of_open_items(self):
        # Real cases: 12000012 corrects 11000742 (named in the invoice export's "Helyesb. infó"
        # of 11000742); 11001667 is a negative invoice (a claim) that nothing refers to;
        # 20251231 is shared by hundreds of migrated items (old numbers in "Külső bizonylat"),
        # so the same document number is no link.
        cols = (self.dir / "oszlopok.toml").read_text(encoding="utf-8")
        (self.dir / "oszlopok.toml").write_text(cols.replace('remark = "Észrevétel1"', 'external = "Külső bizonylat"'), encoding="utf-8")
        self.cfg = datasets.load_config(self.dir)
        c = self.customers([["3000319", "Alfa Kft.", "ALFA", "", "0"], ["3000368", "Iberia SL", "IBER", "", "1"]])
        inv = self.write("szamlak.csv", ["V_BelegKopf_Obj", "BizSz", "Vevő", "Bizonylatdátum", "Végösszeg", "Br. végösszeg", "Pn", "SzlT", "Helyesb. infó"], [
            ["D1", "11000742", "3000319", "2026.09.22", "10.541.690,00", "13.387.946,00", "0", "Számla",
             "Helyesbítette: szamlazas (2026.09.24, 12:23), bizonylatszám: 12000012"],
            ["D2", "12000012", "3000319", "2026.09.22", "43.040,00", "54.661,00", "0", "Jóváírás", ""],
            ["D3", "11000900", "3000319", "2026.08.01", "1.000,00", "1.270,00", "0", "Számla",
             "Helyesbítette: x (2026.08.05, 10:00), bizonylatszám: 12000020"],          # this invoice is paid
            ["D4", "11001667", "3000368", "2026.07.16", "-745,65", "-745,65", "1", "Számla", ""],
            ["D5", "12000030", "3000319", "2026.10.01", "100,00", "127,00", "0", "Jóváírás", ""],   # nothing refers to it
        ], delimiter=",", encoding="utf-8")
        # open items; the 4th column is "Külső bizonylat" here
        i, t = self.exports([
            ["", "11000742", "2026.09.22", "", "13.387.946,00", "OP1", "13.387.946,00", "3000319", "0", "", ""],
            ["", "12000012", "2026.09.22", "", "-54.661,00", "OP2", "-54.661,00", "3000319", "0", "", ""],
            ["", "12000020", "2026.08.05", "", "-100,00", "OP3", "-100,00", "3000319", "0", "", ""],
            ["", "11001667", "2026.07.16", "", "-268.046,00", "OP4", "-745,65", "3000368", "1", "", ""],
            ["", "20251231", "2025.12.18", "V-DEV-12/2025", "536.296,00", "OP5", "536.296,00", "3000319", "0", "", ""],
            ["", "20251231", "2025.12.18", "MOD-7/2025", "-536.296,00", "OP6", "-536.296,00", "3000319", "0", "", ""],
            ["", "12000030", "2026.10.01", "", "-127,00", "OP7", "-127,00", "3000319", "0", "", ""],
            ["", "21", "2026.02.03", "", "-1.000,00", "OP8", "-1.000,00", "3000319", "0", "", ""],
            ["", "20251231", "2025.12.20", "MOD-9/2025", "-1.000,00", "OP9", "-1.000,00", "3000319", "0", "", ""],   # no match
        ], [
            ["", "13.387.946,00", "0", "OP1", "Z1", "13.387.946,00", "0", "0", "0", "", "", "2026.10.22", "0"],
            ["", "-54.661,00", "0", "OP2", "Z2", "-54.661,00", "0", "0", "0", "", "", "2026.10.22", "0"],
            ["", "-100,00", "0", "OP3", "Z3", "-100,00", "0", "0", "0", "", "", "2026.09.05", "0"],
            ["", "-268.046,00", "0", "OP4", "Z4", "-745,65", "0", "0", "0", "", "", "2026.11.13", "0"],
            ["", "536.296,00", "0", "OP5", "Z5", "536.296,00", "0", "0", "0", "", "", "2026.01.17", "0"],
            ["", "-536.296,00", "0", "OP6", "Z6", "-536.296,00", "0", "0", "0", "", "", "2026.01.17", "0"],
            ["", "-127,00", "0", "OP7", "Z7", "-127,00", "0", "0", "0", "", "", "2026.10.31", "0"],
            ["", "-1.000,00", "0", "OP8", "Z8", "-1.000,00", "0", "0", "0", "", "", "2026.02.03", "0"],
            ["", "-1.000,00", "0", "OP9", "Z9", "-1.000,00", "0", "0", "0", "", "", "2026.01.20", "0"],
        ], items_header=["Kiegyenl.", "BizSz", "Bizonylatdátum", "Külső bizonylat", "NyT-össz SP", "FO_OP_Obj", "NyT-összeg",
                         "FkviSzla", "Pn", "PFÁ", "PFÁ"])
        data, sources, warnings = self.build(c, inv, i, t)
        rows = data["receivables"]
        self.assertEqual(len(rows), 9)                         # nothing is left out
        doc = {(r["id"], r["open"]): r for r in rows if not (r["id"] == "20251231" and r["open"] == -1000)}
        doc = {(i, o < 0): r for (i, o), r in doc.items()}
        self.assertEqual({k: r["doc"] for k, r in doc.items()}, {
            ("11000742", False): "invoice", ("12000012", True): "corrective", ("12000020", True): "corrective",
            ("11001667", True): "negative_invoice", ("20251231", False): "migrated", ("20251231", True): "migrated",
            ("12000030", True): "corrective", ("21", True): "other"})
        inv_row, fix = doc[("11000742", False)], doc[("12000012", True)]
        self.assertEqual((inv_row["link"], inv_row["corrected"]), ("3000319:11000742", 54661))
        self.assertEqual((fix["link"], fix["corrects"], fix["corrected"]), ("3000319:11000742", "11000742", 54661))
        self.assertEqual(doc[("12000020", True)]["corrects"], "11000900")   # its invoice is paid: no link
        self.assertNotIn("link", doc[("12000020", True)])
        self.assertNotIn("corrects", doc[("12000030", True)])
        # the same number with exactly the opposite amount: offsetting items (NORSI); a third one is not
        plus, minus = doc[("20251231", False)], doc[("20251231", True)]
        self.assertEqual((plus["link"], plus["link_kind"], minus["link"], minus["offsets"], minus["corrected"]),
                         ("3000319:20251231:1", "offset", "3000319:20251231:1", "20251231", 536296))
        self.assertEqual(minus["external"], "MOD-7/2025")
        other = next(r for r in rows if r["id"] == "20251231" and r["open"] == -1000)
        self.assertNotIn("link", other)
        self.assertEqual(fix["link_kind"], "corrective")
        k = sources["receivables"]["kinds"]
        self.assertEqual((k["corrective"]["n"], k["corrective"]["negative"], k["migrated"]["n"]), (3, 3, 3))
        self.assertEqual(sum(x["n"] for x in k.values()), 9)
        self.assertNotIn("refs", data)                         # not written to data.json
        self.assertEqual(importer.control_totals(data)["receivables"], 9)

    def test_without_the_invoice_export_the_kind_is_unknown(self):
        c = self.customers([["3000319", "Alfa Kft.", "ALFA", "", "0"]])
        i, t = self.exports([["", "12000012", "2026.09.22", "", "-54.661,00", "OP2", "-54.661,00", "3000319", "0", "", ""]],
                            [["", "-54.661,00", "0", "OP2", "Z2", "-54.661,00", "0", "0", "0", "", "", "2026.10.22", "0"]])
        data, sources, _ = self.build(c, i, t)
        self.assertEqual([(r["id"], r["doc"]) for r in data["receivables"]], [("12000012", "unknown")])

    def test_one_export_alone_is_reported(self):
        c = self.customers([["3000366", "Alfa GmbH", "ALFA", "", "1"]])
        i, _ = self.exports([["", "234", "2026.03.30", "", "1,00", "OP1", "1,00", "3000366", "1", "", ""]], [])
        data, _, warnings = self.build(c, i)
        self.assertNotIn("receivables", data)
        self.assertTrue(any("need both exports" in w for w in warnings))


class DunningConfigTest(unittest.TestCase):
    """config/felszolitas.toml: the dunning letter template, passed to the page as is."""

    def test_the_repo_template_loads(self):
        d = datasets.load_dunning(Path(__file__).resolve().parent.parent / "config" / "felszolitas.toml")
        self.assertEqual(d["settings"], {"tetelek": "felszolithato", "nyelv": "auto", "nemet_orszagok": ["DE", "AT", "CH", "LI"]})
        for lang in ("hu", "en", "de"):
            self.assertTrue({"targy", "tetel_sor", "szoveg"} <= set(d[lang]))
            self.assertIn("{tetelek}", d[lang]["szoveg"])

    def test_bad_values_are_reported(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "felszolitas.toml"
            p.write_text('[beallitasok]\ntetelek = "mind"\n', encoding="utf-8")
            with self.assertRaises(datasets.ConfigError):
                datasets.load_dunning(p)
            p.write_text('[hu]\nszoveg = 5\n', encoding="utf-8")
            with self.assertRaises(datasets.ConfigError):
                datasets.load_dunning(p)
            self.assertIsNone(datasets.load_dunning(Path(tmp) / "missing.toml"))


class ArticlesTest(Base):
    """Cikkek: name joining, flags, kind groups and code names from the real config."""

    HEADER = ["Cikk", "Megnevezés1", "Megnevezés2", "Megnevezés3", "Megnevezés4", "CF", "CCs", "Üzletág", "RME",
              "Keresőfogalom", "Kiválasztás", "TermékM", "Vevőstat."]

    def setUp(self):
        super().setUp()
        cfg_dir = Path(__file__).resolve().parent.parent / "config"
        if not (cfg_dir / "oszlopok.toml").is_file():
            cfg_dir = Path("/app/config")
        self.cfg = datasets.load_config(cfg_dir)

    def test_join_name(self):
        import articles
        self.assertEqual(articles.join_name(["Hőformázott tálca fehér Szilikono", "s fedél", None]),
                         "Hőformázott tálca fehér Szilikonos fedél")
        self.assertEqual(articles.join_name(["Rövid név", "folytatás", ""]), "Rövid név folytatás")
        self.assertEqual(articles.join_name(["Hőformázott tálca fehér Szilikono", "PET", ""]),
                         "Hőformázott tálca fehér Szilikono PET")

    def test_flags_and_codes(self):
        import articles
        path = self.write("cikkek.csv", self.HEADER, [
            ["91000101", "Tálca", "", "", "KT1", "9", "", "", "0", "", "", "", "Vezet"],
            ["91000102", "Doboz", "", "ZÁROLT", "hibás cikkszám", "9", "", "", "10", "", "", "", "Nem vezet"],
            ["91000103", "Fedél", "", "", "hibás cikkszám", "9", "", "", "10", "", "", "", ""],
            ["91000104", "Tető", "", "", "", "9", "", "", "10", "", "", "", "Nem vezet"],
            ["91000101", "Másolat", "", "", "", "9", "", "", "0", "", "", "", ""],
        ], delimiter=";", encoding="utf-8")
        data, source, warnings = articles.build_articles(path, self.cfg)
        a, d = data["articles"]   # the blocked and the bad one are left out
        self.assertEqual((a["name"], a["old_code"], a["unit"], a["made"]), ("Tálca", "KT1", "db", True))
        self.assertEqual((d["id"], d["nostats"]), ("91000104", True))
        self.assertEqual((a["type"], a["type_code"], a["kind"]), ("Késztermék", "91", "Végtermék"))   # type by the number's start, CF kept
        self.assertEqual((source["rows"], source["skipped_blocked"], source["skipped_bad"], source["nostats"]), (2, 1, 1, 1))
        self.assertEqual(sum("more than once" in str(w) for w in warnings), 1)

    def test_grams(self):
        import articles
        path = self.write("cikkek.csv", self.HEADER + ["Tömeg/RME"], [
            ["91000101", "Tálca", "", "", "", "9", "", "", "0", "", "", "", "", "0,3431"],
            ["91000102", "Betét", "", "", "", "9", "", "", "0", "", "", "", "", "0,0014"],
            ["91000103", "Doboz", "", "", "", "9", "", "", "0", "", "", "", "", "1,0000"],
            ["91000104", "Fedél", "", "", "", "9", "", "", "0", "", "", "", "", "0,0000"],
            ["91000105", "Tető", "", "", "", "9", "", "", "0", "", "", "", "", "0,12345678"],
        ], delimiter=";", encoding="utf-8")
        data, _, _ = articles.build_articles(path, self.cfg)
        self.assertEqual([a.get("grams") for a in data["articles"]], [343.1, 1.4, 1000, None, 123.45678])   # not rounded

    def test_type_by_number_start(self):
        import articles
        path = self.write("cikkek.csv", self.HEADER, [
            ["11000101", "Granulátum", "", "", "", "9", "", "", "10", "", "", "", ""],   # CF says made, the number says bought
            ["92000101", "Bérmunka", "", "", "", "50", "", "", "0", "", "", "", ""],
            ["77000101", "Ismeretlen", "", "", "", "9", "", "", "0", "", "", "", ""],
        ], delimiter=";", encoding="utf-8")
        data, _, warnings = articles.build_articles(path, self.cfg)
        g, sv, u = data["articles"]
        self.assertEqual((g["type"], g["made"]), ("Alapanyag", False))
        self.assertEqual((sv["type"], sv.get("made")), ("Szolgáltatás, egyéb", None))
        self.assertEqual((u.get("type"), u["type_code"]), (None, "77"))
        self.assertEqual(sum("start with 77" in str(w) for w in warnings), 1)


class NavTest(Base):
    """NAV (OSZLA): joined to the invoices by the document ID; the latest row of an invoice kept."""

    def test_link_and_latest(self):
        import nav
        cfg_dir = Path(__file__).resolve().parent.parent / "config"
        if not (cfg_dir / "oszlopok.toml").is_file():
            cfg_dir = Path("/app/config")
        cfg = datasets.load_config(cfg_dir)
        cols = cfg["columns"]["oszla"]["oszlopok"]
        header = [cols[f] for f in ("owner", "status", "transaction", "created", "created_time", "changed", "changed_time")]
        path = self.write("oszla.csv", header, [
            ["PA1106:z:a", "1", "TX1", "2026.12.01", "08:00:00", "2026.12.01", "09:00:00"],
            ["PA1106:z:a", "2", "TX1", "2026.12.01", "08:00:00", "2026.12.02", "10:00:00"],   # later: kept
            ["PA1106:z:b", "0", "", "2026.12.03", "07:00:00", "", ""],
            ["PA1106:z:x", "2", "TX9", "2026.12.03", "07:00:00", "", ""],                      # no such invoice
        ], delimiter=";", encoding="utf-8")
        docs = {"PA1106:z:a": {"id": "11000001", "customer_id": "3000000", "date": "2026-12-01"},
                "PA1106:z:b": {"id": "11000002", "customer_id": "3000001", "date": "2026-12-03"}}
        data, source, _ = nav.build_nav(path, cfg, docs)
        by = {x.get("id"): x for x in data["nav"]}
        self.assertEqual((by["11000001"]["status"], by["11000001"]["changed"]), ("2", "2026-12-02T10:00:00"))
        self.assertEqual((by["11000002"]["status"], by["11000002"]["customer_id"]), ("0", "3000001"))
        self.assertEqual({x.get("obj"): x for x in data["nav"]}["PA1106:z:x"]["date"], "2026-12-03")   # not in the invoice export: kept
        self.assertEqual((source["rows"], source["missing"], source["unlinked"], source["earlier_rows"]), (3, 1, 0, 1))
        _, source, _ = nav.build_nav(path, cfg, docs, {"PA1106:z:x"})   # left out on purpose: only counted
        self.assertEqual((source["rows"], source["unlinked"]), (2, 1))


class SettleTest(unittest.TestCase):
    """Waiting for an export to finish writing, also with a modification time in the future."""

    def test_still_writing(self):
        now, s = 10_000, importer.STABLE_SECONDS
        self.assertTrue(importer.still_writing((5, now - 10), None, now))            # just written
        self.assertFalse(importer.still_writing((5, now - s - 1), None, now))        # old enough
        self.assertTrue(importer.still_writing((5, now + 600), None, now))           # future time, first seen
        self.assertTrue(importer.still_writing((6, now + 600), (5, now + 600), now)) # future time, still growing
        self.assertFalse(importer.still_writing((5, now + 600), (5, now + 600), now))  # future time, unchanged: done


class RunImportTest(Base):
    """The whole import run, as in production: writes data.json and meta.json, log line included."""

    def test_run_import_with_all_exports(self):
        from unittest import mock
        out = self.dir / "out"
        cfg_dir = Path(__file__).resolve().parent.parent / "config"
        if not (cfg_dir / "oszlopok.toml").is_file():
            cfg_dir = Path("/app/config")
        files = fake_data.write_all(self.dir, datasets.load_config(cfg_dir))
        with mock.patch.object(importer, "OUT", out), mock.patch.object(importer, "CONFIG", cfg_dir):
            importer.run_import(files)
        meta = json.loads((out / "meta.json").read_text(encoding="utf-8"))
        self.assertIn("receivables", meta["sources"])
        self.assertIn("articles", meta["sources"])
        self.assertGreater(meta["sources"]["nav"]["rows"], 0)
        self.assertGreater(meta["checks"]["receivables"], 0)
        self.assertEqual(meta["warning_count"], 0, meta["warnings"][:5])
