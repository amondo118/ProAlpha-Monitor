"""Customer export (vevok): blocked customers, duplicates, Ügyintéző spellings."""

import datasets


def id_key(value):
    """Matching key for customer numbers: '0003000048' and '3000048' are the same
    customer (one export may pad numbers with zeros, the other not)."""
    v = (value or "").strip()
    return (v.lstrip("0") or "0") if v.isdigit() else v.casefold()


def name_key(value):
    """Matching key for person names: case and extra spaces don't matter."""
    return " ".join((value or "").split()).casefold()


def build_customers(path, cfg):
    """-> (customers, by_id, blocked ids, source meta, warnings)"""
    found = {"vevok": path}
    warnings = []
    # ---- Customers ----
    rows, w = datasets.parse(found["vevok"], "vevok", cfg)
    warnings += w
    cname = found["vevok"].name
    customers, by_id, blocked = [], {}, set()
    markers = cfg["blocked_markers"]
    for r in rows:
        line = r.pop("_line")
        if not r.get("id"):
            warnings.append(f"{cname} line {line}: no customer number, row skipped")
            continue
        text = datasets.fold(f"{r.get('name') or ''} {r.get('search_term') or ''}")
        if any(m in text for m in markers):
            blocked.add(id_key(r["id"]))
            continue
        if id_key(r["id"]) in by_id:
            warnings.append(datasets.Warn(f"{cname} line {line}: duplicate customer {r['id']}, row skipped", [{"t": "cust", "id": by_id[id_key(r["id"])]["id"]}]))
            continue
        by_id[id_key(r["id"])] = r
        if not r.get("name"):
            warnings.append(datasets.Warn(f"Customer {r['id']}: no name", [{"t": "cust", "id": r["id"]}]))
        customers.append(r)

    # One spelling per Ügyintéző: the most frequent one among the variants
    spellings = {}
    for c in customers:
        if c.get("account_manager"):
            c["account_manager"] = " ".join(c["account_manager"].split())
            variants = spellings.setdefault(name_key(c["account_manager"]), {})
            variants[c["account_manager"]] = variants.get(c["account_manager"], 0) + 1
    merged_names = {}
    for variants in spellings.values():
        best = max(variants.items(), key=lambda kv: (kv[1], kv[0]))[0]
        for v in variants:
            if v != best:
                merged_names[v] = best
    for c in customers:
        if c.get("account_manager") in merged_names:
            c["account_manager"] = merged_names[c["account_manager"]]
    for v, best in sorted(merged_names.items()):
        warnings.append(datasets.Warn(f"Ügyintéző '{v}' treated as '{best}' (same name, different spelling)", [{"t": "mgr", "id": best}]))

    source = {"file": cname, "rows": len(customers), "skipped_blocked": len(blocked), "managers": len(spellings)}
    return customers, by_id, blocked, source, warnings
