"use strict";

/* ---------- routing & URL state ---------- */

const VIEWS = ["overview", "sales", "managers", "receivables", "customers", "customer", "manager", "articles", "article", "nav", "drafts", "status", "help", "settings", "tickets", "tools"];
const TABS = ["overview", "sales", "customers", "articles", "managers", "receivables", "drafts", "nav"];
let current = { view: "overview", params: new URLSearchParams() };
let viewUpdate = null;
const tablePage = {};

function parseHash() {
  const [path, qs] = location.hash.slice(1).split("?");
  return { view: VIEWS.includes(path) ? path : "overview", params: new URLSearchParams(qs || "") };
}

function setParams(updates) {
  for (const [k, v] of Object.entries(updates)) {
    if (v === "" || v == null) current.params.delete(k);
    else current.params.set(k, v);
  }
  const qs = current.params.toString();
  history.replaceState(null, "", `#${current.view}${qs ? "?" + qs : ""}`);
}

/* Views register themselves (views/*.js). A view whose file failed to load, or
   that throws while drawing, only breaks its own page: the menu and the other
   pages keep working, and the error is listed on the ⚠ page. */
const VIEW_RENDER = {}, VIEW_FEATURE = {};
const VIEW_CAN = { status: "status" };   // pages only some roles open (core/session.js)
function registerView(name, render, feature = null) {
  VIEW_RENDER[name] = render;
  if (feature) VIEW_FEATURE[name] = feature;
}
/* Optional parts switched in config/funkciok.toml (via meta.json); on unless set to false */
const feature = (name) => S.meta?.features?.[name] !== false;
const viewOn = (v) => !!VIEW_RENDER[v] && (!VIEW_FEATURE[v] || feature(VIEW_FEATURE[v]));
const UI_ERRORS = [];   // [{where, message}] shown on the ⚠ page
function noteError(where, err) {
  console.error(where, err);
  if (!UI_ERRORS.some((e) => e.where === where)) UI_ERRORS.push({ where, message: String(err?.message || err) });
}
const errorCard = (where) => `<section class="card"><div class="notice bad">${esc(t("err.part"))}</div>
  <div class="card-foot">${esc(where)} · <a href="#status">${esc(t("nav.status"))}</a></div></section>`;
/* A card that draws itself in isolation: an error shows an error card in its place */
function safeCard(where, fn) {
  try { return fn(); } catch (e) { noteError(where, e); return errorCard(where); }
}

let lastRoute = "";
function route() {
  if (!S.meta) return;
  current = parseHash();
  renderTabs();
  // Browser tab title: the open part of the site (customer and Ügyintéző pages set their own name)
  document.title = current.view === "overview" ? t("app.title") : `${t("nav." + current.view)} – ${t("app.title")}`;
  const main = $("#view");
  main.innerHTML = "";
  viewUpdate = null;
  try {
    if (!viewOn(current.view)) throw new Error(t("err.unavailable"));
    // a tab (or its detail page) the role may not see: to the first one it may
    const page = { customer: "customers", manager: "managers", article: "articles" }[current.view] || current.view;
    if (TABS.includes(page) && !can("page:" + page)) {
      const first = TABS.find((v) => can("page:" + v) && viewOn(v));
      if (first && first !== current.view) { location.replace(`#${first}`); return; }
      if (!first) { main.innerHTML = `<section class="card"><div class="notice">${esc(t("auth.noPages"))}</div></section>`; return; }
    }
    if (VIEW_CAN[current.view] && !can(VIEW_CAN[current.view])) main.innerHTML = `<section class="card"><div class="notice">${esc(t("auth.noRight"))}</div></section>`;
    else VIEW_RENDER[current.view](main);
  } catch (e) {
    noteError(`view: ${current.view}`, e);
    main.innerHTML = errorCard(t("nav." + current.view));
  }
  // a new page starts at the top; re-rendering the same page (language, resize) keeps the position
  const where = `${current.view}?${current.params.get("id") || ""}`;
  if (where !== lastRoute) window.scrollTo(0, 0);
  lastRoute = where;
  showWelcome();
}

const customerHref = (id) => `#customer?id=${encodeURIComponent(id)}`;
