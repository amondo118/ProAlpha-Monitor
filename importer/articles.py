"""Article master (Cikkek): the proALPHA article export, one row per article.

The page shows the fields that carry real values; the rest of the export (mostly empty
or the same everywhere) is not read. Per article:
    name        Megnevezés1 + 2 + 3 joined: proALPHA breaks the name after 30 characters,
                often inside a word ("…Szilikono" + "s"), so a line that continues a word is
                glued on, anything else is added after a space
    old_code    Megnevezés4: the old system's code (KTTOMS144, AFPET1199, …)
    type        the article type by the start of the article number (kodlistak [cikkszam_fajtak],
                longest prefix wins): 91… Késztermék, 31… Fólia, … – shown as "Cikkfajta"
    made        Term = made here, Besz = bought: by the number's start ([cikkszam_tar]), else by
                the CF's group ([cikkfajta_tar])
    kind        the proALPHA Cikkfajta (CF), shown as its own column
    group       Cikkcsoport (CCs), branch: Üzletág (both trees; the page builds the tree)
    manager     the product manager's user name, paired with a name like the Ügyintézők
    skipped     blocked (ZÁROLT / ZÁROLVA in Megnevezés3, Kiválasztás or Keresőfogalom, or
                archived) and bad articles (Megnevezés4 = "hibás cikkszám"): left out, only counted
    nostats     Vevőstat. = Nem vezet (kept, flagged)
"""

import datasets
from decimal import Decimal


def join_name(parts):
    """Megnevezés1-3 -> one name. A line that starts with a lower-case letter right after
    a full 30-character line continues the word before it."""
    out = ""
    prev = ""
    for part in parts:
        p = (part or "").strip()
        if not p:
            continue
        if out and len(prev) >= 30 and prev[-1:].isalpha() and p[:1].islower():
            out += p
        else:
            out = f"{out} {p}" if out else p
        prev = part or ""
    return out


def grams(kg):
    """Weight of one stock unit in grams, exactly (kg × 1000 on the decimal digits, no float noise); 0 or none: None."""
    if not kg:
        return None
    g = (Decimal(repr(kg)) * 1000).normalize()
    return int(g) if g == g.to_integral_value() else float(g)


def by_prefix(number, table):
    """The longest key of `table` that `number` starts with -> (key, value), or (None, None)"""
    for n in range(len(number), 0, -1):
        if number[:n] in table:
            return number[:n], table[number[:n]]
    return None, None


def build_articles(path, cfg):
    """-> ({"articles": [...]}, source meta, warnings)"""
    rows, warnings = datasets.parse(path, "cikkek", cfg)
    section = cfg["columns"]["cikkek"]
    blocked_marks = {datasets.fold(m) for m in section.get("zarolt_jelzok", ["ZÁROLT", "ZÁROLVA"])}
    bad_mark = datasets.fold(section.get("hibas_jelzo", "hibás cikkszám"))
    managers = {k.casefold(): v for k, v in cfg["codes"].get("ugyintezok", {}).items()}
    tar = cfg["codes"].get("cikkfajta_tar", {})
    types = cfg["codes"].get("cikkszam_fajtak", {})
    type_tar = cfg["codes"].get("cikkszam_tar", {})
    untyped = {}   # unknown number start -> article numbers
    out, seen, dup = [], set(), []
    counts = {"skipped_blocked": 0, "skipped_bad": 0, "nostats": 0, "made": 0, "bought": 0}
    for r in rows:
        r.pop("_line", None)
        aid = r.get("id")
        if not aid:
            continue
        if aid in seen:
            dup.append({"t": "art", "id": aid})
            continue
        seen.add(aid)
        name3 = r.get("name3") or ""
        marked = lambda f: datasets.fold(r.get(f)) in blocked_marks
        blocked = (marked("name3") or marked("selection") or marked("search_term")
                   or (r.get("archived") or "").strip().upper() in ("I", "IGEN", "J"))
        bad = datasets.fold(r.get("old_code")) == bad_mark
        if blocked or bad:   # not used: left out of the page
            counts["skipped_blocked" if blocked else "skipped_bad"] += 1
            continue
        nostats = (r.get("stats") or "").strip().lower().startswith("nem")
        user = (r.get("manager") or "").strip()
        type_code, type_name = by_prefix(aid, types)
        if not type_code:
            untyped.setdefault(aid[:2], []).append(aid)
        group_tar = by_prefix(aid, type_tar)[1] or tar.get(r.get("kind_code") or "")
        a = {
            "id": aid,
            "name": join_name([r.get("name1"), r.get("name2"), name3]),
            "old_code": r.get("old_code"),
            "type": type_name, "type_code": type_code or aid[:2],
            "kind": r.get("kind"), "kind_code": r.get("kind_code"),
            "made": {"Term": True, "Besz": False}.get(group_tar),
            "group": r.get("group"), "group_code": r.get("group_code"),
            "branch": r.get("branch"), "branch_code": r.get("branch_code"),
            "unit": r.get("unit") or r.get("unit_code"),
            "search_term": r.get("search_term"),
            "selection": r.get("selection"),
            "manager": managers.get(user.casefold(), user) or None, "manager_user": user or None,
            "batch": r.get("batch"),
            "weight": r.get("weight") or None,
            "grams": grams(r.get("weight")),
            "volume": r.get("volume") if r.get("volume") not in (None, 0, 1) else None,   # 1 dm³ is the default
            "material": r.get("material"), "origin_country": r.get("origin_country"),
            "created": r.get("created"), "creator": r.get("creator"),
            "changed": r.get("changed"), "changer": r.get("changer"),
            "nostats": nostats or None,
        }
        counts["nostats"] += nostats
        counts["made"] += a["made"] is True
        counts["bought"] += a["made"] is False
        out.append({k: v for k, v in a.items() if v not in (None, "")})
    if dup:
        warnings.append(datasets.Warn(f"{path.name}: {len(dup)} article numbers appear more than once (first kept): "
                                      f"{datasets.id_list(x['id'] for x in dup)}", dup))
    for start, ids in sorted(untyped.items()):
        warnings.append(datasets.Warn(f"{path.name}: {len(ids)} article numbers start with {start}…, which is not in kodlistak.toml "
                                      f"[cikkszam_fajtak] (shown by that start): {datasets.id_list(ids)}", [{"t": "art", "id": i} for i in ids[:200]]))
    source = {"file": path.name, "rows": len(out), **counts}
    return {"articles": out}, source, warnings
