"""Open items (Kintlévőségek): the open-items export (FO_OP) and its payment terms
(FO_ZahlZiel), joined by FO_OP_Obj. A snapshot of today: what each customer still
owes, when it was due, and whether it can be dunned.

One output row per payment term that is still open:
    open  = Részösszeg − Fizetett − Fizetett skontó  (in the item's currency)
    open_huf = the same in HUF (SP columns, at the booking rate)
    overdue = the due date (FizHatIdő) has passed; the page counts the days.
Only the accounts that are customers in the customer export are kept: suppliers
(4000…) and other accounts (e.g. a currency clearing account) are left out.

Every open item stays (the total is what proALPHA's books say) and gets its kind
("doc", classify_items), from the invoice export where it can be told:
    invoice           an invoice (positive)
    negative_invoice  an invoice with a negative amount (e.g. after a customer claim)
    corrective        a corrective invoice ("helyesbítő számla", proALPHA type "Jóváírás");
                      "corrects" = the original invoice, named on the original's row of the
                      invoice export ("Helyesb. infó": "Helyesbítette: … bizonylatszám: 12000012")
    migrated          taken over from the old system ("Külső bizonylat" = its old number,
                      e.g. V-DEV-…, MOD-…; document number 20251231 is shared by all of them)
    other             not in the invoice export: payments, transfers, manual postings
    unknown           no invoice export to tell
Two kinds of links ("link" on both rows, "corrected" = the amount applied, "link_kind"):
  corrective  a corrective invoice and its still open original invoice (see above)
  offset      an open item and an open negative item of the same customer, document
              number and currency with exactly the opposite amount (e.g. NORSI 20251231:
              +536 296 and −536 296): they cancel out. Only exact amounts, one to one,
              because a shared number (20251231) alone says nothing.
"""

from datetime import date, timedelta
from decimal import Decimal

import datasets
from customers import id_key


def build_receivables(items_path, terms_path, cfg, by_id, refs=None):
    """refs: from the invoice export (invoices.build_invoices), None without it:
        {"corrections": {(customer, corrective no.): original no.},
         "kinds": {(customer, invoice no.): "invoice" | "fix"}}
    -> ({"receivables": [...]}, source meta, warnings)"""
    warnings = []
    items, w = datasets.parse(items_path, "nyitott_tetelek", cfg)
    warnings += w
    terms, w = datasets.parse(terms_path, "fizetesi_hataridok", cfg)
    warnings += w
    grace = int(cfg["columns"]["fizetesi_hataridok"].get("felszolitas_napok", 10))
    D = lambda v: Decimal(str(v or 0))

    by_op, other_accounts = {}, {}
    for r in items:
        r.pop("_line", None)
        if not r.get("op_id"):
            continue
        by_op[r["op_id"]] = r

    out, orphans, mismatched, closed_with_rest = [], 0, [], []
    for t in terms:
        line = t.pop("_line", None)
        item = by_op.get(t.get("op_id"))
        if item is None:
            orphans += 1
            continue
        customer = by_id.get(id_key(item.get("account")))
        if customer is None:
            acct = item.get("account") or "?"
            other_accounts[acct] = other_accounts.get(acct, 0) + 1
            continue
        rest = D(t.get("amount")) - D(t.get("paid")) - D(t.get("discount"))
        rest_huf = D(t.get("amount_huf")) - D(t.get("paid_huf")) - D(t.get("discount_huf"))
        ref = {"t": "inv", "id": item.get("id"), "c": customer["id"], "d": item.get("date"), "cur": item.get("currency")}
        if t.get("settled"):
            if rest != 0:
                closed_with_rest.append({**ref, "note": f"open {rest}"})
            continue  # fully paid
        if rest == 0:
            continue  # nothing left, only the settlement date is missing
        due = t.get("due")
        dunning = t.get("dunning_due") or (
            (date.fromisoformat(due) + timedelta(days=grace)).isoformat() if due else None)
        num = lambda d: int(d) if d == d.to_integral_value() else float(d)
        out.append({
            "customer_id": customer["id"], "id": item.get("id"), "date": item.get("date"), "due": due,
            "dunning_due": dunning, "currency": item.get("currency") or item.get("currency_code"),
            "amount": item.get("amount"), "amount_huf": item.get("amount_huf"),
            "open": num(rest), "open_huf": num(rest_huf),
            "partly": rest != D(t.get("amount")) or None,      # partly paid (or partly corrected)
            "level": t.get("dunning_level") or None, "blocked": t.get("blocked") or None,
            "remark": item.get("remark"), "external": item.get("external") or None,
        })
        if not due:
            mismatched.append({**ref, "note": "no due date"})

    kinds = classify_items(out, refs)
    if orphans:
        warnings.append(datasets.Warn(f"{terms_path.name}: {orphans} payment terms have no open item in {items_path.name} (FO_OP_Obj), skipped"))
    if closed_with_rest:
        warnings.append(datasets.Warn(f"{len(closed_with_rest)} open items are marked settled but still have an amount left: "
                                      f"{datasets.id_list(x['id'] for x in closed_with_rest)}", closed_with_rest))
    if mismatched:
        warnings.append(datasets.Warn(f"{len(mismatched)} open items have no due date (FizHatIdő): "
                                      f"{datasets.id_list(x['id'] for x in mismatched)}", mismatched))
    source = {"file": f"{items_path.name} + {terms_path.name}", "rows": len(out), "items": len(items), "terms": len(terms),
              "other_accounts": len(other_accounts), "other_account_terms": sum(other_accounts.values()), "grace_days": grace,
              "kinds": kinds}
    return {"receivables": out}, source, warnings


def classify_items(rows, refs):
    """Set each row's "doc" (see the module doc) and link corrective invoices to their
    still open original invoice (same customer and currency; several open terms of the
    invoice: oldest due first):
        both rows      link = "customer:original invoice no."
        corrective     corrects = original invoice no. (also when the original is not open)
        both rows      corrected = the part applied (item currency, positive)
    Nothing is left out and no amount changes, so the totals still match proALPHA.
    -> {doc: {"n": count, "huf": open HUF, "negative": count of negative rows}}"""
    from collections import defaultdict
    D = lambda v: Decimal(str(v or 0))
    num = lambda d: int(d) if d == d.to_integral_value() else float(d)
    corrections = (refs or {}).get("corrections", {})
    doc_kinds = (refs or {}).get("kinds", {})
    for r in rows:
        key = (r["customer_id"], r["id"])
        negative = D(r["open"]) < 0
        if refs is None:
            r["doc"] = "unknown"
        elif doc_kinds.get(key) == "fix" or key in corrections:
            r["doc"] = "corrective"
            if key in corrections:
                r["corrects"] = corrections[key]
        elif doc_kinds.get(key) == "invoice":
            r["doc"] = "negative_invoice" if negative else "invoice"
        elif r.get("external"):
            r["doc"] = "migrated"
        else:
            r["doc"] = "other"
    # link corrective invoices to their open original invoice
    invoices = defaultdict(list)
    for r in rows:
        if r["doc"] == "invoice":
            invoices[(r["customer_id"], r["id"], r["currency"])].append(r)
    groups = defaultdict(list)
    for r in rows:
        if r["doc"] == "corrective" and r.get("corrects") and D(r["open"]) < 0:
            if invoices.get((r["customer_id"], r["corrects"], r["currency"])):
                groups[(r["customer_id"], r["corrects"], r["currency"])].append(r)
    by_due = lambda x: (x["due"] or "", x["date"] or "")
    for key, fixes in groups.items():
        originals = invoices[key]
        link = f"{key[0]}:{key[1]}"
        for side, available in ((originals, sum(-D(f["open"]) for f in fixes)), (fixes, sum(D(o["open"]) for o in originals))):
            for r in sorted(side, key=by_due):
                used = min(abs(D(r["open"])), available)
                available -= used
                r.update({"link": link, "corrected": num(used), "link_kind": "corrective"})
    # offsetting items: same customer, number and currency, exactly opposite amounts
    pos, neg = defaultdict(list), defaultdict(list)
    for r in rows:
        if r.get("link"):
            continue
        key = (r["customer_id"], r["id"], r["currency"], abs(D(r["open"])))
        if D(r["open"]) > 0:
            pos[key].append(r)
        elif D(r["open"]) < 0:
            neg[key].append(r)
    n = 0
    for key, minus in neg.items():
        plus = sorted(pos.get(key, []), key=by_due)
        for a, b in zip(plus, sorted(minus, key=by_due)):
            n += 1
            link = f"{key[0]}:{key[1]}:{n}"
            for r in (a, b):
                r.update({"link": link, "corrected": num(key[3]), "link_kind": "offset"})
            b["offsets"] = key[1]
    summary = {}
    for r in rows:
        x = summary.setdefault(r["doc"], {"n": 0, "huf": Decimal(0), "negative": 0})
        x["n"] += 1
        x["huf"] += D(r["open_huf"])
        x["negative"] += D(r["open"]) < 0
    return {k: {**v, "huf": float(v["huf"])} for k, v in sorted(summary.items())}


def control_totals(rows):
    """Count and open amount in HUF cents, summed exactly (the page checks it)."""
    return {"receivables": len(rows),
            "receivables_huf_cents": sum(int((Decimal(str(r["open_huf"] or 0)) * 100).to_integral_value()) for r in rows)}
