"use strict";

/* ---------- popup window (native <dialog>) ----------
   openModal({title, html, cls}) -> the dialog element; closes with ✕, Esc or a click
   outside; removed from the page when closed (onClose runs then). */
function openModal({ title, html, cls = "", onClose = null }) {
  const d = document.createElement("dialog");
  d.className = `modal ${cls}`.trim();
  d.innerHTML = `<div class="modal-inner"><div class="dialog-head"><h2>${esc(title)}</h2>
      <button type="button" class="modal-x" data-close aria-label="${esc(t("modal.close"))}">✕</button></div>
    <div class="modal-body">${html}</div></div>`;
  document.body.append(d);
  d.addEventListener("close", () => { d.remove(); onClose?.(); });
  // a click on the backdrop (the dialog itself, outside .modal-inner) or on ✕ closes it
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
  d.showModal();
  return d;
}
