"""Jóváírás / helyesbítés minta a proALPHA exportokból.

Használat (a saját gépeden, a valódi exportokkal):
    python jovairas_minta.py SZAMLA_EXPORT.csv NYITOTT_EXPORT.csv [BIZSZ ...]

    SZAMLA_EXPORT   a számlafej-export (BizSz, SzlT, Helyesb. infó, HelysbSzla, StoSzámla …)
    NYITOTT_EXPORT  a nyitott tételek exportja (FO_OP: FkviSzla, BizSz, NyT-összeg …)
    BIZSZ           opcionális: konkrét bizonylatszámok, pl. 20251231 12000066

Eredmény: a "jovairas_minta" mappában 4 kis CSV (csak a szükséges oszlopok, vevőnév nélkül),
és egy összefoglaló a képernyőn. A mappát kell visszaküldeni.
"""

import csv
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

OUT = Path("jovairas_minta")
INV_COLS = ["BizSz", "BF", "Vevő", "Bizonylatdátum", "SzlT", "Sto", "StoSzámla", "Hely", "HelysbSzla", "Helyesb. infó",
            "Forr RefSz", "Referenciaszám", "SzlaSz", "Nettó telj.összeg", "Bruttó telj.összeg", "Végösszeg", "Pn",
            "Jóv.-értesítő sz.", "Jóv.-értesítő dát.", "Követő bizonylat", "Észrevétel1", "Észrevétel2"]
OP_COLS = ["FkviSzla", "BizSz", "Bizonylatdátum", "NyT-összeg", "NyT-össz SP", "Pn", "Kiegyenl.", "Külső bizonylat",
           "Észrevétel1", "Észrevétel2", "Fizet. referencia", "T/K", "Eredeti összeg", "Dokumentumtípus"]


def read(path):
    raw = Path(path).read_bytes()
    for enc in ("utf-8-sig", "cp1250"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    first = text.splitlines()[0]
    delim = max(";,\t", key=first.count)
    rows = list(csv.reader(text.splitlines(), delimiter=delim))
    head = [h.strip() for h in rows[0]]
    idx = defaultdict(list)            # some names appear more than once (SzlT, Sto, HelysbSzla …)
    for i, h in enumerate(head):
        idx[h].append(i)
    out = []
    for r in rows[1:]:
        if not any(x.strip() for x in r):
            continue
        get = lambda c: "/".join(dict.fromkeys(r[i].strip() for i in idx.get(c, []) if i < len(r) and r[i].strip()))
        out.append({c: get(c) for c in idx})
    missing = lambda cols: [c for c in cols if c not in idx]
    return out, missing


def amount(s):
    s = (s or "").split("/")[0].replace(".", "").replace(" ", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def save(name, rows, cols):
    OUT.mkdir(exist_ok=True)
    with open(OUT / name, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(cols)
        for r in rows:
            w.writerow([r.get(c, "") for c in cols])
    print(f"  {OUT / name}: {len(rows)} sor")


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    inv, inv_missing = read(sys.argv[1])
    op, op_missing = read(sys.argv[2])
    wanted = set(sys.argv[3:]) | {"20251231"}
    print(f"Számlaexport: {len(inv)} sor; hiányzó oszlopok: {inv_missing(INV_COLS) or 'nincs'}")
    print(f"Nyitott tételek: {len(op)} sor; hiányzó oszlopok: {op_missing(OP_COLS) or 'nincs'}")

    # 1) correcting / cancelling documents in the invoice export, and what they point to
    is_zero = lambda v: not v or set(v.replace("/", "")) <= {"0"}
    corr = [r for r in inv if "Jóváírás" in r.get("SzlT", "") or r.get("Helyesb. infó") or not is_zero(r.get("HelysbSzla"))
            or not is_zero(r.get("StoSzámla")) or "Igen" in r.get("Sto", "") or "Igen" in r.get("Hely", "")]
    by_no = defaultdict(list)
    for r in inv:
        by_no[r.get("BizSz")].append(r)
    refs = set()
    for r in corr:
        refs |= set(re.findall(r"bizonylatsz[áa]m:\s*(\d+)", r.get("Helyesb. infó", "")))
        for c in ("HelysbSzla", "StoSzámla"):
            refs |= {x for x in r.get(c, "").split("/") if not is_zero(x)}
    linked = [r for no in refs for r in by_no.get(no, [])]
    print("\n1) Helyesbítő / sztornó / jóváírás a számlaexportban:")
    save("1_helyesbito_szamlak.csv", corr + [r for r in linked if r not in corr], INV_COLS)
    print("   Típusok (SzlT):", dict(Counter(r.get("SzlT", "") for r in corr)))
    print("   Hivatkozott számok, amik megvannak az exportban:", len([n for n in refs if n in by_no]), "/", len(refs))

    # 2) the requested document numbers in the open items, and everything of those customers with the same amount
    hits = [r for r in op if r.get("BizSz") in wanted]
    accts = {r.get("FkviSzla") for r in hits}
    amts = {abs(amount(r.get("NyT-összeg"))) for r in hits}
    near = [r for r in op if r.get("FkviSzla") in accts and abs(amount(r.get("NyT-összeg"))) in amts and r not in hits]
    print(f"\n2) Kért bizonylatszámok ({', '.join(sorted(wanted))}) a nyitott tételekben + azonos vevő, azonos összeg:")
    for no, n in Counter(r.get("BizSz") for r in hits).items():
        print(f"   {no}: {n} nyitott tételnél szerepel" + (" – NEM egyedi szám!" if n > 2 else ""))
    save("2_kert_tetelek.csv", hits + near, OP_COLS)

    # 3) negative open items: a few examples per number prefix
    neg = [r for r in op if amount(r.get("NyT-összeg")) < 0]
    groups = defaultdict(list)
    for r in neg:
        no = r.get("BizSz", "")
        groups[no[:2] if len(no) >= 6 else f"rövid ({len(no)} jegy)"].append(r)
    sample = [r for g in groups.values() for r in g[:5]]
    print(f"\n3) Negatív nyitott tételek ({len(neg)} db) számkezdet szerint:",
          ", ".join(f"{k}: {len(v)}" for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1]))))
    save("3_negativ_tetelek_peldak.csv", sample, OP_COLS)

    # 5) what the "Külső bizonylat" (external document no.) looks like, per document number prefix
    pre = lambda v: re.sub(r"[0-9].*", "", v) or ("(szám)" if v else "(üres)")
    stat = Counter((r.get("BizSz", "")[:4], pre(r.get("Külső bizonylat", "")), "negatív" if amount(r.get("NyT-összeg")) < 0 else "pozitív",
                    "kiegyenlítve" if r.get("Kiegyenl.") else "nyitott") for r in op)
    print("\n5) BizSz eleje · Külső bizonylat eleje · előjel · állapot:")
    for k, v in stat.most_common(15):
        print(f"   {v:5}  {' · '.join(k)}")

    # 4) do the open credits match a correcting document whose original is open too?
    open_no = {(r.get("FkviSzla"), r.get("BizSz")) for r in op}
    rows = []
    for r in corr:
        no, cust = r.get("BizSz"), r.get("Vevő")
        orig = set(re.findall(r"bizonylatsz[áa]m:\s*(\d+)", r.get("Helyesb. infó", ""))) | \
            {x for c in ("HelysbSzla", "StoSzámla") for x in r.get(c, "").split("/") if not is_zero(x)}
        rows.append({"BizSz": no, "Vevő": cust, "SzlT": r.get("SzlT"), "hivatkozott szám": " ".join(sorted(orig)),
                     "ez nyitott tétel": "igen" if (cust, no) in open_no else "nem",
                     "hivatkozott nyitott tétel": " ".join(o for o in sorted(orig) if (cust, o) in open_no) or "–"})
    print("\n4) Helyesbítők és az eredeti számlájuk a nyitott tételekben:")
    save("4_parositas_proba.csv", rows, ["BizSz", "Vevő", "SzlT", "hivatkozott szám", "ez nyitott tétel", "hivatkozott nyitott tétel"])
    print(f"\nKész. Küldd vissza a(z) '{OUT}' mappát (vevőnév nincs benne, csak vevőszám és összeg).")


if __name__ == "__main__":
    main()
