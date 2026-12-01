"""Open items (Kintlévőségek): the open-items export (FO_OP) and its payment terms
(FO_ZahlZiel), joined by FO_OP_Obj. A snapshot of today: what each customer still
owes, when it was due, and whether it can be dunned.

One output row per payment term that is still open:
    open  = Részösszeg − Fizetett − Fizetett skontó  (in the item's currency)
    open_huf = the same in HUF (SP columns, at the booking rate)
    overdue = the due date (FizHatIdő) has passed; the page counts the days.
Only the accounts that are customers in the customer export are kept: suppliers
(4000…) and other accounts (e.g. a currency clearing account) are left out.
Credit items (negative open amount) stay in, marked, so a customer's balance is right.

An invoice and its credit note can both stay open in proALPHA with the same document
number (e.g. +536 296 and −536 296). Such items are linked (link_credits): every row
stays, the invoice shows what was credited and what is left ("rest"), and only the
rest counts as overdue.
"""

from datetime import date, timedelta
from decimal import Decimal

import datasets
from customers import id_key


def build_receivables(items_path, terms_path, cfg, by_id):
    """-> ({"receivables": [...]}, source meta, warnings)"""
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
            "partly": rest != D(t.get("amount")) or None,      # partly paid (or partly credited)
            "level": t.get("dunning_level") or None, "blocked": t.get("blocked") or None,
            "remark": item.get("remark"),
        })
        if not due:
            mismatched.append({**ref, "note": "no due date"})

    linked, unlinked = link_credits(out)
    # not a warning: the page shows the linked items side by side (count in the source info)
    # credits with their own document number (the usual credit note) can't be tied to an
    # invoice from these exports: they stay credits and reduce the customer's balance
    source_unlinked = len(unlinked)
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
              "linked": len(linked), "credits_unlinked": source_unlinked}
    return {"receivables": out}, source, warnings


def link_credits(rows):
    """Link open invoices and open credits of the same customer, document number and
    currency. The credits are applied to the invoices (oldest due date first); each
    linked row gets:
        pair      the link key (customer:document number), the same on both sides
        credited  invoice: the part credited (positive, item currency); credit: the part used
        rest      what is left: invoice >= 0, credit <= 0 (rest_huf: the same in HUF)
    Rows keep their own open amounts, so the balance and the control totals don't change.
    -> (refs of the linked rows, refs of credits left without an invoice)"""
    from collections import defaultdict
    D = lambda v: Decimal(str(v or 0))
    num = lambda d: int(d) if d == d.to_integral_value() else float(d)
    groups = defaultdict(list)
    for r in rows:
        groups[(r["customer_id"], r["id"], r["currency"])].append(r)
    ref = lambda r: {"t": "inv", "id": r["id"], "c": r["customer_id"], "d": r["date"], "cur": r["currency"],
                     "note": f"open {r['open']} {r['currency'] or ''}".strip()}
    linked, unlinked = [], []
    for (cust, doc, _), g in groups.items():
        pos = sorted((r for r in g if D(r["open"]) > 0), key=lambda r: (r["due"] or "", r["date"] or ""))
        neg = sorted((r for r in g if D(r["open"]) < 0), key=lambda r: (r["due"] or "", r["date"] or ""))
        if not neg:
            continue
        if not pos:
            unlinked += [ref(r) for r in neg]
            continue
        for side, other in ((pos, sum(-D(r["open"]) for r in neg)), (neg, sum(D(r["open"]) for r in pos))):
            left = other   # what the other side can absorb
            for r in side:
                o = D(r["open"])
                used = min(abs(o), left)
                left -= used
                rest = o - used if o > 0 else o + used
                rest_huf = (D(r["open_huf"]) * rest / o).quantize(Decimal("0.01")) if o else Decimal(0)
                r.update({"pair": f"{cust}:{doc}", "credited": num(used), "rest": num(rest), "rest_huf": num(rest_huf)})
                linked.append(ref(r))
    return linked, unlinked


def control_totals(rows):
    """Count and open amount in HUF cents, summed exactly (the page checks it)."""
    return {"receivables": len(rows),
            "receivables_huf_cents": sum(int((Decimal(str(r["open_huf"] or 0)) * 100).to_integral_value()) for r in rows)}
