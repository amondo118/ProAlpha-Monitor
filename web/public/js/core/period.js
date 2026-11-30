"use strict";

/* ---------- the viewed period (top bar) ----------
   Every "this period" figure on the site uses P: sales, active customers, new
   customers, offers… and compares with P.prevFrom–P.prevTo: the period right
   before it, of the same kind (last month <- the month before, this quarter so
   far <- the same days of the previous quarter, this year so far <- last year
   to the same day). The two never overlap. */
const PERIOD_KEYS = ["1m", "2m", "q", "pq", "h", "ph", "ytd", "12m", "ly", "all"];

/* Calendar month arithmetic; a month-end stays a month-end (30 Jun - 6 months = 31 Dec). */
function addMonthsIso(iso, n) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, d = +iso.slice(8, 10);
  const lastDay = new Date(y, m + 1, 0).getDate(), targetLast = new Date(y, m + n + 1, 0).getDate();
  return isoDate(new Date(y, m + n, d === lastDay ? targetLast : Math.min(d, targetLast)));
}
/* The comparison period: `months` back for month-based periods; whole calendar
   months (or from the 1st to today) count as month-based too; anything else is
   compared with the equally long period right before it. */
function prevRange(from, to, months = null) {
  const monthEnd = to === addDays(addMonthsIso(`${to.slice(0, 8)}01`, 1), -1);
  if (months == null && from.slice(8) === "01" && (monthEnd || to === TODAY))
    months = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1;
  if (months) return { prevFrom: addMonthsIso(from, -months), prevTo: addMonthsIso(to, -months) };
  const prevTo = addDays(from, -1);
  return { prevFrom: addDays(prevTo, -daysBetween(from, to)), prevTo };
}
let P = null;
const inCur = (d) => !!d && d >= P.from && d <= P.to;
const inPrev = (d) => !!d && !!P.prevFrom && d >= P.prevFrom && d <= P.prevTo;

/* Company-wide settings from config/idoszakok.toml (via meta.json) */
const fiscalStart = () => Math.min(12, Math.max(1, S.meta?.periods?.fiscal_start || 1)) - 1;   // 0 = January
const sharedPeriods = () => S.meta?.periods?.shared || [];

/* A period key -> {from, to, short}. Year-based periods follow the fiscal year
   (config/idoszakok.toml); with a January start they are calendar periods. */
function periodRange(key) {
  const F0 = fiscalStart(), m = NOW.getMonth();
  const D = (Y, M, d) => isoDate(new Date(Y, M, d));
  const fy = m >= F0 ? YEAR : YEAR - 1;                  // the fiscal year we're in (by its first calendar year)
  const fyName = (y) => (F0 === 0 ? String(y) : t("per.fy", { y: `${y}/${String(y + 1).slice(2)}` }));
  const into = (m - F0 + 12) % 12;                         // months since the fiscal year began
  const fq = Math.floor(into / 3), fh = Math.floor(into / 6);
  const roman = (n) => (LANG === "hu" ? ["I", "II", "III", "IV"][n - 1] : n);
  const part = (kind, y, n) => (F0 === 0 ? t(`period.${kind}`, { y, n: roman(n) }) : t(`per.f${kind}`, { y: fyName(y), n: roman(n) }));
  if (key === "1m" || key === "2m") {
    const n = +key[0];
    return { from: addDays(addMonthsIso(TODAY, -n), 1), to: TODAY, short: t(`per.short.${key}`), months: n };
  }
  if (key === "12m") return { from: D(YEAR, m - 11, 1), to: TODAY, short: t("per.short.12m"), months: 12 };
  if (key === "q") return { from: D(fy, F0 + fq * 3, 1), to: TODAY, short: part("quarter", fy, fq + 1), months: 3 };
  if (key === "pq") {
    const y = fq === 0 ? fy - 1 : fy, n = fq === 0 ? 4 : fq;
    return { from: D(y, F0 + (n - 1) * 3, 1), to: D(y, F0 + n * 3, 0), short: part("quarter", y, n), months: 3 };
  }
  if (key === "h") return { from: D(fy, F0 + fh * 6, 1), to: TODAY, short: part("half", fy, fh + 1), months: 6 };
  if (key === "ph") {
    const y = fh === 0 ? fy - 1 : fy, n = fh === 0 ? 2 : 1;
    return { from: D(y, F0 + (n - 1) * 6, 1), to: D(y, F0 + n * 6, 0), short: part("half", y, n), months: 6 };
  }
  if (key === "ly") return { from: D(fy - 1, F0, 1), to: D(fy, F0, 0), short: fyName(fy - 1), months: 12 };
  if (key === "all") return { from: S.firstDate || D(fy, F0, 1), to: TODAY, short: t("per.short.all") };
  if (key === "ytd") return { from: D(fy, F0, 1), to: TODAY, short: F0 === 0 ? t("per.short.ytd") : fyName(fy), months: 12 };
  const c = key.startsWith("s:") ? sharedPeriods().find((x) => `s:${x.id}` === key)
    : CUSTOM_PERIODS.find((x) => `c:${x.id}` === key);
  return c ? { from: c.from, to: c.to, short: c.name, name: c.name } : null;
}
function buildPeriod(key) {
  let r = periodRange(key);
  if (!r) { key = "ytd"; r = periodRange(key); }
  // a period reaching into the future ends today (there is no data after today,
  // and the comparison would otherwise span the whole future length)
  if (r.to > TODAY && r.from <= TODAY) r = { ...r, to: TODAY };
  const prev = key === "all" ? { prevFrom: null, prevTo: null } : prevRange(r.from, r.to, r.months);
  return { key, from: r.from, to: r.to, ...prev, short: r.short, name: r.name };
}
function periodOptionLabel(key) {
  const r = periodRange(key);
  if (!r) return key;
  if (r.name) return `${r.name} (${F.date(r.from)} – ${F.date(r.to)})`;
  if (fiscalStart() && (key === "ytd" || key === "ly")) return t(`per.f${key}`, { s: r.short });
  return t("per." + key, { s: r.short });
}
const periodKeySaved = () => { try { return localStorage.getItem("period") || "ytd"; } catch { return "ytd"; } };


/* ---------- periods ---------- */
/* Period keys: day 2026-06-08 · week 2026-W23 (ISO) · month 2026-06 · quarter 2026-Q2
   · half 2026-H1 · year 2026. A key with the year lowered by one is the same
   period of the previous year (also for ISO weeks). */
const GRANS = ["day", "week", "month", "quarter", "half", "year"];
function isoWeek(iso) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Thursday of this week decides the year
  const y = d.getFullYear(), jan4 = new Date(y, 0, 4);
  return [y, 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7)];
}
function periodKey(iso, g) {
  const y = iso.slice(0, 4), m = +iso.slice(5, 7);
  if (g === "day") return iso.slice(0, 10);
  if (g === "week") { const [wy, w] = isoWeek(iso); return `${wy}-W${pad(w)}`; }
  if (g === "month") return iso.slice(0, 7);
  if (g === "quarter") return `${y}-Q${Math.ceil(m / 3)}`;
  if (g === "half") return `${y}-H${m <= 6 ? 1 : 2}`;
  return y;
}
function periodStart(key, g) {
  const y = +key.slice(0, 4), n = +key.slice(6);
  if (g === "day") return key;
  if (g === "week") { const jan4 = new Date(y, 0, 4); return isoDate(new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7) + (n - 1) * 7)); }
  if (g === "month") return `${key}-01`;
  if (g === "quarter") return `${y}-${pad((n - 1) * 3 + 1)}-01`;
  if (g === "half") return `${y}-${n === 1 ? "01" : "07"}-01`;
  return `${y}-01-01`;
}
function nextPeriodStart(key, g) {
  const d = new Date(periodStart(key, g) + "T00:00:00");
  if (g === "day") d.setDate(d.getDate() + 1);
  else if (g === "week") d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + ({ month: 1, quarter: 3, half: 6, year: 12 })[g]);
  return isoDate(d);
}
function periodKeys(from, to, g) {
  const keys = [];
  for (let k = periodKey(from, g); periodStart(k, g) <= to && keys.length < 4000; k = periodKey(nextPeriodStart(k, g), g)) keys.push(k);
  return keys;
}
/* Comparison buckets: the n-th bucket of the previous period pairs with the n-th
   of the current one. Returns the previous keys and a key -> current key map. */
function prevBuckets(keys, prevFrom, prevTo, g) {
  if (!prevFrom) return { prevKeys: null, toCur: new Map() };
  const prevKeys = periodKeys(prevFrom, prevTo, g).slice(0, keys.length);
  return { prevKeys, toCur: new Map(prevKeys.map((k, i) => [k, keys[i]])) };
}
const ROMAN = ["I", "II", "III", "IV"];
function periodLabel(key, g, short = false) {
  const y = key.slice(0, 4), n = +key.slice(6);
  const roman = LANG === "hu" ? ROMAN[n - 1] : n;
  if (g === "day") return short ? new Date(key + "T00:00:00").toLocaleDateString(F.loc, { month: "short", day: "numeric" }) : F.date(key);
  if (g === "week") {
    // a week is shown by its dates (Monday–Sunday), the week number is secondary
    const md = (iso) => new Date(iso + "T00:00:00").toLocaleDateString(F.loc, { month: "short", day: "numeric" });
    const from = periodStart(key, g), to = addDays(from, 6);
    if (short) return md(from);
    return t("period.week", { y: from.slice(0, 4), n, from: md(from), to: md(to) });
  }
  if (g === "month") return short ? F.month(key) : F.monthYear(key);
  if (g === "quarter") return t(short ? "period.quarterShort" : "period.quarter", { y, n: roman });
  if (g === "half") return t(short ? "period.halfShort" : "period.half", { y, n: roman });
  return y;
}
