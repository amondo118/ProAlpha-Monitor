"use strict";

/* ---------- Control › Modulok (admin): the order of the modules and of their tabs, the
   module each role starts in, and the modules' colours (core/color.js) ----------
   Saved by the auth service (POST auth/api/layout) and sent to everyone with auth/api/me;
   core/router.js applies it. Eszközök and Control stay at the bottom. Switching pages on and off is
   not here: that is config/funkciok.toml on the server (one place for it). */

let LAY = null, LAY_ROLES = null, LAY_PICK = null;   // LAY_PICK: the module whose colour picker is open

function renderModules(main) {
  const lay = layout();
  LAY_PICK = null;
  LAY = {
    modules: moduleIds().filter((m) => !FIXED_MODULES.includes(m)),
    pages: Object.fromEntries(MODULES.map((m) => [m.id, allModulePages(m.id)])),
    start: { ...(lay.start || {}) },
    colors: { ...(lay.colors || {}) },
  };
  LAY_ROLES = null;
  main.innerHTML = `<div id="layout"><section class="card"><p class="muted">…</p></section></div>`;
  drawLayout();
  authCall("GET", "auth/api/roles").then((r) => { LAY_ROLES = r.roles; drawLayout(); })
    .catch((e) => { LAY_ROLES = e; drawLayout(); });
}

/* the modules a role may open (as router.js tabVisible decides, from the role's permissions) */
function roleModules(r) {
  if (r.locked) return moduleIds();
  const p = r.perms, flag = { invite: p.invite?.length > 0, dunning: !!p.dunning, status: !!p.status };
  const sees = (v) => (CONTROL_CAN[v] ? !!flag[CONTROL_CAN[v]] : p.pages.includes(v)) && viewOn(v);
  return moduleIds().filter((m) => allModulePages(m).some(sees));
}

function drawLayout() {
  const box = $("#layout");
  if (!box || !LAY) return;
  const move = (kind, id, i, n) => `<span class="lay-move">
    <button type="button" class="icon-btn sm" data-lay="${kind}" data-id="${esc(id)}" data-dir="-1"${i === 0 ? " disabled" : ""} aria-label="${esc(t("lay.up"))}" title="${esc(t("lay.up"))}">↑</button>
    <button type="button" class="icon-btn sm" data-lay="${kind}" data-id="${esc(id)}" data-dir="1"${i === n - 1 ? " disabled" : ""} aria-label="${esc(t("lay.down"))}" title="${esc(t("lay.down"))}">↓</button></span>`;
  const pages = (m) => `<ol class="lay-pages">${LAY.pages[m].map((v, i, a) => `<li><span>${esc(t("nav." + v))}${
    viewOn(v) ? "" : ` <span class="pill" title="${esc(t("lay.offHint"))}">${esc(t("lay.off"))}</span>`}</span>${move("page:" + m, v, i, a.length)}</li>`).join("")}</ol>`;
  const mod = (m, i, a) => `<li class="lay-mod"><div class="lay-head"><span class="mod-dot" data-dot="${m}"></span><b>${esc(t("mod." + m))}</b>${
    FIXED_MODULES.includes(m) ? `<span class="muted lay-fixed">${esc(t("lay.last"))}</span>` : move("mod", m, i, a.length)}</div>${pages(m)}</li>`;
  const roles = LAY_ROLES;
  const startCard = !roles ? `<p class="muted">…</p>` : roles instanceof Error ? `<div class="notice bad">${esc(authError(roles))}</div>`
    : `<div class="table-wrap plain"><table><thead><tr><th>${esc(t("lay.role"))}</th><th>${esc(t("lay.module"))}</th></tr></thead><tbody>${
      roles.map((r) => {
        const mods = roleModules(r);
        return `<tr><td>${esc(roleName(r.key))}</td><td>${mods.length ? `<select class="lay-sel" data-lay-start="${esc(r.key)}" aria-label="${esc(t("lay.module"))}: ${esc(roleName(r.key))}">
          <option value="">${esc(t("lay.startNone"))}</option>${mods.map((m) => `<option value="${m}"${LAY.start[r.key] === m ? " selected" : ""}>${esc(t("mod." + m))}</option>`).join("")}
          </select>` : `<span class="muted">${esc(t("rl.noPages"))}</span>`}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  const colorOf = (m) => LAY.colors[m] || MOD_DEFAULT_COLOR[m] || "#4f5c6d";
  const allMods = [...LAY.modules, ...FIXED_MODULES];
  const colorRow = (m) => {
    const custom = !!LAY.colors[m], hex = colorOf(m), open = LAY_PICK === m;
    return `<li class="lay-color"><span class="lay-swatch" data-swatch="${m}" style="${swatchStyle(hex)}">${esc(t("mod." + m))}</span>
      <div class="lay-pick"><button type="button" class="lay-pick-btn" data-lay-pick="${m}" aria-haspopup="true" aria-expanded="${open}"
        aria-label="${esc(t("lay.colorOf", { name: t("mod." + m) }))}"><i style="background:${themeTokens(hex).accent}"></i>${CHEVRON}</button>
      <div class="lay-pop" role="group" aria-label="${esc(t("lay.palette", { name: t("mod." + m) }))}"${open ? "" : " hidden"}>
        <div class="lay-palette">${MOD_PALETTE.map(([k, c]) =>
          `<button type="button" class="lay-pal" data-lay-pal="${m}" data-hex="${c}" style="background:${themeTokens(c).accent}" aria-pressed="${hex === c}"
            title="${esc(t("pal." + k))}" aria-label="${esc(t("pal." + k))}"></button>`).join("")}</div>
        <div class="lay-pop-foot"><label class="lay-own"><input type="color" value="${hex}" data-lay-color="${m}"> ${esc(t("lay.colorOwn"))}</label>
          ${custom ? `<button type="button" class="link-btn" data-lay-color-reset="${m}">${esc(t("lay.colorDefault"))}</button>` : ""}</div>
      </div></div></li>`;
  };
  const clashes = allMods.flatMap((a, i) => allMods.slice(i + 1).filter((b) => similarColors(colorOf(a), colorOf(b))).map((b) => [a, b]));
  const clashNote = clashes.length ? `<div class="notice warn">${esc(t("lay.similar", { pairs: clashes.map(([a, b]) => `${t("mod." + a)} – ${t("mod." + b)}`).join(", ") }))}</div>` : "";
  box.innerHTML = `<div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>${esc(t("lay.order"))}</h2><span class="sub">${esc(t("lay.orderSub"))}</span></div>
        <ol class="lay-list">${[...LAY.modules, ...FIXED_MODULES].map(mod).join("")}</ol>
        <div class="card-foot">${esc(t("lay.foot"))}</div>
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${esc(t("lay.start"))}</h2><span class="sub">${esc(t("lay.startSub"))}</span></div>
          ${startCard}
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("lay.colors"))}</h2></div>
          <ul class="lay-colors">${allMods.map(colorRow).join("")}</ul>
          ${clashNote}
          <div class="card-foot">${esc(t("lay.colorsFoot"))}</div>
        </section>
      </div>
    </div>
    <div class="set-actions lay-actions"><button type="button" data-lay-save>${esc(t("lay.save"))}</button>
      <button type="button" class="secondary" data-lay-reset>${esc(t("lay.reset"))}</button><span class="muted" id="lay-msg" role="status"></span></div>`;
}

document.addEventListener("click", async (e) => {
  if (!$("#layout") || !LAY) return;
  const mv = e.target.closest("[data-lay]");
  if (mv) {
    const list = mv.dataset.lay === "mod" ? LAY.modules : LAY.pages[mv.dataset.lay.split(":")[1]];
    const i = list.indexOf(mv.dataset.id), j = i + +mv.dataset.dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    drawLayout();
    $(`#layout [data-lay="${mv.dataset.lay}"][data-id="${CSS.escape(mv.dataset.id)}"][data-dir="${mv.dataset.dir}"]`)?.focus();
    return;
  }
  const save = e.target.closest("[data-lay-save]"), reset = e.target.closest("[data-lay-reset]");
  if (!save && !reset) return;
  if (reset && !confirm(t("lay.resetAsk"))) return;
  const body = reset ? { modules: [], pages: {}, start: {}, colors: {} }
    : { modules: LAY.modules, pages: LAY.pages, start: Object.fromEntries(Object.entries(LAY.start).filter(([, v]) => v)), colors: LAY.colors };
  try {
    S.user.layout = await authCall("POST", "auth/api/layout", body);
    applyModuleColors();
    if (reset) { renderModules($("#view")); renderTabs(); }
    else renderTabs();
    const m = $("#lay-msg");
    if (m) m.textContent = t("lay.saved");
  } catch (err) { const m = $("#lay-msg"); if (m) m.textContent = authError(err); }
});
document.addEventListener("change", (e) => {
  const sel = e.target.closest("[data-lay-start]");
  if (sel && LAY) LAY.start[sel.dataset.layStart] = sel.value;
  const col = e.target.closest("[data-lay-color]");
  if (col && LAY) { LAY.colors[col.dataset.layColor] = col.value.toLowerCase(); drawLayout(); }   // shows "Alapszín"
});
/* while picking: only the sample changes (a redraw would close the colour picker) */
document.addEventListener("input", (e) => {
  const col = e.target.closest("[data-lay-color]");
  if (!col || !LAY) return;
  LAY.colors[col.dataset.layColor] = col.value.toLowerCase();
  const sw = $(`#layout [data-swatch="${col.dataset.layColor}"]`);
  if (sw) sw.style.cssText = swatchStyle(col.value);
  const dot = $(`#layout [data-lay-pick="${col.dataset.layColor}"] i`);
  if (dot) dot.style.background = themeTokens(col.value).accent;
});
document.addEventListener("click", (e) => {
  if (!LAY || !$("#layout")) return;
  const pick = e.target.closest("[data-lay-pick]");
  if (pick) {
    LAY_PICK = LAY_PICK === pick.dataset.layPick ? null : pick.dataset.layPick;
    drawLayout();
    const pop = LAY_PICK && $(`#layout [data-lay-pick="${LAY_PICK}"] + .lay-pop`);
    (pop ? pop.querySelector('.lay-pal[aria-pressed="true"]') || pop.querySelector(".lay-pal") : $(`#layout [data-lay-pick="${pick.dataset.layPick}"]`))?.focus();
    return;
  }
  const pal = e.target.closest("[data-lay-pal]");
  if (pal) {
    LAY.colors[pal.dataset.layPal] = pal.dataset.hex;
    LAY_PICK = null;
    drawLayout();
    $(`#layout [data-lay-pick="${pal.dataset.layPal}"]`)?.focus();
    return;
  }
  // a click outside the open picker closes it
  if (LAY_PICK && !e.target.closest(".lay-pop")) { LAY_PICK = null; drawLayout(); }
  const r = e.target.closest("[data-lay-color-reset]");
  if (!r || !LAY) return;
  delete LAY.colors[r.dataset.layColorReset];
  LAY_PICK = null;
  drawLayout();
  $(`#layout [data-lay-pick="${r.dataset.layColorReset}"]`)?.focus();
});

/* the tokens a colour gives in the theme on screen */
function themeTokens(hex) {
  const root = document.documentElement.dataset.theme;
  const theme = root === "grey" || root === "dark" ? root : !root && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  return moduleTokens(hex)[theme];
}
/* the band and accent the colour gives in the theme on screen */
function swatchStyle(hex) {
  const tk = themeTokens(hex);
  return `background:${tk.band};box-shadow:inset 0 -4px 0 ${tk.accent}`;
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !LAY_PICK || !$("#layout")) return;
  const m = LAY_PICK;
  LAY_PICK = null;
  drawLayout();
  $(`#layout [data-lay-pick="${m}"]`)?.focus();
});

registerView("modules", renderModules);
