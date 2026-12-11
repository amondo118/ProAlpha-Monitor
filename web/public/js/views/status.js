"use strict";

/* ---------- import status page ---------- */

function renderStatus(main) {
  const m = S.meta;
  const st = importStatus();
  const imported = new Date(m.generated_at);
  const times = exportTimes(), oldest = st.oldest || { key: "customers", at: new Date(m.exported_at || m.generated_at) };
  const src = m.sources || {};
  const blocked = src.customers?.skipped_blocked || 0, blockedInv = src.invoices?.skipped_blocked || 0;
  const stateText = st.failed ? t("chk.failed", { n: st.failed }) : st.stale ? t("status.stale") : st.count ? t("status.warnings", { n: F.num(st.count) }) : t("status.okShort");
  const stateCls = st.stale ? "delta-down" : st.count ? "" : "status-ok";
  const tile = (label, value, sub, hl = false) =>
    `<div class="kpi${hl ? " hl" : ""}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
  const shown = m.warnings || [];
  // exports that failed this time and show their previous data
  const kept = Object.keys(src).filter((k) => src[k]?.kept_from_previous);
  const cfgRows = Object.entries(m.config || {}).map(([name, path]) => `<div><dt class="mono">${esc(name)}</dt>
    <dd class="${path.includes("config.example") ? "none" : ""}">${esc(path.includes("config.example") ? t("status.configDefault") : t("status.configOwn"))}</dd></div>`).join("");

  main.innerHTML = `
    <section class="kpis">
      ${tile(t("status.state"), `<span class="${stateCls}">${esc(stateText)}</span>`, st.failed ? t("chk.failedSub") : st.stale ? t("banner.stale", { n: Math.round(st.hours) }) : "", true)}
      ${tile(t("status.exportedOldest"), esc(F.date(isoDate(oldest.at))), `${t("status.ds." + oldest.key)} · ${F.dateTime(oldest.at)} · ${agoText(Date.now() - oldest.at)}`)}
      ${tile(t("status.imported"), esc(F.date(isoDate(imported))), `${F.dateTime(imported)} · ${agoText(Date.now() - imported)}`)}
      ${tile(t("status.blocked"), esc(F.num(blocked)), blockedInv ? t("status.blockedInv", { n: F.num(blockedInv) }) : "")}
    </section>
    ${UI_ERRORS.length || kept.length ? `<section class="card"><div class="card-head"><h2>${esc(t("status.problems"))}</h2></div>
      ${kept.map((k) => `<div class="notice bad" style="margin-bottom:8px">${esc(t("status.kept", { part: k, file: src[k]?.file || "" }))}</div>`).join("")}
      ${UI_ERRORS.length ? `<ul class="warn-list">${UI_ERRORS.map((e) => `<li><b>${esc(e.where)}</b>: ${esc(e.message)}</li>`).join("")}</ul>
        <div class="card-foot">${esc(t("status.uiErrorsFoot"))}</div>` : ""}</section>` : ""}
    <div class="cust-grid">
      <section class="card">
        <div class="card-head"><h2>${esc(t("status.warningsTitle"))} (${esc(F.num(st.count))})</h2>
          ${shown.length > 8 ? `<input type="search" id="warn-filter" class="mono" placeholder="${esc(t("status.filter"))}" style="border:1px solid var(--border);border-radius:8px;padding:6px 10px;background:var(--surface)">` : ""}</div>
        ${st.stale ? `<div class="notice bad" style="margin-bottom:12px">${esc(t("banner.stale", { n: Math.round(st.hours) }))}</div>` : ""}
        <dl class="rows export-times">${times.map((x) => `<div><dt>${esc(t("status.ds." + x.key))}<br><span class="mono muted">${esc(x.file)}</span></dt>
          <dd class="${x.stale ? "delta-down" : ""}">${esc(F.dateTime(x.at))}<br><span class="muted" style="font-weight:400">${esc(agoText(Date.now() - x.at))}${
            x.stale ? ` · ${esc(t("status.exportOld"))}` : ""}</span></dd></div>`).join("")}</dl>
        ${shown.length ? `<ul class="warn-list" id="warn-list">${shown.map((w) => `<li>${esc(warnTitle(w))}${refList(warnRefs(w))}</li>`).join("")}</ul>
          ${st.count > shown.length ? `<div class="card-foot">${esc(t("status.more", { n: F.num(st.count - shown.length) }))}</div>` : ""}`
          : `<div class="empty-state">${esc(t("status.noWarnings"))}</div>`}
        <div class="card-foot">${esc(t("status.log"))} <code class="mono">docker compose logs importer</code></div>
        <div class="card-foot muted">${esc(t("status.version", { web: CONFIG.version, imp: m.version || "?" }))}${m.version && m.version !== CONFIG.version
          ? ` · <span class="delta-down">${esc(t("status.versionMismatch"))}</span>` : ""}</div>
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${esc(t("chk.title"))}</h2><span class="sub">${esc(t("chk.sub"))}</span></div>
          <dl class="rows">${(S.checks || []).map((c) => `<div><dt>${c.ok ? '<span class="status-ok">✓</span>' : '<span class="delta-down">✗</span>'} ${esc(c.label)}<br>
            <span class="muted mono" style="font-size:11px">${esc(c.detail)}</span></dt><dd class="${c.ok ? "status-ok" : "delta-down"}">${esc(t(c.ok ? "chk.ok" : "chk.bad"))}</dd></div>`).join("")}</dl>
        </section>
        <section class="card">
          <div class="card-head"><h2>${esc(t("status.sources"))}</h2></div>
          <dl class="rows">${["customers", "invoices", "articles", "nav"].map((k) => src[k] ? `<div><dt>${esc(t("status.ds." + k))}<br><span class="mono muted">${esc(src[k].file)}</span></dt>
            <dd>${esc(t("status.rows", { n: F.num(src[k].rows) }))}<br><span class="muted" style="font-weight:400">${esc(F.dateTime(new Date(src[k].exported_at)))}</span></dd></div>`
            : `<div><dt>${esc(t("status.ds." + k))}</dt><dd class="none">${esc(t("status.noExport"))}</dd></div>`).join("")}
            ${src.nav?.unlinked ? `<div><dt>${esc(t("status.navUnlinked"))}</dt><dd>${esc(t("status.navUnlinkedN", { n: F.num(src.nav.unlinked) }))}</dd></div>` : ""}
            ${src.articles?.skipped_blocked || src.articles?.skipped_bad ? `<div><dt>${esc(t("status.artSkipped"))}</dt><dd>${esc(t("status.artSkippedN", { b: F.num(src.articles.skipped_blocked || 0), h: F.num(src.articles.skipped_bad || 0) }))}</dd></div>` : ""}
            ${src.invoices?.types ? `<div><dt>${esc(t("status.types"))}</dt><dd>${Object.entries(src.invoices.types).sort().map(([k, n]) => {
              const role = (src.invoices.invoice_types || []).includes(k) ? t("status.typeSales") : (src.invoices.offer_types || []).includes(k) ? t("status.typeOffer") : t("status.typeSkipped");
              return esc(`${k}: ${F.num(n)} – ${role}`);
            }).join("<br>")}</dd></div>` : ""}
            ${src.invoices?.open_values && Object.keys(src.invoices.open_values).length ? `<div><dt>${esc(t("status.openValues"))}</dt><dd>${Object.entries(src.invoices.open_values)
              .sort((a, b) => b[1] - a[1]).map(([k, n]) => esc(`${k}: ${F.num(n)}`)).join("<br>")}<div class="muted">${esc(t("status.openValuesSub", { n: F.num(src.invoices.drafts || 0) }))}</div></dd></div>` : ""}
            ${src.invoices?.kinds ? `<div><dt>${esc(t("status.kinds"))}</dt><dd>${Object.entries(src.invoices.kinds).map(([k, n]) => esc(`${k || "–"}: ${F.num(n)}`)).join("<br>")}</dd></div>` : ""}
            ${src.invoices?.duplicates_merged ? `<div><dt>${esc(t("status.merged"))}</dt><dd>${esc(F.num(src.invoices.duplicates_merged))}</dd></div>` : ""}
            ${src.invoices?.cancelled_flagged ? `<div><dt>${esc(t("status.cancelled"))}</dt><dd>${esc(F.num(src.invoices.cancelled_flagged))}</dd></div>` : ""}
            ${src.invoices && !src.invoices.has_payments ? `<div><dt>${esc(t("status.payments"))}</dt><dd class="none">${esc(t("status.noPayments"))}</dd></div>` : ""}</dl>
        </section>
        ${cfgRows ? `<section class="card"><div class="card-head"><h2>${esc(t("status.config"))}</h2></div><dl class="rows">${cfgRows}</dl></section>` : ""}
      </div>
    </div>`;
  $("#warn-filter")?.addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll("#warn-list li").forEach((li) => { li.hidden = q && !li.textContent.toLowerCase().includes(q); });
  });
}

registerView("status", renderStatus);
