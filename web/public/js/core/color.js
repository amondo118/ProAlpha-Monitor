"use strict";

/* ---------- module colours set on Control › Modulok (S.user.layout.colors) ----------
   The admin picks one colour per module; only its hue and (capped) chroma are kept. Every
   token is made at a fixed OKLCH lightness per theme, like the built-in module colours
   (css/style.css), so any choice stays readable in the light, grey and dark themes and
   matches the other modules. The CSS is kept in this browser too, so index.html applies it
   before the page draws. */

const MOD_CHROMA_MAX = 0.11;
/* the built-in colours (light theme), as in css/style.css */
const MOD_DEFAULT_COLOR = { finance: "#006c62", sales: "#315c92", tools: "#57612d", control: "#4f5c6d" };
/* [token, lightness, share of the chosen chroma, chroma cap] per theme (from the sales colours) */
const MOD_TOKENS = {
  light: [["accent", 0.471, 1], ["accent-hover", 0.41, 0.9], ["accent-soft", 0.951, 0.24, 0.024], ["band", 0.471, 1]],
  dark: [["accent", 0.801, 0.89], ["accent-hover", 0.857, 0.73], ["accent-soft", 0.29, 0.4], ["band", 0.329, 0.61]],
  grey: [["accent", 0.829, 0.8], ["accent-hover", 0.877, 0.62], ["accent-soft", 0.451, 0.41], ["band", 0.401, 0.7]],
};

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function hexToOklch(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => srgbToLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(a, bb), H: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}
function oklchToRgb(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(linToSrgb);
}
/* the colour at L, H with chroma C, or less if C is outside sRGB */
function oklchToHex(L, C, H) {
  const outside = (rgb) => rgb.some((v) => v < -1e-4 || v > 1 + 1e-4);
  let rgb = oklchToRgb(L, C, H);
  if (outside(rgb)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (outside(oklchToRgb(L, mid, H))) hi = mid; else lo = mid; }
    rgb = oklchToRgb(L, lo, H);
  }
  return "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
}

/* {light: {accent, accent-hover, accent-soft, band}, dark: {…}, grey: {…}} from one colour */
function moduleTokens(hex) {
  const { C, H } = hexToOklch(hex), c = Math.min(C, MOD_CHROMA_MAX);
  return Object.fromEntries(Object.entries(MOD_TOKENS).map(([theme, list]) =>
    [theme, Object.fromEntries(list.map(([k, L, share, cap = 1]) => [k, oklchToHex(L, Math.min(c * share, cap), H)]))]));
}

/* Pastel palette offered on Control › Modulok: ten hues 30–45° apart at one soft chroma (0.075),
   stored as the light-theme accent (L 0.471). In the dark and grey themes they come out as
   pastels; in the light theme as muted, deeper shades, so the white band text stays readable
   (contrast ≥ 7:1). Rose and peach sit away from the red / amber of the warnings. */
const MOD_PALETTE = [["rose", "#7c495d"], ["peach", "#7e4d37"], ["sand", "#715625"], ["olive", "#5a602c"], ["sage", "#3a6744"],
  ["mint", "#1d695d"], ["teal", "#13676f"], ["sky", "#2f6081"], ["lavender", "#535685"], ["plum", "#6b4e78"]];
/* two module colours a reader could mix up: hues closer than 25° (greys: chroma < 0.04) */
function similarColors(a, b) {
  const x = hexToOklch(a), y = hexToOklch(b);
  const gx = x.C < 0.04, gy = y.C < 0.04;
  if (gx || gy) return gx && gy;   // two greys look alike; a grey and a colour don't
  const d = Math.abs(x.H - y.H) % 360;
  return Math.min(d, 360 - d) < 25;
}

const MOD_HEX = /^#[0-9a-f]{6}$/;
/* `html:root` outranks the stylesheet's own module rules wherever this <style> sits */
function moduleColorCss(colors = {}) {
  const vars = (x) => `--accent: ${x.accent}; --accent-hover: ${x["accent-hover"]}; --accent-soft: ${x["accent-soft"]}; --bar: ${x.accent}; --band: ${x.band};`;
  return Object.entries(colors).filter(([id, hex]) => /^[a-z_]+$/.test(id) && MOD_HEX.test(hex)).map(([id, hex]) => {
    const tk = moduleTokens(hex), sel = `html:root[data-module="${id}"]`, dot = `.mod-dot[data-dot="${id}"]`;
    return `${sel} { ${vars(tk.light)} }
@media (prefers-color-scheme: dark) { ${sel}:not([data-theme="light"]):not([data-theme="grey"]) { ${vars(tk.dark)} }
  html:root:not([data-theme]) ${dot} { background: ${tk.dark.accent}; } }
${sel}[data-theme="dark"] { ${vars(tk.dark)} }
${sel}[data-theme="grey"] { ${vars(tk.grey)} }
html:root ${dot} { background: ${tk.light.accent}; }
html:root[data-theme="dark"] ${dot}, html:root[data-theme="grey"] ${dot} { background: ${tk.dark.accent}; }`;
  }).join("\n");
}

/* apply the saved colours (after sign-in, and after saving them); remembered for the next load */
function applyModuleColors(colors = S.user?.layout?.colors) {
  const css = moduleColorCss(colors || {});
  let el = document.getElementById("mod-colors");
  if (!el) { el = document.createElement("style"); el.id = "mod-colors"; document.head.append(el); }
  el.textContent = css;
  try { if (css) localStorage.setItem("modcss", css); else localStorage.removeItem("modcss"); } catch { /* not remembered */ }
}
