"use strict";

/* ---------- routing & URL state ---------- */

const VIEWS = ["overview", "sales", "managers", "receivables", "customers", "customer", "manager", "articles", "article", "nav", "drafts", "status", "help", "settings", "tickets", "tools"];
const TABS = ["overview", "sales", "customers", "articles", "managers", "receivables", "drafts", "nav"];
/* Modules: each one a work area with its own tab bar and colour (data-module on <html>,
   css/style.css). The shared pages (customer, article, help, settings…) open in the current one. */
const MODULES = [
  { id: "finance", pages: ["receivables", "drafts", "nav"] },
  { id: "sales", pages: ["overview", "sales", "customers", "articles", "managers"] },
];
const DETAIL_OF = { customer: "customers", manager: "managers", article: "articles" };
const moduleOfView = (v) => MODULES.find((m) => m.pages.includes(DETAIL_OF[v] || v))?.id || null;
/* a tab the role may see and that has data */
const tabVisible = (v) => viewOn(v) && can("page:" + v) && (v !== "receivables" || S.hasReceivables) && (v !== "articles" || S.hasArticles)
  && (v !== "nav" || S.hasNav) && (v !== "drafts" || S.hasDrafts);
const modulePages = (id) => (MODULES.find((m) => m.id === id)?.pages || []).filter(tabVisible);
const visibleModules = () => MODULES.filter((m) => modulePages(m.id).length).map((m) => m.id);
const remembered = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };
let currentModule = remembered("module") || "sales";
/* The page a module opens on: the one last used there, else its first tab */
function moduleStart(id) {
  const pages = modulePages(id), last = remembered("modpage." + id);
  return pages.includes(last) ? last : pages[0];
}
function setModule(id) {
  currentModule = id;
  document.documentElement.dataset.module = id;
  remember("module", id);
}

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
  // no address yet: the module and page used last
  if (!location.hash.slice(1)) {
    const mods = visibleModules(), mod = mods.includes(currentModule) ? currentModule : mods[0];
    const start = mod && moduleStart(mod);
    if (start) { location.replace(`#${start}`); return; }
  }
  current = parseHash();
  // a tab switches to its module; a customer, article or other shared page stays in the current one
  const mod = DETAIL_OF[current.view] ? null : moduleOfView(current.view);
  if (mod) {
    setModule(mod);
    remember("modpage." + mod, current.view);
  } else if (!visibleModules().includes(currentModule) && visibleModules().length) setModule(visibleModules()[0]);
  else setModule(currentModule);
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
