"use strict";

/* ---------- the viewed period (top bar) ----------
   A period is always made of whole calendar units – year, half year, quarter,
   month, week (Monday–Sunday) or day – never counted back from today: "this
   quarter" is 1 Oct – 31 Dec even on 30 Nov. One unit or a range of units
   (Jan–Mar, 20–30 Nov). Year, half year and quarter follow the fiscal year start
   (config/idoszakok.toml). Every "this period" figure uses P and compares with
   the same number of units right before it; while the period is still running,
   only as many days of the comparison are used as have passed (Q4 up to 30 Nov
   <- Q3 up to 30 Aug).

   Keys (URL / this browser): u:<scale>:<first unit start>[:<last unit start>],
   s:<id> shared period (config), c:<id> saved in this browser, all. */
const SCALES = ["year", "half", "quarter", "month", "week", "day"];
const SCALE_MONTHS = { year: 12, half: 6, quarter: 3, month: 1 };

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

/* The unit of `scale` that contains `iso` -> its first day */
function unitStart(iso, scale) {
  if (scale === "day") return iso;
  if (scale === "week") { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); }
  const n = SCALE_MONTHS[scale], f0 = scale === "month" ? 0 : fiscalStart();
  const mi = +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1);
  const k = Math.floor((mi - f0) / n) * n + f0;
  return isoDate(new Date(Math.floor(k / 12), k % 12, 1));
}
/* The unit `n` units after (n < 0: before) the one starting at `start` */
const unitShift = (start, scale, n) => (scale === "day" ? addDays(start, n) : scale === "week" ? addDays(start, 7 * n)
  : addMonthsIso(start, SCALE_MONTHS[scale] * n));
const unitEnd = (start, scale) => addDays(unitShift(start, scale, 1), -1);
/* How many units from the one starting at a to the one starting at b (inclusive) */
function unitCount(a, b, scale) {
  if (scale === "day") return daysBetween(a, b) + 1;
  if (scale === "week") return Math.round(daysBetween(a, b) / 7) + 1;
  return ((+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7))) / SCALE_MONTHS[scale] + 1;
}
const unitKey = (scale, from, to = from) => (from === to ? `u:${scale}:${from}` : `u:${scale}:${from}:${to}`);
const parseUnitKey = (key) => {
  const [u, scale, from, to] = key.split(":");
  return u === "u" && SCALES.includes(scale) && /^\d{4}-\d\d-\d\d$/.test(from || "") ? { scale, from, to: to || from } : null;
};
/* Readable names: "2026. IV. negyedév", "2026. október", "2026. jan. – márc.", "2026. nov. 20–30." */
function unitLabel(start, scale) {
  const y = +start.slice(0, 4), m = +start.slice(5, 7) - 1, f0 = fiscalStart();
  const roman = (n) => (LANG === "hu" ? ["I", "II", "III", "IV"][n - 1] : n);
  const fy = m >= f0 ? y : y - 1, fyName = f0 === 0 ? String(fy) : t("per.fy", { y: `${fy}/${String(fy + 1).slice(2)}` });
  if (scale === "day") return F.date(start);
  if (scale === "week") return periodLabel(periodKey(start, "week"), "week");
  if (scale === "month") return F.monthYear(start.slice(0, 7));
  if (scale === "year") return fyName;
  const n = Math.floor(((m - f0 + 12) % 12) / SCALE_MONTHS[scale]) + 1;
  return f0 === 0 ? t(`period.${scale}`, { y, n: roman(n) }) : t(`per.f${scale}`, { y: fyName, n: roman(n) });
}
function rangeLabel(scale, from, to) {
  if (from === to) return unitLabel(from, scale);
  if (scale === "day" || scale === "week") {
    const fmt = new Intl.DateTimeFormat(F.loc, { year: "numeric", month: "short", day: "numeric" });
    return fmt.formatRange(new Date(from + "T00:00:00"), new Date(unitEnd(to, scale) + "T00:00:00"));
  }
  if (scale === "month" && from.slice(0, 4) === to.slice(0, 4)) {
    const mon = (iso) => new Intl.DateTimeFormat(F.loc, { month: "short" }).format(new Date(iso + "T00:00:00"));
    return LANG === "hu" ? `${from.slice(0, 4)}. ${mon(from)} – ${mon(to)}` : `${mon(from)} – ${mon(to)} ${from.slice(0, 4)}`;
  }
  return `${unitLabel(from, scale)} – ${unitLabel(to, scale)}`;
}
/* The quick choices: this / previous month, quarter, year … as unit keys */
function quickKey(which) {
  if (which === "all") return "all";
  const [rel, scale] = which.split(":");
  const cur = unitStart(TODAY, scale);
  return unitKey(scale, rel === "prev" ? unitShift(cur, scale, -1) : cur);
}
const QUICK = ["cur:month", "prev:month", "cur:quarter", "prev:quarter", "cur:half", "cur:year", "prev:year", "all"];
/* Keys saved by earlier versions (rolling periods) -> the nearest whole units */
const LEGACY = { ytd: "cur:year", q: "cur:quarter", pq: "prev:quarter", h: "cur:half", ph: "prev:half", ly: "prev:year", "1m": "cur:month" };
const DEFAULT_PERIOD = "cur:year";

/* A period key -> {from, to, short, scale?, units?, name?} */
function periodRange(key) {
  if (LEGACY[key]) key = quickKey(LEGACY[key]);
  else if (key === "2m" || key === "12m") { const cur = unitStart(TODAY, "month"); key = unitKey("month", unitShift(cur, "month", key === "2m" ? -1 : -11), cur); }
  const u = parseUnitKey(key);
  if (u) {
    const from = unitStart(u.from, u.scale), last = unitStart(u.to, u.scale);
    const [a, b] = from <= last ? [from, last] : [last, from];
    return { key: unitKey(u.scale, a, b), from: a, to: unitEnd(b, u.scale), short: rangeLabel(u.scale, a, b), scale: u.scale, fromU: a, toU: b,
      units: unitCount(a, b, u.scale) };
  }
  if (key === "all") return { key, from: S.firstDate || TODAY, to: TODAY, short: t("per.short.all") };
  const c = key.startsWith("s:") ? sharedPeriods().find((x) => `s:${x.id}` === key)
    : key.startsWith("c:") ? CUSTOM_PERIODS.find((x) => `c:${x.id}` === key) : null;
  return c ? { key, from: c.from, to: c.to, short: c.name, name: c.name } : null;
}
function buildPeriod(key) {
  let r = periodRange(key);
  if (!r) r = periodRange(quickKey(DEFAULT_PERIOD));
  // the part that has data: a running period ends today for the comparison
  const dataTo = r.to > TODAY && r.from <= TODAY ? TODAY : r.to;
  let prev;
  if (r.key === "all") prev = { prevFrom: null, prevTo: null };
  else if (r.scale && SCALE_MONTHS[r.scale]) {
    const months = SCALE_MONTHS[r.scale] * r.units;
    prev = { prevFrom: addMonthsIso(r.from, -months), prevTo: addMonthsIso(dataTo, -months) };
  } else if (r.scale) {
    const days = daysBetween(r.from, r.to) + 1;
    prev = { prevFrom: addDays(r.from, -days), prevTo: addDays(dataTo, -days) };
  } else {
    // a saved period with its own dates: the equally long period right before
    const to = r.to > TODAY && r.from <= TODAY ? TODAY : r.to;
    prev = prevRange(r.from, to);
    r = { ...r, to };
  }
  return { key: r.key, from: r.from, to: r.to, dataTo, ...prev, short: r.short, name: r.name, scale: r.scale, fromU: r.fromU, toU: r.toU, units: r.units };
}
/* Label with dates, e.g. for the settings page */
function periodOptionLabel(key) {
  const r = periodRange(key);
  if (!r) return key;
  return `${r.short} (${F.date(r.from)} – ${F.date(r.to)})`;
}
const periodKeySaved = () => { try { return localStorage.getItem("period") || quickKey(DEFAULT_PERIOD); } catch { return quickKey(DEFAULT_PERIOD); } };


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
