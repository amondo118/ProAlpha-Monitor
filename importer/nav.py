"""Online Számla (OSZLA): whether each invoice was sent to the tax authority (NAV).

One row per invoice, joined to the invoice export by the internal document ID
(Owning_Obj = V_BelegKopf_Obj). Per row:
    status      OSZLA St code: 0 not sent yet, 1 sent to NAV, 2 accepted; others (3, 5, 6, …)
                are kept with their code until their names are added to kodlistak [oszla_allapotok]
    invoice     number, customer and date (the page takes the rest from the invoice export)
    transaction NAV transaction ID; comment; created / changed (date + time) and by whom
An invoice with more than one OSZLA row keeps the latest (by change, then creation time).
Rows of documents the invoice export left out on purpose (another document type, a
blocked customer's invoice) are only counted; rows whose invoice is not in the invoice
export at all (e.g. newer than that export) are kept with the OSZLA data and its creation
date in place of the invoice date.
"""

import datasets


def stamp(d, t):
    """date + "HH:MM:SS" -> "YYYY-MM-DDTHH:MM:SS" (or just the date)"""
    if not d:
        return None
    t = (t or "").strip()
    return f"{d}T{t}" if len(t) >= 5 and t[:2].isdigit() else d


def build_nav(path, cfg, docs, not_shown=frozenset()):
    """-> ({"nav": [...]}, source meta, warnings); docs: V_BelegKopf_Obj -> invoice,
    not_shown: documents the invoice export left out on purpose"""
    rows, warnings = datasets.parse(path, "oszla", cfg)
    best, unlinked, earlier, no_owner = {}, 0, 0, 0
    for r in rows:
        r.pop("_line", None)
        owner = (r.get("owner") or "").strip()
        if not owner:
            no_owner += 1
            continue
        code = datasets.norm_code((r.get("status") or "").strip()) if (r.get("status") or "").strip() else None
        rec = {
            "status": code,
            "transaction": r.get("transaction"), "comment": r.get("comment"),
            "created": stamp(r.get("created"), r.get("created_time")), "creator": r.get("creator"),
            "changed": stamp(r.get("changed"), r.get("changed_time")), "changer": r.get("changer"),
        }
        key = (rec["changed"] or "", rec["created"] or "")
        if owner in best:
            earlier += 1
            if key <= best[owner][0]:
                continue
        best[owner] = (key, rec)
    out, counts = [], {}
    missing = 0
    for owner, (_, rec) in best.items():
        inv = docs.get(owner)
        if not inv and owner in not_shown:   # another document type, or a blocked customer's invoice
            unlinked += 1
            continue
        if inv:
            # the invoice's amounts and currency are on the page already: it looks them up by number + customer
            a = {"id": inv["id"], "customer_id": inv["customer_id"], "date": inv.get("date"), **rec}
        else:
            # not in the invoice export (e.g. an invoice newer than that export): shown with what OSZLA has
            missing += 1
            a = {"obj": owner, "date": (rec.get("created") or "")[:10] or None, **rec}
        counts[rec["status"] or "–"] = counts.get(rec["status"] or "–", 0) + 1
        out.append({k: v for k, v in a.items() if v not in (None, "")})
    # codes not named yet (3, 5, 6, …) are expected for now: the page shows them as "not named", no warning
    out.sort(key=lambda x: (x.get("date") or "", x.get("id") or ""), reverse=True)
    source = {"file": path.name, "rows": len(out), "raw_rows": len(rows), "statuses": dict(sorted(counts.items())),
              "unlinked": unlinked, "missing": missing, "earlier_rows": earlier, "no_owner": no_owner}
    return {"nav": out}, source, warnings
