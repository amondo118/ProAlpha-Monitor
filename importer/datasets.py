"""Export definitions and the generic, config-driven parser.

The hand-edited config (config/oszlopok.toml) says which CSV column feeds each
field. This file says what TYPE each field is, which the user never needs to
change. To support a new export (e.g. invoice lines / articles):
  1. add its fields and types to FIELDS below,
  2. add a section with the same name to config/oszlopok.toml,
  3. use the rows in importer.py (link them, validate them).
"""

import tomllib
import unicodedata
from pathlib import Path

from sap_parse import clean_text, norm_header, parse_date, parse_number, read_table

# Field types:
#   text      trimmed text, empty -> null (IDs stay text: leading zeros survive)
#   date      SAP date in any common layout -> "YYYY-MM-DD"
#   amount    number in SAP format (1.234,50 / 12,5-) -> exact JSON number
#   days      whole number of days (FizE: "1" -> 1)
#   currency  ISO code as is ("HUF"), or a Pn number code -> ISO via [penznemek]
#   code:X    code -> name via code list X in config/kodlistak.toml;
#             the row keeps both: field = name, field_code = code
FIELDS = {
    "vevok": {
        "id": "text", "name": "text", "search_term": "text", "account_manager": "text",
        "created": "date", "country": "text", "region": "code:regiok", "industry": "code:agazatok",
        "currency": "currency", "payment_terms": "days", "payment_method": "code:fizetesi_modok",
        "association": "text", "group": "text", "tax_number": "text", "eu_vat_number": "text",
        "supplier_id": "text", "email": "text", "phone": "text",
        "street": "text", "house_number": "text", "city": "text", "postal_code": "text",
    },
    "szamlak": {
        "doc_id": "text",        # internal document ID: merges duplicate rows of one invoice
        "id": "text",            # invoice number (shown)
        "customer_id": "text", "date": "date", "tax_date": "date", "due": "date",
        "net": "amount", "gross": "amount", "currency": "currency",
        "kind": "text",          # invoice type (SzlT): "Számla", "Jóváírás", …
        "cancelled": "text",     # storno flag (Sto)
        "origin": "text",        # created from: order / delivery note (BF)
        "clerk": "text",         # who issued it (user name)
        "cleared": "date",       # payment date; without it there is no open-invoice view
        "rate": "amount",       # exchange rate: HUF for 1 unit of the invoice currency (1 for HUF)
        "net_check": "amount",  # Nettó telj.összeg: checks Végösszeg, and stands in when it is empty
        "gross_check": "amount",  # Bruttó telj.összeg: the same for Br. végösszeg
        "net_local": "amount",  # optional: net in HUF from the export; else net x rate
        "gross_local": "amount",
        "corrected_by": "text",  # Helyesb. infó: "Helyesbítette: … bizonylatszám: 12000012" (the corrective invoice)
        "open_flag": "text",     # yes/no: the invoice is not finalized yet (values: [szamlak] nyitott_ertekek)
        "creator": "text",       # Adatrögzítő: who entered it (shown with the unfinalized invoices)
    },
    # Open items (proALPHA FO_OP): one row per booked item of a customer or supplier
    "nyitott_tetelek": {
        "op_id": "text",         # FO_OP_Obj: links the payment terms below
        "account": "text",       # FkviSzla: customer (3000…) or supplier (4000…) number
        "id": "text",            # document number (BizSz)
        "date": "date",          # document date
        "amount": "amount",      # item amount in its currency
        "amount_huf": "amount",  # the same in HUF (SP)
        "currency": "currency",
        "settled": "date",       # Kiegyenl.: fully paid on
        "remark": "text",        # Észrevétel1 (e.g. "Stornózva")
        "external": "text",      # Külső bizonylat: e.g. the old system's number of a migrated item (MOD-…, V-DEV-…)
    },
    # Article master (proALPHA Cikkek): one row per article
    "cikkek": {
        "id": "text",            # Cikk: article number
        "name1": "text", "name2": "text", "name3": "text",   # Megnevezés1-3: the name (30 characters a line)
        "old_code": "text",      # Megnevezés4: the old system's code (or "hibás cikkszám")
        "kind": "code:cikkfajtak",          # CF: Végtermék, Vásárolt cikkek, …
        "group": "code:cikkcsoportok",      # CCs: a tree (PB0122 -> PB012 -> PB01 -> PB)
        "branch": "code:uzletagak",         # Üzletág: a tree (PA01 -> PA)
        "unit": "code:mertekegysegek",      # RME: stock unit (kg, db, …)
        "search_term": "text",   # Keresőfogalom (finished goods: the start of the customer's name)
        "selection": "text",     # Kiválasztás: a short key or the customer's part number
        "manager": "text",       # TermékM: product manager (user name; paired like the Ügyintézők)
        "stats": "text",         # Vevőstat.: kept in the customer statistics (Vezet / Nem vezet)
        "batch": "text",         # SarzsF: batch type
        "weight": "amount",      # Tömeg/RME: weight of one stock unit (kg)
        "volume": "amount",      # Térfogat (dm³)
        "material": "text",      # Alapanyag
        "origin_country": "text",   # SzOr: country of origin
        "archived": "text",      # Arch (I/N)
        "created": "date", "creator": "text",   # FelvDátum, Adatrögzítő
        "changed": "date", "changer": "text",   # MódDátum, Módosító
    },
    # Online Számla (OSZLA): one row per invoice sent (or to be sent) to the tax authority (NAV)
    "oszla": {
        "owner": "text",         # Owning_Obj: the invoice's V_BelegKopf_Obj
        "status": "text",        # OSZLA St: 0 not sent yet, 1 sent to NAV, 2 accepted, … (names in kodlistak [oszla_allapotok])
        "transaction": "text",   # Tranzakció-az.: NAV transaction ID
        "comment": "text",       # Kommentár (e.g. "2 - elfogadva")
        "created": "date", "created_time": "text", "creator": "text",   # FelvDátum, FelvIdő, Adatrögzítő
        "changed": "date", "changed_time": "text", "changer": "text",   # MódDátum, MódIdő, Módosító
    },
    # Payment terms of the open items (proALPHA FO_ZahlZiel): one or more per item
    "fizetesi_hataridok": {
        "op_id": "text",         # FO_OP_Obj of the item
        "term_id": "text",       # FO_ZahlZiel_Obj
        "due": "date",           # FizHatIdő
        "dunning_due": "date",   # Felszólítás-esed.: from this day on it can be dunned
        "amount": "amount", "paid": "amount", "discount": "amount",              # in the item's currency
        "amount_huf": "amount", "paid_huf": "amount", "discount_huf": "amount",  # in HUF (SP)
        "settled": "date",       # Kiegyenl.
        "dunning_level": "text", # FsSz
        "blocked": "amount",     # Zárolt összeg (e.g. disputed)
    },
}
# Columns that may legitimately be empty in every row (no "wrong column?" warning)
MAY_BE_EMPTY = {
    "szamlak": {"corrected_by"},
    "nyitott_tetelek": {"settled", "remark", "external"},
    "oszla": {"transaction", "comment", "changed", "changed_time", "changer"},
    "cikkek": {"name2", "name3", "old_code", "selection", "material", "weight", "volume", "batch", "archived", "search_term", "manager", "unit"},
    "fizetesi_hataridok": {"settled", "dunning_level", "dunning_due", "blocked", "discount", "discount_huf", "paid", "paid_huf"},
}
# The data.json key for each export
OUTPUT_KEY = {"vevok": "customers", "szamlak": "invoices", "nyitott_tetelek": "receivables", "cikkek": "articles", "oszla": "nav"}


class ConfigError(Exception):
    pass


class Warn(str):
    """A warning text that also names the records it is about, so the page can link
    to them: refs = [{"t": "cust", "id": customer no.} | {"t": "inv", "id": invoice no.,
    "c": customer no., "d": date, "cur": currency} | {"t": "mgr", "id": name}].
    Behaves like the plain text everywhere else (log, tests)."""
    def __new__(cls, text, refs=()):
        s = super().__new__(cls, text)
        s.refs = list(refs)
        return s


def id_list(ids, limit=20):
    """'a, b, c … (+12)' for a warning text"""
    ids = [str(i) for i in ids]
    return ", ".join(ids[:limit]) + (f" … (+{len(ids) - limit})" if len(ids) > limit else "")


def ref_of(name, rec):
    """The record a parse warning is about: a customer, or an invoice with its customer."""
    if name == "vevok" and rec.get("id"):
        return {"t": "cust", "id": rec["id"]}
    if name == "cikkek" and rec.get("id"):
        return {"t": "art", "id": rec["id"]}
    if name == "szamlak" and rec.get("id"):
        return {"t": "inv", "id": rec["id"], "c": rec.get("customer_id"), "d": rec.get("date"), "cur": rec.get("currency")}
    return None


def load_config(config_dir):
    """Read and check the config files. Raises ConfigError with a readable message."""
    config_dir = Path(config_dir)
    try:
        cols = tomllib.loads((config_dir / "oszlopok.toml").read_text(encoding="utf-8"))
        codes = tomllib.loads((config_dir / "kodlistak.toml").read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise ConfigError(f"config file missing: {e.filename}")
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"config file syntax error: {e}")
    for name, fields in FIELDS.items():
        section = cols.get(name)
        if section is None:
            continue
        for field in section.get("oszlopok", {}):
            if field not in fields:
                raise ConfigError(f"oszlopok.toml [{name}.oszlopok]: unknown field '{field}' "
                                  f"(known: {', '.join(fields)})")
        for field in section.get("felismeres", []):
            if field not in section.get("oszlopok", {}):
                raise ConfigError(f"oszlopok.toml [{name}]: 'felismeres' field '{field}' has no column")
    # Code lists: normalise keys once ("05" -> "5")
    lists = {k: {norm_code(c): str(v) for c, v in table.items()} for k, table in codes.items()}
    markers = [fold(m) for m in cols.get("zarolt", {}).get("jelzok", []) if str(m).strip()]
    periods = load_periods(config_dir / "idoszakok.toml")
    features = load_features(config_dir / "funkciok.toml")
    dunning = load_dunning(config_dir / "felszolitas.toml")
    return {"columns": cols, "codes": lists, "blocked_markers": markers, "periods": periods, "features": features,
            "dunning": dunning}


def load_dunning(path):
    """config/felszolitas.toml (optional): the dunning letter template, passed to the page
    as is (meta.json "dunning"). Missing file: the page uses its built-in text."""
    if not path.is_file():
        return None
    try:
        cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"felszolitas.toml syntax error: {e}")
    settings = cfg.get("beallitasok", {})
    if settings.get("tetelek", "lejart") not in ("lejart", "felszolithato"):
        raise ConfigError('felszolitas.toml [beallitasok] tetelek: "lejart" or "felszolithato"')
    if settings.get("nyelv", "auto") not in ("auto", "hu", "en", "de"):
        raise ConfigError('felszolitas.toml [beallitasok] nyelv: "auto", "hu", "en" or "de"')
    if not all(isinstance(c, str) for c in settings.get("nemet_orszagok", [])):
        raise ConfigError("felszolitas.toml [beallitasok] nemet_orszagok: a list of country codes")
    for lang in ("hu", "en", "de"):
        for key, value in cfg.get(lang, {}).items():
            if not isinstance(value, str):
                raise ConfigError(f"felszolitas.toml [{lang}] {key}: must be text")
    return {"settings": settings, "hu": cfg.get("hu", {}), "en": cfg.get("en", {}), "de": cfg.get("de", {})}


def load_features(path):
    """config/funkciok.toml (optional): parts of the page switched on or off.
    -> {name: bool}; anything not listed is on."""
    if not path.is_file():
        return {}
    try:
        cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"funkciok.toml syntax error: {e}")
    out = {}
    for name, value in cfg.get("funkciok", {}).items():
        if not isinstance(value, bool):
            raise ConfigError(f"funkciok.toml: '{name}' must be true or false, not {value!r}")
        out[name] = value
    return out


def load_periods(path):
    """config/idoszakok.toml (optional): the fiscal year's first month and the
    periods shared by everyone. -> {"fiscal_start": 1..12, "shared": [{id, name, from, to}]}"""
    from datetime import date
    from sap_parse import parse_date
    if not path.is_file():
        return {"fiscal_start": 1, "shared": []}
    try:
        cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"{path.name}: syntax error: {e}")
    start = cfg.get("uzleti_ev_kezdete", 1)
    if not isinstance(start, int) or isinstance(start, bool) or not 1 <= start <= 12:
        raise ConfigError(f"{path.name}: uzleti_ev_kezdete must be a month number 1–12, got {start!r}")

    def as_date(value, what):
        if isinstance(value, date):
            return value.isoformat()
        try:
            d = parse_date(str(value))
        except ValueError:
            d = None
        if not d:
            raise ConfigError(f"{path.name}: '{what}' is not a date: {value!r} (use 2026-03-01)")
        return d

    shared, seen = [], set()
    for n, p in enumerate(cfg.get("idoszak", []), start=1):
        name = str(p.get("nev", "")).strip()
        if not name or "kezdete" not in p or "vege" not in p:
            raise ConfigError(f"{path.name}: period #{n} needs nev, kezdete and vege")
        start_d, end_d = as_date(p["kezdete"], f"{name} kezdete"), as_date(p["vege"], f"{name} vege")
        if start_d > end_d:
            raise ConfigError(f"{path.name}: period '{name}' starts after it ends")
        pid = f"{n}-" + "".join(ch for ch in fold(name).lower() if ch.isalnum())[:24]
        if pid in seen:
            raise ConfigError(f"{path.name}: period '{name}' appears twice")
        seen.add(pid)
        shared.append({"id": pid, "name": name, "from": start_d, "to": end_d})
    return {"fiscal_start": start, "shared": shared}


def norm_code(code):
    """'05' and '5' are the same code; '0' and '00' stay '0'."""
    s = str(code or "").strip()
    return s.lstrip("0") or ("0" if s else "")


def fold(text):
    """Uppercase without accents, for marker matching: 'Zárolt' -> 'ZAROLT'."""
    s = unicodedata.normalize("NFKD", str(text or ""))
    return "".join(c for c in s if not unicodedata.combining(c)).upper()


def split_header(spec):
    """'FelvDátum#2' -> ('FelvDátum', 2); 'Vevő' -> ('Vevő', 1)."""
    if "#" in spec:
        name, _, n = spec.rpartition("#")
        if n.isdigit() and int(n) >= 1:
            return name, int(n)
    return spec, 1


def column_positions(headers):
    """Normalised header -> list of positions (duplicates kept in order)."""
    pos = {}
    for i, h in enumerate(headers):
        pos.setdefault(norm_header(h), []).append(i)
    return pos


def matches(headers, name, cfg):
    """True if a file with these headers is export `name` (all 'felismeres' columns present)."""
    section = cfg["columns"].get(name)
    if not section:
        return False
    pos = column_positions(headers)
    for field in section.get("felismeres", []):
        header, n = split_header(section["oszlopok"][field])
        if len(pos.get(norm_header(header), [])) < n:
            return False
    return True


def parse(path, name, cfg):
    """Parse export `name` from `path`. Returns (rows, warnings)."""
    section = cfg["columns"][name]
    types = FIELDS[name]
    headers, raw_rows = read_table(path)
    pos = column_positions(headers)

    index, warnings = {}, []
    for field, spec in section.get("oszlopok", {}).items():
        header, n = split_header(spec)
        found = pos.get(norm_header(header), [])
        if len(found) >= n:
            index[field] = found[n - 1]
        elif field in section.get("felismeres", []):
            raise ValueError(f"{path.name}: required column missing: {spec}")
        else:
            warnings.append(f"{path.name}: column not found, left empty: {spec} (check the column title in oszlopok.toml)")

    codes = cfg["codes"]
    unknown = {}  # (column, code) -> rows; reported once per code
    unknown_refs = {}  # (column, code) -> the records with that code
    rows = []
    bad = []
    filled = {}      # field -> rows with a value (an always-empty column is probably the wrong one)
    unreadable = {}  # column -> [(line, error, ref)]
    for line_no, raw in enumerate(raw_rows, start=2):
        rec = {}
        for field, kind in types.items():
            if field not in section.get("oszlopok", {}):
                continue
            i = index.get(field)
            value = raw[i] if i is not None and i < len(raw) else ""
            if value.strip():
                filled[field] = filled.get(field, 0) + 1
            try:
                rec.update(convert(field, kind, value, codes, unknown, section["oszlopok"][field]))
            except ValueError as e:
                rec[field] = None
                bad.append((field, e))
                continue
            code = rec.get(f"{field}_code")
            if (kind.startswith("code:") or kind == "currency") and code and rec.get(field) is None:
                unknown_refs.setdefault((section["oszlopok"][field], code), []).append(rec)
        # reported after the row is read, so the warning can name its customer / invoice
        for field, e in bad:
            unreadable.setdefault(section["oszlopok"][field], []).append((line_no, e, ref_of(name, rec)))
        bad.clear()
        rec["_line"] = line_no
        rows.append(rec)
    # unreadable values: each one on its own while few, one summary when a column is full of them
    for column, items in unreadable.items():
        if len(items) <= 5:
            for line_no, e, ref in items:
                who = f" ({'customer' if ref and ref['t'] == 'cust' else 'document'} {ref['id']})" if ref else ""
                warnings.append(Warn(f"{path.name} line {line_no}{who}, {column}: {e}", [ref] if ref else []))
        else:
            refs = [ref for _, _, ref in items if ref]
            warnings.append(Warn(f"{path.name}, {column}: {len(items)} unreadable values (first: line {items[0][0]}, {items[0][1]}); "
                                 f"is it the right column? Rows: {id_list(r['id'] for r in refs)}", refs))
    # a mapped column that has no value in any row: most likely the wrong column title
    if rows:
        for field, spec in section.get("oszlopok", {}).items():
            if field in index and not filled.get(field) and field not in MAY_BE_EMPTY.get(name, ()):
                warnings.append(Warn(f"{path.name}: column {spec} is empty in every row (check the column title in oszlopok.toml)"))
    for (column, code), count in sorted(unknown.items()):
        refs = [r for r in (ref_of(name, x) for x in unknown_refs.get((column, code), [])) if r]
        warnings.append(Warn(f"{column}: code {code} is not in kodlistak.toml ({count} rows), shown as code"
                             + (f": {id_list(r['id'] for r in refs)}" if refs else ""), refs))
    return rows, warnings


def convert(field, kind, value, codes, unknown, column):
    """One cell -> {field: value, ...}."""
    if kind == "text":
        return {field: clean_text(value)}
    if kind == "date":
        return {field: parse_date(value)}
    if kind == "amount":
        d = parse_number(value)
        return {field: None if d is None else (int(d) if d == d.to_integral_value() else float(d))}
    if kind == "days":
        s = (value or "").strip()
        if not s:
            return {field: None}
        if not s.isdigit():
            raise ValueError(f"not a number of days: {value!r}")
        return {field: int(s)}
    if kind == "currency":
        s = (value or "").strip()
        if not s:
            return {field: None, f"{field}_code": None}
        if s.isalpha() and len(s) == 3:
            return {field: s.upper(), f"{field}_code": None}
        return lookup(field, s, codes.get("penznemek", {}), unknown, column)
    if kind.startswith("code:"):
        s = (value or "").strip()
        if not s:
            return {field: None, f"{field}_code": None}
        return lookup(field, s, codes.get(kind[5:], {}), unknown, column)
    raise ValueError(f"unknown field type {kind}")


def lookup(field, raw, table, unknown, column):
    code = norm_code(raw)
    if not table:
        # An empty list means "not filled in yet": show the raw value as the name, no warning
        return {field: raw.strip(), f"{field}_code": code}
    name = table.get(code)
    if name is None:
        unknown[(column, code)] = unknown.get((column, code), 0) + 1
    return {field: name, f"{field}_code": code}
