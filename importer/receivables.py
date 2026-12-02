"""Open items (Kintlévőségek): the open-items export (FO_OP) and its payment terms
(FO_ZahlZiel), joined by FO_OP_Obj. A snapshot of today: what each customer still
owes, when it was due, and whether it can be dunned.

One output row per payment term that is still open:
    open  = Részösszeg − Fizetett − Fizetett skontó  (in the item's currency)
    open_huf = the same in HUF (SP columns, at the booking rate)
    overdue = the due date (FizHatIdő) has passed; the page counts the days.
Only the accounts that are customers in the customer export are kept: suppliers
(4000…) and other accounts (e.g. a currency clearing account) are left out.

Negative open items are left out, with one exception (apply_corrections):
  - a corrective invoice ("helyesbítő számla", e.g. 12000012) whose original invoice is
    named in the invoice export ("Helyesb. infó" on the original's row: "Helyesbítette:
    … bizonylatszám: 12000012") and is still open: it stays, linked to that invoice,
    and reduces it; only what is left ("rest") counts as overdue.
  - everything else negative is left out (counted in the source info): negative
    invoices (e.g. a claim), corrective invoices whose original is already settled,
    payments on account, migrated items, manual postings. They can't be tied to what
    a customer owes from these exports, and the same document number is no link
    (20251231 is shared by hundreds of migrated items).
"""

from datetime import date, timedelta
from decimal import Decimal

import datasets
from customers import id_key


def build_receivables(items_path, terms_path, cfg, by_id, corrections=None):
    """corrections: {(customer no., corrective invoice no.): original invoice no.} from the
    invoice export, None without it.  -> ({"receivables": [...]}, source meta, warnings)"""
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
            "remark": item.get("remark"),
        })
        if not due:
            mismatched.append({**ref, "note": "no due date"})

    out, skipped = apply_corrections(out, corrections)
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
              **skipped}
    return {"receivables": out}, source, warnings


def apply_corrections(rows, corrections):
    """Keep a negative item only if it is a corrective invoice of an open invoice of the
    same customer and currency (see the module doc). The correction is applied to the
    invoice (several invoice terms: oldest due first). Linked rows get:
        link       "customer:original invoice no.", the same on both
        invoice:   corrected = the part corrected (item currency), rest = what is left
        corrective: corrects = the original invoice no., corrected = the part used, rest
    Rows keep their own open amounts, so the control totals still add up.
    -> (rows, source info on what was left out)"""
    from collections import defaultdict
    D = lambda v: Decimal(str(v or 0))
    num = lambda d: int(d) if d == d.to_integral_value() else float(d)
    positive = defaultdict(list)
    for r in rows:
        if D(r["open"]) > 0:
            positive[(r["customer_id"], r["id"])].append(r)
    keep, groups = [], defaultdict(list)   # groups: (customer, original no., currency) -> corrective rows
    why = {"not_corrective": 0, "original_not_open": 0, "no_invoice_export": 0}
    left_out_huf = Decimal(0)
    for r in rows:
        if D(r["open"]) >= 0:
            keep.append(r)
            continue
        original = corrections.get((r["customer_id"], r["id"])) if corrections is not None else None
        targets = [t for t in positive.get((r["customer_id"], original), []) if t["currency"] == r["currency"]] if original else []
        if targets:
            groups[(r["customer_id"], original, r["currency"])].append(r)
            continue
        why["no_invoice_export" if corrections is None else "not_corrective" if not original else "original_not_open"] += 1
        left_out_huf += D(r["open_huf"])
    for (cust, original, cur), fixes in groups.items():
        targets = sorted((t for t in positive[(cust, original)] if t["currency"] == cur), key=lambda t: (t["due"] or "", t["date"] or ""))
        link = f"{cust}:{original}"
        for side, available in ((targets, sum(-D(r["open"]) for r in fixes)), (fixes, sum(D(t["open"]) for t in targets))):
            for r in sorted(side, key=lambda x: (x["due"] or "", x["date"] or "")):
                o = D(r["open"])
                used = min(abs(o), available)
                available -= used
                rest = o - used if o > 0 else o + used
                rest_huf = (D(r["open_huf"]) * rest / o).quantize(Decimal("0.01"))
                r.update({"link": link, "corrected": num(used), "rest": num(rest), "rest_huf": num(rest_huf)})
                if o < 0:
                    r["corrects"] = original
        keep += fixes
    info = {"negative_left_out": sum(why.values()), "negative_left_out_huf": float(left_out_huf),
            "negative_why": why, "corrective_linked": sum(len(f) for f in groups.values())}
    return keep, info


def control_totals(rows):
    """Count and open amount in HUF cents, summed exactly (the page checks it)."""
    return {"receivables": len(rows),
            "receivables_huf_cents": sum(int((Decimal(str(r["open_huf"] or 0)) * 100).to_integral_value()) for r in rows)}
