/* ProAlpha Monitor: plain JavaScript, no build step, no external libraries.
 *
 * Loads data/data.json and data/meta.json, written by the importer from the
 * daily SAP exports:
 *   customers  always present
 *   invoices   only once the invoice export exists ({fields, rows} table form)
 * Every invoice-based part of the page checks S.hasInvoices and shows an
 * "export not connected yet" state without it. Adding a further export (e.g.
 * invoice lines / articles) follows the same pattern: index it in index(),
 * link it by customer number, render it where needed.
 *
 * Money rule: amounts are summed as integer cents, and only within the same
 * currency. Ügyintéző (account manager) = the customer's "Ügyintéző" field.
 */
"use strict";

const CONFIG = {
  pageSize: 50,
  version: "4.10.0",             // shown on the ⚠ page; keep equal to the VERSION file
  pollMinutes: 10,            // how often the page checks for a new import
  staleHours: 30,             // warn when the export is older than this...
  exportsOnWeekends: false,   // ...not counting Saturdays and Sundays if SAP skips them
  newDays: 30,                // "new customer" window
  topN: 10,
  homeCountry: "HU",
  chartYears: 5,              // years shown in the customer's sales chart
  dueSoonDays: 7,             // open invoice due within this many days -> amber pill
  openInvoicesShown: 50,
};

/* ---------- small helpers ---------- */

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoDate(d); };
const cents = (v) => Math.round((v || 0) * 100);   // money -> integer cents, so sums are exact
const addTo = (map, key, c) => map.set(key, (map.get(key) || 0) + c);
const NONE = "__none";                              // filter value for "no Ügyintéző"

const NOW = new Date();
const TODAY = isoDate(NOW);
const YEAR = NOW.getFullYear();
const daysAgo = (n) => isoDate(new Date(YEAR, NOW.getMonth(), NOW.getDate() - n));
