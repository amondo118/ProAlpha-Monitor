"use strict";

/* ---------- settings (per browser) ---------- */
const loadJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const saveJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } };
const SETTINGS_DEFAULT = { newDays: 30, amount: "net" };
let SETTINGS = { ...SETTINGS_DEFAULT, ...loadJson("settings", {}) };
let CUSTOM_PERIODS = loadJson("customPeriods", []);   // [{id, name, from, to}]
/* Net or gross: one switch in the top bar for every view. The control totals on
   the status page stay net (they check the import, not the view). */
const isGross = () => SETTINGS.amount === "gross";
const amtOf = (i) => (isGross() ? (i.gross ?? i.net) : i.net);
const val = (i) => cents(amtOf(i));
const amtWord = () => t(isGross() ? "sales.gross" : "sales.net");
/* Forint value of an invoice (net or gross, per the switch): a HUF invoice as it
   is, any other converted by the importer at the invoice's own exchange rate
   (Valutaárf.). null: no rate in the export (reported on the ⚠ tab). */
const hufAmt = (i) => (i.cur === "HUF" ? amtOf(i) : (isGross() ? (i.gross_local ?? i.net_local) : i.net_local) ?? null);
const hufVal = (i) => cents(hufAmt(i) ?? 0);

/* A sum over several currencies: cur -> {v: cents in that currency, h: forint cents}.
   Totals are shown in forints (all currencies converted); the tooltip lists each
   currency: "HUF: 1 200 000 Ft", "EUR: 3 000,00 EUR = 1 095 000 Ft". */
const mixAdd = (mix, i) => { let r = mix.get(i.cur); if (!r) mix.set(i.cur, (r = { v: 0, h: 0 })); r.v += val(i); r.h += hufVal(i); return mix; };
const mixMerge = (into, mix) => { for (const [c, x] of mix) { let r = into.get(c); if (!r) into.set(c, (r = { v: 0, h: 0 })); r.v += x.v; r.h += x.h; } return into; };
const mixHuf = (mix) => { let s = 0; for (const x of mix.values()) s += x.h; return s; };
const curRank = (c) => (c === "HUF" ? "0" : c === "EUR" ? "1" : "2" + c);
function mixLines(mix) {
  return [...mix.entries()].filter(([, x]) => x.v || x.h).sort((a, b) => curRank(a[0]).localeCompare(curRank(b[0])))
    .map(([c, x]) => (c === "HUF" ? `HUF: ${F.money(x.v / 100, "HUF")}` : `${c}: ${F.money(x.v / 100, c)} = ${F.money(x.h / 100, "HUF")}`));
}
/* Tooltip text for a forint total: the split by currency (nothing to add for HUF only) */
const mixTip = (mix) => { const l = mixLines(mix); return l.length > 1 || (l.length === 1 && !l[0].startsWith("HUF")) ? l.join("\n") : ""; };
/* An amount in its own currency; a foreign one shows its forint value on hover */
function fx(text, cur, hufCents) {
  if (!cur || cur === "HUF" || hufCents == null) return esc(text);
  return `<span class="fx" data-tip="${esc(`≈ ${F.money(hufCents / 100, "HUF")}`)}">${esc(text)}</span>`;
}
const fxInv = (i) => fx(F.money(amtOf(i), i.cur), i.cur, hufAmt(i) == null ? null : hufVal(i));
/* A forint total with its currency split on hover */
const tipWrap = (html, tip) => (tip ? `<span class="fx" data-tip="${esc(tip)}">${html}</span>` : html);

// "New customer" window (days), from the settings
const PERIOD = {};
function applyNewDays() {
  CONFIG.newDays = Math.max(1, Math.round(+SETTINGS.newDays || 30));
  PERIOD.new = daysAgo(CONFIG.newDays - 1);
  PERIOD.prevNew = daysAgo(CONFIG.newDays * 2 - 1);
}
applyNewDays();
