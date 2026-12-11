// Tests of the ProAlpha táblázat-igazító logic (web/public/js/tools/aligner-core.js). Run: node web/tests/aligner_test.js
const fs = require("fs"); const vm = require("vm"); const assert = require("assert");
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(require("path").join(__dirname, "../public/js/tools/aligner-core.js"), "utf8") + "\n;this.ALIGN=ALIGN;", ctx);
const A = ctx.ALIGN;
let n = 0;
const test = (name, fn) => { fn(); n++; };
const run = (tsv, o = {}) => {
  const opt = { max: 91, gap: 2, frame: "none", hasHeader: true, separator: true, skipEmpty: false, rowLines: false, ...o };
  const rows = A.parseTsv(tsv), L = A.layout(opt.frame, opt.gap);
  const cols = A.analyze(rows, opt.hasHeader, [], false, (i) => `${i + 1}. oszlop`);
  A.autoFit(cols, opt.max, L);
  return { rows, cols, L, lines: A.buildLines(rows, cols, { L, ...opt }) };
};

test("Excel TSV: quoted cells with Alt+Enter, doubled quotes, CRLF, trailing empty rows", () => {
  const rows = A.parseTsv('a\t"két\r\nsor"\tc\r\n"x ""y"""\t\t3\r\n\t\t\r\n');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows)), [["a", "két\nsor", "c"], ['x "y"', "", "3"]]);
  assert.strictEqual(A.toTsv(rows), 'a\t"két\nsor"\tc\n"x ""y"""\t\t3');
});

test("numbers align right, text left; header rule", () => {
  const { lines } = run("Név\tÁr\nTálca\t1 200,50 €\nNagy tálca\t29,70 €");
  assert.deepStrictEqual(Array.from(lines), [
    "Név                 Ár",
    "----------------------",   // the rule fills the gaps too (as in the original)
    "Tálca       1 200,50 €",
    "Nagy tálca     29,70 €",
  ]);
});

test("too wide: shrinks the widest text column to fit, wraps at word boundaries", () => {
  const long = "nagyon hosszú termékmegnevezés amely biztosan nem fér el egy sorban sehogy sem";
  const { lines } = run(`Nr.\tMegnevezés\tÁr\n1.\t${long}\t12,00 €`, { max: 40 });
  assert.ok(lines.every((l) => l.length <= 40), lines.join("\n"));
  assert.strictEqual(lines.join(" ").replace(/\s+/g, " ").includes("nagyon hosszú"), true);
  assert.ok(lines.length > 3);
});

test("frames: column lines and full grid (ASCII only)", () => {
  const cols = run("A\tB\n1\t2", { frame: "cols" }).lines;
  assert.deepStrictEqual(Array.from(cols), ["A | B", "--+--", "1 | 2"]);
  const grid = run("A\tB\n1\t2", { frame: "grid" }).lines;
  assert.deepStrictEqual(Array.from(grid), ["+---+---+", "| A | B |", "+---+---+", "| 1 | 2 |", "+---+---+"]);
});

test("spacer rows kept, left out, or replaced by row lines", () => {
  const tsv = "A\tB\n1\t2\n\t\n3\t4";
  assert.deepStrictEqual(Array.from(run(tsv).lines), ["A  B", "----", "1  2", "", "3  4"]);
  assert.deepStrictEqual(Array.from(run(tsv, { skipEmpty: true }).lines), ["A  B", "----", "1  2", "3  4"]);
  assert.deepStrictEqual(Array.from(run(tsv, { rowLines: true }).lines), ["A  B", "----", "1  2", "----", "3  4", "----"]);
});

test("words longer than the column are cut; widths and starts", () => {
  assert.deepStrictEqual(Array.from(A.wrap("abcdefgh ij", 3)), ["abc", "def", "gh", "ij"]);
  const { cols, L } = run("Egy\tKettő\n1\t2");
  assert.strictEqual(A.totalWidth(cols, L), 3 + 2 + 5);
  assert.strictEqual(A.colStart(cols, L, 1), 5);
});

console.log(`aligner: ${n} tests OK`);
