"use strict";

/* ---------- dunning letter (Kintlévőségek, customer page) ----------
   The site sends nothing: "Felszólítás" opens a ready e-mail in the user's own mail
   program (Beállítások › Fiók és levelezés), like an invitation. To: the customer's
   e-mail address from the customer export (empty if there is none). The text comes
   from config/felszolitas.toml (meta.json "dunning"); the built-in text below is used
   when that file is missing. Only leads and admins may dun (core/session.js). */

const DUNNING_TEXT = {
  hu: {
    targy: "Fizetési emlékeztető – {vevo} ({vevoszam})",
    tetel_sor: "• {szam} – kelt: {kelt}, esedékes: {esedekes} ({keses} nap késés): {osszeg}",
    negativ_sor: "• {szam} – {fajta}: {osszeg}",
    negativ: "\n\nNyilvántartásunkban az alábbi, Önöket illető tételek is szerepelnek:\n{sorok}",
    szoveg: "Tisztelt Partnerünk!\n\nNyilvántartásunk szerint az alábbi számlák fizetési határideje lejárt:\n\n{tetelek}\n\n" +
      "Lejárt tartozás összesen: {osszesen}{negativ}\n\nKérjük, szíveskedjenek a fenti összeget mielőbb átutalni. " +
      "Amennyiben a kiegyenlítés időközben megtörtént, kérjük, levelünket tekintsék tárgytalannak.\n\nÜdvözlettel:\n{kuldo}\n{datum}",
  },
  en: {
    targy: "Payment reminder – {vevo} ({vevoszam})",
    tetel_sor: "• {szam} – dated {kelt}, due {esedekes} ({keses} days overdue): {osszeg}",
    negativ_sor: "• {szam} – {fajta}: {osszeg}",
    negativ: "\n\nOur records also show the following items in your favour:\n{sorok}",
    szoveg: "Dear Customer,\n\nAccording to our records, the following invoices are overdue:\n\n{tetelek}\n\nTotal overdue: {osszesen}{negativ}\n\n" +
      "We kindly ask you to settle the above amount at your earliest convenience. If you have already paid, please disregard this message.\n\nKind regards,\n{kuldo}\n{datum}",
  },
};

const dunningSettings = () => ({ tetelek: "lejart", nyelv: "auto", ...(S.meta?.dunning?.settings || {}) });

/* The letter's language: as set, or Hungarian for Hungarian customers, English otherwise */
function dunningLang(c) {
  const set = dunningSettings().nyelv;
  if (set === "hu" || set === "en") return set;
  return (c.country ? c.country === CONFIG.homeCountry : (c.currency || "HUF") === "HUF") ? "hu" : "en";
}

/* The items the letter is about: overdue (or only dunnable) items still owed, most overdue first */
function dunningItems(c) {
  const onlyDunnable = dunningSettings().tetelek === "felszolithato";
  return (c.recv || []).filter((r) => r.rest > 0 && r.late > 0 && (!onlyDunnable || r.dunnable)).sort((a, b) => b.late - a.late);
}
const canDun = (c) => !!c && can("dunning") && feature("kintlevosegek") && dunningItems(c).length > 0;

function dunningMail(c) {
  const lang = dunningLang(c), loc = lang === "hu" ? "hu-HU" : "en-GB";
  const text = { ...DUNNING_TEXT[lang], ...(S.meta?.dunning?.[lang] || {}) };
  const fill = (s, vars) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const money = (v, cur) => { try { return new Intl.NumberFormat(loc, { style: "currency", currency: cur }).format(v); } catch { return `${v} ${cur}`; } };
  const date = (iso) => (iso ? new Intl.DateTimeFormat(loc, { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso + "T00:00:00")) : "–");
  const items = dunningItems(c);
  const totals = new Map();
  for (const r of items) addTo(totals, r.cur, cents(r.rest));
  const lines = items.map((r) => fill(text.tetel_sor, { szam: r.id, kelt: date(r.date), esedekes: date(r.due), keses: r.late, osszeg: money(r.rest, r.cur) }));
  // items in the customer's favour (negative, not tied to an invoice above), so the letter is fair
  const kind = (r) => I18N[lang]?.["rv.doc." + r.doc] || I18N[lang]?.["rv.credit"] || "";
  const negatives = (c.recv || []).filter((r) => r.rest < 0)
    .map((r) => fill(text.negativ_sor, { szam: r.id, fajta: kind(r), osszeg: money(r.rest, r.cur), kelt: date(r.date) }));
  const vars = {
    vevo: c.name || c.id, vevoszam: c.id, tetelek: lines.join("\n"),
    osszesen: [...totals].map(([cur, v]) => money(v / 100, cur)).join(" + "),
    negativ: negatives.length ? fill(text.negativ, { sorok: negatives.join("\n") }) : "",
    kuldo: S.user?.name || "", datum: date(TODAY),
  };
  return {
    to: String(c.email || "").split(/[;,\s]+/).filter((x) => x.includes("@")).join(","),
    subject: fill(text.targy, vars), body: fill(text.szoveg, vars), file: `felszolitas_${c.id}`,
  };
}

/* "Felszólítás" button: data-dun = customer number */
const dunButton = (c, label = t("dun.button")) => (canDun(c)
  ? `<button type="button" class="dun-btn" data-dun="${esc(c.id)}" title="${esc(t(c.email ? "dun.hint" : "dun.hintNoEmail", { name: c.name || c.id, app: t("mail." + mailClient()) }))}">✉ ${esc(label)}</button>` : "");

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-dun]");
  if (!b) return;
  e.preventDefault();
  const c = S.byId.get(b.dataset.dun);
  if (c && canDun(c)) openMail(dunningMail(c));
});
