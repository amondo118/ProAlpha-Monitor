"use strict";

/* ---------- dunning letter (Kintlévőségek, customer page) ----------
   The site sends nothing: "Felszólítás" opens a ready e-mail in the user's own mail
   program (Beállítások › Fiók és levelezés), like an invitation. To: the customer's
   e-mail address from the customer export (empty if there is none). The text comes
   from config/felszolitas.toml (meta.json "dunning"), in Hungarian, English or German;
   the built-in text below is used when that file is missing. Only leads and admins may dun (core/session.js).
   Clicking "Felszólítás" opens a popup: which overdue items go in (by default the
   dunnable ones; from one row of the Kintlévőségek table only that item), the language
   and the template (the system one or a saved one: Beállítások › Levélsablonok, one
   language each, own or shared; a default per language per user), a small preview.
   Opening the letter is logged (who, when, which customer and items): "utoljára
   felszólítva" on the items and the customer page. */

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
  de: {
    targy: "Zahlungserinnerung – {vevo} ({vevoszam})",
    tetel_sor: "• {szam} – vom {kelt}, fällig am {esedekes} ({keses} Tage überfällig): {osszeg}",
    negativ_sor: "• {szam} – {fajta}: {osszeg}",
    negativ: "\n\nLaut unseren Unterlagen bestehen außerdem folgende Posten zu Ihren Gunsten:\n{sorok}",
    szoveg: "Sehr geehrte Damen und Herren,\n\nlaut unseren Unterlagen sind die folgenden Rechnungen überfällig:\n\n{tetelek}\n\n" +
      "Überfälliger Betrag insgesamt: {osszesen}{negativ}\n\nWir bitten Sie, den obigen Betrag baldmöglichst zu überweisen. " +
      "Sollten Sie die Zahlung bereits veranlasst haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.\n\nMit freundlichen Grüßen\n{kuldo}\n{datum}",
  },
};
const DUNNING_LOCALE = { hu: "hu-HU", en: "en-GB", de: "de-DE" };
/* what a negative item is, in the letter's language (the page has no German texts) */
const DUNNING_KIND = {
  hu: { corrective: "helyesbítő számla", negative_invoice: "negatív számla", migrated: "átvett tétel", other: "egyéb tétel" },
  en: { corrective: "corrective invoice", negative_invoice: "negative invoice", migrated: "carried-over item", other: "other item" },
  de: { corrective: "Korrekturrechnung", negative_invoice: "Rechnung mit negativem Betrag", migrated: "übernommener Posten", other: "sonstiger Posten" },
};

const dunningSettings = () => ({ tetelek: "felszolithato", nyelv: "auto", nemet_orszagok: ["DE", "AT", "CH", "LI"], ...(S.meta?.dunning?.settings || {}) });

/* The letter's language: as set, or by the customer's country: Hungarian (HU), German
   (German-speaking countries, nemet_orszagok), English for everyone else */
function dunningLang(c) {
  const set = dunningSettings();
  if (DUNNING_TEXT[set.nyelv]) return set.nyelv;
  const country = String(c.country || "").toUpperCase();
  if (country ? country === CONFIG.homeCountry : (c.currency || "HUF") === "HUF") return "hu";
  return set.nemet_orszagok.map((x) => String(x).toUpperCase()).includes(country) ? "de" : "en";
}


/* ---------- the dunning log (auth service) ---------- */
let DUN_LOG = { byCustomer: new Map(), byItem: new Map() };
async function loadDunningLog() {
  if (!S.user) return;
  try {
    const { dunning } = await authCall("GET", "auth/api/dunning");
    const byCustomer = new Map(), byItem = new Map();
    for (const d of dunning) {   // newest first: the first one seen is the latest
      if (!byCustomer.has(d.customer)) byCustomer.set(d.customer, d);
      for (const i of d.items) if (!byItem.has(`${d.customer}:${i}`)) byItem.set(`${d.customer}:${i}`, d);
    }
    DUN_LOG = { byCustomer, byItem };
  } catch { /* no log: nothing to show */ }
}
const lastDunned = (c, r) => (r ? DUN_LOG.byItem.get(`${c.id}:${r.id}`) : DUN_LOG.byCustomer.get(c.id));
const dunnedText = (d) => t("dun.last", { date: F.date(isoDate(new Date(d.ts * 1000))), who: d.user_name || d.user });
/* "✉ 11. 20." under an item that was dunned (Kintlévőségek, customer page) */
const dunnedMark = (c, r) => { const d = lastDunned(c, r); return d ? `<span class="cell-sub dunned" title="${esc(dunnedText(d))}">✉ ${esc(F.date(isoDate(new Date(d.ts * 1000))))}</span>` : ""; };

/* ---------- templates ---------- */
let TEMPLATES = null;   // saved templates (own + shared), loaded when first needed
async function loadTemplates(force = false) {
  if (TEMPLATES && !force) return TEMPLATES;
  try { TEMPLATES = (await authCall("GET", "auth/api/templates")).templates; } catch { TEMPLATES = []; }
  return TEMPLATES;
}
/* the system template of a language: built-in text + config/felszolitas.toml */
const systemText = (lang) => ({ ...DUNNING_TEXT[lang], ...(S.meta?.dunning?.[lang] || {}) });
/* a template's text, in the letter's terms (a saved one takes the negative-items part from the system one) */
const templateText = (lang, tpl) => (tpl ? { ...systemText(lang), targy: tpl.subject, tetel_sor: tpl.line, szoveg: tpl.body } : systemText(lang));
const userDefault = (lang) => S.user?.default_templates?.[lang] ?? null;
const langName = (l) => t("dun.lang." + l);

/* The overdue items still owed (the popup's list), most overdue first */
function dunningItems(c) {
  return (c.recv || []).filter((r) => r.rest > 0 && r.late > 0).sort((a, b) => b.late - a.late);
}
const canDun = (c) => !!c && can("dunning") && feature("kintlevosegek") && dunningItems(c).length > 0;

/* The letter: items = the chosen items, withNegatives = also list the items in the customer's favour */
function dunningMail(c, { items = dunningItems(c), lang = dunningLang(c), tpl = null, withNegatives = true } = {}) {
  const loc = DUNNING_LOCALE[lang], text = templateText(lang, tpl);
  const fill = (s, vars) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const money = (v, cur) => { try { return new Intl.NumberFormat(loc, { style: "currency", currency: cur }).format(v); } catch { return `${v} ${cur}`; } };
  const date = (iso) => (iso ? new Intl.DateTimeFormat(loc, { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso + "T00:00:00")) : "–");
  const totals = new Map();
  for (const r of items) addTo(totals, r.cur, cents(r.rest));
  const lines = items.map((r) => fill(text.tetel_sor, { szam: r.id, kelt: date(r.date), esedekes: date(r.due), keses: r.late, osszeg: money(r.rest, r.cur) }));
  const kinds = DUNNING_KIND[lang];
  const negatives = withNegatives ? (c.recv || []).filter((r) => r.rest < 0)
    .map((r) => fill(text.negativ_sor, { szam: r.id, fajta: kinds[r.doc] || kinds.other, osszeg: money(r.rest, r.cur), kelt: date(r.date) })) : [];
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

/* "Felszólítás" button: data-dun = customer number; data-dun-item = only that item preselected */
const dunButton = (c, label = t("dun.button"), item = null) => (canDun(c)
  ? `<button type="button" class="dun-btn" data-dun="${esc(c.id)}"${item ? ` data-dun-item="${esc(item.id)}"` : ""}
      title="${esc(t("dun.hint", { name: c.name || c.id }))}">✉ ${esc(label)}</button>` : "");

/* ---------- the dunning popup ---------- */
async function openDunning(c, onlyItem = null) {
  await loadTemplates();
  const items = dunningItems(c);
  const negatives = (c.recv || []).filter((r) => r.rest < 0);
  const preset = (which) => new Set(items.map((r, i) => (which === "all" || (which === "dun" && r.dunnable) ? i : -1)).filter((i) => i >= 0));
  const st = {
    // from one row: that item; otherwise the dunnable ones (config: tetelek), or all if none is dunnable yet
    sel: onlyItem ? new Set(items.map((r, i) => (r.id === onlyItem ? i : -1)).filter((i) => i >= 0))
      : preset(dunningSettings().tetelek === "lejart" || !items.some((r) => r.dunnable) ? "all" : "dun"),
    lang: "auto", tpl: null, neg: negatives.length > 0,
  };
  const lang = () => (st.lang === "auto" ? dunningLang(c) : st.lang);
  const pickDefault = () => { const id = userDefault(lang()); st.tpl = TEMPLATES.find((x) => x.id === id && x.lang === lang()) || null; };
  pickDefault();
  const last = lastDunned(c);
  const d = openModal({ title: t("dun.title", { name: c.name || c.id, id: c.id }), cls: "dun-modal", html: `
    <div class="dun-meta"><span>${esc(t("dun.to"))}: <b>${c.email ? esc(c.email) : `<span class="delta-down">${esc(t("dun.noEmail"))}</span>`}</b></span>
      <span class="muted">${esc(last ? dunnedText(last) : t("dun.never"))}</span></div>
    <div class="dun-pick"><span class="set-label">${esc(t("dun.items"))}</span>
      <span class="seg"><button type="button" data-preset="dun">${esc(t("rv.age.dun"))}</button><button type="button" data-preset="all">${esc(t("dun.all"))}</button><button type="button" data-preset="none">${esc(t("dun.none"))}</button></span></div>
    <div class="table-wrap plain dun-items"><table><tbody>${items.map((r, i) => {
      const dd = lastDunned(c, r);
      return `<tr><td><input type="checkbox" data-i="${i}" id="dun-i${i}"></td><td><label for="dun-i${i}" class="mono">${esc(r.id)}</label></td>
        <td>${esc(F.date(r.due))}</td><td>${latePill(r)}${r.dunnable ? ` <span class="pill bad">${esc(t("rv.dunShort"))}</span>` : r.dunning_due ? ` <span class="muted">${esc(t("rv.dunFromShort", { d: F.date(r.dunning_due) }))}</span>` : ""}</td>
        <td class="muted">${dd ? `✉ ${esc(F.date(isoDate(new Date(dd.ts * 1000))))}` : ""}</td><td class="num">${esc(F.money(r.rest, r.cur))}</td></tr>`;
    }).join("")}</tbody></table></div>
    ${negatives.length ? `<label class="dun-check"><input type="checkbox" id="dun-neg"> ${esc(t("dun.withNeg", { n: negatives.length }))}</label>` : ""}
    <div class="dun-total" id="dun-total"></div>
    <div class="dun-opts">
      <label>${esc(t("dun.langLabel"))} <select id="dun-lang"><option value="auto"></option>${LANGS_DUN.map((l) => `<option value="${l}">${esc(langName(l))}</option>`).join("")}</select></label>
      <label>${esc(t("dun.tplLabel"))} <select id="dun-tpl"></select></label>
      <button type="button" class="link-btn" id="dun-edit">${esc(t("dun.editTpl"))}</button>
    </div>
    <div class="dun-preview" id="dun-preview"></div>
    <div class="dun-warn notice" id="dun-warn" hidden></div>
    <div class="modal-foot"><button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
      <button type="button" class="secondary" id="dun-copy">${esc(t("usr.copy").replace("Link", t("dun.text")))}</button>
      <button type="button" id="dun-open">✉ ${esc(t("usr.openMail", { app: t("mail." + mailClient()) }))}</button></div>` });
  const $d = (sel) => d.querySelector(sel);
  const chosen = () => items.filter((_, i) => st.sel.has(i));
  const mail = () => dunningMail(c, { items: chosen(), lang: lang(), tpl: st.tpl, withNegatives: st.neg });
  const draw = () => {
    d.querySelectorAll("[data-i]").forEach((x) => { x.checked = st.sel.has(+x.dataset.i); });
    if ($d("#dun-neg")) $d("#dun-neg").checked = st.neg;
    const tot = new Map(); for (const r of chosen()) addTo(tot, r.cur, cents(r.rest));
    $d("#dun-total").textContent = t("dun.selected", { n: F.num(st.sel.size), amount: [...tot].map(([cur, v]) => F.money(v / 100, cur)).join(" + ") || "–" });
    $d("#dun-lang").options[0].textContent = t("dun.langAuto", { lang: langName(dunningLang(c)) });
    $d("#dun-lang").value = st.lang;
    const list = TEMPLATES.filter((x) => x.lang === lang());
    const def = userDefault(lang());
    $d("#dun-tpl").innerHTML = `<option value="">${esc(t("dun.tplSystem"))}${def == null ? " ★" : ""}</option>` +
      list.map((x) => `<option value="${x.id}">${esc(x.name)}${x.shared ? ` · ${esc(t("tpl.shared"))}` : ""}${x.id === def ? " ★" : ""}</option>`).join("");
    $d("#dun-tpl").value = st.tpl ? String(st.tpl.id) : "";
    const m = mail();
    $d("#dun-preview").innerHTML = `<div class="dun-subject">${esc(m.subject)}</div><pre>${esc(m.body)}</pre>`;
    $d("#dun-open").disabled = $d("#dun-copy").disabled = st.sel.size === 0;
    const long = mailClient() !== "outlook" && encodeURIComponent(m.subject + m.body).length > 1900;
    $d("#dun-warn").hidden = !long;
    $d("#dun-warn").textContent = long ? t("dun.long") : "";
  };
  d.addEventListener("change", (e) => {
    if (e.target.dataset.i != null) { if (e.target.checked) st.sel.add(+e.target.dataset.i); else st.sel.delete(+e.target.dataset.i); }
    if (e.target.id === "dun-neg") st.neg = e.target.checked;
    if (e.target.id === "dun-lang") { st.lang = e.target.value; pickDefault(); }
    if (e.target.id === "dun-tpl") st.tpl = TEMPLATES.find((x) => String(x.id) === e.target.value) || null;
    draw();
  });
  d.addEventListener("click", async (e) => {
    const p = e.target.closest("[data-preset]");
    if (p) { st.sel = p.dataset.preset === "none" ? new Set() : preset(p.dataset.preset); draw(); return; }
    if (e.target.closest("#dun-edit")) {
      // the template editor, on top: the chosen saved template, or a copy of the system one
      openTemplateEditor(st.tpl || { name: t("tpl.copyName", { lang: langName(lang()) }), lang: lang(), ...fromSystem(lang()) }, async (id) => {
        await loadTemplates(true);
        st.tpl = TEMPLATES.find((x) => x.id === id) || null;
        if (st.tpl && st.tpl.lang !== lang()) st.lang = st.tpl.lang;
        draw();
      });
      return;
    }
    if (e.target.closest("#dun-copy")) { const m = mail(); await copyText(`${m.subject}\n\n${m.body}`); e.target.textContent = t("usr.copied"); return; }
    if (e.target.closest("#dun-open")) {
      const m = mail();
      openMail(m);
      try {
        await authCall("POST", "auth/api/dunning", { customer: c.id, items: chosen().map((r) => r.id), lang: lang(),
          template: st.tpl ? st.tpl.name : t("dun.tplSystem"), to: m.to });
        await loadDunningLog();
      } catch { /* the letter is open anyway */ }
      d.close();
      route();
    }
  });
  draw();
}
const LANGS_DUN = ["hu", "en", "de"];
const fromSystem = (lang) => { const x = systemText(lang); return { subject: x.targy, line: x.tetel_sor, body: x.szoveg }; };

/* ---------- the template editor (Beállítások › Levélsablonok, and from the dunning popup) ---------- */
function openTemplateEditor(tpl, onSaved = null) {
  const isNew = !tpl.id;
  const canDelete = !isNew && (tpl.mine || role() === "admin");
  // a sample customer for the preview, one that gets letters in the template's language if there is one
  const sampleFor = (lang) => S.customers.find((c) => dunningItems(c).length > 1 && dunningLang(c) === lang) || S.customers.find((c) => dunningItems(c).length) || S.customers[0];
  let sample = sampleFor(tpl.lang);
  const PH = ["vevo", "vevoszam", "tetelek", "osszesen", "negativ", "kuldo", "datum"], LINE_PH = ["szam", "kelt", "esedekes", "keses", "osszeg"];
  const d = openModal({ title: t(isNew ? "tpl.new" : "tpl.edit"), cls: "tpl-modal", html: `
    <div class="tpl-grid">
      <div class="tpl-form">
        <label>${esc(t("tpl.name"))}<input id="tpl-name" maxlength="80" value="${esc(tpl.name || "")}"></label>
        <div class="tpl-row"><label>${esc(t("dun.langLabel"))}<select id="tpl-lang">${LANGS_DUN.map((l) => `<option value="${l}"${l === tpl.lang ? " selected" : ""}>${esc(langName(l))}</option>`).join("")}</select></label>
          <label class="dun-check"><input type="checkbox" id="tpl-shared"${tpl.shared ? " checked" : ""}${!isNew && !tpl.mine ? " disabled" : ""}> ${esc(t("tpl.sharedLabel"))}</label>
          <label class="dun-check"><input type="checkbox" id="tpl-default"${!isNew && userDefault(tpl.lang) === tpl.id ? " checked" : ""}> ${esc(t("tpl.defaultLabel"))}</label></div>
        <label>${esc(t("tpl.subject"))}<input id="tpl-subject" maxlength="300" value="${esc(tpl.subject || "")}"></label>
        <label>${esc(t("tpl.line"))}<input id="tpl-line" maxlength="500" value="${esc(tpl.line || "")}"></label>
        <div class="ph">${LINE_PH.map((k) => `<button type="button" data-ph="{${k}}" data-for="tpl-line">{${k}}</button>`).join("")}</div>
        <label>${esc(t("tpl.body"))}<textarea id="tpl-body" rows="12" maxlength="8000">${esc(tpl.body || "")}</textarea></label>
        <div class="ph">${PH.map((k) => `<button type="button" data-ph="{${k}}">{${k}}</button>`).join("")}</div>
        <div class="muted set-hint">${esc(t("tpl.hint"))}</div>
      </div>
      <div><div class="set-label tpl-preview-title"></div><div class="dun-preview" id="tpl-preview"></div></div>
    </div>
    <div class="dun-warn notice bad" id="tpl-msg" hidden></div>
    <div class="modal-foot">${canDelete ? `<button type="button" class="link-btn danger" id="tpl-del">${esc(t("tpl.delete"))}</button>` : ""}
      <button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
      <button type="button" id="tpl-save">${esc(t("tpl.save"))}</button></div>` });
  const $d = (sel) => d.querySelector(sel);
  let lastField = $d("#tpl-body");
  const val = () => ({ name: $d("#tpl-name").value, lang: $d("#tpl-lang").value, subject: $d("#tpl-subject").value,
    line: $d("#tpl-line").value, body: $d("#tpl-body").value, shared: $d("#tpl-shared").checked });
  const draw = () => {
    const v = val();
    sample = sampleFor(v.lang);
    if (!sample) return;
    d.querySelector(".tpl-preview-title").textContent = t("tpl.preview", { name: sample.name || sample.id });
    const m = dunningMail(sample, { items: dunningItems(sample), lang: v.lang, tpl: v });
    $d("#tpl-preview").innerHTML = `<div class="dun-subject">${esc(m.subject)}</div><pre>${esc(m.body)}</pre>`;
  };
  d.addEventListener("focusin", (e) => { if (e.target.matches("#tpl-subject, #tpl-line, #tpl-body")) lastField = e.target; });
  d.addEventListener("input", draw);
  d.addEventListener("change", draw);
  d.addEventListener("click", async (e) => {
    const ph = e.target.closest("[data-ph]");
    if (ph) {   // insert the placeholder where the cursor was
      const f = ph.dataset.for ? $d("#" + ph.dataset.for) : lastField;
      const a = f.selectionStart ?? f.value.length, b = f.selectionEnd ?? a;
      f.value = f.value.slice(0, a) + ph.dataset.ph + f.value.slice(b);
      f.focus(); f.selectionStart = f.selectionEnd = a + ph.dataset.ph.length;
      draw();
      return;
    }
    const msg = (text) => { $d("#tpl-msg").textContent = text; $d("#tpl-msg").hidden = !text; };
    try {
      if (e.target.closest("#tpl-save")) {
        const v = val();
        const { id } = await authCall("POST", isNew ? "auth/api/templates" : `auth/api/templates/${tpl.id}`, v);
        const defs = { ...(S.user.default_templates || {}) };
        if ($d("#tpl-default").checked) defs[v.lang] = id; else if (defs[v.lang] === id) defs[v.lang] = null;
        await authCall("POST", "auth/api/me", { default_templates: defs });
        S.user.default_templates = defs;
        await loadTemplates(true);
        d.close();
        onSaved?.(id);
      }
      if (e.target.closest("#tpl-del") && confirm(t("tpl.deleteAsk", { name: tpl.name }))) {
        await authCall("POST", `auth/api/templates/${tpl.id}/delete`);
        await loadTemplates(true);
        d.close();
        onSaved?.(null);
      }
    } catch (err) { msg(authError(err)); }
  });
  draw();
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-dun]");
  if (!b) return;
  e.preventDefault();
  const c = S.byId.get(b.dataset.dun);
  if (c && canDun(c)) openDunning(c, b.dataset.dunItem || null);
});
