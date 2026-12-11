"use strict";

/* ---------- Eszközök (the wrench in the top bar): for everyone, no data needed ----------
   ProAlpha táblázat-igazító: an Excel range -> text aligned with spaces for a proALPHA
   position text. The logic is tools/aligner-core.js (unchanged from the standalone tool);
   this is its page. Settings are remembered per browser; the pasted range only while the
   page is open (it survives re-rendering, e.g. a language switch). */

/* Made-up sample in the shape of a real offer table: two-line headers, spacer rows, € prices */
const AL_SAMPLE = [
  ["Nr.", "Product type", "Dimensions", "Quantity (trays)", "EXW price EUR/pcs+VAT\nPP", "EXW price EUR/pcs+VAT\nPP-TPE", "EXW price EUR/pcs+VAT\nPC", "Tooling cost Eur+VAT"],
  ["1.", "TR40 A100, A102, A104, A106", "1200x800x150mm", "500", "21,40 €", "39,90 €", "64,00 €", "18 900,00 €"],
  ["", "", "", "", "", "", "", ""],
  ["2.", "TR40 A110, A112", "1200x800x150mm", "320", "21,40 €", "39,90 €", "64,00 €", "18 900,00 €"],
  ["", "", "", "", "", "", "", ""],
  ["3.", "TR60 B200", "1200x1000x200mm", "250", "27,50 €", "52,30 €", "91,20 €", "21 400,00 €"],
  ["", "", "", "", "", "", "", ""],
  ["4.", "TR60 B210 (2400db/ hó)", "1600x1200x200mm", "250", "33,10 €", "68,70 €", "112,80 €", "24 800,00 €"],
];
const AL_KEY = "pa-table-aligner-settings";
const AL = { input: null, rows: [], cols: [], example: true };   // kept while the page is open

function renderTools(main) {
  main.innerHTML = `
    <section class="card al">
      <div class="card-head al-head"><div><h2>${esc(t("al.title"))}</h2><div class="sub">${esc(t("al.sub"))}</div></div>
        <span id="al-pill" class="pill ok"></span></div>
      <h3 class="al-h">${esc(t("al.settings"))}</h3>
      <div class="al-row">
        <label>${esc(t("al.max"))} <input id="al-max" type="number" min="20" max="250" value="91"></label>
        <label>${esc(t("al.gap"))} <input id="al-gap" type="number" min="1" max="6" value="2"></label>
        <label><input id="al-head" type="checkbox" checked> ${esc(t("al.headerRow"))}</label>
        <label><input id="al-skip" type="checkbox"> ${esc(t("al.skipEmpty"))}</label>
      </div>
      <div class="al-row">
        <label>${esc(t("al.frame"))} <select id="al-frame">
          <option value="none">${esc(t("al.frame.none"))}</option><option value="cols">${esc(t("al.frame.cols"))}</option>
          <option value="grid">${esc(t("al.frame.grid"))}</option></select></label>
        <label><input id="al-sep" type="checkbox" checked> ${esc(t("al.separator"))}</label>
        <label><input id="al-lines" type="checkbox"> ${esc(t("al.rowLines"))}</label>
      </div>
      <p class="al-hint">${esc(t("al.settingsHint"))}</p>
    </section>
    <section class="card al">
      <div class="al-bar"><h3 class="al-h">${esc(t("al.in"))}</h3>
        <div class="al-row"><span id="al-example" class="tag">${esc(t("al.example"))}</span>
          <button type="button" class="secondary" id="al-clear">${esc(t("al.clear"))}</button>
          <button type="button" class="secondary" id="al-sample">${esc(t("al.loadSample"))}</button></div></div>
      <textarea id="al-input" class="al-input" spellcheck="false" aria-label="${esc(t("al.in"))}"></textarea>
      <p class="al-hint">${esc(t("al.inHint"))}</p>
    </section>
    <section class="card al">
      <div class="al-bar"><h3 class="al-h">${esc(t("al.cols"))}</h3>
        <button type="button" class="secondary" id="al-fit">${esc(t("al.fit"))}</button></div>
      <div class="al-cols"><table class="al-table">
        <thead><tr><th>${esc(t("al.col.on"))}</th><th>${esc(t("al.col.name"))}</th><th>${esc(t("al.col.width"))}</th><th>${esc(t("al.col.align"))}</th><th>${esc(t("al.col.full"))}</th></tr></thead>
        <tbody id="al-colbody"></tbody></table></div>
      <p class="al-hint">${esc(t("al.colsHint"))}</p>
    </section>
    <section class="card al">
      <div class="al-bar"><h3 class="al-h">${esc(t("al.out"))}</h3>
        <div class="al-row"><span id="al-copymsg" role="status"></span>
          <button type="button" id="al-copy">${esc(t("al.copy"))}</button></div></div>
      <div class="al-sheet"><div class="al-track" id="al-track">
        <div class="al-ruler" id="al-ruler"></div>
        <div class="al-limit" id="al-limit"><span id="al-limitlabel">91</span></div>
        <pre id="al-out" class="al-out"></pre>
      </div></div>
      <textarea id="al-outtext" class="al-outtext" tabindex="-1" aria-hidden="true"></textarea>
      <p class="al-hint">${esc(t("al.outHint"))}</p>
    </section>`;
  alStart(main);
}

function alStart(root) {
  const el = (id) => root.querySelector("#al-" + id);
  const inputEl = el("input"), outEl = el("out"), rulerEl = el("ruler");
  const num = (id, def) => { const v = parseInt(el(id).value, 10); return isNaN(v) ? def : v; };
  const L = () => ALIGN.layout(el("frame").value, num("gap", 2));
  const unnamed = (i) => t("al.unnamed", { n: i + 1 });
  let chW = 0;   // width of one character of the sheet, in px (measured once per page)

  // ---------- settings (per browser) ----------
  try {
    const s = JSON.parse(localStorage.getItem(AL_KEY) || "null");
    if (s) {
      if (s.maxChars) el("max").value = s.maxChars;
      if (s.gap) el("gap").value = s.gap;
      el("head").checked = s.headerRow !== false;
      el("sep").checked = s.separator !== false;
      el("skip").checked = !!s.skipEmpty;
      el("lines").checked = !!s.rowLines;
      if (s.frame) el("frame").value = s.frame;
    }
  } catch { /* storage unavailable */ }
  function saveSettings() {
    try {
      localStorage.setItem(AL_KEY, JSON.stringify({ maxChars: num("max", 91), gap: num("gap", 2), headerRow: el("head").checked,
        separator: el("sep").checked, skipEmpty: el("skip").checked, rowLines: el("lines").checked, frame: el("frame").value }));
    } catch { /* storage unavailable */ }
  }

  const analyze = (keep) => { AL.cols = ALIGN.analyze(AL.rows, el("head").checked, AL.cols, keep, unnamed); };
  const autoFit = () => ALIGN.autoFit(AL.cols, num("max", 91), L());
  const lines = () => ALIGN.buildLines(AL.rows, AL.cols, { L: L(), hasHeader: el("head").checked, separator: el("sep").checked,
    skipEmpty: el("skip").checked, rowLines: el("lines").checked });

  function charWidthPx() {
    if (chW) return chW;
    const probe = document.createElement("span");
    probe.className = "al-probe";
    probe.textContent = "0".repeat(100);
    el("track").appendChild(probe);
    chW = probe.getBoundingClientRect().width / 100 || 8;
    probe.remove();
    return chW;
  }

  function render() {
    const max = num("max", 91), tw = ALIGN.totalWidth(AL.cols, L()), out = lines();
    const tooLong = out.filter((l) => l.length > max).length;
    outEl.innerHTML = out.map((l) => (l.length > max ? esc(l.slice(0, max)) + `<span class="over">${esc(l.slice(max))}</span>` : esc(l))).join("\n");
    el("outtext").value = out.join("\r\n");
    const pill = el("pill");
    pill.textContent = t("al.width", { w: tw, max }) + (tooLong ? ` · ${t("al.tooLong", { n: tooLong })}` : "");
    pill.className = "pill " + (tw > max ? "bad" : "ok");
    const trackWidth = Math.max(max, tw) + 6;   // the sheet: at least the limit + margin
    el("track").style.width = trackWidth + "ch";
    el("limit").style.left = max + "ch";
    el("limitlabel").textContent = max;
    renderRuler(trackWidth);
    renderColTable();
  }

  function renderRuler(trackWidth) {
    const lay = L(), ch = charWidthPx(), px = (n) => (n * ch).toFixed(2) + "px";
    let html = "", pos = lay.left.length, k = 0;
    for (let x = 10; x < trackWidth; x += 10) html += `<span class="al-tick" style="left:${px(x)}">${x}</span>`;
    AL.cols.forEach((c, i) => {
      if (!c.include) return;
      html += `<div class="al-band ${k % 2 ? "b" : "a"}" style="left:${px(pos)};width:${px(c.width)}" title="${esc(c.name)}">${esc(c.name)}</div>`;
      html += `<div class="al-handle" data-col="${i}" style="left:${px(pos + c.width)}" title="${esc(t("al.drag"))}"></div>`;
      pos += c.width + lay.inner.length; k++;
    });
    rulerEl.innerHTML = html;
  }

  function renderColTable() {
    let k = 0;
    const opt = (v, label, cur) => `<option value="${v}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
    el("colbody").innerHTML = AL.cols.map((c, i) => {
      const band = c.include ? (k++ % 2 ? "b" : "a") : "off";
      return `<tr>
        <td><input type="checkbox" data-col="${i}" class="inc"${c.include ? " checked" : ""} aria-label="${esc(t("al.col.onLabel"))}"></td>
        <td class="al-name"><span class="al-swatch ${band}"></span>${el("head").checked
          ? `<input type="text" data-col="${i}" class="hd" value="${esc(c.name)}" aria-label="${esc(t("al.col.nameLabel"))}">` : esc(c.name)}</td>
        <td><input type="number" min="1" max="200" data-col="${i}" class="wid" value="${c.width}" aria-label="${esc(t("al.col.width"))}"></td>
        <td><select data-col="${i}" class="al-align" aria-label="${esc(t("al.col.align"))}">
          ${opt("auto", t(c.isNumeric ? "al.align.autoRight" : "al.align.autoLeft"), c.align)}${opt("left", t("al.align.left"), c.align)}${opt("right", t("al.align.right"), c.align)}
        </select></td>
        <td class="al-num">${esc(t("al.chars", { n: c.natural }))}</td></tr>`;
    }).join("");
  }

  function loadFromInput(refit) {
    const oldCount = AL.cols.length;
    AL.input = inputEl.value;
    AL.rows = ALIGN.parseTsv(inputEl.value);
    const n = AL.rows.length ? AL.rows[0].length : 0;
    const keep = !refit && n === oldCount;
    analyze(keep);
    if (!keep) autoFit();
    render();
  }

  // ---------- events ----------
  let pasted = false;
  const example = (on) => { AL.example = on; el("example").hidden = !on; };
  inputEl.addEventListener("paste", () => { pasted = true; example(false); });
  inputEl.addEventListener("input", () => { loadFromInput(pasted); pasted = false; example(false); });
  el("sample").addEventListener("click", () => { inputEl.value = ALIGN.toTsv(AL_SAMPLE); example(true); loadFromInput(true); });
  el("clear").addEventListener("click", () => { inputEl.value = ""; example(false); loadFromInput(true); inputEl.focus(); });
  el("fit").addEventListener("click", () => { autoFit(); render(); });
  ["max", "gap"].forEach((id) => el(id).addEventListener("change", () => { saveSettings(); autoFit(); render(); }));
  ["head", "sep", "skip", "lines"].forEach((id) => el(id).addEventListener("change", () => { saveSettings(); analyze(true); render(); }));
  el("frame").addEventListener("change", () => { saveSettings(); autoFit(); render(); });

  el("colbody").addEventListener("change", (e) => {
    const x = e.target, i = +x.dataset.col;
    if (isNaN(i)) return;
    if (x.classList.contains("inc")) { AL.cols[i].include = x.checked; autoFit(); }
    else if (x.classList.contains("wid")) { const v = parseInt(x.value, 10); if (v > 0) AL.cols[i].width = v; }
    else if (x.classList.contains("al-align")) { AL.cols[i].align = x.value; }
    else if (x.classList.contains("hd")) {
      AL.rows[0][i] = x.value.trim();
      inputEl.value = ALIGN.toTsv(AL.rows);
      AL.input = inputEl.value;
      analyze(true); autoFit();
    }
    render();
  });

  // ruler: drag a column's right edge
  let drag = null;
  rulerEl.addEventListener("pointerdown", (e) => {
    const h = e.target.closest(".al-handle");
    if (!h) return;
    const i = +h.dataset.col;
    drag = { col: i, start: ALIGN.colStart(AL.cols, L(), i), ch: charWidthPx() };
    h.classList.add("dragging");
    rulerEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  rulerEl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const rect = rulerEl.getBoundingClientRect();
    const w = Math.max(1, Math.round((e.clientX - rect.left) / drag.ch) - drag.start);
    if (w !== AL.cols[drag.col].width) {
      AL.cols[drag.col].width = w;
      render();
      rulerEl.querySelector(`.al-handle[data-col="${drag.col}"]`)?.classList.add("dragging");
    }
  });
  const endDrag = () => { drag = null; };
  rulerEl.addEventListener("pointerup", endDrag);
  rulerEl.addEventListener("pointercancel", endDrag);

  // copy (Windows line ends, as proALPHA expects)
  el("copy").addEventListener("click", () => {
    const text = el("outtext").value, msg = el("copymsg");
    const done = (ok) => {
      msg.className = ok ? "al-ok" : "al-bad";
      msg.textContent = t(ok ? "al.copied" : "al.copyFailed");
      setTimeout(() => { msg.textContent = ""; }, 4000);
    };
    const fallback = () => {
      try { el("outtext").select(); done(document.execCommand("copy")); }
      catch {
        const range = document.createRange(); range.selectNodeContents(outEl);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        done(false);
      }
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), fallback);
    else fallback();
  });

  // ---------- start: the last range while the page is open, else the sample ----------
  const keep = AL.input != null;
  inputEl.value = keep ? AL.input : ALIGN.toTsv(AL_SAMPLE);
  example(keep ? AL.example : true);
  if (keep && AL.cols.length) { AL.rows = ALIGN.parseTsv(inputEl.value); analyze(true); render(); }
  else loadFromInput(true);
}

registerView("tools", renderTools, "eszkozok");
