"use strict";

/* ---------- help ---------- */

function renderHelp(main) {
  const sections = HELP[LANG] || HELP.hu;
  main.innerHTML = `
    <section class="card help-intro">
      <h1>${esc(t("help.title"))}</h1>
      <p>${t("help.intro")}</p>
    </section>
    <div class="grid-2 help">${sections.map((sec) => `<section class="card">
      <div class="card-head"><h2>${esc(sec.title)}</h2></div>
      <ul>${sec.items.map((item) => `<li>${item}</li>`).join("")}</ul>
    </section>`).join("")}</div>`;
}

registerView("help", renderHelp);
