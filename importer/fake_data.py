"""Writes fake SAP exports in the same format as the real ones, for development.

- Customers: every column of the real header (including empty and repeated
  ones), tab-separated, cp1250 encoding, Hungarian date format, number codes.
  About 2% are marked "ZÁROLT" to exercise the blocked-customer filter.
- Invoices: column names taken from config/oszlopok.toml [szamlak], so the fake
  file follows whatever headers are configured there.

The importer runs the real parser on these files, so development data always
goes through the same code path as production data.

Write sample files to look at:   python fake_data.py <folder>
All names, addresses and numbers are invented.
"""

import random
import sys
from datetime import date, timedelta
from pathlib import Path

# The real customer export header, in order. "" = column without a title.
HEADER = [
    "ABC", "Módosító", "Címszám", "FuvardíjFVevőSz e", "MódDátum", "Módosító", "Címszám", "MódIdő",
    "MódDátum", "Módosító", "Adatrögzítő", "MódIdő", "MódDátum", "FelvDátum", "Adatrögzítő", "MódIdő",
    "FelvIdő", "FelvDátum", "Adatrögzítő", "VIg", "FelvIdő", "FelvDátum", "Cég", "Megszólítás",
    "FelvIdő", "AÉrt", "Autótelefon", "Cikkstat.", "SzlT", "Levélbeni megsz.", "BBN", "Ve/Száll", "M",
    "KészlTény", "S_UStID_Obj", "", "Ágazat", "Közösségi adószám", "", "Imp/exp igazolás", "", "CIN",
    "", "GST azonosító szám", "", "PAN", "", "TAN", "", "Azonosító dokumentum száma", "", "RegDátum",
    "", "Regisztrációs szám", "", "Külföldi adóazonosító szám", "Postfix város", "IEC-osztály",
    "Prefix város", "RegDát ElsSt", "E-mail", "Regisztrációs sz. elsődl. st.", "Cég", "RU-besorolás",
    "Mobiltelefon", "AmMe", "Házszám", "AkMe", "Honlap", "Dunning_S_Adresse_Obj", "Szélességi fok",
    "EurK", "Hosszúsági fok", "Gazdasági ág", "Név", "Törzstőke", "Név 2", "Környezetvéd. díj", "Név 3",
    "ŰrSzSP", "Város", "ŰrSzIP", "ISz", "SzlaÁt", "Pf ISz", "VáltEl", "Postafiók", "ŰSz",
    "S_Adresse_Obj", "SIRET-szám", "Kiválasztás", "FizJ", "Soundex", "KerNyilv Szám", "Orsz", "Cég",
    "Utca", "FvSk", "Postfix utca", "CsopAdóA BelfAdóSz", "Prefix utca", "ORel", "Keresőfogalom",
    "TSze", "Telefax", "ESzl", "Telefax 2", "MérF", "Telefon", "IVL", "Telefon 2", "ÜzVe", "TelK",
    "Szállítmányozó", "Titulus", "Szerz.", "Utónév", "Hitelkeret 2", "TSze", "PEC-cím", "FogPAKód",
    "Jelentésfajta", "RIöf", "I_S_BankVerb_Obj", "AdóK", "Belföldi adószám", "Konszern", "Hitelkeret",
    "HKFü", "ÁHB HitelK", "Vevő", "Vevő (óta)", "UtInfó", "Szállítói szám", "SzF", "Raktár", "SzK",
    "Tfsz", "FSzE", "Társulás tagszáma", "TEPr", "Preferencia figy.v", "MegérkIg NyomtF",
    "Javasolt adószám", "AdóNyilv", "AdóÁ", "ISz", "ÁrLi", "ÁrenLáth", "VÁrECs", "Minős.", "SzlaCímz",
    "SzGy", "GySz", "Régió", "Ért.fiz.", "Kockázatszám", "S_BankVerb_Obj", "S_Kunde_Obj", "Ügyintéző",
    "SBM_Cession_Obj", "SBM_DunningParameter_Obj", "Kiválasztás", "Nylv", "Orsz", "AkBe", "AmBe",
    "Ak3O", "Am3O", "AkÁK", "AmÁK", "Keresőfogalom", "M", "ElkNapt", "VMI-horizont", "VMI-MaxK",
    "VMI-MinK", "VMI variáns", "Alapmennyiség", "Készletek figy.vét", "VMI nulla menny.", "Fo", "GySz",
    "ÜNaptár", "Szla AzNy", "Hátralévő futásidő", "ÉrtLista", "Csomagol. előírás", "Fémfelárak",
    "Társulás", "ElkM", "EloCs", "Szerződésszám", "Pn", "WS", "ÁHBA", "FizM", "FizE", "KamR",
    "Vámpap. nyomt", "FSk",
]

MANAGERS = ["Kovács Péter", "Nagy Eszter", "Szabó Gábor", "Tóth Anna", "Horváth Balázs",
            "Varga Judit", "Kiss Zoltán", "Molnár Réka", "Németh Ádám", "Farkas Zsófia",
            "Balogh Tamás", "Papp Krisztina"]
CLERKS = ["KOVACSP", "NAGYE", "SZABOG", "TOTHA", "ADMIN01"]
INDUSTRIES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "80", "90"]
# Hungarian city -> (postal code, Régió code)
CITIES = [("Budapest", "1117", "23"), ("Budapest", "1097", "24"), ("Budapest", "1138", "24"),
          ("Gyál", "2360", "13"), ("Debrecen", "4031", "8"), ("Szeged", "6728", "5"),
          ("Győr", "9027", "7"), ("Kecskemét", "6000", "1"), ("Pécs", "7630", "2"),
          ("Miskolc", "3527", "4"), ("Székesfehérvár", "8000", "6"), ("Eger", "3300", "9"),
          ("Nyíregyháza", "4400", "15"), ("Veszprém", "8200", "18"), ("Szolnok", "5000", "10"),
          ("Tatabánya", "2800", "11"), ("Zalaegerszeg", "8900", "19"), ("Békéscsaba", "5600", "3")]
# (country, Pn code, Régió code, city, postal code)
FOREIGN = [("AT", "1", "25", "Wien", "1100"), ("DE", "1", "25", "München", "80331"),
           ("SK", "1", "29", "Bratislava", "82101"), ("RO", "5", "31", "Oradea", "410001"),
           ("CZ", "7", "29", "Brno", "60200"), ("IT", "1", "30", "Verona", "37135"),
           ("SE", "13", "32", "Malmö", "21120"), ("NL", "1", "22", "Eindhoven", "5611")]
STREETS = ["Ipartelep utca", "Fő utca", "Gyár utca", "Kossuth Lajos utca", "Petőfi Sándor utca",
           "Ipari park", "Raktár utca", "Szent István út", "Vasút utca", "Logisztikai park"]
STREETS_EU = ["Industriestraße", "Hauptstraße", "Gewerbepark", "Via Roma", "Strada Industriei"]
NAME_A = ["Alföld", "Bakony", "Duna", "Tisza", "Mátra", "Kőrös", "Rába", "Zala", "Hegyalja",
          "Balaton", "Sajó", "Ipoly", "Kárpát", "Pannon", "Vértes", "Bükk", "Mecsek", "Szamos",
          "Hortobágy", "Őrség", "Zemplén", "Cserhát", "Pilis", "Börzsöny", "Hanság", "Nyírség", "Mintakert"]
NAME_B = ["Gépészeti", "Fémipari", "Műanyag", "Logisztikai", "Építőipari", "Elektro", "Ipari",
          "Kereskedelmi", "Technika", "Szerelő", "Automatika", "Csomagoló", "Energia", "Gyártó",
          "Élelmiszer", "Hűtéstechnikai"]
NAME_C = ["", "", " Plusz", " Pro", " Hungária", " Team", " Invest", " Partner"]
FORMS = ["Kft.", "Kft.", "Kft.", "Zrt.", "Bt."]
NAME_EU = ["Alpen", "Donau", "Nordwerk", "Steiner", "Brenner", "Ostmark", "Morava", "Sava", "Karpaten"]
FORMS_EU = ["GmbH", "GmbH", "s.r.o.", "S.R.L.", "B.V."]
ASSOCIATIONS = ["", "", "", "", "BEVÁS1", "BEVÁS2", "KERESK"]
PAYMENT_METHODS = ["U", "U", "U", "K", "B"]
# Rough EUR rate for fake amounts; RON/CZK/SEK amounts are generated in their own range
RATE = {"HUF": 1, "EUR": 395, "RON": 79, "CZK": 16, "SEK": 36}
PN_TO_ISO = {"0": "HUF", "1": "EUR", "5": "RON", "7": "CZK", "13": "SEK"}


def hu_amount(value):
    """1234567.5 -> '1.234.567,50' (SAP Hungarian number format, trailing minus)."""
    s = f"{abs(value):,.2f}".replace(",", " ").replace(".", ",").replace(" ", ".")
    return s + ("-" if value < 0 else "")


def write_customers(path, count=1800, seed=11):
    """Returns the fake customers [(id, created, currency ISO, payment days)] for invoices."""
    r = random.Random(seed)
    today = date.today()
    used = set()
    groups = [f"K{r.randint(100000, 999999)}" for _ in range(40)]
    first = {}
    for i, h in enumerate(HEADER):
        first.setdefault(h, i)
    lines, out = ["\t".join(HEADER)], []
    for n in range(count):
        foreign = r.random() < 0.12
        for attempt in range(1000):
            if foreign:
                name = f"{r.choice(NAME_EU)} {r.choice(['Industrie', 'Technik', 'Handel', 'Komponenten', 'Systems'])} {r.choice(FORMS_EU)}"
            else:
                name = f"{r.choice(NAME_A)} {r.choice(NAME_B)}{r.choice(NAME_C)} {r.choice(FORMS)}"
            if attempt == 999:
                name = f"{name} {n}"
            if name not in used:
                used.add(name)
                break
        created = today - timedelta(days=int(min(r.expovariate(1 / 1500), 365 * 20)))
        row = [""] * len(HEADER)

        def put(header, value, every=False):
            """Write a value to the first column with this title (or to all of them)."""
            for i, h in enumerate(HEADER):
                if h == header:
                    row[i] = value
                    if not every:
                        break

        if foreign:
            country, pn, region, city, postal = r.choice(FOREIGN)
            street = r.choice(STREETS_EU)
        else:
            city, postal, region = r.choice(CITIES)
            country, pn, street = "HU", "0", r.choice(STREETS)
        cid = str(3000000 + n * 7)
        search = name.split()[0].upper()[:10]
        if r.random() < 0.02:  # blocked customers, to test the filter
            if r.random() < 0.5:
                name = f"ZÁROLT - {name}"
            else:
                search = "ZAROLT"
        terms = r.choice([0, 8, 15, 15, 30, 30, 45, 60])
        slug = name.split()[0].lower().replace("á", "a").replace("é", "e").replace("ő", "o").replace("ö", "o").replace("ü", "u").replace("ű", "u").replace("ó", "o").replace("í", "i").replace("ú", "u")
        put("Vevő", cid)
        put("Kiválasztás", name, every=True)
        put("Név", name)
        put("Keresőfogalom", search, every=True)
        manager = "" if r.random() < 0.04 else r.choices(MANAGERS, weights=range(12, 0, -1))[0]
        put("Ügyintéző", manager)
        put("FelvDátum", created.strftime("%Y.%m.%d"), every=True)
        put("Adatrögzítő", r.choice(CLERKS), every=True)
        put("Orsz", country, every=True)
        put("Régió", region)
        put("Ágazat", r.choice(INDUSTRIES))
        put("Pn", pn)
        put("FizE", str(terms))
        put("FizM", r.choice(PAYMENT_METHODS))
        put("Társulás", r.choice(ASSOCIATIONS))
        put("Konszern", r.choice(groups) if r.random() < 0.15 else "")
        put("Belföldi adószám", "" if foreign else f"{r.randint(10000000, 29999999)}-{r.choice('1235')}-{r.randint(2, 44):02d}")
        put("Közösségi adószám", f"{country}{r.randint(10000000, 99999999)}" if (foreign or r.random() < 0.6) else "")
        put("Szállítói szám", str(300000 + n) if r.random() < 0.05 else "")
        put("E-mail", f"beszerzes@{slug}.example" if r.random() < 0.85 else "")
        put("Telefon", f"+36 {r.choice(['1', '20', '30', '29', '52', '62'])} {r.randint(100, 999)} {r.randint(1000, 9999)}" if not foreign else f"+{r.randint(30, 49)} {r.randint(100, 999)} {r.randint(10000, 99999)}")
        put("Utca", street)
        put("Házszám", str(r.randint(1, 120)))
        put("Város", city)
        put("ISz", postal, every=True)
        put("MódDátum", today.strftime("%Y.%m.%d"), every=True)
        lines.append("\t".join(row))
        out.append((cid, created, PN_TO_ISO[pn], terms, manager))
    Path(path).write_bytes(("\r\n".join(lines) + "\r\n").encode("cp1250"))
    return out


def write_invoices(path, customers, columns, seed=12, extra=()):
    """Fake document export in the real proALPHA format: comma-separated, quoted
    Hungarian amounts, UTF-8, the column titles configured in [szamlak.oszlopok]
    (a "#3" title gets 3 columns of that name, only the 3rd filled).

    Mixed document types in the BF column, as in the real export:
      R   invoices (most of them); ~3% corrective invoices (SzlT = "Jóváírás" in proALPHA)
      VFP a few (skipped with the default config: only R counts as sales)
      L   delivery notes: a copy of ~40% of the invoices (same amount) - must be skipped
      A   offers: several per customer and year, by the customer's Ügyintéző
      U   a few, skipped
    About 10% of the documents appear twice (identical rows).
    extra: the invoices behind the open-items sample (invoices, negative invoices and
    corrective invoices); an invoice that was corrected names its corrective invoice in
    "Helyesb. infó", as proALPHA does."""
    import csv
    import math
    r = random.Random(seed)
    today = date.today()
    start = date(today.year - 4, 1, 1)
    iso_to_pn = {"HUF": "0", "EUR": "1", "RON": "5", "CZK": "7", "SEK": "13"}
    header, slot = [], {}
    for field, spec in columns.items():
        name, _, n = spec.partition("#")
        n = int(n) if n.isdigit() else 1
        for k in range(1, n + 1):
            header.append(name)
        slot[field] = len(header) - 1
    header += ["Címzett", "Nettó összeg 1"]
    rows = []
    number = {"R": 11000000, "VFP": 0, "L": 0, "A": 0, "U": 0}
    sent = []   # (doc_id, date, document type): for the OSZLA export
    # Unfinalized invoices (a separate random source, so the rest of the sample stays the same):
    # ~20% of the last 60 days' invoices are still open, a few older ones too; entered by one of a few users
    r2 = random.Random(seed + 100)
    entry_users = ["szamlazas", "kovacs.eva", "csikos.tamas", "varga.peter"]

    def emit(bf, d, cid, cur, net, gross, clerk, kind="Számla", no=None, corrected_by=""):
        if no is None:
            number[bf] += r.randint(1, 3) if bf == "R" else 1
        rate = 1 if cur == "HUF" else round(RATE[cur] * r.uniform(0.92, 1.04), 2)
        values = {
            "doc_id": f"PA1106:z:{r.getrandbits(128):032x}", "id": no or str(number[bf]), "customer_id": cid,
            "date": d.strftime("%Y.%m.%d"), "tax_date": d.strftime("%Y.%m.%d"),
            "net": hu_amount(net), "gross": hu_amount(gross), "currency": iso_to_pn[cur],
            "net_check": hu_amount(net), "gross_check": hu_amount(gross),  # as in the real export: the same amounts
            "kind": kind, "cancelled": "Nem", "origin": bf, "clerk": clerk, "rate": hu_amount(rate),
            "corrected_by": corrected_by,
        }
        age = (today - d).days
        is_open = bf == "R" and (r2.random() < (0.2 if age <= 60 else 0.0004))
        values.update(open_flag="Igen" if is_open else "Nem", creator=r2.choice(entry_users))
        if is_open and r2.random() < 0.3:   # performance date a few days before the document date
            values["tax_date"] = (d - timedelta(days=r2.randint(1, 12))).strftime("%Y.%m.%d")
        row = [""] * len(header)
        for field, i in slot.items():
            row[i] = values.get(field, "")
        row[-2:] = ["", "0"]
        rows.append(row)
        if bf in ("R", "L"):
            sent.append((values["doc_id"], d, bf))
        if r.random() < 0.10:
            rows.append(list(row))  # the same document twice, as in the real export

    for cid, created, cur, terms, manager in customers:
        clerk = manager or r.choice(CLERKS).lower()
        first = max(created, start)
        # offers: also for customers who never bought
        d = first
        per_year_offers = r.randint(1, 10)
        while d <= today:
            net = round(r.lognormvariate(14.5, 1.2) / RATE[cur], 0 if cur == "HUF" else 2)
            emit("A", d, cid, cur, net, net, clerk)
            d += timedelta(days=max(1, int(r.expovariate(per_year_offers / 365))))
        if r.random() < 0.45:
            continue  # customers without invoices
        yearly = r.lognormvariate(16.2, 1.1)  # yearly net sales in HUF; a few large customers
        growth = r.uniform(0.9, 1.25)
        per_year = r.randint(3, 24)
        d = first
        while d <= today:
            years = (d - start).days / 365
            season = 1 + 0.25 * math.sin((d.timetuple().tm_yday / 365) * 6.283)
            net = yearly * growth ** years * season / per_year * r.uniform(0.5, 1.5) / RATE[cur]
            net = round(net, 0 if cur == "HUF" else 2)
            domestic = cur == "HUF" or r.random() < 0.3
            gross = round(net * (1.27 if domestic else 1), 0 if cur == "HUF" else 2)
            bf = "VFP" if r.random() < 0.03 else "R"
            kind = "Jóváírás" if bf == "R" and r.random() < 0.03 else "Számla"
            emit(bf, d, cid, cur, net, gross, clerk, kind)
            if bf == "R" and kind == "Számla" and r.random() < 0.4:
                emit("L", d, cid, cur, net, gross, clerk)  # its delivery note, same amount
            if r.random() < 0.01:
                emit("U", d, cid, cur, net, net, clerk)
            d += timedelta(days=max(1, int(r.expovariate(per_year / 365))))
    for x in extra:   # the open items' invoices (see write_open_items)
        clerk = r.choice(CLERKS).lower()
        note = ""
        if x.get("fix_id"):
            stamp = (x["date"] + timedelta(days=2)).strftime("%Y.%m.%d")
            note = f"Helyesbítette: szamlazas ({stamp}, 10:15), bizonylatszám: {x['fix_id']}"
        gross = x["amount"] if x["kind"] == "Számla" else abs(x["amount"])   # a corrective invoice is stored positive
        emit("R", x["date"], x["customer"], x["cur"], round(gross / 1.27, 2), gross, clerk, kind=x["kind"], no=x["id"], corrected_by=note)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, quoting=csv.QUOTE_MINIMAL)
        w.writerow(header)
        w.writerows(rows)
    return sent


def write_oszla(path, sent, columns, seed=15):
    """Fake OSZLA (Online Számla) export: one row per invoice of the last ~15 months, joined
    by Owning_Obj = V_BelegKopf_Obj. The last days' invoices are not sent yet (0) or sent (1),
    older ones accepted (2), a few stuck at 1 or with the codes not yet named (3, 5, 6);
    some invoices twice (an earlier and a later row), and a few delivery notes (not linked)."""
    import csv
    r = random.Random(seed)
    today = date.today()
    header = list(columns.values())
    rows = []
    def row(doc, d, st, created, changed, comment=""):
        tm = lambda: f"{r.randint(6, 17):02d}:{r.randint(0, 59):02d}:{r.randint(0, 59):02d}"
        v = {"owner": doc, "status": str(st), "comment": comment,
             "transaction": "".join(r.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") for _ in range(16)) if st else "",
             "created": created.strftime("%Y.%m.%d"), "created_time": tm(), "creator": r.choice(["szamlazas", "mintabolt", "mintabolt2"]),
             "changed": changed.strftime("%Y.%m.%d") if changed else "", "changed_time": tm() if changed else "",
             "changer": r.choice(["paSystem", "mintabolt2"]) if changed else ""}
        rows.append([v.get(f, "") for f in columns])
    for doc, d, bf in sent:
        age = (today - d).days
        if age > 460 or (bf == "L" and r.random() > 0.02):
            continue
        if age <= 1:
            st = r.choice([0, 0, 1])
        elif r.random() < 0.004:
            st = r.choice([3, 5, 6])
        elif age <= 4 and r.random() < 0.4:
            st = 1
        else:
            st = 2 if r.random() > 0.006 else r.choice([0, 1])
        changed = d + timedelta(days=r.randint(0, 3)) if st else None
        changed = min(changed, today) if changed else None
        if st == 2 and r.random() < 0.03:
            row(doc, d, 1, d, d)   # an earlier row of the same invoice
        row(doc, d, st, d, changed, "2 - elfogadva" if st == 2 and r.random() < 0.1 else "")
    for _ in range(6):   # invoices newer than the invoice export: OSZLA rows only
        d = today - timedelta(days=r.randint(0, 1))
        row(f"PA1106:z:{r.getrandbits(128):032x}", d, r.choice([0, 1, 5]), d, d)
    r.shuffle(rows)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_ALL)
        w.writerow(header)
        w.writerows(rows)


def write_open_items(items_path, terms_path, customers, items_cols, terms_cols, seed=13):
    """Fake open-items and payment-terms exports (;-separated, as the real ones),
    joined by FO_OP_Obj like proALPHA: open, overdue, partly paid and fully paid
    invoices, negative items (left out by the importer), invoices with an open
    corrective invoice, plus rows of a supplier and a clearing account that the
    importer must leave out. -> the corrective cases, for the invoice export."""
    import csv
    r = random.Random(seed)
    today = date.today()
    iso_to_pn = {"HUF": "0", "EUR": "1", "RON": "5", "CZK": "7", "SEK": "13"}
    def header(columns):
        head, slot = [], {}
        for field, spec in columns.items():
            name, _, n = spec.partition("#")
            for _ in range(int(n) if n.isdigit() else 1):
                head.append(name)
            slot[field] = len(head) - 1
        return head, slot
    ih, islot = header(items_cols)
    th, tslot = header(terms_cols)
    items, terms, number, docs = [], [], 11500000, []   # docs: the invoices behind the items
    d = lambda x: x.strftime("%Y.%m.%d") if x else ""

    def add(account, cur, doc_date, amount, days, paid_share, settled=None, credit=False, number_from=12, fixed_id=None):
        nonlocal number
        number += r.randint(1, 4)
        op, zz = f"PA1266:z:{r.getrandbits(128):032x}", f"PA1277:z:{r.getrandbits(128):032x}"
        rate = 1 if cur == "HUF" else RATE[cur] * r.uniform(0.95, 1.03)
        amount = -amount if credit else amount
        huf = round(amount * rate, 0 if cur == "HUF" else 2)
        due = doc_date + timedelta(days=days)
        paid = round(amount * paid_share, 2)
        values_i = {"op_id": op, "account": account, "id": fixed_id or str(number if not credit else number + 100000 if number_from == 11 else number - 11500000 + number_from * 1000000), "date": d(doc_date),
                    "amount": hu_amount(amount), "amount_huf": hu_amount(huf), "currency": iso_to_pn[cur],
                    "settled": d(settled), "remark": ""}
        values_t = {"op_id": op, "term_id": zz, "due": d(due), "dunning_due": d(due + timedelta(days=10)),
                    "amount": hu_amount(amount), "paid": hu_amount(paid), "discount": "0",
                    "amount_huf": hu_amount(huf), "paid_huf": hu_amount(round(huf * paid_share, 2)), "discount_huf": "0",
                    "settled": d(settled), "dunning_level": "", "blocked": "0"}
        row = [""] * len(ih)
        for f, i in islot.items():
            row[i] = values_i.get(f, "")
        items.append(row)
        row = [""] * len(th)
        for f, i in tslot.items():
            row[i] = values_t.get(f, "")
        terms.append(row)
        return values_i["id"]

    for cid, created, cur, terms_days, manager in customers:
        if r.random() > 0.35:
            continue
        days = terms_days if terms_days else r.choice([8, 15, 30, 60, 75])
        for _ in range(r.randint(1, 7)):
            doc = today - timedelta(days=r.randint(5, 170))
            amount = round(r.lognormvariate(13.6, 0.9) / RATE[cur], 0 if cur == "HUF" else 2)
            kind = r.random()
            invoice = lambda no, amt, kind="Számla", **k: docs.append({"customer": cid, "id": no, "date": doc, "cur": cur,
                                                                       "amount": amt, "kind": kind, **k})
            small = round(amount * 0.05, 0 if cur == "HUF" else 2)
            if kind < 0.25:      # already paid: in the export, but closed
                invoice(add(cid, cur, doc, amount, days, 1, settled=doc + timedelta(days=days + r.randint(-5, 20))), amount)
            elif kind < 0.40:    # partly paid
                invoice(add(cid, cur, doc, amount, days, r.uniform(0.2, 0.8)), amount)
            elif kind < 0.42:    # a negative invoice (e.g. after a claim)
                invoice(add(cid, cur, doc, small, days, 0, credit=True, number_from=11), -small)
            elif kind < 0.44:    # a corrective invoice whose invoice is already paid
                paid_no = add(cid, cur, doc, amount, days, 1, settled=doc + timedelta(days=days))
                fix_id = add(cid, cur, doc + timedelta(days=2), small, days, 0, credit=True)
                invoice(paid_no, amount, fix_id=fix_id)
                invoice(fix_id, -small, "Jóváírás")
            elif kind < 0.445:   # a payment on account / manual posting: not in the invoice export
                add(cid, cur, doc, small, days, 0, credit=True, number_from=20)
            elif kind < 0.45:    # a posting and its reversal under one shared number (as 20251231): they offset
                add(cid, cur, doc, amount, days, 0, fixed_id="20251231")
                add(cid, cur, doc, amount, days, 0, credit=True, fixed_id="20251231")
            elif kind < 0.48:    # an open invoice and its open corrective invoice
                no = add(cid, cur, doc, amount, days, 0)
                fix = amount if r.random() < 0.3 else round(amount * r.uniform(0.05, 0.4), 0 if cur == "HUF" else 2)
                fix_id = add(cid, cur, doc + timedelta(days=2), fix, days, 0, credit=True)
                invoice(no, amount, fix_id=fix_id)
                invoice(fix_id, -fix, "Jóváírás")
            else:
                invoice(add(cid, cur, doc, amount, days, 0), amount)
    for _ in range(5):           # a supplier and a currency clearing account: must be left out
        add("4001327", "EUR", today - timedelta(days=40), 1500, 30, 0)
        add("389999", "EUR", today - timedelta(days=200), 5000, 0, 0)
    for path, head, rows in ((items_path, ih, items), (terms_path, th, terms)):
        with open(path, "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, delimiter=";")
            w.writerow(head)
            w.writerows(rows)
    return docs


def write_articles(path, customers, columns, seed=14):
    """Fake article export (;-separated, the configured column titles), with the patterns of
    the real one: finished goods per customer (Keresőfogalom = the start of the customer's
    name), sheets and films by material, bought granulate, packaging; a few blocked ones and
    "hibás cikkszám"; names longer than 30 characters broken into Megnevezés1 and 2."""
    import csv
    r = random.Random(seed)
    head = list(dict.fromkeys(spec.partition("#")[0] for spec in columns.values()))
    col = {field: head.index(spec.partition("#")[0]) for field, spec in columns.items()}
    managers = sorted({m for *_, m in customers if m}) or ["Kovács Péter"]
    rows, n = [], {"91": 100, "31": 100, "41": 100, "11": 100, "62": 100, "92": 100}
    colors = [("Víztiszta", "A"), ("Fehér", "B"), ("Fekete", "C")]

    def add(prefix, cf, ccs, branch, name, search, old, unit, manager, weight=0, extra=None):
        n[prefix] += 1
        name1, name2 = name[:30], name[30:60]
        v = {"id": f"{prefix}{n[prefix]:06d}", "name1": name1, "name2": name2, "name3": "", "old_code": old, "kind": cf,
             "group": ccs, "branch": branch, "unit": unit, "search_term": search[:12], "selection": name[:20],
             "manager": manager, "stats": "Vezet", "batch": "kt-02" if prefix == "91" else "aa-02",
             "weight": f"{weight:.4f}".replace(".", ",") if weight else "0,0000", "volume": "1,000", "material": "", "origin_country": "HU",
             "archived": "N", "created": "2026.04.14", "creator": "admin", "changed": "2026.11.12", "changer": "admin"}
        v.update(extra or {})
        row = [""] * len(head)
        for f, i in col.items():
            row[i] = v.get(f, "")
        rows.append(row)

    shapes = ["tálca", "doboz", "fedél", "betét", "bliszter", "Tray", "Insert", "Abdeckung"]
    for cid, created, cur, terms, manager in r.sample(customers, min(160, len(customers))):
        cust = f"Vevő {cid}"
        branch = r.choice(["PA01", "PA02", "PA04", "PC01", "PC02", "PH01", "PH02", "PE02", "PG01", "PM01"])
        ccs = r.choice(["PB0121", "PB0122", "PB0111", "PA01ZZ"])
        for k in range(r.randint(1, 6)):
            shape = r.choice(shapes)
            name = f"{shape.capitalize()} {r.randint(2, 24)} fészkes {r.choice(['natúr', 'fekete', 'víztiszta', 'fehér'])} {r.randint(100, 999)}g"
            add("91", "9", ccs, branch, name, cust, f"KT{cid[-4:]}{k:03d}", "0", manager, 0 if r.random() < 0.06 else round(r.uniform(0.0008, 0.2), 4),
                {"name3": str(r.randint(100000, 999999)) if r.random() < 0.3 else ""})
    for mat in ("PET", "PS", "PP", "ABS", "PE"):
        for color, code in colors:
            for _ in range(r.randint(4, 14)):
                w, t = r.choice([515, 565, 570, 680, 760, 810]), r.choice(["0,27", "0,37", "0,5", "2,5", "4,2"])
                film = mat in ("PET", "PP") and r.random() < 0.6
                group = {"PET": "PCCAC", "PS": "PCCBC", "PP": "PCCAB" if film else "PCCBB", "ABS": "PCCBD", "PE": "PCCBA"}[mat] + code
                add("31" if film else "41", "6", group, "PL02", f"{color} {mat.lower()} {w}*{t} {'fólia' if film else 'lemez'} koextrudált szilikonos",
                    f"{color} {mat}", f"A{'F' if film else 'L'}{mat}{r.randint(100, 1999)}", "10", "Kovács Péter")
    for i in range(60):
        add("11", "10", r.choice(["PCAAZZ", "PCABBB", "PCBAZZ"]), "PL02", f"Granulátum {r.choice(['PET', 'PP', 'ABS', 'HDPE'])} {r.randint(100, 999)} natúr",
            "Granulátum", f"AM{i:03d}", "10", "Kovács Péter")
    for i in range(15):
        add("62", "19", "PE01ZZ", "PL02", f"Raklap {r.choice(['EUR', '1200x800', 'Gitterbox'])} {i}", "csomagolás", f"CSA{i:03d}", "0", "Nagy Eszter")
    for i, (name, cf) in enumerate([("Szállítás (Transport)", "62"), ("Bérmunka", "50"), ("Szerszám (Tool)", "9"), ("Tervezés (Design)", "9"),
                                    ("Előleg", "60"), ("Bérleti díj", "50"), ("Darálás", "50"), ("Vas hulladék", "17")]):
        add("92", cf, "PF01ZZ", "PL99", name, "szolgáltatás", "", "0", "Nagy Eszter")   # services and other items, as 92… in the real export
    for k in r.sample(range(len(rows)), 8):   # blocked and wrong ones, as in the real export
        rows[k][col["name3"]] = "ZÁROLT"
    for k in r.sample(range(len(rows)), 4):
        rows[k][col["old_code"]] = "hibás cikkszám"
    for k in r.sample(range(len(rows)), 30):
        rows[k][col["stats"]] = "Nem vezet"
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_ALL)
        w.writerow(head)
        w.writerows(rows)


def write_all(folder, cfg):
    folder = Path(folder)
    customers = write_customers(folder / "vevok_minta.csv")
    files = [folder / "vevok_minta.csv"]
    items = cfg["columns"].get("nyitott_tetelek", {}).get("oszlopok")
    terms = cfg["columns"].get("fizetesi_hataridok", {}).get("oszlopok")
    docs = []
    if items and terms:
        docs = write_open_items(folder / "nyitott_minta.csv", folder / "fizhat_minta.csv", customers, items, terms)
        files += [folder / "nyitott_minta.csv", folder / "fizhat_minta.csv"]
    inv = cfg["columns"].get("szamlak", {}).get("oszlopok")
    if inv:
        sent = write_invoices(folder / "szamlak_minta.csv", customers, inv, extra=docs)
        files.append(folder / "szamlak_minta.csv")
        oszla = cfg["columns"].get("oszla", {}).get("oszlopok")
        if oszla:
            write_oszla(folder / "oszla_minta.csv", sent, oszla)
            files.append(folder / "oszla_minta.csv")
    art = cfg["columns"].get("cikkek", {}).get("oszlopok")
    if art:
        write_articles(folder / "cikkek_minta.csv", customers, art)
        files.append(folder / "cikkek_minta.csv")
    return files


if __name__ == "__main__":
    import datasets
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    config = Path(__file__).resolve().parent.parent / "config"
    for f in write_all(out, datasets.load_config(config)):
        print(f)
