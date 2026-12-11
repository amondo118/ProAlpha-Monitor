"""Document export (szamlak): invoices and offers, told apart by BF; linked to
customers by number; foreign amounts converted to HUF at the invoice's rate."""

import re
import datasets
from customers import id_key


# "Helyesbítette: szamlazas (2026.09.24, 12:23), bizonylatszám: 12000012" -> 12000012
CORRECTED_BY = re.compile(r"bizonylatsz[áa]m:\s*([^\s,;]+)", re.IGNORECASE)


def to_huf(r, no_rate):
    """Forint value of an invoice: from the export's own HUF column if mapped,
    else amount x the invoice's exchange rate, exact to the fillér. HUF invoices
    need nothing (their amount is the forint value).

    The rate is Valutaárf. only. Returns None when converted (or nothing to
    convert), else the reason: "no_rate" (empty), "rate_1" (1, which can't be right
    for a foreign currency), "bad_rate" (0 or negative)."""
    from decimal import Decimal, ROUND_HALF_UP
    cur = (r.get("currency") or r.get("currency_code") or "").upper()
    if cur == "HUF":
        r["net_local"] = r["gross_local"] = None
        return None
    if r.get("net_local") is not None or (r.get("net") is None and r.get("gross") is None):
        return None  # the export's own HUF value, or no amount at all: nothing to convert
    rate = r.get("rate")
    if rate is None or rate <= 0 or rate == 1:
        no_rate[cur or "?"] = no_rate.get(cur or "?", 0) + 1
        return "no_rate" if rate is None else "rate_1" if rate == 1 else "bad_rate"
    for src, dst in (("net", "net_local"), ("gross", "gross_local")):
        if r.get(dst) is None and r.get(src) is not None:
            v = (Decimal(str(r[src])) * Decimal(str(rate))).quantize(Decimal("0.01"), ROUND_HALF_UP)
            r[dst] = int(v) if v == v.to_integral_value() else float(v)
    return None


# Per-invoice checks of the columns that feed the figures (one warning per kind, naming the invoices)
# Per-invoice checks of the columns that feed the figures (one warning per kind, naming
# the invoices). {net} etc. are the column titles from oszlopok.toml.
PROBLEMS = {
    "net_missing": "{net} is empty, {net_check} used instead",
    "net_none": "no amount ({net} and {net_check} empty): counted as 0",
    "net_differs": "{net} differs from {net_check} ({net} used)",
    "gross_missing": "{gross} is empty, {gross_check} used instead",
    "gross_differs": "{gross} differs from {gross_check} ({gross} used)",
    "no_date": "no document date: left out of every period",
    "no_currency": "no currency: the customer's currency is assumed",
}


def check_invoice(r, problems, titles):
    """Missing or doubtful values in one invoice (before credit notes are made negative).
    The amount columns (net, gross) are the primary ones; net_check / gross_check, when
    configured, are compared with them and stand in when they are empty."""
    from decimal import Decimal
    def note(kind, text=""):
        problems.setdefault(kind, []).append({"t": "inv", "id": r["id"], "c": r.get("customer_id"), "d": r.get("date"),
                                              "cur": r.get("currency"), **({"note": text} if text else {})})
    same = lambda a, b: Decimal(str(a)) == Decimal(str(b))
    for main, check in (("net", "net_check"), ("gross", "gross_check")):
        if r.get(main) is None:
            if r.get(check) is not None:
                r[main] = r[check]
                note(f"{main}_missing", f"{titles[check]}: {r[check]}")
            elif main == "net":
                note("net_none")
        elif r.get(check) is not None and not same(r[main], r[check]):
            note(f"{main}_differs", f"{titles[main]}: {r[main]} · {titles[check]}: {r[check]}")
    if not r.get("date"):
        note("no_date")
    if not r.get("currency") and not r.get("currency_code"):
        note("no_currency")


def build_invoices(path, cfg, by_id, blocked):
    """-> ({"invoices": [...], "offers": [...]}, source meta, warnings)"""
    found = {"szamlak": path}
    data, sources, warnings = {}, {}, []
    rows, w = datasets.parse(found["szamlak"], "szamlak", cfg)
    warnings += w
    name = found["szamlak"].name
    section = cfg["columns"]["szamlak"]
    # Document types (BF): which count as sales, which are offers; the rest is skipped.
    # Without a BF column every row is an invoice (older exports).
    has_type = "origin" in section.get("oszlopok", {})
    invoice_types = {t.strip().upper() for t in section.get("szamla_bf", ["R"])}
    offer_types = {t.strip().upper() for t in section.get("ajanlat_bf", ["A"])}
    # Invoice types counted as negative (credit notes), compared without case/accents
    negative = {datasets.fold(k) for k in section.get("negativ_tipusok", ["Jóváírás"])}
    clerks = {k.casefold(): v for k, v in cfg["codes"].get("ugyintezok", {}).items()}
    invoices, offers, by_key, of_blocked, orphans, merged = [], [], {}, 0, {}, 0
    kinds, types, cancelled, raw_rows, skipped = {}, {}, 0, len(rows), 0
    skipped_types, no_rate, no_rate_refs = 0, {}, []
    problems = {}  # kind -> [refs]: invoices with a missing or doubtful value
    columns = section.get("oszlopok", {})
    titles = {f: datasets.split_header(columns[f])[0] if f in columns else f
              for f in ("net", "gross", "net_check", "gross_check")}
    # Unfinalized invoices: a yes/no column; which values mean "open" is configurable
    has_flag = "open_flag" in columns
    open_values = {datasets.fold(str(v)) for v in section.get("nyitott_ertekek", ["Igen", "I", "Nyitott", "Yes", "Y", "X", "1"])}
    flag_values = {}   # value as in the export -> rows (shown on the ⚠ page)
    drafts = []
    corrections = {}   # (customer, corrective invoice no.) -> original invoice no. (from "Helyesb. infó")
    doc_kinds = {}     # (customer, invoice no.) -> "fix" (corrective invoice) or "invoice"
    docs = {}          # internal document ID -> invoice (not written to the page)
    not_shown = set()  # document IDs left out on purpose (other document types, blocked customers)
    for r in rows:
        line = r.pop("_line")
        if not r.get("id") or not r.get("customer_id"):
            warnings.append(f"{name} line {line}: no document or customer number, row skipped")
            skipped += 1
            continue
        # One document can appear on several identical rows (a side effect of the
        # export). The internal document ID identifies it; without it, type + number.
        key = r.get("doc_id") or f"{r.get('origin')}:{r['id']}"
        if key in by_key:
            if by_key[key] == r:
                merged += 1
            else:
                warnings.append(datasets.Warn(f"{name} line {line}: document {r['id']} appears again with different values, row skipped",
                                              [{"t": "inv", "id": r["id"], "c": r.get("customer_id"), "d": r.get("date"), "cur": r.get("currency")}]))
                skipped += 1
            continue
        by_key[key] = dict(r)
        bf = (r.get("origin") or "").strip().upper()
        types[bf or "–"] = types.get(bf or "–", 0) + 1
        if has_type and bf not in invoice_types and bf not in offer_types:
            skipped_types += 1  # e.g. delivery notes: their invoice is already counted
            not_shown.add(r.get("doc_id"))
            continue
        if id_key(r["customer_id"]) in blocked:
            of_blocked += 1
            not_shown.add(r.get("doc_id"))
            continue
        customer = by_id.get(id_key(r["customer_id"]))
        if customer:
            r["customer_id"] = customer["id"]  # the customer export's spelling of the number
        else:
            orphans[r["customer_id"]] = orphans.get(r["customer_id"], 0) + 1
        if r.get("clerk"):  # user name on the document -> Ügyintéző name, if paired
            r["clerk"] = clerks.get(r["clerk"].strip().casefold(), r["clerk"].strip())
        flag = (r.pop("open_flag", None) or "").strip()
        creator = r.pop("creator", None)
        if has_type and bf in offer_types:
            to_huf(r, {})  # an offer without a rate is not worth a warning
            offers.append({f: r.get(f) for f in ("id", "customer_id", "date", "net", "gross", "currency", "currency_code", "clerk",
                                                 "net_local", "gross_local")})
            continue
        for no in CORRECTED_BY.findall(r.pop("corrected_by", None) or ""):
            corrections[(r["customer_id"], no)] = r["id"]
        check_invoice(r, problems, titles)
        reason = to_huf(r, no_rate)
        if reason:
            no_rate_refs.append({"t": "inv", "id": r["id"], "c": r["customer_id"], "d": r.get("date"),
                                 "cur": (r.get("currency") or r.get("currency_code") or "?").upper(), "why": reason,
                                 "rate": r.get("rate")})
        kind = r.get("kind") or ""
        kinds[kind] = kinds.get(kind, 0) + 1
        doc_kinds[(r["customer_id"], r["id"])] = "fix" if datasets.fold(kind) in negative else "invoice"
        if datasets.fold(kind) in negative:
            for f in ("net", "gross", "net_local", "gross_local"):
                if r.get(f) is not None:
                    r[f] = -abs(r[f])
            r["credit"] = True
        is_cancelled = (r.get("cancelled") or "").strip().lower() in ("igen", "i", "yes", "x")
        if is_cancelled:
            cancelled += 1
        if has_flag:
            flag_values[flag or "–"] = flag_values.get(flag or "–", 0) + 1
            if flag and datasets.fold(flag) in open_values and not is_cancelled:
                drafts.append({"id": r["id"], "customer_id": r["customer_id"], "date": r.get("date"), "perf": r.get("tax_date"),
                               "creator": creator, "clerk": r.get("clerk"), "credit": r.get("credit")})
        if r.get("doc_id"):
            docs[r["doc_id"]] = r   # for linking other exports (OSZLA) by the internal document ID
        # Keep the page's data small: drop what was only needed here
        for f in ("doc_id", "kind", "cancelled", "rate", "net_check", "gross_check"):
            r.pop(f, None)
        if r.get("currency"):
            r.pop("currency_code", None)
        if r.get("tax_date") == r.get("date"):
            r["tax_date"] = None
        invoices.append(r)
    for o in offers:
        if o.get("currency"):
            o.pop("currency_code", None)
    # one warning per currency and reason, saying exactly what the export had
    why_text = {"no_rate": "no exchange rate (Valutaárf. empty)",
                "rate_1": "exchange rate 1 (Valutaárf. = 1 for a foreign currency)",
                "bad_rate": "an unusable exchange rate (Valutaárf. 0 or negative)"}
    for (cur, why) in sorted({(x["cur"], x["why"]) for x in no_rate_refs}):
        refs = [x for x in no_rate_refs if x["cur"] == cur and x["why"] == why]
        warnings.append(datasets.Warn(f"{len(refs)} {cur} invoices have {why_text[why]}: left out of the HUF totals: "
                                      f"{datasets.id_list(x['id'] for x in refs)}", refs))
    for kind, text in PROBLEMS.items():
        refs = problems.get(kind, [])
        if refs:
            warnings.append(datasets.Warn(f"{len(refs)} invoices: {text.format(**titles)}: {datasets.id_list(x['id'] for x in refs)}", refs))
    for cid, n in sorted(orphans.items()):
        warnings.append(datasets.Warn(f"Documents for unknown customer {cid}: {n} (not in the customer export)", [{"t": "cust", "id": cid}]))
    # the unfinalized invoices carry their amounts (a role may see this list without the invoices)
    amounts = ("net", "gross", "currency", "currency_code", "net_local", "gross_local")
    by_no = {(i["customer_id"], i["id"]): i for i in invoices}
    for d in drafts:
        inv = by_no.get((d["customer_id"], d["id"]), {})
        d.update({f: inv.get(f) for f in amounts})
        if d.get("currency"):
            d.pop("currency_code", None)
        if not d["credit"]:
            d.pop("credit")
    no_perf = [d for d in drafts if not d["perf"]]
    if no_perf and "tax_date" in columns:
        warnings.append(datasets.Warn(f"{len(no_perf)} unfinalized invoices have no performance date ({columns['tax_date']} empty): "
                                      f"their age counts from the document date: {datasets.id_list(d['id'] for d in no_perf)}",
                                      [{"t": "inv", "id": d["id"], "c": d["customer_id"], "d": d["date"]} for d in no_perf]))
    data["invoices"] = invoices
    data["offers"] = offers
    has_drafts = has_flag and any(v != "–" for v in flag_values)
    if has_drafts:
        data["drafts"] = drafts
    # for the open items (what a negative item is); not written to data.json
    data["refs"] = {"corrections": corrections, "kinds": doc_kinds, "docs": docs, "not_shown": not_shown}
    sources["invoices"] = {"file": name, "rows": len(invoices),
                           "offers": len(offers), "raw_rows": raw_rows, "skipped_rows": skipped,
                           "skipped_types": skipped_types, "skipped_blocked": of_blocked, "duplicates_merged": merged,
                           "unmatched": sum(orphans.values()), "types": types, "invoice_types": sorted(invoice_types),
                           "offer_types": sorted(offer_types), "kinds": kinds, "cancelled_flagged": cancelled,
                           "has_payments": "cleared" in section.get("oszlopok", {}),
                           "has_drafts": has_drafts, "drafts": len(drafts), "open_values": flag_values,
                           "no_rate": no_rate}
    return data, sources["invoices"], warnings
