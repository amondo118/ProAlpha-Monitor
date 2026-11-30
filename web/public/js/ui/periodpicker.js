"use strict";

/* ---------- period picker (top bar) ----------
   ◀ [period] ▶ : the arrows move the whole selection by its own length (one
   quarter -> the next quarter, Jan–Mar -> Apr–Jun). The middle opens a panel:
   quick choices and saved periods on the left; on the right the scale (year …
   day) and a grid of its units. A click picks one unit, a second click on another
   unit makes a range; "Alkalmaz" applies it. The choice is remembered per browser. */

const PP = { open: false, scale: "month", anchor: null, from: null, to: null, picking: false };

/* The top-bar control: label + dates, arrows enabled for unit periods only */
function renderPeriodSelect() {
  const btn = $("#period-btn");
  if (!btn || !P) return;
  const dates = P.from === P.to ? fmtShort(P.from) : P.from.slice(0, 4) === P.to.slice(0, 4)
    ? `${fmtShort(P.from)} – ${fmtShort(P.to)}` : `${F.date(P.from)} – ${F.date(P.to)}`;
  // the dates only where the name doesn't already say them (quarter, month …; not day / week ranges)
  const showDates = !["day", "week"].includes(P.scale);
  btn.innerHTML = `<span class="pp-cal" aria-hidden="true"></span><b>${esc(P.short)}</b>${showDates ? `<span class="pp-dates">${esc(dates)}</span>` : ""}<span class="pp-caret" aria-hidden="true">▾</span>`;
  btn.title = `${t("per.title")}: ${F.date(P.from)} – ${F.date(P.to)}` +
    (P.prevFrom ? `\n${t("per.compare")}: ${F.date(P.prevFrom)} – ${F.date(P.prevTo)}` : "");
  for (const a of document.querySelectorAll("[data-pp]")) {
    // no stepping into a period that lies wholly in the future (there is no data there)
    a.disabled = !P.scale || (a.dataset.pp === "next" && unitShift(P.fromU, P.scale, P.units) > TODAY);
    a.setAttribute("aria-label", t(a.dataset.pp === "prev" ? "pp.prev" : "pp.next"));
    a.title = a.getAttribute("aria-label");
  }
  renderAmtSwitch();
  if (PP.open) renderPeriodPanel();
}

/* Move the selection by its own length */
function stepPeriod(dir) {
  if (!P.scale) return;
  const n = P.units * dir;
  applyPeriod(unitKey(P.scale, unitShift(P.fromU, P.scale, n), unitShift(P.toU, P.scale, n)));
}

function openPeriodPanel() {
  PP.open = true;
  PP.scale = P.scale || "month";
  PP.from = P.scale ? P.fromU : unitStart(P.from, PP.scale);
  PP.to = P.scale ? P.toU : unitStart(P.to, PP.scale);
  PP.anchor = PP.to;
  PP.picking = false;
  $("#period-btn").setAttribute("aria-expanded", "true");
  renderPeriodPanel();
  const panel = $("#period-panel");
  panel.hidden = false;
  // keep it on screen: shift left when it would run past the right edge
  panel.style.left = "0px";
  if (innerWidth > 720) {
    const over = panel.getBoundingClientRect().right - (innerWidth - 12);
    if (over > 0) panel.style.left = `${-over}px`;
  }
}
function closePeriodPanel() {
  PP.open = false;
  $("#period-panel").hidden = true;
  $("#period-btn")?.setAttribute("aria-expanded", "false");
}

/* The cells of the grid for the current scale and anchor: [{start, label, sub}] */
function panelCells() {
  const s = PP.scale, y = +PP.anchor.slice(0, 4);
  if (s === "day" || s === "week") return null;   // calendar instead
  if (s === "year") {
    const last = +unitStart(PP.anchor, "year").slice(0, 4);
    return Array.from({ length: 8 }, (_, i) => unitStart(`${last - 7 + i}-${pad(fiscalStart() + 1)}-01`, "year"));
  }
  const first = unitStart(PP.anchor, "year");   // the (fiscal) year the anchor is in
  const n = 12 / SCALE_MONTHS[s];
  return Array.from({ length: n }, (_, i) => unitShift(s === "month" ? `${y}-01-01` : first, s, i));
}
const fmtShort = (iso) => new Intl.DateTimeFormat(F.loc, { month: "short", day: "numeric" }).format(new Date(iso + "T00:00:00"));

function renderPeriodPanel() {
  const panel = $("#period-panel");
  const s = PP.scale;
  const [from, to] = PP.from <= PP.to ? [PP.from, PP.to] : [PP.to, PP.from];
  const state = (start) => {
    const cls = [];
    if (start === from || start === to) cls.push("edge");
    else if (start > from && start < to) cls.push("in");
    if (TODAY >= start && TODAY <= unitEnd(start, s)) cls.push("today");
    if (start > TODAY) cls.push("future");
    return cls.join(" ");
  };
  // navigation title and grid
  let nav, grid;
  const cells = panelCells();
  if (cells) {
    nav = s === "year" ? `${unitLabel(cells[0], "year")} – ${unitLabel(cells[cells.length - 1], "year")}`
      : s === "month" ? PP.anchor.slice(0, 4) : unitLabel(cells[0], "year");
    const cols = s === "month" ? 6 : s === "year" ? 4 : cells.length;
    grid = `<div class="pp-grid" style="grid-template-columns:repeat(${cols},1fr)">${cells.map((c) => {
      const label = s === "month" ? new Intl.DateTimeFormat(F.loc, { month: "short" }).format(new Date(c + "T00:00:00"))
        : s === "year" ? unitLabel(c, "year") : unitLabel(c, s).replace(/^\d{4}(\/\d\d)?\.? ?/, "");
      // the dates under the name (not for calendar years: "2026" says it all)
      const sub = s === "month" ? `${+c.slice(8)}–${+unitEnd(c, s).slice(8)}` : s === "year" && !fiscalStart() ? ""
        : `${fmtShort(c)} – ${fmtShort(unitEnd(c, s))}`;
      return `<button type="button" class="pp-cell ${state(c)}" data-unit="${c}">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ""}</button>`;
    }).join("")}</div>`;
  } else {
    // calendar of one month; in week mode a whole row (Monday–Sunday) is one unit
    const m0 = `${PP.anchor.slice(0, 7)}-01`;
    nav = F.monthYear(m0.slice(0, 7));
    const first = unitStart(m0, "week");
    const days = LANG === "hu" ? ["H", "K", "Sze", "Cs", "P", "Szo", "V"] : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
    let rows = "";
    for (let w = first; w <= unitEnd(m0, "month"); w = addDays(w, 7)) {
      const wk = isoWeek(w)[1];
      if (s === "week") {
        rows += `<button type="button" class="pp-week ${state(w)}" data-unit="${w}"><span class="pp-wn">${wk}</span>${Array.from({ length: 7 }, (_, i) => {
          const d = addDays(w, i);
          return `<span class="${d.slice(0, 7) !== m0.slice(0, 7) ? "out" : ""}">${+d.slice(8)}</span>`;
        }).join("")}</button>`;
      } else {
        rows += `<div class="pp-week-row"><span class="pp-wn">${wk}</span>${Array.from({ length: 7 }, (_, i) => {
          const d = addDays(w, i);
          return `<button type="button" class="pp-day ${state(d)}${d.slice(0, 7) !== m0.slice(0, 7) ? " out" : ""}" data-unit="${d}">${+d.slice(8)}</button>`;
        }).join("")}</div>`;
      }
    }
    grid = `<div class="pp-cal-grid"><div class="pp-week-head"><span class="pp-wn">${esc(t("pp.wk"))}</span>${days.map((d) => `<span>${d}</span>`).join("")}</div>${rows}</div>`;
  }
  // footer: the selection, the comparison, and what has data so far
  const cand = buildPeriod(unitKey(s, from, to));
  const units = unitCount(from, to, s);
  const running = cand.to > TODAY && cand.from <= TODAY;
  const chip = (key, label, on) => `<button type="button" class="pp-chip${on ? " on" : ""}" data-key="${esc(key)}">${esc(label)}</button>`;
  const saved = [...sharedPeriods().map((c) => [`s:${c.id}`, c.name]), ...CUSTOM_PERIODS.map((c) => [`c:${c.id}`, c.name])];
  panel.innerHTML = `
    <div class="pp-cols">
      <div class="pp-side">
        <div class="pp-h">${esc(t("pp.quick"))}</div>
        ${QUICK.map((q) => chip(quickKey(q), t(`pp.q.${q.replace(":", "_")}`), quickKey(q) === P.key)).join("")}
        ${saved.length ? `<div class="pp-h">${esc(t("pp.saved"))}</div>${saved.map(([k, n]) => chip(k, n, k === P.key)).join("")}` : ""}
        <a class="pp-manage" href="#settings">${esc(t("per.manage"))}</a>
      </div>
      <div class="pp-main">
        <div class="pp-h">${esc(t("pp.scale"))}</div>
        <div class="seg pp-scales" role="group">${SCALES.map((x) => `<button type="button" data-scale="${x}" aria-pressed="${x === s}">${esc(t("gran." + x))}</button>`).join("")}</div>
        <div class="pp-nav"><button type="button" class="pp-arrow" data-nav="-1" aria-label="${esc(t("pp.prev"))}">◀</button><b>${esc(nav)}</b>
          <button type="button" class="pp-arrow" data-nav="1" aria-label="${esc(t("pp.next"))}">▶</button><span class="muted pp-hint">${esc(t(PP.picking ? "pp.hintEnd" : "pp.hint"))}</span></div>
        ${grid}
      </div>
    </div>
    <div class="pp-foot">
      <div class="pp-sel"><b>${esc(F.date(cand.from))} – ${esc(F.date(cand.to))}</b> (${esc(t("pp.units", { n: units, unit: t(`pp.u.${s}${units === 1 ? "" : "s"}`) }))}${running ? `; ${esc(t("pp.dataTo", { d: F.date(TODAY) }))}` : ""})
        <br><span class="muted">${cand.prevFrom ? esc(t("pp.compare", { from: F.date(cand.prevFrom), to: F.date(cand.prevTo) })) : ""}</span></div>
      <button type="button" class="secondary" data-pp-act="save">${esc(t("pp.save"))}</button>
      <button type="button" class="secondary" data-pp-act="cancel">${esc(t("pp.cancel"))}</button>
      <button type="button" data-pp-act="apply">${esc(t("pp.apply"))}</button>
    </div>`;
}

/* Clicks inside the panel */
function onPeriodPanelClick(e) {
  const el = e.target.closest("button, a");
  if (!el) return;
  if (el.classList.contains("pp-manage")) { closePeriodPanel(); return; }
  if (el.dataset.key) { closePeriodPanel(); applyPeriod(el.dataset.key); return; }
  if (el.dataset.scale) {
    // keep the same moment in time in the new scale
    PP.scale = el.dataset.scale;
    PP.from = unitStart(PP.from, PP.scale);
    PP.to = unitStart(PP.to, PP.scale);
    PP.anchor = PP.to;
    PP.picking = false;
  } else if (el.dataset.nav) {
    const n = +el.dataset.nav, s = PP.scale;
    PP.anchor = s === "day" || s === "week" ? addMonthsIso(`${PP.anchor.slice(0, 7)}-01`, n)
      : s === "year" ? addMonthsIso(PP.anchor, 12 * 8 * n) : addMonthsIso(PP.anchor, 12 * n);
  } else if (el.dataset.unit) {
    // first click: one unit; second click: the other end of the range
    if (!PP.picking) { PP.from = PP.to = el.dataset.unit; PP.picking = true; }
    else { PP.to = el.dataset.unit; PP.picking = false; }
  } else if (el.dataset.ppAct === "cancel") { closePeriodPanel(); return; }
  else if (el.dataset.ppAct === "apply") {
    const [a, b] = PP.from <= PP.to ? [PP.from, PP.to] : [PP.to, PP.from];
    closePeriodPanel();
    applyPeriod(unitKey(PP.scale, a, b));
    return;
  } else if (el.dataset.ppAct === "save") {
    const [a, b] = PP.from <= PP.to ? [PP.from, PP.to] : [PP.to, PP.from];
    const name = (prompt(t("pp.savePrompt"), rangeLabel(PP.scale, a, b)) || "").trim();
    if (!name) return;
    const id = Date.now().toString(36);
    CUSTOM_PERIODS.push({ id, name: name.slice(0, 40), from: a, to: unitEnd(b, PP.scale) });
    saveJson("customPeriods", CUSTOM_PERIODS);
    closePeriodPanel();
    applyPeriod(`c:${id}`);
    return;
  }
  renderPeriodPanel();
}

(function setupPeriodPicker() {
  const ctl = $("#period-ctl");
  if (!ctl) return;
  ctl.addEventListener("click", (e) => {
    const step = e.target.closest("[data-pp]");
    if (step) { stepPeriod(step.dataset.pp === "next" ? 1 : -1); return; }
    if (e.target.closest("#period-btn")) { if (PP.open) closePeriodPanel(); else if (S.meta) openPeriodPanel(); return; }
    if (e.target.closest("#period-panel")) onPeriodPanelClick(e);
  });
  // outside click / Esc closes the panel
  document.addEventListener("mousedown", (e) => { if (PP.open && !e.target.closest("#period-ctl")) closePeriodPanel(); });
  document.addEventListener("keydown", (e) => { if (PP.open && e.key === "Escape") closePeriodPanel(); });
})();
