"use strict";

/* ---------- writing an e-mail in the user's own mail program ----------
   The site sends nothing itself: it opens a ready message (recipient, subject, text)
   in the program chosen in Beállítások › Fiók, and the user sends it.
     outlook     an unsent .eml file, opens in desktop Outlook as a new message (default)
     outlookweb  Outlook on the web (outlook.office.com)
     gmail       Gmail on the web
     mailto      the computer's default mail program (mailto: link)
   The web ones and mailto take plain text, and very long messages may be cut. */

const MAIL_CLIENTS = ["outlook", "outlookweb", "gmail", "mailto"];

function mailClient() {
  let c = S.user?.mail_client;
  if (!c) try { c = localStorage.getItem("mailClient"); } catch { /* none */ }
  return MAIL_CLIENTS.includes(c) ? c : "outlook";
}

async function setMailClient(c) {
  if (!MAIL_CLIENTS.includes(c)) return;
  if (S.user) {
    await authCall("POST", "/auth/api/me", { mail_client: c });
    S.user.mail_client = c;
  } else try { localStorage.setItem("mailClient", c); } catch { /* not saved */ }
}

function openMail({ to, subject, body, file = "level" }) {
  const q = encodeURIComponent, c = mailClient();
  if (c === "gmail") return void window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${q(to)}&su=${q(subject)}&body=${q(body)}`, "_blank", "noopener");
  if (c === "outlookweb") return void window.open(`https://outlook.office.com/mail/deeplink/compose?to=${q(to)}&subject=${q(subject)}&body=${q(body)}`, "_blank", "noopener");
  if (c === "mailto") { location.href = `mailto:${to}?subject=${q(subject)}&body=${q(body)}`; return; }
  // desktop Outlook: "X-Unsent: 1" makes it open as a new, editable message
  const b64 = (s) => { let bin = ""; new TextEncoder().encode(s).forEach((b) => { bin += String.fromCharCode(b); }); return btoa(bin); };
  const eml = [`To: ${to}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, "X-Unsent: 1", "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    b64(body.replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n")].join("\r\n");
  const url = URL.createObjectURL(new Blob([eml], { type: "message/rfc822" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${file}.eml` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
