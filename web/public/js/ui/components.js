"use strict";

/* ---------- reusable bits ---------- */

const custLink = (c, text = c.name || c.id, cls = "") => `<a href="${customerHref(c.id)}"${cls ? ` class="${cls}"` : ""}>${esc(text)}</a>`;
const managerHref = (key) => `#manager?id=${encodeURIComponent(key)}`;
const pmLink = (key) => `<a href="${managerHref(key)}"${key === NONE ? ' class="muted"' : ""}>${esc(pmName(key))}</a>`;
const newBadge = (c) => (c.isNew ? `<span class="badge new">${esc(F.date(c.created))}</span>` : esc(F.date(c.created)));
/* Name with its SAP code on hover; an unknown code is shown as itself, marked. */
const codeLabel = (name, code) => (name
  ? `<span title="${esc(t("code", { code }))}">${esc(name)}</span>`
  : code ? `<span class="unknown-code" title="${esc(t("code.unknown"))}">${esc(code)}</span>` : "");
const days = (n) => (n == null ? "" : t("cust.days", { n }));

/* Filter controls; each writes its value to the URL parameter named in data-param. */
const fSearch = (param, phKey) =>
  `<input type="search" data-param="${param}" placeholder="${esc(t(phKey))}" value="${esc(current.params.get(param) || "")}" autocomplete="off">`;
const fSelect = (param, allKey, options) => {
  const v = current.params.get(param) || "";
  return `<select data-param="${param}"><option value="">${esc(t(allKey))}</option>${options.map(([val, label]) =>
    `<option value="${esc(val)}"${val === v ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
};
const fDate = (param, labelKey) =>
  `<label class="date-label">${esc(t(labelKey))} <input type="date" data-param="${param}" value="${esc(current.params.get(param) || "")}"></label>`;

/* A filter card + results area. `draw(host)` renders the results. */
function filteredView(main, filtersHtml, draw, exportFn, { outside = false } = {}) {
  main.innerHTML = `<section class="card"><div class="filters">${filtersHtml}
      <span class="spacer"></span>
      <button type="button" class="secondary" data-act="reset">${esc(t("f.reset"))}</button>
      ${can("export") ? `<button type="button" data-act="export">${esc(t("f.export"))}</button>` : ""}
    </div>${outside ? "" : '<div class="results"></div>'}</section>${outside ? '<div class="results" style="display:contents"></div>' : ""}`;
  const card = main.firstElementChild;
  const host = $(".results", main);
  viewUpdate = () => draw(host);
  let timer;
  card.addEventListener("input", (e) => {
    const el = e.target;
    if (!el.dataset.param) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      // e.g. choosing a range preset clears the custom from/to dates
      for (const other of (el.dataset.clears || "").split(",").filter(Boolean)) {
        setParams({ [other]: "" });
        const input = card.querySelector(`[data-param="${other}"]`);
        if (input) input.value = "";
      }
      setParams({ [el.dataset.param]: el.value.trim() });
      tablePage[current.view] = 0;
      viewUpdate();
    }, el.type === "search" ? 200 : 0);
  });
  card.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "reset") {
      card.querySelectorAll("[data-param]").forEach((el) => setParams({ [el.dataset.param]: "" }));
      tablePage[current.view] = 0;
      route(); // re-render, so every control shows its default again
    } else if (act === "export") exportFn();
  });
  viewUpdate();
}

/* ---------- column layout (per table, saved in this browser) ---------- */
/* {order: [keys], widths: {key: px}}. Widths are only stored once a column has
   been resized; until then the browser sizes the columns automatically. */
const MIN_COL = 60, NEW_COL = 140;
function loadLayout(id) {
  try { return JSON.parse(localStorage.getItem(`cols:${id}`)) || {}; } catch { return {}; }
}
function saveLayout(id, layout) {
  try {
    if (!layout.order?.length && !Object.keys(layout.widths || {}).length) localStorage.removeItem(`cols:${id}`);
    else localStorage.setItem(`cols:${id}`, JSON.stringify(layout));
  } catch { /* storage blocked: the layout just isn't remembered */ }
}
/* Columns in the saved order; columns the saved order doesn't know (e.g. the
   invoice columns once that export arrives) keep their place at the end. */
function layoutColumns(id, columns) {
  const order = loadLayout(id).order || [];
  const pos = (c) => { const i = order.indexOf(c.key); return i === -1 ? order.length + columns.indexOf(c) : i; };
  return [...columns].sort((a, b) => pos(a) - pos(b));
}

/* ---------- automatic column widths: worked out once from every row ----------
   With the browser's own (auto) layout the columns took the width of the rows on screen,
   so they jumped when paging, sorting or filtering. Here each column's width comes from its
   widest content among all the table's rows (the longest few strings, measured with the
   cells' fonts), once per table while the page is open; a later draw only lets a column grow
   (e.g. a filter cleared). Widths dragged by hand still win (column layout above). */
const AUTO_WIDTHS = {};   // table id -> {rows: how many it was worked out from, w: {key: px}}
const WRAP_MAX = 300, COL_PAD = 24 + 6;   // cell padding + a little room
let measureCtx = null;
function textWidth(text, font) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}
/* the lines a cell shows (a sub-line is its own line) and what they hold */
function cellLines(html) {
  return html.split(/<br\s*\/?>|(?=<span class="cell-sub)|(?=<div)/).map((part) => ({
    text: part.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(),
    bold: /<(b|strong)\b/.test(part), mono: /class="[^"]*\bmono\b/.test(part), extra: (part.match(/class="pill|class="ref/g) || []).length * 18 + (part.match(/<button/g) || []).length * 30,
  }));
}
/* Two widths per column: w (the widest content on one line) and min (what it can shrink to:
   text breaks between words, the header too; numbers, dates and codes never break).
   fitTable() uses them so a table fits its box without sideways scrolling. */
const NO_BREAK = /^[\d\s.,:/+\-−%()]*$/;   // numbers, dates, amounts: keep on one line
const SHRINK_TO = 110, SHRINK_TO_TIGHT = 64;   // a text column keeps at least this much (or its longest word)
const ARROW = 16;                              // the sort arrow after a header
const TIGHT_PAD = 12 + 2;                      // cell padding in a tight table (6px a side) + a little room
function autoWidths(id, columns, rows) {
  const prev = AUTO_WIDTHS[id];
  // once per table: again only when it has more rows than last time (e.g. a filter cleared)
  if (prev && rows.length <= prev.rows && columns.every((c) => prev.w[c.key])) return prev;
  const css = getComputedStyle(document.documentElement);
  const sans = css.getPropertyValue("--font").trim() || "sans-serif", mono = css.getPropertyValue("--font-mono").trim() || "monospace";
  const head = (s, sp = 0.77) => textWidth(s, `500 11px ${mono}`) + s.length * sp;   // mono 11px capitals, letter spacing
  const out = {}, min = {}, tight = {}, brk = {}, sorted = {}, sortedT = {};
  for (const c of columns) {
    // header: on one line, plus the sort arrow; at the least its longest word
    const label = String(c.label || "").toUpperCase();
    let w = head(label) + 18;
    // the narrowest header: its longest word, the sort arrow only after the last one
    // (the arrow is only on the sorted column: fitTable() adds room for it there)
    const ws = label.split(/\s+|(?<=[-/])/);
    const lastWord = (sp) => head(ws[ws.length - 1], sp) + ARROW;
    const headMin = Math.max(...ws.map((x) => head(x, 0.77))), headTight = Math.max(...ws.map((x) => head(x, 0.44)));
    sorted[c.key] = Math.ceil(Math.max(lastWord(0.77) + COL_PAD, 0)); sortedT[c.key] = Math.ceil(lastWord(0.44) + TIGHT_PAD);
    // the rows with the longest values (cheap), a few empty ones (the cell may show a note instead)
    // and the first rows: only these cells are built and measured
    const top = [], empty = [];
    for (const r of rows) {
      let n;
      try { n = String(c.value(r) ?? "").length; } catch { continue; }
      if (!n && empty.length < 3) empty.push(r);
      if (top.length < 8) { top.push([n, r]); continue; }
      let k = 0;
      for (let i = 1; i < 8; i++) if (top[i][0] < top[k][0]) k = i;
      if (n > top[k][0]) top[k] = [n, r];
    }
    let word = 0, content = 0, text = false;
    for (const r of [...top.map((x) => x[1]), ...empty, ...rows.slice(0, 30)]) {
      let html;
      try { html = c.html ? String(c.html(r) ?? "") : esc(c.value(r) ?? ""); } catch { continue; }
      for (const ln of cellLines(html)) {
        if (!ln.text) continue;
        const font = `${ln.bold ? 600 : 400} 13px ${ln.mono ? mono : sans}`;
        const lw = textWidth(ln.text, font) * 1.04 + ln.extra;
        w = Math.max(w, lw);
        content = Math.max(content, lw);
        if (!NO_BREAK.test(ln.text)) text = true;
        // a line may break at ordinary spaces (numbers group with no-break spaces), after a hyphen or slash
        for (const part of ln.text.split(/ +|(?<=[-/])/)) word = Math.max(word, textWidth(part, font) * 1.04 + ln.extra);
      }
    }
    w = Math.ceil(w + COL_PAD);
    if (c.wrap) w = Math.min(w, WRAP_MAX);
    out[c.key] = Math.max(MIN_COL, w, prev?.w[c.key] || 0);
    // text columns break between words; numbers, dates and codes keep their widest value whole
    const breaks = text && !c.num && !c.nowrap;
    min[c.key] = Math.min(out[c.key], Math.ceil(Math.max(MIN_COL, headMin + COL_PAD,
      breaks ? Math.max(word + COL_PAD, Math.min(out[c.key], SHRINK_TO)) : content + COL_PAD)));
    // tight: smaller padding, text down to its longest word, an amount's unit (Ft, nap) under the number
    // (12px text instead of 13px)
    const k = 12 / 13;
    tight[c.key] = Math.min(min[c.key], Math.ceil(Math.max(40, headTight + TIGHT_PAD,
      breaks ? Math.max(word * k + TIGHT_PAD, Math.min(out[c.key], SHRINK_TO_TIGHT)) : (c.num ? word : content) * k + TIGHT_PAD)));
    brk[c.key] = breaks || !!c.wrap;
  }
  return (AUTO_WIDTHS[id] = { rows: rows.length, w: out, min, tight, brk, sorted, sortedT });
}
/* Fit a table into its box, in steps: wide enough, every column gets its own width (the browser
   spreads the rest); narrower, text columns break into more lines, giving way in proportion to
   what they can spare; narrower still, the table goes tight (less padding, text down to its
   longest word). No column is ever hidden: only below every minimum (a phone) does it scroll. */
function fitTable(wrapEl, columns, auto, sortKey) {
  const table = wrapEl.querySelector("table"), cols = table?.querySelectorAll("col");
  if (!cols?.length || !wrapEl.clientWidth) return;
  const avail = wrapEl.clientWidth;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const ideal = columns.map((c) => auto.w[c.key] || NEW_COL);
  const normal = columns.map((c, i) => Math.min(ideal[i], Math.max(auto.min[c.key] || ideal[i], c.key === sortKey ? auto.sorted[c.key] : 0)));
  const isTight = sum(normal) > avail;
  // tight: the same widths less the padding saved, and the lower minimums
  const top = isTight ? ideal.map((x) => x - (COL_PAD - TIGHT_PAD)) : ideal;
  const low = isTight ? columns.map((c, i) => Math.min(top[i], Math.max(auto.tight[c.key] || top[i], c.key === sortKey ? auto.sortedT[c.key] : 0))) : normal;
  const need = sum(top) - avail, spare = sum(top) - sum(low);
  const w = need <= 0 ? top : top.map((x, i) => (spare > 0 ? x - (x - low[i]) * Math.min(1, need / spare) : x));
  table.classList.toggle("tight", isTight);
  cols.forEach((col, i) => { col.style.width = `${Math.floor(w[i])}px`; });
  table.style.width = need <= 0 ? "100%" : `${Math.max(avail, Math.ceil(sum(w.map(Math.floor))))}px`;
}

/* ---------- rows per page (per table, saved in this browser) ----------
   The slider at the top right of every table: 10, 25, 50, 100 or 200 rows a page. */
const PAGE_SIZES = [10, 25, 50, 100, 200];
function loadPageSize(id, fallback) {
  let n = null;
  try { n = +localStorage.getItem(`rows:${id}`); } catch { /* not remembered */ }
  return PAGE_SIZES.includes(n) ? n : fallback;
}
function savePageSize(id, n) {
  try { localStorage.setItem(`rows:${id}`, n); } catch { /* not remembered */ }
}
function pageSizePicker(id, size) {
  const i = Math.max(0, PAGE_SIZES.indexOf(size));
  return `<label class="rows-pick" title="${esc(t("t.rowsHint"))}"><span>${esc(t("t.rows"))}</span>
    <input type="range" min="0" max="${PAGE_SIZES.length - 1}" step="1" value="${i}" list="rows-ticks-${esc(id)}" data-rows
      aria-label="${esc(t("t.rowsHint"))}" aria-valuetext="${size}">
    <datalist id="rows-ticks-${esc(id)}">${PAGE_SIZES.map((_, k) => `<option value="${k}"></option>`).join("")}</datalist>
    <output>${size}</output></label>`;
}

/* Sortable, paged table. Columns: {key, label, value(r), html?(r), num?, wrap?, csv?(r), csvOnly?}
   Click a header to sort, drag a header to move the column, drag its right edge
   to resize (double-click the edge: automatic widths again). */
let dragKey = null, suppressSortClick = false;
function drawTable(host, opts) {
  const { rows, defaultSort, total = rows.length, totals = "", id = current.view, sortParam = "sort" } = opts;
  const pageSize = loadPageSize(id, opts.pageSize || CONFIG.pageSize);
  const layout = loadLayout(id);
  const columns = layoutColumns(id, opts.columns.filter((c) => !c.csvOnly));   // csvOnly: only in the CSV export
  const widths = layout.widths || {};
  const fixed = Object.keys(widths).length > 0;   // dragged by hand
  const auto = autoWidths(id, columns, rows);
  const sp = current.params.get(sortParam) || defaultSort;
  const desc = sp.startsWith("-");
  const col = columns.find((c) => c.key === sp.replace(/^-/, "")) || columns[0];
  const sorted = [...rows].sort((a, b) => {
    const x = col.value(a), y = col.value(b);
    if (x == null || x === "") return y == null || y === "" ? 0 : 1; // empty values last
    if (y == null || y === "") return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), F.loc, { numeric: true });
    return desc ? -c : c;
  });
  if (opts.group) {   // linked rows (e.g. an invoice and its credit) stay together, where the first of them sorts
    const groups = new Map(), out = [];
    for (const r of sorted) {
      const k = opts.group(r);
      if (!k) { out.push([r]); continue; }
      if (!groups.has(k)) { groups.set(k, [r]); out.push(groups.get(k)); } else groups.get(k).push(r);
    }
    if (opts.groupSort) for (const g of groups.values()) g.sort(opts.groupSort);
    sorted.splice(0, sorted.length, ...out.flat());
  }
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const page = Math.min(tablePage[id] || 0, pages - 1);
  const slice = sorted.slice(page * pageSize, (page + 1) * pageSize);
  const custom = fixed || (layout.order || []).length > 0;
  const widthOf = (c) => widths[c.key] || auto.w[c.key] || NEW_COL;
  const tableWidth = columns.reduce((s, c) => s + widthOf(c), 0);

  host.innerHTML = `
    <div class="table-meta"><span>${esc(t("t.count", { shown: F.num(rows.length), total: F.num(total) }))}${custom
      ? ` · <button type="button" class="link-btn" data-layout-reset>${esc(t("t.layoutReset"))}</button>` : ""}}</span><span class="meta-right"><span class="totals">${totals}</span>${
      rows.length > PAGE_SIZES[0] ? pageSizePicker(id, pageSize) : ""}</span></div>
    <div class="table-wrap"><table class="fixed" style="width:${fixed ? `${tableWidth}px` : `max(100%, ${tableWidth}px)`}">
      <colgroup>${columns.map((c) => `<col data-key="${c.key}" style="width:${widthOf(c)}px">`).join("")}</colgroup>
      <thead><tr>${columns.map((c) => `<th class="sortable${c.num ? " num" : ""}" data-key="${c.key}" draggable="true" title="${esc(t("t.colHint"))}"
        aria-sort="${c === col ? (desc ? "descending" : "ascending") : "none"}">${esc(c.label)}<span class="col-resize" data-key="${c.key}" aria-hidden="true"></span></th>`).join("")}</tr></thead>
      <tbody>${slice.length ? slice.map((r) => `<tr${opts.rowClass?.(r) ? ` class="${opts.rowClass(r)}"` : ""}>${columns.map((c) =>
        `<td class="${c.num ? "num" : ""}${auto.brk[c.key] ? " cell-wrap" : ""}">${c.html ? c.html(r) : esc(c.value(r))}</td>`).join("")}</tr>`).join("")
        : `<tr class="empty-row"><td colspan="${columns.length}">${esc(t("t.empty"))}</td></tr>`}</tbody>
    </table></div>
    ${pages > 1 ? `<div class="pager"><button type="button" class="secondary" data-page="-1"${page === 0 ? " disabled" : ""}>${esc(t("t.prev"))}</button>
      <span>${esc(t("t.page", { p: page + 1, n: pages }))}</span>
      <button type="button" class="secondary" data-page="1"${page >= pages - 1 ? " disabled" : ""}>${esc(t("t.next"))}</button></div>` : ""}`;

  const redraw = () => drawTable(host, opts);

  // fit the columns into the box, now and whenever the box changes width (hand-set widths stay)
  host._fit?.disconnect();
  if (!fixed) {
    const wrapEl = $(".table-wrap", host);
    let lastW = 0;
    const fit = () => {
      if (wrapEl.clientWidth === lastW || !wrapEl.isConnected) return;
      lastW = wrapEl.clientWidth;
      fitTable(wrapEl, columns, auto, col.key);
    };
    host._fit = new ResizeObserver(fit);
    fit();
    host._fit.observe(wrapEl);
  }

  // rows per page: the number follows the slider, the table redraws when it is let go;
  // the page that holds the first row shown so far stays open
  host.oninput = (e) => {
    const r = e.target.closest("[data-rows]");
    if (!r) return;
    const n = PAGE_SIZES[+r.value];
    r.nextElementSibling.nextElementSibling.textContent = n;
    r.setAttribute("aria-valuetext", n);
  };
  host.onchange = (e) => {
    const r = e.target.closest("[data-rows]");
    if (!r) return;
    const n = PAGE_SIZES[+r.value];
    savePageSize(id, n);
    tablePage[id] = Math.floor((page * pageSize) / n);
    redraw();
    $("[data-rows]", host)?.focus();
  };

  host.onclick = (e) => {
    if (e.target.closest("[data-layout-reset]")) { saveLayout(id, {}); redraw(); return; }
    if (e.target.closest(".col-resize") || suppressSortClick) return;
    const th = e.target.closest("th[data-key]");
    if (th) {
      const k = th.dataset.key;
      setParams({ [sortParam]: sp.replace(/^-/, "") === k && !desc ? "-" + k : k });
      tablePage[id] = 0;
      redraw();
      return;
    }
    const pg = e.target.closest("[data-page]");
    if (pg) {
      tablePage[id] = page + +pg.dataset.page;
      redraw();
      host.scrollIntoView({ block: "nearest" });
    }
  };

  /* Resize: drag the right edge of a header. The first resize freezes every
     column at its current width, then the dragged one follows the pointer. */
  host.ondblclick = (e) => {
    if (!e.target.closest(".col-resize")) return;
    saveLayout(id, { ...loadLayout(id), widths: {} });
    redraw();
  };
  host.onpointerdown = (e) => {
    const handle = e.target.closest(".col-resize");
    if (!handle || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const table = $("table", host), ths = [...table.querySelectorAll("thead th")];
    const w = {};
    for (const th of ths) w[th.dataset.key] = widths[th.dataset.key] || Math.ceil(th.getBoundingClientRect().width) + 1; // +1: no clipped headers
    let cg = $("colgroup", table);
    if (!cg) {
      cg = document.createElement("colgroup");
      cg.innerHTML = ths.map((th) => `<col data-key="${th.dataset.key}">`).join("");
      table.prepend(cg);
    }
    const apply = () => {
      for (const c of cg.children) c.style.width = `${w[c.dataset.key]}px`;
      table.classList.add("fixed");
      table.style.width = `${Object.values(w).reduce((a, b) => a + b, 0)}px`;
    };
    apply();
    const key = handle.dataset.key, startX = e.clientX, startW = w[key];
    ths.forEach((th) => { th.draggable = false; });
    document.body.classList.add("resizing");
    const move = (ev) => { w[key] = Math.max(MIN_COL, Math.round(startW + ev.clientX - startX)); apply(); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      document.body.classList.remove("resizing");
      ths.forEach((th) => { th.draggable = true; });
      saveLayout(id, { ...loadLayout(id), widths: w });
      // the pointer is released over a header: don't let that count as a sort click
      suppressSortClick = true;
      setTimeout(() => { suppressSortClick = false; redraw(); }, 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  /* Reorder: drag a header onto another; it lands before or after it,
     depending on which half of the target the pointer is over. */
  const clearMarks = () => host.querySelectorAll("th.drop-before, th.drop-after, th.dragging")
    .forEach((th) => th.classList.remove("drop-before", "drop-after", "dragging"));
  const side = (th, e) => (e.clientX > th.getBoundingClientRect().left + th.getBoundingClientRect().width / 2 ? "after" : "before");
  host.ondragstart = (e) => {
    const th = e.target.closest("th[data-key]");
    if (!th) return;
    dragKey = th.dataset.key;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragKey);
    th.classList.add("dragging");
  };
  host.ondragover = (e) => {
    const th = e.target.closest("th[data-key]");
    if (!th || !dragKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    host.querySelectorAll("th.drop-before, th.drop-after").forEach((x) => x.classList.remove("drop-before", "drop-after"));
    if (th.dataset.key !== dragKey) th.classList.add(`drop-${side(th, e)}`);
  };
  host.ondrop = (e) => {
    const th = e.target.closest("th[data-key]");
    if (!th || !dragKey) return;
    e.preventDefault();
    const keys = columns.map((c) => c.key).filter((k) => k !== dragKey);
    const at = keys.indexOf(th.dataset.key);
    if (at !== -1) {
      keys.splice(at + (side(th, e) === "after" ? 1 : 0), 0, dragKey);
      saveLayout(id, { ...loadLayout(id), order: keys });
    }
    dragKey = null;
    redraw();
  };
  host.ondragend = () => { dragKey = null; clearMarks(); };
  return sorted;
}

/* CSV that opens correctly in the user's Excel: ";" and decimal comma for Hungarian. */
function exportCsv(name, columns, rows) {
  if (!can("export")) return;   // the role may not export (the buttons are hidden too)
  const sep = F.decimalComma ? ";" : ",";
  const cell = (v) => {
    if (v == null) return "";
    if (typeof v === "number") return F.decimalComma ? String(v).replace(".", ",") : String(v);
    v = String(v);
    return /[";,\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  columns = columns.filter((c) => !c.noCsv);   // e.g. a button column
  const lines = [columns.map((c) => cell(c.csvLabel || c.label)).join(sep)];
  for (const r of rows) lines.push(columns.map((c) => cell(c.csv ? c.csv(r) : c.value(r))).join(sep));
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}_${TODAY}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* Horizontal bars. items: [{label (html), value, tip}]; fmt formats the value column. */
function hbars(items, fmt = (v) => F.num(v)) {
  const max = Math.max(...items.map((i) => i.value), 1);
  if (!items.length) return `<div class="empty-state">${esc(t("t.empty"))}</div>`;
  return `<div class="hbars">${items.map((i) => `
    <span class="name">${i.label}</span>
    <span class="track" data-tip="${esc(i.tip)}"><span class="fill" style="width:${(Math.max(0, i.value) / max) * 100}%"></span></span>
    <span class="val">${esc(fmt(i.value))}</span>`).join("")}</div>`;
}
const compactMoney = (v, cur) => { const p = F.compactParts(v, cur); return `${p.num} ${p.unit}`.trim(); };
/* A big KPI amount, shortened ("21,2 Mrd Ft"). Hover: always the exact amount first,
   then any extra lines (HUF value of a foreign amount, split by currency). */
function bigAmount(v, cur, extra = "") {
  const p = F.compactParts(v, cur);
  const tip = [F.money(v, cur), extra].filter(Boolean).join("\n");
  return `<span class="fx" data-tip="${esc(tip)}">${esc(p.num)}<span class="unit">${esc(p.unit)}</span></span>`;
}

function countBy(rows, keyFn) {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r) || ""; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p);
}

/* Top-rounded bar anchored to the baseline */
const barPath = (x, w, top, base, cls) => {
  const h = base - top, r = Math.min(4, w / 2, h);
  return h > 0 ? `<path class="${cls}" d="M${x},${base}V${top + r}q0,-${r} ${r},-${r}h${w - 2 * r}q${r},0 ${r},${r}V${base}Z"/>` : "";
};

/* ---------- warnings that name records: links to them ---------- */

/* A warning from meta.json: a plain string, or {text, refs} naming the customers,
   invoices or Ügyintézők it is about. */
const warnText = (w) => (typeof w === "string" ? w : w.text);
const warnRefs = (w) => (typeof w === "string" ? [] : w.refs || []);
/* The text without its trailing list of numbers when those are shown as links anyway */
function warnTitle(w) {
  const text = warnText(w), refs = warnRefs(w);
  const i = text.lastIndexOf(": ");
  return refs.length && i > 0 && text.slice(i + 2).startsWith(refs[0].id) ? text.slice(0, i) : text;
}
/* One record as a link: a customer opens its page, an invoice opens that day's invoices
   of its customer on the Sales tab (the invoice is in the list), an Ügyintéző their page. */
function refLink(r) {
  if (r.t === "art") return `<a class="ref" href="#article?id=${encodeURIComponent(r.id)}">${esc(r.id)}</a>`;
  if (r.t === "mgr") return `<a class="ref" href="${managerHref(r.id)}">${esc(r.id)}</a>`;
  if (r.t === "cust") {
    const c = S.byId.get(r.id);
    return c ? `<a class="ref" href="${customerHref(c.id)}" data-tip="${esc(c.name || "")}">${esc(r.id)}</a>`
      : `<span class="ref none" data-tip="${esc(t("ref.notInExport"))}">${esc(r.id)}</span>`;
  }
  if (r.t === "inv") {
    const c = r.c && S.byId.get(r.c);
    const tip = [`${t("col.invNumber")}: ${r.id}`, c ? `${c.name} (${c.id})` : r.c, r.d ? F.date(r.d) : "", r.cur || "",
      // exchange-rate warnings: what the export had in the two rate columns
      r.why ? `Valutaárf.: ${r.rate ?? "–"}` : "", r.note || ""].filter(Boolean).join("\n");
    if (!c) return `<span class="ref none" data-tip="${esc(tip)}">${esc(r.id)}</span>`;
    if (!r.d) return `<a class="ref" href="${customerHref(c.id)}" data-tip="${esc(tip)}">${esc(r.id)}</a>`;   // no date: its customer
    const q = new URLSearchParams({ cust: c.id, from: r.d, to: r.d, ...(r.cur ? { cur: r.cur } : {}), list: "inv" });
    return `<a class="ref" href="#sales?${q}" data-tip="${esc(tip)}">${esc(r.id)}</a>`;
  }
  return "";
}
const refList = (refs, limit = 60) => (refs.length
  ? `<div class="refs">${refs.slice(0, limit).map(refLink).join("")}${refs.length > limit ? `<span class="muted">+${F.num(refs.length - limit)}</span>` : ""}</div>` : "");

/* ---------- shared by several pages (kept out of the page files, so one broken page can't break another) ---------- */

const hufOf = (map) => (map.get("HUF") || 0) / 100;

/* Sales columns for customers and Ügyintézők: HUF and EUR separately (EUR shows
   its forint value on hover) and a total in forints of every currency (split on hover). */
function salesColumns(mixOf, { prev = null } = {}) {
  const one = (x, cur) => (mixOf(x).get(cur) || { v: 0, h: 0 });
  return [
    ...["HUF", "EUR"].map((cur) => ({ key: cur === "HUF" ? "ytdHUF" : "ytdEUR", label: t("mgr.col.ytd", { cur }), num: true,
      value: (x) => one(x, cur).v / 100 || null, csv: (x) => one(x, cur).v / 100,
      html: (x) => (one(x, cur).v ? fx(F.money(one(x, cur).v / 100, cur), cur, one(x, cur).h) : `<span class="muted">–</span>`) })),
    { key: "ytd", label: t("col.totalHuf"), num: true, value: (x) => mixHuf(mixOf(x)) / 100 || null, csv: (x) => mixHuf(mixOf(x)) / 100,
      html: (x) => (mixHuf(mixOf(x)) ? `<b>${tipWrap(esc(F.money(mixHuf(mixOf(x)) / 100, "HUF")), mixTip(mixOf(x)))}</b>` : `<span class="muted">–</span>`) },
    ...(prev ? [
      { key: "prev", label: t("mgr.col.prev"), num: true, value: (x) => mixHuf(prev(x)) / 100 || null, csv: (x) => mixHuf(prev(x)) / 100,
        html: (x) => (mixHuf(prev(x)) ? `<span class="muted">${tipWrap(esc(F.money(mixHuf(prev(x)) / 100, "HUF")), mixTip(prev(x)))}</span>` : `<span class="muted">–</span>`) },
      { key: "growth", label: t("col.growth"), num: true, value: (x) => (mixHuf(mixOf(x)) - mixHuf(prev(x))) / 100, csv: (x) => (mixHuf(mixOf(x)) - mixHuf(prev(x))) / 100,
        html: (x) => { const d = mixHuf(mixOf(x)) - mixHuf(prev(x)); return d ? `<span class="${d > 0 ? "delta-up" : "delta-down"}">${esc((d > 0 ? "+" : "") + F.money(d / 100, "HUF"))}</span>` : `<span class="muted">0</span>`; } },
      { key: "change", label: t("sales.col.change"), num: true,
      value: (x) => (mixHuf(prev(x)) ? (mixHuf(mixOf(x)) - mixHuf(prev(x))) / Math.abs(mixHuf(prev(x))) : null),
      html: (x) => changeHtml(mixHuf(mixOf(x)), mixHuf(prev(x))) }] : []),
  ];
}

/* A change against the previous period. With a currency, hovering shows how much it is:
   the difference and the previous amount (a, b in cents by default: scale 100). */
const changeTip = (a, b, cur, scale = 100) => (cur && b ? t("chg.tip", {
  diff: `${a >= b ? "+" : ""}${F.money((a - b) / scale, cur)}`, prev: F.money(b / scale, cur) }) : "");
const deltaAttrs = (a, b, cur, scale) => `class="${a >= b ? "delta-up" : "delta-down"}${cur ? " fx" : ""}"${cur ? ` data-tip="${esc(changeTip(a, b, cur, scale))}"` : ""}`;
const changeHtml = (a, b, cur = "", scale = 100) => (b ? `<span ${deltaAttrs(a, b, cur, scale)}>${esc(F.signedPct((a - b) / Math.abs(b)))}</span>` : "–");

/* A sensible time breakdown for the length of the range */
function autoGran(from, to) {
  const days = daysBetween(from, to) + 1;
  return days <= 45 ? "day" : days <= 120 ? "week" : days <= 800 ? "month" : days <= 2000 ? "quarter" : "year";
}

/* Currencies: HUF first, then by number of invoices (amounts in different
   currencies can't be compared, so they never decide the order). */
function currencyOrder() {
  const n = new Map();
  for (const i of S.invoices) n.set(i.cur, (n.get(i.cur) || 0) + 1);
  return [...n.entries()].sort((a, b) => (b[0] === "HUF") - (a[0] === "HUF") || b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}
