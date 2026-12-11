"use strict";

/* ---------- ProAlpha táblázat-igazító: the logic, no DOM ----------
   An Excel range (copied as tab-separated text) -> text aligned with spaces for a
   proALPHA position text (monospace, at most N characters a line; 91 = Courier New 9 pt).
   Ported unchanged from the standalone tablazat-igazito.html; the page is views/tools.js.
   Tests: web/tests/aligner_test.js */

const ALIGN = (() => {
  const NUM_RE = /^-?[\d\s .,]+(\s?(€|Ft|HUF|%|db|pcs))?$/;

  // Excel clipboard TSV with quoted multi-line cells (Alt+Enter) -> rows of equal length
  function parseTsv(raw) {
    const rows = [];
    let row = [], cell = "", inQuotes = false;
    raw = raw.replace(/\r\n?/g, "\n");
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (inQuotes) {
        if (c === '"') {
          if (raw[i + 1] === '"') { cell += '"'; i++; } else { inQuotes = false; }
        } else { cell += c; }
      } else if (c === '"' && cell === "") { inQuotes = true; }
      else if (c === "\t") { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else { cell += c; }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    while (rows.length && rows[rows.length - 1].join("").trim() === "") rows.pop();
    let n = 0;
    rows.forEach((r) => { if (r.length > n) n = r.length; });
    return rows.map((r) => {
      const out = [];
      for (let k = 0; k < n; k++) out.push(((r[k] || "").split("\n").map((s) => s.trim()).join("\n")).trim());
      return out;
    });
  }

  const toTsv = (rows) => rows.map((r) => r.map((c) => (/[\n\t"]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join("\t")).join("\n");

  /* The columns: natural width, longest words, numeric or not. With keepWidths the
     previous columns keep their on/off, width and alignment. unnamed(i): a column's name without a header. */
  function analyze(rows, hasHeader, old, keepWidths, unnamed) {
    const n = rows.length ? rows[0].length : 0, cols = [];
    for (let i = 0; i < n; i++) {
      let natural = 0, longestWord = 1, longestValue = "", dataMax = 0, dataNatural = 0, headerWord = 0, longestDataWord = 0;
      const data = [];
      rows.forEach((r, ri) => {
        const v = r[i], isHead = hasHeader && ri === 0;
        v.split("\n").forEach((line) => {
          if (line.length > natural) natural = line.length;
          if (!isHead && line.length > dataNatural) dataNatural = line.length;
          line.split(/ +/).forEach((w) => {
            if (w.length > longestWord) longestWord = w.length;
            if (isHead && w.length > headerWord) headerWord = w.length;
            if (!isHead && w.length > longestDataWord) longestDataWord = w.length;
          });
        });
        if (!isHead && v !== "") {
          data.push(v);
          if (v.length > dataMax) dataMax = v.length;
          if (v.length > longestValue.length) longestValue = v;
        }
      });
      const isNumeric = data.length > 0 && data.every((v) => NUM_RE.test(v));
      const minWidth = Math.max(isNumeric ? dataMax : 0, longestWord, 1);
      const name = (hasHeader && rows.length ? rows[0][i].replace(/\n/g, " ") : "") || unnamed(i);
      const prev = keepWidths && old[i];
      cols.push({
        include: prev ? prev.include : true,
        width: prev ? prev.width : natural || 1,
        align: prev ? prev.align : "auto",
        isNumeric, natural: Math.max(natural, 1), minWidth, dataNatural, headerWord, longestDataWord, name, longestValue,
      });
    }
    return cols;
  }

  // Frame: left edge, separator between columns, right edge.
  // "none": spaces only; "cols": inner | lines; "grid": inner + outer | lines.
  function layout(frame, gapN) {
    if (frame === "cols") return { left: "", inner: " | ", right: "", framed: true };
    if (frame === "grid") return { left: "| ", inner: " | ", right: " |", framed: true };
    return { left: "", inner: " ".repeat(gapN), right: "", framed: false };
  }

  function totalWidth(cols, L) {
    let w = 0, k = 0;
    cols.forEach((c) => { if (c.include) { w += c.width; k++; } });
    return k ? L.left.length + w + L.inner.length * (k - 1) + L.right.length : 0;
  }

  // start position (in characters) of an included column
  function colStart(cols, L, i) {
    let pos = L.left.length;
    for (let k = 0; k < i; k++) if (cols[k].include) pos += cols[k].width + L.inner.length;
    return pos;
  }

  // Shrink in phases, widest column first, until the row fits:
  // 1) header wraps on word boundaries, 2) text columns down to 20 chars,
  // 3) text columns down to their longest word (header words kept whole),
  // 4) last resort: header words may break.
  function autoFit(cols, max, L) {
    cols.forEach((c) => { c.width = c.natural; });
    const phases = [
      (c) => Math.max(c.dataNatural, c.headerWord, 1),
      (c) => (c.isNumeric ? c.width : Math.max(c.longestDataWord, c.headerWord, Math.min(c.dataNatural, 20), 1)),
      (c) => (c.isNumeric ? c.width : Math.max(c.longestDataWord, c.headerWord, 1)),
      (c) => (c.isNumeric ? Math.max(c.dataNatural, 1) : Math.max(c.longestDataWord, 1)),
    ];
    phases.forEach((target) => {
      let guard = 5000;
      while (totalWidth(cols, L) > max && guard-- > 0) {
        let best = -1, bestW = -1;
        cols.forEach((c, i) => { if (c.include && c.width > target(c) && c.width > bestW) { best = i; bestW = c.width; } });
        if (best < 0) break;
        cols[best].width--;
      }
    });
  }

  function wrap(text, width) {
    const out = [];
    text.split("\n").forEach((para) => {
      if (para === "") { out.push(""); return; }
      let line = "";
      para.split(/ +/).forEach((word) => {
        while (word.length > width) {           // hard-break words longer than the column
          if (line) { out.push(line); line = ""; }
          out.push(word.slice(0, width)); word = word.slice(width);
        }
        if (!line) line = word;
        else if (line.length + 1 + word.length <= width) line += " " + word;
        else { out.push(line); line = word; }
      });
      out.push(line);
    });
    return out.length ? out : [""];
  }

  function pad(s, w, right) {
    const p = w - s.length;
    if (p <= 0) return s;
    return right ? " ".repeat(p) + s : s + " ".repeat(p);
  }

  /* The output lines. o: {L, hasHeader, separator, skipEmpty, rowLines} */
  function buildLines(rows, cols, o) {
    const L = o.L;
    const skipEmpty = o.skipEmpty || o.rowLines;   // row lines replace blank spacer rows
    const active = [];
    cols.forEach((c, i) => { if (c.include) active.push(i); });
    if (!active.length) return [];
    const joinRow = (parts) => {
      const s = L.left + parts.join(L.inner) + L.right;
      return L.right ? s : s.replace(/\s+$/, "");
    };
    // horizontal rule: same template as a row, spaces -> '-', '|' -> '+'
    const hline = (L.left + active.map((i) => pad("", cols[i].width)).join(L.inner) + L.right).replace(/ /g, "-").replace(/\|/g, "+");
    const blank = joinRow(active.map((i) => pad("", cols[i].width)));
    const lines = [];
    if (L.left) lines.push(hline);                       // top border in full-grid mode
    rows.forEach((r, ri) => {
      const isHeader = o.hasHeader && ri === 0;
      const empty = active.every((i) => r[i] === "");
      if (empty) { if (!skipEmpty) lines.push(L.framed ? blank : ""); return; }
      const cells = active.map((i) => wrap(r[i], cols[i].width));
      let h = 0;
      cells.forEach((c) => { if (c.length > h) h = c.length; });
      for (let ln = 0; ln < h; ln++) {
        lines.push(joinRow(active.map((i, k) => {
          const c = cols[i], v = cells[k][ln] || "";
          const right = c.align === "right" || (c.align === "auto" && c.isNumeric);
          return pad(v, c.width, right);
        })));
      }
      if ((isHeader && o.separator) || (!isHeader && o.rowLines)) lines.push(hline);
    });
    // bottom border in full-grid mode; a trailing rule is not repeated
    if (L.left && lines[lines.length - 1] !== hline) lines.push(hline);
    return lines;
  }

  return { NUM_RE, parseTsv, toTsv, analyze, layout, totalWidth, colStart, autoFit, wrap, pad, buildLines };
})();
