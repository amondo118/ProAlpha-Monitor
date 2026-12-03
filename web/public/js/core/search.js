"use strict";

/* ---------- forgiving search ----------
   Used by every search box (top bar, Vevők, Értékesítés, Kintlévőségek, Ügyintézők).
   Text and query are compared after:
     - lower case, accents removed            (szabo = Szabó, gepgyar = Gépgyár)
     - punctuation removed                    (A.A.P. = aap, A-B Kft = AB Kft, & / , - ignored)
     - spaces ignored                         (ProForm = Pro Form)
     - company forms left out of the query    (kft szamos = Szamos Zrt., unless only that is typed)
     - numbers without leading zeros          (0003000095 = 3000095; tax no. 12345678-2-13 = 12345678213)
   A query matches when every word of it is found somewhere in the text, in any order. */

const COMPANY_FORMS = new Set(["kft", "zrt", "nyrt", "bt", "kkt", "rt", "gmbh", "kg", "ohg", "ug", "sro", "srl", "spa", "ltd", "llc", "inc",
  "bv", "nv", "plc", "doo", "sas", "sarl", "co", "corp"]);

/* lower case, no accents, no punctuation, single spaces */
function normText(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[.,\-/&'"’`´()[\]{}+:;_*#!?|\\]/g, "").replace(/\s+/g, " ").trim();
}

/* The searchable key of some texts: spaces dropped, and numbers once more without leading zeros
   and EU VAT numbers once more without their country code */
function searchKey(...parts) {
  const text = normText(parts.filter((x) => x != null && x !== "").join(" "));
  const extra = [];
  for (const w of text.split(" ")) {
    if (/^0+\d/.test(w)) extra.push(w.replace(/^0+/, ""));
    if (/^[a-z]{2}\d{6,}$/.test(w)) extra.push(w.slice(2));
  }
  return [text.replace(/ /g, ""), ...extra].join("\u0001");
}

/* The words of a query, normalised the same way (company forms dropped unless nothing else is left) */
function searchWords(q) {
  const words = normText(q).split(" ").filter(Boolean).map((w) => (/^0+\d/.test(w) ? w.replace(/^0+/, "") : w));
  const core = words.filter((w) => !COMPANY_FORMS.has(w));
  return core.length ? core : words;
}

/* every word somewhere in the key (keys: one or more searchKey strings) */
const searchMatch = (words, ...keys) => words.every((w) => keys.some((k) => k && k.includes(w)));

/* Ranking of a match: 0 the exact number, 1 the number starts with it, 2 the name starts with it,
   3 a word of the name starts with it, 4 the search term starts with it, 5 anywhere */
function searchRank(q, id, name, term) {
  const s = normText(q), sid = s.replace(/^0+/, ""), n = normText(name);
  if (id && (s === String(id).toLowerCase() || sid === String(id).replace(/^0+/, ""))) return 0;
  if (id && String(id).replace(/^0+/, "").startsWith(sid)) return 1;
  const ns = n.replace(/ /g, ""), qs = s.replace(/ /g, "");
  if (ns.startsWith(qs)) return 2;
  if (n.split(" ").some((w) => w.startsWith(searchWords(q)[0] || qs))) return 3;
  if (normText(term).replace(/ /g, "").startsWith(qs)) return 4;
  return 5;
}
