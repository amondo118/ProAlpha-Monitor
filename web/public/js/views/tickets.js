"use strict";

/* ---------- problem reports (tickets; auth/auth.py) ----------
   Anyone signed in reports a bug, wrong data or an idea from any page (the flag icon
   in the top bar); the page they were on, the version and the data date go with it.
   Every admin gets an e-mail (when mail is set up). #tickets lists one's own reports;
   an admin sees all of them and sets their status. */

const TICKET_KINDS = ["bug", "data", "idea"];
const TICKET_STATUSES = ["new", "progress", "fixed", "rejected"];
const TICKET_PILL = { new: "bad", progress: "warn", fixed: "ok", rejected: "" };
const ticketPill = (s) => `<span class="pill ${TICKET_PILL[s] || ""}">${esc(t("tk.st." + s))}</span>`;

const FLAG_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4" stroke="currentColor" stroke-width="2"
  stroke-linecap="round"/><path d="M5 4.5h11.5l-2.2 4 2.2 4H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;

/* What goes with a report: where the user was and what they saw (no business data) */
function ticketContext() {
  return {
    url: location.hash || "#overview", view: current.view, version: CONFIG.version, lang: LANG,
    data_time: S.meta?.generated_at || "", warnings: String(S.meta ? importStatus().count : ""),
    browser: navigator.userAgent, screen: `${innerWidth}×${innerHeight}`,
  };
}

/* The report window (from the flag icon or the Bejelentések page) */
function openReport() {
  const ctx = ticketContext();
  const n = S.user?.tickets_new;
  const d = openModal({ title: t("tk.new"), cls: "tk-modal", html: `
    <form id="tk-form" class="tk-form" novalidate>
      <div class="seg tk-kinds" role="radiogroup" aria-label="${esc(t("tk.kind"))}">${TICKET_KINDS.map((k, i) =>
        `<label><input type="radio" name="kind" value="${k}"${i === 0 ? " checked" : ""}> ${esc(t("tk.k." + k))}</label>`).join("")}</div>
      <div class="muted set-hint" id="tk-kind-hint">${esc(t("tk.hint.bug"))}</div>
      <label>${esc(t("tk.title"))}<input name="title" maxlength="150" required></label>
      <label>${esc(t("tk.body"))}<textarea name="body" rows="7" maxlength="5000" required placeholder="${esc(t("tk.bodyPh"))}"></textarea></label>
      <details class="tk-ctx"><summary>${esc(t("tk.ctx"))}</summary>
        <dl class="rows">${[["tk.ctxPage", ctx.url], ["tk.ctxVersion", ctx.version], ["tk.ctxData", ctx.data_time ? F.dateTime(new Date(ctx.data_time)) : "–"],
          ["tk.ctxBrowser", ctx.browser]].map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        <div class="muted set-hint">${esc(t("tk.ctxHint"))}</div></details>
      <div class="notice bad" id="tk-msg" hidden></div>
      <div class="modal-foot"><a href="#tickets" data-close class="tk-all">${esc(t(can("tickets") ? "tk.all" : "tk.mine"))}${n ? ` (${esc(t("tk.newCount", { n }))})` : ""}</a>
        <button type="button" class="secondary" data-close>${esc(t("dun.cancel"))}</button>
        <button type="submit">${esc(t("tk.send"))}</button></div>
    </form>` });
  const f = d.querySelector("#tk-form");
  f.title.focus();
  f.addEventListener("change", (e) => { if (e.target.name === "kind") d.querySelector("#tk-kind-hint").textContent = t("tk.hint." + e.target.value); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = d.querySelector("#tk-msg");
    if (!f.title.value.trim() || !f.body.value.trim()) { msg.textContent = t("tk.fill"); msg.hidden = false; return; }
    f.querySelector("[type=submit]").disabled = true;
    try {
      const r = await authCall("POST", "auth/api/tickets", { kind: f.kind.value, title: f.title.value, body: f.body.value, context: ctx, lang: LANG });
      d.querySelector(".modal-body").innerHTML = `<div class="notice ok">${esc(t(r.mailed ? "tk.sentMail" : "tk.sent", { id: r.id }))}${
        r.osticket ? ` ${esc(t("tk.sentOs"))}` : ""}</div>
        <div class="modal-foot"><a href="#tickets?id=${r.id}" data-close>${esc(t("tk.open"))}</a><button type="button" data-close>${esc(t("modal.close"))}</button></div>`;
      if (current.view === "tickets") viewUpdate?.();
    } catch (err) {
      f.querySelector("[type=submit]").disabled = false;
      msg.textContent = authError(err);
      msg.hidden = false;
    }
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-report]");
  if (!b || !S.user) return;
  e.preventDefault();
  openReport();
});

/* ---------- the Bejelentések page ---------- */

let TICKETS = null, OSTICKET = { enabled: false };
async function loadTickets() {
  const r = await authCall("GET", "auth/api/tickets");
  TICKETS = r.tickets;
  OSTICKET = r.osticket || { enabled: false };
  if (S.user && r.admin) {   // keep the count on the flag icon right
    S.user.tickets_new = TICKETS.filter((x) => x.status === "new").length;
    renderTabs();
  }
  return TICKETS;
}

function renderTickets(main) {
  if (!S.user) {
    main.innerHTML = `<section class="card"><div class="empty-state">${esc(t("tk.noAuth"))}</div></section>`;
    return;
  }
  const id = current.params.get("id");
  main.innerHTML = `<section class="card"><p class="muted">…</p></section>`;
  loadTickets().then(() => {
    if (current.view !== "tickets") return;
    if (id) return drawTicket(main, TICKETS.find((x) => String(x.id) === id), id);
    drawTicketList(main);
  }, (err) => { main.innerHTML = `<section class="card"><div class="notice bad">${esc(authError(err))}</div></section>`; });
}

function drawTicketList(main) {
  const admin = can("tickets");
  const p = current.params;
  filteredView(main, [
    fSearch("q", "tk.search"),
    fSelect("st", "tk.allStatuses", [["open", t("tk.st.open")], ...TICKET_STATUSES.map((s) => [s, t("tk.st." + s)])]),
    fSelect("kind", "tk.allKinds", TICKET_KINDS.map((k) => [k, t("tk.k." + k)])),
  ].join(""), (host) => {
    const words = searchWords(p.get("q") || ""), st = p.get("st"), kind = p.get("kind");
    const rows = TICKETS.filter((x) => (!st || (st === "open" ? ["new", "progress"].includes(x.status) : x.status === st))
      && (!kind || x.kind === kind)
      && (!words.length || searchMatch(words, searchKey(`${x.id} ${x.title} ${x.body} ${x.user_name} ${x.user_email}`))));
    const count = (s) => TICKETS.filter((x) => x.status === s).length;
    host.innerHTML = `
      <section class="kpis kpis-compact">${TICKET_STATUSES.map((s) => `<a class="kpi${st === s ? " hl" : ""}" href="#tickets${st === s ? "" : `?st=${s}`}">
        <div class="label">${esc(t("tk.st." + s))}</div><div class="value">${esc(F.num(count(s)))}</div><div class="sub">${esc(t("tk.kpiSub." + s))}</div></a>`).join("")}</section>
      <section class="card">
        <div class="card-head"><h2>${esc(t(admin ? "tk.titleAll" : "tk.titleMine"))}</h2>
          <span class="head-right"><span class="sub">${esc(t(admin ? "tk.subAll" : "tk.subMine"))}</span>
          <button type="button" class="dun-btn" data-report>+ ${esc(t("tk.new"))}</button></span></div>
        <div id="tk-body"></div>
      </section>`;
    const cols = [
      { key: "id", label: "#", num: true, value: (x) => x.id, html: (x) => `<a class="mono" href="#tickets?id=${x.id}">#${x.id}</a>` },
      { key: "created", label: t("tk.created"), value: (x) => x.created, html: (x) => esc(fmtTs(x.created)) },
      { key: "kind", label: t("tk.kind"), value: (x) => t("tk.k." + x.kind) },
      { key: "title", label: t("tk.title"), value: (x) => x.title, wrap: true, html: (x) => `<a href="#tickets?id=${x.id}">${esc(x.title)}</a>` },
      ...(admin ? [{ key: "who", label: t("tk.who"), value: (x) => x.user_name, html: (x) => `${esc(x.user_name)}<span class="cell-sub">${esc(x.user_email)}</span>` }] : []),
      { key: "status", label: t("tk.status"), value: (x) => TICKET_STATUSES.indexOf(x.status), html: (x) => ticketPill(x.status) },
      ...(OSTICKET.enabled || TICKETS.some((x) => x.ext_id) ? [{ key: "ext", label: "osTicket", value: (x) => x.ext_id || "", html: (x) => osCell(x) }] : []),
      { key: "updated", label: t("tk.updated"), value: (x) => x.updated, html: (x) => esc(fmtTs(x.updated)) },
    ];
    if (!rows.length) $("#tk-body", host).innerHTML = `<div class="empty-state">${esc(t(TICKETS.length ? "tk.noneFiltered" : "tk.none"))}</div>`;
    else drawTable($("#tk-body", host), { id: "tickets", columns: cols, rows, defaultSort: "-id", pageSize: 50 });
  });
}

function drawTicket(main, x, id) {
  const back = `<a class="back" href="#tickets">← ${esc(t("tk.back"))}</a>`;
  if (!x) { main.innerHTML = `${back}<div class="notice bad">${esc(t("tk.notFound", { id }))}</div>`; return; }
  const admin = can("tickets");
  document.title = `#${x.id} ${x.title} – ${t("app.title")}`;
  const c = x.context || {};
  const ctxRows = [
    ["tk.ctxPage", c.url ? `<a href="${esc(c.url.startsWith("#") ? c.url : "#overview")}">${esc(c.url)}</a>` : ""],
    ["tk.ctxVersion", esc(c.version || "")], ["tk.ctxData", c.data_time ? esc(F.dateTime(new Date(c.data_time))) : ""],
    ["tk.ctxWarnings", esc(c.warnings || "")], ["tk.ctxScreen", esc(c.screen || "")], ["tk.ctxBrowser", `<span class="muted">${esc(c.browser || "")}</span>`],
  ].filter(([, v]) => v);
  if (OSTICKET.enabled || x.ext_id) ctxRows.unshift(["tk.osticket", `${osCell(x, true)}${admin && x.ext_status && x.ext_status !== "sent"
    ? ` <button type="button" class="link-btn" data-resync="${x.id}">${esc(t("tk.osResend"))}</button>` : ""}`]);
  const note = (n) => `<li class="tk-note${n.internal ? " internal" : ""}">
    <div class="tk-note-head"><b>${esc(n.user_name)}</b> <span class="muted">${esc(fmtTs(n.ts))}</span>
      ${n.status_to ? `<span class="tk-change">${ticketPill(n.status_from)} → ${ticketPill(n.status_to)}</span>` : ""}
      ${n.internal ? `<span class="pill">${esc(t("tk.internal"))}</span>` : ""}</div>
    ${n.text ? `<div class="tk-text">${esc(n.text)}</div>` : ""}</li>`;
  main.innerHTML = `${back}
    <section class="card tk-head">
      <div class="eyebrow">#${x.id} · ${esc(t("tk.k." + x.kind))} · ${esc(fmtTs(x.created))}</div>
      <h1>${esc(x.title)}</h1>
      <div class="chips">${ticketPill(x.status)} <span class="muted">${esc(x.user_name)} · ${esc(x.user_email)}</span></div>
    </section>
    <div class="cust-grid">
      <div class="stack">
        <section class="card"><div class="card-head"><h2>${esc(t("tk.body"))}</h2></div><div class="tk-text">${esc(x.body)}</div></section>
        <section class="card"><div class="card-head"><h2>${esc(t("tk.notes"))}</h2></div>
          ${x.notes.length ? `<ul class="tk-notes">${x.notes.map(note).join("")}</ul>` : `<div class="empty-state">${esc(t("tk.noNotes"))}</div>`}
          <form id="tk-reply" class="tk-form">
            ${admin ? `<div class="tk-row"><label>${esc(t("tk.status"))}<select name="status">${TICKET_STATUSES.map((s) =>
              `<option value="${s}"${s === x.status ? " selected" : ""}>${esc(t("tk.st." + s))}</option>`).join("")}</select></label>
              <label class="dun-check"><input type="checkbox" name="internal"> ${esc(t("tk.internalLabel"))}</label></div>` : ""}
            <label>${esc(t(admin ? "tk.answer" : "tk.addNote"))}<textarea name="note" rows="4" maxlength="5000"></textarea></label>
            <div class="muted set-hint">${esc(t(admin ? (x.user_email === S.user.email ? "tk.answerOwn" : "tk.answerHint") : "tk.noteHint"))}</div>
            <div class="notice bad" id="tk-msg" hidden></div>
            <div class="modal-foot"><button type="submit">${esc(t("tk.save"))}</button></div>
          </form>
        </section>
      </div>
      <div class="stack">
        <section class="card"><div class="card-head"><h2>${esc(t("tk.ctx"))}</h2></div>
          <dl class="rows">${ctxRows.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`).join("")}</dl></section>
      </div>
    </div>`;
  $("#tk-reply").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, msg = $("#tk-msg");
    const body = { note: f.note.value };
    if (admin) Object.assign(body, { status: f.status.value, internal: f.internal.checked });
    if (!body.note.trim() && (!admin || body.status === x.status)) { msg.textContent = t("tk.fillNote"); msg.hidden = false; return; }
    f.querySelector("[type=submit]").disabled = true;
    try { await authCall("POST", `auth/api/tickets/${x.id}`, body); renderTickets(main); }
    catch (err) { f.querySelector("[type=submit]").disabled = false; msg.textContent = authError(err); msg.hidden = false; }
  });
}

/* the osTicket number, or (admin) where sending it stands */
function osCell(x, long = false) {
  if (x.ext_id) return `<span class="mono">#${esc(x.ext_id)}</span>`;
  if (!x.ext_status) return `<span class="muted">–</span>`;
  const pill = x.ext_status === "failed" ? "bad" : "warn";
  return `<span class="pill ${pill}"${x.ext_error ? ` title="${esc(x.ext_error)}"` : ""}>${esc(t("tk.os." + x.ext_status))}</span>${
    long && x.ext_error ? `<span class="cell-sub">${esc(x.ext_error)}</span>` : ""}`;
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-resync]");
  if (!b) return;
  try { await authCall("POST", `auth/api/tickets/${b.dataset.resync}/resync`); b.replaceWith(document.createTextNode(` ${t("tk.osQueued")}`)); }
  catch (err) { alert(authError(err)); }
});

registerView("tickets", renderTickets);
