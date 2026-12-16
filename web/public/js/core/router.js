"use strict";

/* ---------- routing & URL state ---------- */

const VIEWS = ["overview", "sales", "managers", "receivables", "customers", "customer", "manager", "articles", "article", "nav", "drafts", "status", "help", "settings", "tickets", "tools",
  "users", "templates", "roles", "mail", "modules"];
const TABS = ["overview", "sales", "customers", "articles", "managers", "receivables", "drafts", "nav"];
/* Modules: each one a work area with its own tab bar and colour (data-module on <html>,
   css/style.css). The shared pages (customer, article, help, settings…) open in the current one.
   Eszközök (tools) and Control sit at the bottom of the menu, in that order, for everyone
   who may open one of their pages (tools need no permission). Control is the administration: its tabs follow a permission each (CONTROL_CAN), so a role
   sees the module only if it may open one of them. The order of the modules and of the tabs,
   and the module a role starts in, are set on Control › Modulok (S.user.layout; auth service). */
const MODULES = [
  { id: "finance", pages: ["receivables", "drafts", "nav"] },
  { id: "sales", pages: ["overview", "sales", "customers", "articles", "managers"] },
  { id: "tools", pages: ["tools"] },
  { id: "control", pages: ["users", "roles", "templates", "mail", "status", "tickets", "modules"] },
];
const CONTROL_CAN = { users: "invite", roles: "roles", templates: "dunning", mail: "mail", status: "status", tickets: "tickets", modules: "modules" };
const DETAIL_OF = { customer: "customers", manager: "managers", article: "articles" };
const moduleOfView = (v) => MODULES.find((m) => m.pages.includes(DETAIL_OF[v] || v))?.id || null;
/* a tab the role may see and that has data */
const FREE_PAGES = ["tools"];   // no data, no permission needed
const tabVisible = (v) => viewOn(v) && (FREE_PAGES.includes(v) || (CONTROL_CAN[v] ? (!!S.user || v === "status") && can(CONTROL_CAN[v]) : can("page:" + v)))
  && (v !== "receivables" || S.hasReceivables) && (v !== "articles" || S.hasArticles) && (v !== "nav" || S.hasNav) && (v !== "drafts" || S.hasDrafts);
/* the saved order first, then the rest in the code's order (unknown ids are ignored) */
const layout = () => S.user?.layout || {};
const byOrder = (list, order = []) => [...list].sort((a, b) => ((order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999)) || list.indexOf(a) - list.indexOf(b));
const FIXED_MODULES = ["tools", "control"];   // always at the bottom, in this order
const moduleIds = () => [...byOrder(MODULES.map((m) => m.id).filter((m) => !FIXED_MODULES.includes(m)), layout().modules), ...FIXED_MODULES];
const allModulePages = (id) => byOrder(MODULES.find((m) => m.id === id)?.pages || [], layout().pages?.[id]);
const modulePages = (id) => allModulePages(id).filter(tabVisible);
const visibleModules = () => moduleIds().filter((m) => modulePages(m).length);
const remembered = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };
let currentModule = remembered("module");
/* the module to be in when none is remembered (or it can't be opened): the role's start module, else the first one */
function homeModule() {
  const mods = visibleModules(), start = layout().start?.[S.user?.role];
  return mods.includes(currentModule) ? currentModule : mods.includes(start) ? start : mods[0];
}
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

/* Addresses are #module/page?params (e.g. #finance/receivables). The short #page form (old
   bookmarks, links in e-mails and in the code) still works: route() writes the full form back. */
function parseHash() {
  const [path, qs] = location.hash.slice(1).split("?");
  const parts = path.split("/"), mod = parts.length > 1 && MODULES.some((m) => m.id === parts[0]) ? parts[0] : null;
  const view = parts[parts.length - 1];
  return { mod, view: VIEWS.includes(view) ? view : "overview", params: new URLSearchParams(qs || "") };
}
const pageHref = (view, mod = currentModule, qs = "") => `#${mod ? mod + "/" : ""}${view}${qs ? "?" + qs : ""}`;

function setParams(updates) {
  for (const [k, v] of Object.entries(updates)) {
    if (v === "" || v == null) current.params.delete(k);
    else current.params.set(k, v);
  }
  const qs = current.params.toString();
  history.replaceState(null, "", pageHref(current.view, currentModule, qs));
}

/* Views register themselves (views/*.js). A view whose file failed to load, or
   that throws while drawing, only breaks its own page: the menu and the other
   pages keep working, and the error is listed on the ⚠ page. */
const VIEW_RENDER = {}, VIEW_FEATURE = {};
const VIEW_CAN = { status: "status", users: "invite", roles: "roles", templates: "dunning", mail: "mail", modules: "modules" };   // pages only some roles open (core/session.js)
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
    const mod = homeModule(), start = mod && moduleStart(mod);
    if (start) { location.replace(pageHref(start, mod)); return; }
  }
  current = parseHash();
  closeModuleMenu();   // e.g. the back button while it is open (ui/chrome.js)
  // a tab switches to its module; a customer, article or other shared page opens in the module of
  // the address, else in the current one (so does a Control page the role doesn't have as a tab,
  // e.g. one's own reports)
  const mod = DETAIL_OF[current.view] ? null : moduleOfView(current.view);
  if (mod && modulePages(mod).includes(current.view)) {
    setModule(mod);
    remember("modpage." + mod, current.view);
  } else setModule(current.mod && visibleModules().includes(current.mod) ? current.mod : homeModule() || currentModule || "sales");
  // the full address in the bar (no new history entry)
  const full = pageHref(current.view, currentModule, current.params.toString());
  if (location.hash !== full) history.replaceState(null, "", full);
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
      if (first && first !== current.view) { location.replace(pageHref(first, moduleOfView(first))); return; }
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
