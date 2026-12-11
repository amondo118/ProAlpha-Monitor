"""Importer: turns the daily SAP CSV exports into the dashboard's clean data format.

Reads   /exports/*            SAP exports (read-only)
        /app/config/*.toml    column names and code lists (hand-edited)
Writes  /data/data.json and /data/meta.json   (served by nginx at /data/)

Every IMPORT_INTERVAL seconds it checks the exports AND the config files for
changes, and re-imports when anything changed. Each export is a full snapshot,
so the newest file of each kind replaces the previous data. Each file is
recognised by its column headers (see "felismeres" in oszlopok.toml).

If /exports is empty and FAKE_DATA=1, fake exports in the real format are
generated and imported with the same code (development).
"""

import json
import os
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import customers
import datasets
import fake_data
import invoices
import receivables
import articles
import nav
from customers import id_key, name_key  # noqa: F401  (used by tests)
from invoices import to_huf  # noqa: F401  (used by tests)
from sap_parse import read_table

EXPORTS = Path(os.environ.get("EXPORTS_DIR", "/exports"))
OUT = Path(os.environ.get("DATA_DIR", "/data"))
CONFIG = Path(os.environ.get("CONFIG_DIR", Path(__file__).resolve().parent.parent / "config"))
INTERVAL = int(os.environ.get("IMPORT_INTERVAL", "60"))
# Only import files that have not changed for this long, so a file SAP is
# still writing is never read half-finished.
STABLE_SECONDS = int(os.environ.get("STABLE_SECONDS", "60"))
FAKE = os.environ.get("FAKE_DATA", "0") == "1"
SCHEMA_VERSION = 5
VERSION = "4.16.0"  # keep equal to the VERSION file


def log(msg):
    print(f"{datetime.now().isoformat(timespec='seconds')} {msg}", flush=True)


def export_files():
    if not EXPORTS.is_dir():
        return []
    return sorted(p for p in EXPORTS.iterdir()
                  if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in (".csv", ".txt", ".tsv"))


def fingerprint(paths):
    """Changes whenever a file is added, removed or modified."""
    return tuple((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in paths if p.exists())


def stamp(p):
    return datetime.fromtimestamp(p.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")


def find_exports(files, cfg):
    """{export name: newest matching file}, plus warnings for unrecognised files."""
    found, warnings = {}, []
    for p in files:
        try:
            headers, _ = read_table(p)
        except Exception as e:
            warnings.append(f"{p.name}: cannot read ({e})")
            continue
        kinds = [n for n in datasets.FIELDS if datasets.matches(headers, n, cfg)]
        if not kinds:
            warnings.append(f"{p.name}: not recognised as any export (check 'felismeres' in oszlopok.toml), ignored")
        for n in kinds:
            if n not in found or p.stat().st_mtime > found[n].stat().st_mtime:
                found[n] = p
    return found, warnings


def build(files, cfg):
    """Parse, filter, link and validate. Returns (data, meta_sources, warnings).

    Each export is handled by its own module (customers.py, invoices.py). The
    customer export is required; a failure in any other export only skips that
    export (listed in sources["failed"]), so the rest still updates.

    Matching rules (each one also counted in meta, so nothing disappears silently):
    - blocked customers ("zárolt" marker) are dropped, with all their invoices
    - customer numbers match regardless of leading zeros
    - Ügyintéző names that differ only in case/spacing are one person
      (shown with the most frequent spelling)
    - an invoice repeated on identical rows is counted once
    - corrective invoices (configured invoice types, "Jóváírás" in proALPHA) count negative
    """
    found, warnings = find_exports(files, cfg)
    if "vevok" not in found:
        raise ValueError("no customer export found (needs the 'felismeres' columns of [vevok])")
    customers_, by_id, blocked, source, w = customers.build_customers(found["vevok"], cfg)
    warnings += w
    data = {"customers": customers_}
    sources = {"customers": {**source, "exported_at": stamp(found["vevok"])}}
    failed, refs = [], None
    if "szamlak" in found:
        try:
            part, source, w = invoices.build_invoices(found["szamlak"], cfg, by_id, blocked)
            refs = part.pop("refs", None)
            warnings += w
            data.update(part)
            sources["invoices"] = {**source, "exported_at": stamp(found["szamlak"])}
        except Exception as e:  # the customer data still updates
            warnings.insert(0, f"{found['szamlak'].name}: INVOICE EXPORT FAILED, previous invoice data kept: {e}")
            failed.append("invoices")
    # open items: two exports that only make sense together
    pair = [k for k in ("nyitott_tetelek", "fizetesi_hataridok") if k in found]
    if len(pair) == 1:
        missing = "fizetesi_hataridok" if pair[0] == "nyitott_tetelek" else "nyitott_tetelek"
        warnings.append(f"{found[pair[0]].name}: the open items need both exports; {missing} was not found, so open items are not shown")
    elif pair:
        try:
            part, source, w = receivables.build_receivables(found["nyitott_tetelek"], found["fizetesi_hataridok"], cfg, by_id, refs)
            warnings += w
            data.update(part)
            sources["receivables"] = {**source, "exported_at": stamp(found["nyitott_tetelek"]),
                                      "items_file": found["nyitott_tetelek"].name, "terms_file": found["fizetesi_hataridok"].name,
                                      "terms_exported_at": stamp(found["fizetesi_hataridok"])}
        except Exception as e:  # everything else still updates
            warnings.insert(0, f"OPEN ITEMS EXPORT FAILED, previous open items kept: {e}")
            failed.append("receivables")
    if "cikkek" in found:   # the article master: on its own, it fails alone
        try:
            part, source, w = articles.build_articles(found["cikkek"], cfg)
            warnings += w
            data.update(part)
            sources["articles"] = {**source, "exported_at": stamp(found["cikkek"])}
        except Exception as e:
            warnings.insert(0, f"{found['cikkek'].name}: ARTICLE EXPORT FAILED, previous articles kept: {e}")
            failed.append("articles")
    if "oszla" in found:   # NAV (Online Számla) status of the invoices: needs the invoice export to link
        try:
            if refs is None:
                raise ValueError("the invoice export is needed to link the OSZLA rows (Owning_Obj = V_BelegKopf_Obj)")
            part, source, w = nav.build_nav(found["oszla"], cfg, refs.get("docs", {}), refs.get("not_shown", set()))
            warnings += w
            data.update(part)
            sources["nav"] = {**source, "exported_at": stamp(found["oszla"])}
        except Exception as e:
            warnings.insert(0, f"{found['oszla'].name}: OSZLA EXPORT FAILED, previous NAV status kept: {e}")
            failed.append("nav")
    if failed:
        sources["failed"] = failed
    return data, sources, warnings


def control_totals(data):
    """Figures the page recomputes on its own and compares (⚠ status tab).
    Only invoices linked to a known customer and with a date count, as on the
    page. Amounts in integer cents, summed exactly with Decimal."""
    from decimal import Decimal
    ids = {c["id"] for c in data["customers"]}
    out = {"customers": len(data["customers"])}
    if "invoices" in data:
        net, count, huf = {}, {}, 0
        cents = lambda v: int((Decimal(str(v or 0)) * 100).to_integral_value())
        for i in data["invoices"]:
            if i["customer_id"] not in ids or not i.get("date"):
                continue
            cur = i.get("currency") or i.get("currency_code") or ""
            net[cur] = net.get(cur, 0) + cents(i["net"])
            count[cur] = count.get(cur, 0) + 1
            huf += cents(i["net"] if cur == "HUF" else i.get("net_local"))
        out["invoices_by_currency"] = count
        out["net_cents_by_currency"] = net
        out["net_huf_cents"] = huf
    if "offers" in data:
        out["offers"] = sum(1 for o in data["offers"] if o["customer_id"] in ids and o.get("date"))
    if "receivables" in data:
        out.update(receivables.control_totals([r for r in data["receivables"] if r["customer_id"] in ids]))
    return out


def compact(data):
    """Large lists are written as {"fields": [...], "rows": [[...], ...]}: the field
    names appear once instead of on every row (a fraction of the size). Fields
    that are empty in every row are left out. The page expands them on load."""
    out = {}
    for key, rows in data.items():
        if key == "customers" or not rows:
            out[key] = rows
            continue
        # every field that appears in any row (not just the first), unless always empty
        fields = list(dict.fromkeys(f for r in rows for f in r))
        fields = [f for f in fields if any(r.get(f) is not None for r in rows)]
        out[key] = {"fields": fields, "rows": [[r.get(f) for f in fields] for r in rows]}
    return out


def write_atomic(path, obj):
    """Write to a temp file, then rename, so nginx never serves half a file."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def run_import(files):
    cfg = datasets.load_config(CONFIG)
    if files:
        data, sources, warnings = build(files, cfg)
        fake = False
        keep_previous(data, sources)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            fake_files = fake_data.write_all(Path(tmp), cfg)
            data, sources, warnings = build(fake_files, cfg)
        for s in sources.values():
            s["file"] = "FAKE: " + s["file"]
        fake = True
    meta = {
        "schema_version": SCHEMA_VERSION,
        "version": VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "exported_at": sources["customers"]["exported_at"],
        "fake": fake,
        "sources": sources,
        "checks": control_totals(data),
        "periods": cfg["periods"],   # fiscal year start + shared periods (config/idoszakok.toml)
        "features": cfg["features"],  # parts of the page switched on/off (config/funkciok.toml)
        "dunning": cfg.get("dunning"),  # dunning letter template (config/felszolitas.toml)
        # names of the article codes (trees: the page finds each code's parent by prefix)
        "article_codes": {k: cfg["codes"].get(k, {}) for k in ("cikkcsoportok", "uzletagak", "cikkfajtak", "cikkfajta_tar", "cikkszam_fajtak")},
        "nav_codes": cfg["codes"].get("oszla_allapotok", {}),
        # a warning about specific records carries them, so the page can link to them
        "warnings": [{"text": str(w), "refs": w.refs[:200]} if getattr(w, "refs", None) else str(w) for w in warnings[:500]],
        "warning_count": len(warnings),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    write_atomic(OUT / "data.json", compact(data))
    write_atomic(OUT / "meta.json", meta)  # written last: its timestamp signals "new data ready"
    def describe(kind, v):
        offers = f" + {v['offers']} offers" if "offers" in v else ""
        blocked = f" ({v['skipped_blocked']} blocked skipped)" if "skipped_blocked" in v else ""
        return f"{kind}: {v.get('rows', '?')}{offers}{blocked} from {v.get('file', '?')}"
    # "failed" is a list of export names, not an export
    summary = ", ".join(describe(k, v) for k, v in sources.items() if isinstance(v, dict))
    if sources.get("failed"):
        summary += f"; FAILED: {', '.join(sources['failed'])}"
    log(f"Imported {summary}; {len(warnings)} warnings")
    for w in warnings[:10]:
        log(f"  warning: {w}")


def keep_previous(data, sources):
    """An export that failed this time keeps its last good data (from the previous
    data.json), marked as such in meta, instead of disappearing from the page."""
    parts = {"invoices": ("invoices", "offers", "drafts"), "receivables": ("receivables",), "articles": ("articles",), "nav": ("nav",)}
    failed = [f for f in sources.get("failed", []) if f in parts]
    if not failed:
        return
    try:
        old = json.loads((OUT / "data.json").read_text(encoding="utf-8"))
        old_meta = json.loads((OUT / "meta.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return
    if old_meta.get("fake"):
        return
    expand = lambda t: t if isinstance(t, list) else [dict(zip(t["fields"], r)) for r in t["rows"]]
    for f in failed:
        if f not in old_meta.get("sources", {}):
            continue
        for key in parts[f]:
            if key in old:
                data[key] = expand(old[key])
        sources[f] = {**old_meta["sources"][f], "kept_from_previous": True}
        log(f"{f}: export failed, kept the previous data ({sources[f].get('file')})")


def drop_fake_data():
    """Production without exports yet: remove sample data a development run may have
    left in the data volume, so fake numbers never show up as real ones."""
    try:
        if json.loads((OUT / "meta.json").read_text(encoding="utf-8")).get("fake"):
            for name in ("meta.json", "data.json"):
                (OUT / name).unlink(missing_ok=True)
            log("Removed sample data left from a development run")
    except (FileNotFoundError, ValueError):
        pass


def still_writing(cur, prev, now):
    """A file is still being written if it changed in the last STABLE_SECONDS. A modification
    time in the future (the copying machine's clock is ahead, or another time zone) can't be
    trusted: such a file counts as finished once it is unchanged since the previous check."""
    size, mtime = cur
    if mtime > now + 5:
        return prev != cur
    return now - mtime < STABLE_SECONDS


def main():
    log(f"ProAlpha Monitor importer v{VERSION} started: exports={EXPORTS} config={CONFIG} out={OUT} interval={INTERVAL}s fake={FAKE}")
    last = None
    seen = {}   # file -> (size, mtime) at the previous check
    while True:
        try:
            files = export_files()
            fp = fingerprint(files + sorted(CONFIG.glob("*.toml")))
            now_seen = {p: (p.stat().st_size, p.stat().st_mtime) for p in files}
            settling = [p.name for p in files if still_writing(now_seen[p], seen.get(p), time.time())]
            seen = now_seen
            if fp != last and settling:
                log(f"Waiting for files to finish writing: {', '.join(settling)}")
            elif fp != last:
                if files or FAKE:
                    run_import(files)
                else:
                    drop_fake_data()
                    log(f"Waiting: no export files in {EXPORTS}")
                last = fp
        except Exception as e:  # keep running; the last good data stays online
            log(f"IMPORT FAILED, keeping previous data: {e}")
            last = fp
        time.sleep(INTERVAL)


if __name__ == "__main__":
    main()
