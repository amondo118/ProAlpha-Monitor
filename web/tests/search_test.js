// Tests of the forgiving search (web/public/js/core/search.js). Run: node web/tests/search_test.js
const fs = require("fs"); const vm = require("vm");
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(require("path").join(__dirname, "../public/js/core/search.js"), "utf8") + "\n;this.searchKey=searchKey;this.searchWords=searchWords;this.searchMatch=searchMatch;this.searchRank=searchRank;", ctx);
const { searchKey, searchWords, searchMatch, searchRank } = ctx;
const cust = (o) => ({ ...o, key: searchKey(o.id, o.name, o.term, o.tax, o.vat, o.city) });
const cs = [
  cust({ id: "3000095", name: "A.A.P. Kft.", term: "AAP" }),
  cust({ id: "3000096", name: "A-B Kft", tax: "12345678-2-13", vat: "HU12345678" }),
  cust({ id: "3000097", name: "Szabó és Társa Bt.", city: "Győr" }),
  cust({ id: "3000098", name: "Gépgyár Zrt.", vat: "HU87654321" }),
  cust({ id: "3000099", name: "ProForm Hungária Kft." }),
  cust({ id: "3000100", name: "Szamos Fémipari Zrt." }),
  cust({ id: "0003000101", name: "Pro Form Trade GmbH" }),
];
const find = (q) => cs.filter((c) => searchMatch(searchWords(q), c.key)).map((c) => c.name);
const cases = [
  ["aap", ["A.A.P. Kft."]], ["A.A.P.", ["A.A.P. Kft."]], ["ab kft", ["A-B Kft", "Szabó és Társa Bt."]], ["a.b.", ["A-B Kft", "Szabó és Társa Bt."]],   // "ab" is also inside "Szabó"; the ranking puts A-B first
  ["szabo", ["Szabó és Társa Bt."]], ["gepgyar", ["Gépgyár Zrt."]], ["gyor", ["Szabó és Társa Bt."]],
  ["proform", ["ProForm Hungária Kft.", "Pro Form Trade GmbH"]], ["pro form", ["ProForm Hungária Kft.", "Pro Form Trade GmbH"]],
  ["kft szamos", ["Szamos Fémipari Zrt."]], ["szamos kft", ["Szamos Fémipari Zrt."]], ["femipari szamos", ["Szamos Fémipari Zrt."]],
  ["12345678213", ["A-B Kft"]], ["12345678-2-13", ["A-B Kft"]], ["HU12345678", ["A-B Kft"]], ["12345678", ["A-B Kft"]],
  ["87654321", ["Gépgyár Zrt."]], ["3000101", ["Pro Form Trade GmbH"]], ["0003000101", ["Pro Form Trade GmbH"]], ["003000095", ["A.A.P. Kft."]],
];
let bad = 0;
for (const [q, want] of cases) { const got = find(q); const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", JSON.stringify(q).padEnd(18), "→", got.join(" | ")); }
const rank = (q) => cs.filter((c) => searchMatch(searchWords(q), c.key)).map((c) => [searchRank(q, c.id, c.name, c.term), c.name]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
console.log("rank 'pro':", rank("pro").join(" | "));
console.log("rank '3000095':", rank("3000095").join(" | "));
console.log(bad ? `${bad} FAILED` : "ALL OK");
console.log("rank 'ab kft':", rank("ab kft").join(" | "));
console.log("rank 'a.b.':", rank("a.b.").join(" | "));
console.log("rank 'szamos':", rank("szamos").join(" | "));
if (rank("ab kft")[0] !== "A-B Kft" || rank("pro")[0] !== "ProForm Hungária Kft.") { console.log("RANK FAIL"); process.exitCode = 1; }
if (bad) process.exitCode = 1;
