"use strict";

/* ---------- formatting (rebuilt when the language changes) ---------- */

let F;
function buildFormatters() {
  const loc = LOCALES[LANG];
  const cache = new Map();
  const nf = (o) => {
    const k = JSON.stringify(o);
    // Always group thousands ("3 757", not "3757") so numbers in a column line up
    if (!cache.has(k)) cache.set(k, new Intl.NumberFormat(loc, { useGrouping: "always", ...o }));
    return cache.get(k);
  };
  const minor = (cur) => (cur === "HUF" ? 0 : 2);
  const curFmt = (cur, extra = {}) => {
    try { return nf({ style: "currency", currency: cur, minimumFractionDigits: minor(cur), maximumFractionDigits: minor(cur), ...extra }); }
    catch { return null; } // missing or unknown currency code
  };
  F = {
    loc,
    money: (v, cur) => (v == null ? "" : curFmt(cur)?.format(v) ?? `${nf({ maximumFractionDigits: 2 }).format(v)} ${cur || ""}`.trim()),
    /* "41,3 M Ft" split into number and unit, for the big KPI style. One decimal, but
       never rounded to a whole number: 2,96 Mrd stays 2,96 (not 3); 22,09 Mrd is 22,1. */
    // Shortened amount for tiles and buttons: always two decimals once shortened
    // (21,20 Mrd Ft, 5,07 M EUR, 162,50 E Ft); a small amount (under a thousand) as it is.
    compactParts: (v, cur) => {
      const opts = { notation: "compact", minimumFractionDigits: 2, maximumFractionDigits: 2 };
      const f = curFmt(cur, opts);
      if (!f) return { num: nf(opts).format(v), unit: cur || "" };
      let num = "", unit = [], short = false;
      for (const p of f.formatToParts(v)) {
        if (["integer", "group", "decimal", "fraction", "minusSign", "plusSign"].includes(p.type)) num += p.value;
        else if (p.type === "compact") { short = true; unit.push(p.value); }
        else if (p.type === "currency") unit.push(p.value);
      }
      if (!short) {   // not shortened: the plain amount, as everywhere else
        num = ""; unit = [];
        for (const p of curFmt(cur, {}).formatToParts(v)) {
          if (["integer", "group", "decimal", "fraction", "minusSign", "plusSign"].includes(p.type)) num += p.value;
          else if (p.type === "currency") unit.push(p.value);
        }
      }
      return { num, unit: unit.join(" ") };
    },
    axis: (v) => nf({ notation: "compact", maximumFractionDigits: 1 }).format(v),
    num: (v) => (v == null ? "" : nf({ maximumFractionDigits: 2 }).format(v)),
    // a number with all its decimals, not rounded (e.g. 1,4 or 123,45678)
    exact: (v) => (v == null ? "" : nf({ maximumFractionDigits: 20 }).format(v)),
    pct: (v) => (v == null || !isFinite(v) ? "–" : nf({ style: "percent", maximumFractionDigits: 1 }).format(v)),
    signedPct: (v) => (v == null || !isFinite(v) ? "–" : nf({ style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(v)),
    date: (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString(loc) : ""),
    dateTime: (d) => d.toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" }),
    month: (ym) => new Intl.DateTimeFormat(loc, { month: "short" }).format(new Date(ym + "-01T00:00:00")),
    monthYear: (ym) => new Intl.DateTimeFormat(loc, { month: "long", year: "numeric" }).format(new Date(ym + "-01T00:00:00")),
    country: (code) => {
      try { return code ? new Intl.DisplayNames([loc], { type: "region" }).of(code) || code : ""; } catch { return code || ""; }
    },
    decimalComma: (1.5).toLocaleString(loc).includes(","),
  };
}

/* Amounts per currency (cents) -> "1 234 Ft · 56,00 EUR" */
const moneyList = (map) => [...map.entries()].filter(([, c]) => c).sort()
  .map(([cur, c]) => F.money(c / 100, cur)).join(" · ");
