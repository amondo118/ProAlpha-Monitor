# ProAlpha Monitor

Read-only customer dashboard (vevői irányítópult) for the daily SAP exports: customers, invoices, open items
and the article master. Hungarian by default, English via the language
switch. Everything runs in Docker; the host needs only Docker and Git.

```
daily SAP CSV snapshots ──► importer (Python) ──► data.json + meta.json ──► nginx ──► browser
   ./exports                  │  reads config/*.toml        shared volume
                              │  recognises each export by its columns
   ./config  (hand-edited) ───┘  filters "zárolt", links invoices → customers
```

## Run it (development, Fedora)

```bash
sudo systemctl start docker
docker compose up --build
```

Open http://localhost:8080 and sign in with a sample account (development only):
`admin@minta.hu`, `vezeto@minta.hu` or `ugyintezo@minta.hu`, password `minta1234`.
With `./exports` empty, the importer generates fake
exports in the real format (customers + invoices) and imports them with the real
code. The page shows a **MINTA** tag and a notice.

- Real exports: copy the CSV files into `./exports/`; they are imported about a minute later.
- Edit `config/*.toml`: the importer notices and re-imports within a minute (no rebuild).
- Frontend files (`web/public/`) are mounted live: edit, refresh the browser.
- Importer code changes: `docker compose up --build importer`
- Log and warnings: `docker compose logs importer`
- Look at the fake exports: `python3 importer/fake_data.py some_folder`

## Deploy (production, Debian / Ubuntu)

Step-by-step guide (Hungarian), from installing Docker to updates and troubleshooting:
**[DEPLOY.md](DEPLOY.md)**. In short:

```bash
git clone <repo-url> /srv/dashboard
cd /srv/dashboard
cp .env.example .env    # set EXPORTS_DIR to the folder SAP writes the CSV files to
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
docker compose exec auth python auth.py create-admin you@company.com   # first admin: prints a registration link
```

The `config/` folder is mounted from the checkout, so it can be edited on the server.

## The hand-edited files

### `config/oszlopok.toml` – which CSV column feeds which field

```toml
[vevok.oszlopok]
id      = "Vevő"
name    = "Kiválasztás"
created = "FelvDátum"      # "FelvDátum#2" = the second column with this title
```

- Left side: the program's field name (do not change). Right side: the SAP column title.
- Repeated titles (the customer export has 4 × FelvDátum, 2 × ISz, …): `#2`, `#3` picks
  that occurrence; without a suffix the first one is used.
- `felismeres`: the columns that identify the export. A CSV that has all of them is that export.
- `[zarolt] jelzok`: customers whose name or search term contains any marker are left
  out, together with their invoices. Case and accents are ignored ("ZÁROLT" also
  matches "zarolt", "*Zárolt*").
- A mistake in the file (syntax, unknown field name) stops the import with a clear
  message in the log; the last good data stays online.

### `config/kodlistak.toml` – code → name lists

`[penznemek]` (Pn → ISO currency), `[agazatok]`, `[regiok]`, `[fizetesi_modok]`; for the
Cikkek tab `[cikkszam_fajtak]` and `[cikkszam_tar]` (article number start → type, made / bought),
`[cikkfajtak]`, `[cikkfajta_tar]` (CF → `Term` made / `Besz` bought),
`[cikkcsoportok]`, `[uzletagak]` (both trees: a code's parent is the longest listed code
it starts with) and `[mertekegysegek]` (RME → unit); for the NAV tab `[oszla_allapotok]` (OSZLA St → name).
Leading zeros don't matter ("05" = "5"). An unknown code is shown as the code
(dashed underline) and reported once per code. An empty list (FizM for now) shows
the raw code without warnings.

### `config/felszolitas.toml` – the dunning letter

"Felszólítás" (Kintlévőségek: every overdue row and every partner; customer page: the
open items card; leads and admins only) opens a popup: the customer's overdue items with
tick boxes (the dunnable ones ticked; from one row of the table only that item), whether to
list the items in their favour, the language (automatic or chosen) and the template (the
system one or a saved one), with a small live preview. Then it opens a ready e-mail in the
user's own mail program, like an invitation: To = the customer's e-mail address from the customer export
(empty if there is none), the customer's overdue items with the total per currency, and
the items in the customer's favour (negative items), if any. Nothing is sent by the server.
This file holds the subject and text in Hungarian, English and German (placeholders `{vevo}`,
`{vevoszam}`, `{tetelek}`, `{osszesen}`, `{negativ}`, `{kuldo}`, `{datum}`), which items go
in (`tetelek = "lejart"` all overdue, or `"felszolithato"` only dunnable) and the language
(`nyelv = "auto"`: Hungarian for HU customers, German for the countries in
`nemet_orszagok` (DE, AT, CH, LI), English otherwise; or always `"hu"` / `"en"` / `"de"`).
Only the letter is German; the page itself stays Hungarian / English. Changes apply within a
minute. This is the "system" template; **saved templates** are made in Control › Letter
templates (popup editor with placeholder buttons and a live preview; one language each;
own or shared; each user picks a default per language) and stored by the auth service.
**Opening a letter is logged** (who, when, which customer and items): the items show
"✉ date" (hover: who), the popup shows "last dunned"; the admin's sign-in log lists it too.

### `config/funkciok.toml` – parts of the page on/off

`true` = shown, `false` = hidden; anything not listed is on. Applies within a minute,
no restart. Use it to switch off a new part that misbehaves:
`ertekesites` (Sales tab), `ugyintezok` (Ügyintézők tab and pages), `havi_tabla`
(dashboard table by period), `valtozasok` (biggest changes + lapsed customers),
`ajanlatok` (offers everywhere), `cikkek` (Cikkek tab, article pages and the account
manager's article card), `oszla` (NAV tab).

## Sign-in and roles

Nothing is served without signing in: nginx asks the `auth` service (`auth_request`)
before every request, the page and `/data/` alike. Only the sign-in pages, the CSS,
fonts and icon are public.

- **Accounts only by invitation.** A lead or an admin enters an e-mail address and a
  role in Control › Users; the page makes a one-use link (valid 48 h, bound to that
  address) and opens a ready e-mail in the user's own mail program. Nothing is mailed by
  the server. The invitee sets a name and a password (at least 8 characters).
- **Roles** (`auth/access.py`, Control › Szerepkörök, admin only; the editor groups the pages by
  module and puts dunning, data import and inviting under Control): stored in the database,
  so an admin renames them, adds new ones (as a copy of another) and deletes them (their
  users move to another role first). Per role:

  | Setting | Meaning |
  |---|---|
  | Pages | which tabs it sees: Áttekintés, Értékesítés, Vevők, Ügyintézők, Kintlévőségek, Cikkek, NAV |
  | Which customers | all, or only the user's own: the customers of the Ügyintéző linked to the user (Users table, "Saját ügyintéző") |
  | May invite | the roles its users may invite (never admin) |
  | Dunning, CSV export, ⚠ page | each on or off |

  Users, roles, all problem reports and the mail settings are always admin only; the
  `admin` role is fixed (everything). A new database starts with Admin, Vezető, Ügyintéző
  (as before: everything to see; inviting and dunning for Vezető), Könyvelés (sales,
  customers, open items, NAV), Műszakvezető and Gyári munkás (Cikkek), Vendég (Áttekintés).
- **The data is cut on the server:** `data.json` and `meta.json` are served by the auth
  service (nginx proxies `/data/`), cut to the user's role: a tab the role may not see gets
  no data at all (Cikkek only: no customers, invoices, open items…), "own" gets only that
  Ügyintéző's customers with their invoices, offers, open items and NAV rows. Import
  warnings and control totals only go to roles with the ⚠ page and all customers. Cached
  per export and per role (gzip, ETag), so it costs a parse per new export.
- **Mail program** per user (Settings › Account): desktop Outlook (an unsent `.eml`,
  the default), Outlook on the web, Gmail, or the computer's default (`mailto:`).
- **Security:** scrypt password hashes; only SHA-256 hashes of links and session tokens
  are stored; HttpOnly, SameSite=Strict cookie; a custom header on every POST; 5 wrong
  passwords lock the account for 15 minutes, plus an nginx rate limit; sessions end
  after 12 h idle / 7 days. No HTTPS yet (internal network); set `COOKIE_SECURE=1` once
  there is.
- **Relative paths:** the page, the sign-in page and the invitation links use paths relative
  to the site, so it also runs under a sub-path behind a proxy (Apache `/proalpha/`); nginx
  looks `auth` up in Docker's DNS on every request, so a restarted `auth` container is found.
- **E-mail** (`auth/mailer.py`): invitations, password reset links (also self-service
  "forgot password" on the sign-in page) and problem reports go out from a noreply address.
  Off until `SITE_URL`, `MAIL_FROM` and `SMTP_HOST` are set in `.env` (`.env.example`); then
  links are only shown to copy, as before. Mails are queued in the database and sent by a
  background thread with retries (1 min … 6 h), so a slow mail server never holds up the
  page; Control › Levelezés (admin) shows the settings, the queue and sends a test mail.
  "Forgot password" answers the same for unknown addresses and allows 3 requests an hour
  per address (10 per IP). Development: every mail goes to Mailpit, http://localhost:8025.
- **Problem reports (tickets):** the flag icon in the top bar (everyone signed in): type
  (bug / wrong data / idea), subject, description, plus the page address, version, data
  date and browser (no business data). Every active admin gets a mail (Reply-To: the
  reporter); the reporter gets one when an admin answers or changes the state (New, In
  progress, Fixed, Rejected; internal notes send nothing). `#tickets`: one's own reports,
  admins see all; at most 10 reports an hour per user.
- **osTicket** (`auth/osticket.py`): with `OSTICKET_URL` and `OSTICKET_API_KEY` in `.env`
  every new report is also created in the company osTicket through its ticket API
  (`/api/tickets.json`), in the reporter's name and e-mail (osTicket confirms it to them),
  subject `[PAM #n] …`, the description plus the page, version and data date. Sent by a
  background thread with retries; the osTicket number shows with the report, an admin can
  send a failed one again. osTicket's API only creates tickets, so the later work and its
  state stay in osTicket. Development: a stand-in at http://localhost:8026
  (`tools/fake_osticket.py`).
- **The service:** `auth/auth.py`, standard library only, SQLite in the `auth-data`
  volume. Tests: `cd auth && python3 -m unittest`. Command line in the container:
  `python auth.py create-admin EMAIL | reset EMAIL | list`.

## Project layout and isolation

```
auth/
  auth.py         sign-in service: invitations, accounts, sessions, roles (nginx auth_request)
  page.html       the sign-in and registration page
importer/
  importer.py     loop, file detection, writing data.json/meta.json (orchestration only)
  customers.py    customer export: blocked customers, duplicates, Ügyintéző spellings
  invoices.py     document export: BF types, offers, credits, HUF conversion (Valutaárf.)
  datasets.py     field types and the config-driven CSV parser
  sap_parse.py    numbers, dates, encodings, delimiters
web/public/js/    plain scripts in load order (no build step), see index.html
  core/           base helpers, money (net/gross, HUF conversion), period, formatting, data, session (user, roles),
                  module colours (color.js), router (modules, tabs)
  ui/             page chrome, table/filters/components, charts, mail (opens an e-mail in the user's program)
  views/          one file per page: overview, sales, managers, manager, customers, customer, articles, nav, drafts,
                  receivables, status, tickets, settings (personal), control (users, roles, templates, mail),
                  modules (Control › Modulok), tools, help
  main.js         search, top bar, global events, start
```

- **A failing export only affects itself.** The customer export is required; if the
  document export can't be processed, the customers still update and the previous
  invoice data stays online (marked on the ⚠ page).
- **A failing page only affects itself.** Pages register with `registerView()`; a page
  whose file didn't load, or that throws while drawing, shows an error card, while the
  menu and the other pages keep working. Dashboard cards are drawn with `safeCard()`
  the same way. Errors are listed on the ⚠ page.
- **New features**: a new page is a new `views/*.js` file plus `registerView(name, render,
  "feature")`, with an on/off switch in `funkciok.toml`; a new export is a new importer
  module called from `build()` inside its own try/except.
- Shared helpers live in `core/` and `ui/`, never in a page file, so no page depends on another.

## What the page shows

The page is split into **modules**, each with its own tab bar and colour, shown in a coloured
band under the top bar: **Pénzügy** (Finance: Kintlévőségek, Nem véglegesített, NAV, teal) and
**Értékesítés** (Sales: Áttekintés, Értékesítés, Vevők, Cikkek, Ügyintézők, blue), and at the
bottom of the menu, set apart, **Eszközök** (Tools: the table aligner, for everyone, olive) and
**Control** (the administration, slate); these two always stay at the bottom, in that order. Clicking the
module name opens a menu of the modules the role may see (only tabs the role may open count;
with one module it is a plain title). A tab switches to its module; customer, article and
Ügyintéző pages, help and settings open in the current one. Addresses are `#module/page`
(e.g. `#finance/receivables`, `#sales/customer?id=…`); the short `#page` form of older
bookmarks and links still works and is rewritten to the full one. The browser remembers
the last module and the last page in each; with no address the page opens there (at the very
first visit: the role's start module). Modules live in `MODULES` (`core/router.js`); colours are `:root[data-module=…]` rules in `css/style.css`, one set per
theme, with the same OKLCH lightness and chroma for every module (only the hue differs).

| View | Content |
|---|---|
| Top bar | Search by customer number or name (suggestions; Enter opens the customer); data date and MINTA tag; ⚠ import status, report, help; account menu (account, settings, sign out) |
| Module band | Module name (menu); **period picker**; **Nettó / Bruttó** switch (every amount on every page follows it; the ⚠ control totals stay net); the module's tabs |
| Áttekintés | Sales in the period and last month (vs the previous period / month), active customers, offers, new customers; sales chart vs the previous period (bars clickable); **table by period and currency** (HUF, EUR, EUR in HUF, other currencies in HUF, total, previous period, change; rows clickable); top customers; sales by Ügyintéző, offers by Ügyintéző, by industry and region; sales per currency (own currency + HUF); biggest changes per customer; lapsed customers. Every total is in HUF with **all currencies converted** at each invoice's own exchange rate (`Valutaárf.`, exact, checked to the fillér on the ⚠ tab); hovering shows the split by currency. Without invoices: the customer statistics |
| Vevők | All customers with filters and CSV export; sales as **Forgalom (HUF)**, **Forgalom (EUR)** (hover: its HUF value) and **Összesen (Ft)** (every currency in HUF, hover: split) |
| Ügyintézők | Compact summary, three charts (sales, offers, active customers) and the table: customers, active, HUF, EUR, total in HUF, previous period, share, offers, **devizás vevők** (customers invoiced in a non-HUF currency in the period), latest new customer |
| Kintlévőségek | What customers owe today (open items exports): see the section below |
| Ügyintéző page | Sales (all currencies in HUF) and last month vs the previous period / month, active and new customers, sales chart (year/half/quarter/month), **offers by partner** (count, latest, value) or one by one (with the PA offer number), their customers with HUF / EUR / total, **previous period, growth (Ft) and change**, sales per currency and industry |
| Customer page | Header with address and contact, KPI tiles, sales by year, open invoices with due-date status, terms, identifiers, same corporate group, data sources |
| Értékesítés (Sales) | The period from the top bar (or custom dates); time breakdown day / week / month / quarter / half year / year, compared with the period right before; one currency at a time, or **SUM** (every currency converted to HUF, hover: the split), with the large buttons above the filters. Chart and period table (clickable), and at the bottom a **Breakdown / Invoices switch** (`?list=inv`): the breakdown by customer, Ügyintéző, region, industry, country or invoice issuer, or the period's **invoice list** (sortable, CSV); filters for all of these |
| ⚙ Settings (account menu) | Personal only: account (name, password, mail program); fiscal year start (read from `config/idoszakok.toml`); per browser: custom periods (name + dates, shown in the period picker), the “new customer” window (days), theme (automatic, light, grey, dark; the colour comes from the module), language, reset column layouts / welcome / everything |
| ? (top bar) | Help: a short guide to the whole site (search, tabs, sales controls, sorting/moving/resizing columns, filters and links, export, data and figures, settings). On the first visit a welcome message in the corner points to it (closes with ✕ or by itself) |
| Control › Felhasználók | Users and invitations (permission `invite`: a lead invites to the roles allowed and withdraws their own invitations; admin: role, Ügyintéző link, disabling, reset links, sign-in log) |
| Control › Szerepkörök | Roles (admin) |
| Control › Levélsablonok | Dunning letter templates (permission `dunning`) |
| Control › Levelezés | Outgoing mail settings, queue, test mail (admin) |
| Control › Bejelentések | Every problem report (admin); others open their own from the flag icon, in the module they are in |
| Control › Modulok | (admin) the order of the modules (Control stays last) and of the tabs in each, each role's start module, and the **module colours** (one colour picked per module; only its
hue and chroma, capped, are kept; a **pastel palette** of ten hues (a small picker next to each module, with an own-colour option) offers ready choices that read well in every theme, and a note warns when two modules' hues are too alike, and `core/color.js` makes the tokens for each theme at the
built-in OKLCH lightness, so every choice stays readable; kept in the browser too, so it applies
before the page draws); saved by the auth service (`POST auth/api/layout`, table `settings`), sent with `auth/api/me`, others get it at the next 10-minute check, without reloading. Switching pages on and off stays in `config/funkciok.toml` (shown here as “Kikapcsolva”) |
| ⚠ (top bar) = Control › Adatbetöltés | Import status (permission `status`): the file time of every export (customers, invoices, open items, payment terms; an export older than 30 hours, weekends not counted, is marked and turns the icon red), warnings from the last import (searchable), stale-data alert, data sources with row counts, skipped blocked customers. The icon is grey when all is well, amber with a count when there are warnings, red when the export is overdue |

**Search** (top bar and every list's search box) forgives the spelling: accents
(`szabo` = Szabó), punctuation (`aap` = A.A.P., `A-B` = AB), spaces (`proform` = Pro Form),
company forms in the query (`kft szamos` finds Szamos Zrt.), leading zeros in numbers, tax
numbers with or without hyphens, EU VAT numbers with or without the country code; words in
any order. The top bar ranks the exact number first, then names starting with the query.
In Értékesítés the box also finds invoice numbers. Code: `core/search.js`, tests:
`node web/tests/search_test.js`.

Filters, sorting and the open customer are in the URL: links can be shared and bookmarked.

Tables (Vevők, Ügyintézők): click a header to sort, drag a header to move the column,
drag a header's right edge to resize it (double-click the edge: automatic widths).
Automatic widths are worked out once per table from **all** its rows (the longest values,
measured with the cells' fonts; `autoWidths()` in `ui/components.js`), so the columns don't
jump when paging, sorting or filtering; they only grow if a later draw has more rows.
Tables fit their box, no sideways scrolling: each column has an ideal width (its widest value
on one line) and a minimum (text breaks between words and after hyphens, headers may take
two lines; numbers, dates and codes stay whole). Narrower boxes shrink the text columns first;
if that is not enough the table goes **tight** (6px cell padding, 12px text, an amount's unit
may move under the number). No column is hidden; only a phone, below every minimum, scrolls.
Re-fitted live when the window is resized (`fitTable()`). Widths dragged by hand win.
The layout is saved per table in the browser; "Oszlopok alaphelyzetbe" resets it.
Every table (`drawTable()`, more than 10 rows) has a **Sor/oldal** slider at the top right:
10, 25, 50, 100 or 200 rows a page, saved per table in the browser (`rows:<id>`); the page
holding the first row shown stays open. Settings › "Táblázatok alaphelyzetbe" clears both.
CSV export uses the displayed column order. The theme switch (Automatikus / Világos /
Sötét) is next to the language switch.

## Cikkek (article master)

The proALPHA article export (`parts_webd`, `;`-separated UTF-8), placed in the exports
folder; recognised by the `Cikk`, `CF`, `CCs`, `Megnevezés1` columns (`[cikkek]` in
`config/oszlopok.toml`). Only fields with real values are read; stock and revenue
figures are not shown, and articles are not linked to invoices (yet).

| Field | Column | Notes |
|---|---|---|
| number, name | `Cikk`, `Megnevezés1–3` | proALPHA breaks names at 30 characters, often mid-word; a line starting in lower case after a full line is glued on |
| old code | `Megnevezés4` | `hibás cikkszám` there marks a bad article number instead |
| type ("Cikkfajta") | `Cikk` | by the start of the article number: `[cikkszam_fajtak]` (91… Késztermék, 31… Fólia, 41… Lemez, 11… Alapanyag, 92… Szolgáltatás, 62… Göngyöleg; longest start wins); made / bought from `[cikkszam_tar]`, else from the CF's group (`[cikkfajta_tar]`) |
| CF, group, business line, unit | `CF`, `CCs`, `Üzletág`, `RME` | names from `kodlistak.toml`; the proALPHA CF is its own column |
| product manager | `TermékM` | user name; pair it with the Ügyintéző name in `[ugyintezok]` so it links to the Ügyintéző page |
| search term, selection | `Keresőfogalom`, `Kiválasztás` | |
| left out | `Megnevezés3` / `Kiválasztás` / `Keresőfogalom` = `ZÁROLT`, `Arch`; `Megnevezés4` = `hibás cikkszám` | blocked and bad articles are skipped, only counted (⚠ page) |
| no statistics | `Vevőstat.` = Nem vezet | kept, flagged |
| unit weight | `Tömeg/RME` | kg in the export, shown in grams, not rounded (0,0014 kg → 1,4 g/db); for Késztermék (91…) it is a table column and replaces the unit on the article page; 0 counts as missing: red in the table, exactly 1000 g yellow (probably a default); the unit weight filter appears with the Késztermék kind |

The tab lists and filters them (kind, made / bought, group and business line trees,
product manager, statistics), clickable tiles and an Items / Breakdown switch (remembered); each article has its own page, and the
Ügyintéző page gets a "Termékei (cikkek)" card. A failing article export only hides
the tab (the previous import's articles are kept), like every other export.

## NAV (Online Számla, OSZLA)

The proALPHA OSZLA export (`oszla_status_webdash`): one row per invoice, whether it was sent
to the tax authority. Recognised by the `Owning_Obj` and `OSZLA St` columns (`[oszla]` in
`config/oszlopok.toml`); it needs the invoice export too: `Owning_Obj` is the invoice's
`V_BelegKopf_Obj`, so every row links to exactly one invoice.

| Field | Column | Notes |
|---|---|---|
| invoice | `Owning_Obj` | number, customer, date, amount from the invoice export |
| status | `OSZLA St` | 0 not sent yet, 1 sent to NAV, 2 accepted, 3 rejected, 5 sending failed, 6 processed by hand (names in `[oszla_allapotok]` of `kodlistak.toml`); codes not named yet show as "other" |
| transaction | `Tranzakció-az.` | NAV transaction ID |
| created / changed | `FelvDátum` + `FelvIdő`, `Adatrögzítő`; `MódDátum` + `MódIdő`, `Módosító` | |
| comment | `Kommentár` | CSV only |

The NAV tab: clickable tiles: **Elutasított** (3), **Folyamatban** (0, 1), **Hiba** (5),
**Rendben** (2, 6);
search (invoice no., customer, transaction ID), invoice date range, CSV. An invoice
with more than one OSZLA row keeps the latest; rows whose invoice is not on the page (a
blocked customer's invoice, another document type) are only counted on the ⚠ page; a row
whose invoice is not in the invoice export at all (e.g. newer than that export) is shown
with the OSZLA data (date = OSZLA creation date).

## Eszközök (tools)

The **Eszközök** (Tools) module, above Control in the module menu, holds the tools: for everyone who can sign in, no data loaded,
everything stays in the browser (`funkciok.toml`: `eszkozok`).

- **ProAlpha táblázat-igazító**: an Excel range (Ctrl+C) becomes text aligned with spaces for
  a proALPHA position text, at most N characters a line (91 = Courier New 9 pt): automatic
  column widths (the widest column shrinks first, long text wraps at word boundaries),
  columns on/off, shortened headers, widths dragged on a ruler, ASCII frames, copy to the
  clipboard. Ported unchanged from the standalone `tablazat-igazito.html`: the logic is
  `web/public/js/tools/aligner-core.js` (tests: `node web/tests/aligner_test.js`), the page
  `web/public/js/views/tools.js`. Settings are remembered per browser.

## Nem véglegesített (unfinalized invoices)

From the invoice export: the invoices (BF = R) still open in proALPHA, marked by a yes/no
column (`open_flag` in `[szamlak.oszlopok]`; which values mean "open": `nyitott_ertekek` in
`[szamlak]`, e.g. `["Nem"]` for a reversed "Véglegesítve" column). Without that column in the
export the tab is hidden. Cancelled invoices (Sto) are not listed; the invoices still count
in sales as before.

| Field | Column | Notes |
|---|---|---|
| open | `Ny.` (`open_flag`; I = open, N = finalized) | the values that mean open: `nyitott_ertekek`; the ⚠ page lists the values found |
| waiting since | `Bizonylatdátum` (date) | |
| entered by | `Adatrögzítő` | |

The tab: days waiting (today − document date); tiles **7 napon belül**, **8–30 napja**
(yellow), **30 napnál régebben** (red) with their HUF totals; filter by Ügyintéző and by
who entered it; CSV. A separate page permission (`drafts`): a role can see this list
without the rest of the invoices; on upgrade every role that sees Kintlévőségek gets it.

## Kintlévőségek (open items)

A snapshot of what customers owe **today**, from two proALPHA exports placed in the
same exports folder (`;`-separated; recognised by their columns):

| Export | proALPHA | Used |
|---|---|---|
| Open items (`nyitott`) | FO_OP | `FO_OP_Obj`, `FkviSzla` (customer no.), `BizSz`, `Bizonylatdátum`, `NyT-összeg`, `NyT-össz SP`, `Pn`, `Kiegyenl.`, `Észrevétel1` |
| Payment terms (`fizhat`) | FO_ZahlZiel | `FO_OP_Obj`, `FizHatIdő` (due), `Felszólítás-esed.`, `Részösszeg`, `Fizetett`, `Fizetett skontó` (+ the `SP` = HUF columns), `Kiegyenl.`, `FsSz`, `Zárolt összeg` |

The two are joined by `FO_OP_Obj` (one or more payment terms per item). A term is
**open** when it is not settled and `Részösszeg − Fizetett − Fizetett skontó ≠ 0`;
**overdue** when its due date is before today (days overdue = today − due); **dunnable**
when the dunning date has passed too (`Felszólítás-esed.`; when empty: due + 10 days,
`felszolitas_napok` in `oszlopok.toml`). Amounts are what is still open, in the item's
currency and in HUF straight from the export (`SP`, no conversion). Only accounts that
are customers in the customer export are shown: suppliers (4000…) and other accounts
(e.g. a currency clearing account) are left out. Negative items are shown with their
kind (see below) and count in a customer's balance; once past their due date they are in
"Lejárt" too (only positive items can be dunned). Checked against proALPHA's own
list for two customers (number of overdue items, amounts, due and dunning dates).

**What each open item is** (`classify_items` in `receivables.py`). Every item stays, negative ones too, so the total matches
proALPHA. Each gets a `doc` kind, told from the invoice export:

| `doc` | What | How it is recognised |
|---|---|---|
| `invoice` | invoice | in the invoice export, positive |
| `negative_invoice` | invoice with a negative amount (e.g. after a claim, 11001667) | in the invoice export as "Számla", negative |
| `corrective` | corrective invoice (helyesbítő számla, proALPHA type "Jóváírás", e.g. 12000012) | type in `negativ_tipusok`, or named by an invoice's `Helyesb. infó` |
| `migrated` | taken over from the old system (number 20251231, shared by hundreds) | `Külső bizonylat` filled (old number: `V-DEV-…`, `MOD-…`) |
| `other` | payment, transfer, manual posting | not in the invoice export |
| `unknown` | – | no invoice export |

A corrective invoice names its original through the **original's** row of the invoice
export: `Helyesb. infó` = "Helyesbítette: … bizonylatszám: 12000012" (column
`corrected_by`). The corrective item gets `corrects` = the original invoice no.; if that
invoice is still open (same customer and currency), both get `link` and `corrected` (the
part applied). An open item and an open negative item of the same customer, document number
and currency with **exactly** the opposite amount are linked too, as offsetting items
(`link_kind = "offset"`, e.g. NORSI 20251231: +536 296 / −536 296); one to one, only exact
amounts, because a shared number (20251231 has hundreds of items) alone is no link. Counts and HUF totals
per kind are in the source info (`sources.receivables.kinds`). On the page a negative
item shows its kind (corrective invoice, negative invoice, migrated item, other; hover:
the invoice it corrects or its old number); days overdue come first. A corrective
invoice whose original is no longer open says so (the amount
is owed back or to be offset; shown as "↑ <invoice no.> · kifizetve", the number opens the invoice). A linked corrective invoice stays right below
its invoice (a coloured bar on the left), with the columns **Nyitott · Helyesbítve ·
Maradék**; only what is left counts as overdue or dunnable. Offsetting items are shown the same way ("ellentételezve"). The button
"Összekapcsolt" lists all such pairs.

The tab: overdue / dunnable / not due totals (HUF, split by currency on hover), the
longest overdue item, buttons (all, overdue, just overdue = overdue but the dunning date
not yet passed, dunnable, not due, negative items), filters for Ügyintéző and partner, the items table (partner, Ügyintéző,
document no. with its date, due, status (days overdue, dunnable or from when, and for a
corrective invoice the invoice it corrects), open (with the corrected part or, if partly paid,
the invoice amount), left (foreign currency: HUF below); level and remark only when any;
the CSV export has every detail) or one row per partner (overdue, dunnable, not due, negative items,
balance), CSV export. A customer's page lists its open items; an Ügyintéző's page
shows the overdue total of their customers. The tab only appears when both exports are
there (and `kintlevosegek = true` in `funkciok.toml`); if one of them fails, the rest of
the import still updates and the previous open items stay online.

## The invoice export (proALPHA document headers)

One row = one document. The export mixes document types; only the **BF** column
tells them apart (the SzlT column says "Számla" on every row):

| BF | Document | Used as |
|---|---|---|
| R | invoice | **sales** |
| VFP | | skipped (no longer counted as sales; add it back to `szamla_bf` if needed) |
| A | offer | **offers**: counted per Ügyintéző (how many, to whom); never sales |
| L | delivery note | skipped – its invoice (R, same amount) is already counted |
| U, others | | skipped |

The lists are `szamla_bf` and `ajanlat_bf` in `[szamlak]` of `config/oszlopok.toml`;
the ⚠ status tab shows how many documents of each type arrived and what was done
with them. Checked against proALPHA's own report for customer 3000146: the R invoices
match it exactly; counting the delivery notes too would have doubled the amounts.

Other columns used (see `[szamlak.oszlopok]`):

| CSV column | Field | Notes |
|---|---|---|
| V_BelegKopf_Obj | `doc_id` | internal document ID: the export repeats some documents on identical rows; they count once |
| BizSz | `id` | document number |
| Vevő | `customer_id` | links the document to the customer (leading zeros don't matter) |
| Bizonylatdátum | `date` | decides the period. For the date of supply use `"Adódátum#3"` |
| Nettó telj.összeg / Bruttó telj.összeg | `net` / `gross` | the amounts used for sales |
| Végösszeg / Br. végösszeg | `net_check` / `gross_check` | checks: must equal the amounts above; stand in when those are empty |
| Pn | `currency` | same code list as the customer export |
| SzlT | `kind` | types listed in `negativ_tipusok` (default "Jóváírás" = corrective invoice) count negative |
| Helyesb. infó | `corrected_by` | on an invoice that was corrected: the corrective invoice's number (links it in the open items) |
| Ügyintéző | `clerk` | the user who issued the document (e.g. `csikos.tamas`). Offers go to this Ügyintéző; pair user names with the customer export's names in `[ugyintezok]` of `config/kodlistak.toml` if they differ |

- Currencies are never added together; every total is per currency.
- The export has no payment data, so open invoices are switched off (the customer
  page shows the latest invoices instead).
- Documents of blocked or unknown customers are skipped and reported.

## The viewed period

Chart bars are clickable: a sales bar (dashboard, Sales tab, customer and Ügyintéző pages) opens the Sales tab on that date range with the same filters (customer, Ügyintéző, currency) and a finer breakdown, with the invoice list switched on (sortable, CSV export); a bar of the new-customers chart opens the customers created that month. Rows of the Sales period table link the same way.

The period picker in the top bar sets the period for every "this period" figure on
the site: sales, active and new customers, offers, the Ügyintéző and customer pages,
and the Sales tab (which can still take its own custom dates).

**Periods are always whole calendar units, never counted back from today:** "this
quarter" on 30 Nov is 1 Oct – 31 Dec. The control is `◀ [period ▾] ▶`:

- **◀ ▶** move the selection by its own length (a quarter → the next quarter;
  Jan–Mar → Apr–Jun). ▶ stops at the unit that contains today.
- **The middle** opens a panel: quick choices (this / last month, quarter, half year,
  year, all time), saved periods (shared from `config/idoszakok.toml`, own ones from
  this browser), and the **scale** – year, half year, quarter, month, week (Monday–Sunday,
  ISO numbers), day – with a grid of its units (a calendar for weeks and days). One
  click picks one unit, a second click another unit makes a range (Jan–Mar, 20–30 Nov).
  "Mentés névvel…" saves the selection as an own period. The choice is remembered per
  browser; old saved choices (this year, this quarter …) map to the matching units.
- **Fiscal year:** `uzleti_ev_kezdete` in `config/idoszakok.toml` sets the first month;
  years, half years and quarters follow it.
- **Comparison:** the same number of whole units right before (Q4 ← Q3, Jan–Mar ←
  Oct–Dec, 20–30 Nov ← 9–19 Nov), also while the period is still running (Q4 so far ←
  the whole of Q3, so a running period shows lower until it ends). A saved
  period with its own dates is compared with the equally long period right before it;
  "all time" has no comparison. In charts the n-th bar of the previous period stands
  next to the n-th bar of the current one; the remaining (future) part of a running
  period shows as empty bars.

## How the numbers are verified

1. **Automated tests** for the importer (parsing, matching, duplicates, credit notes,
   blocked customers, document types, offers, exact totals, row accounting):
   ```bash
   docker compose run --rm importer python -m unittest -v
   ```
2. **Control totals.** The importer writes the invoice count, the net sum per currency and the net total converted to HUF
   (exact, in cents) to `meta.json`. The page recomputes them on its own: from the
   invoices, via the customers, via the Ügyintézők and period by period (every invoice in
   exactly one week/month/quarter/half/year), and checks that every invoice row is
   accounted for (invoices + offers + skipped types + invalid + blocked customers' + duplicates
   = rows in the file), and that every offer belongs to exactly one Ügyintéző.
   The results are on the ⚠ status tab ("Ellenőrzések"); any mismatch turns the icon red.
3. **Matching rules:** customer numbers match regardless of leading zeros
   (`0003000048` = `3000048`); Ügyintéző names that differ only in case or spacing are one
   person (reported as a warning); sales per Ügyintéző use the customer's *current*
   Ügyintéző, so a customer's whole history moves with it if the Ügyintéző changes.

## Data quality and precision

- IDs stay text (leading zeros survive). Amounts are parsed exactly (Decimal) and
  summed in the browser as integer cents. Foreign amounts are converted to HUF in the
  importer (amount × `Valutaárf.`, rounded to the fillér); a foreign invoice without a
  rate is left out of the HUF totals and reported.
- Rows without a key, duplicates, unreadable dates/amounts and unknown codes are
  reported with file name and line number (⚠ status tab + importer log).
  Warnings about specific records name them: customer numbers and invoice numbers are
  clickable chips on the ⚠ tab (a customer opens its page, an invoice opens that day's
  invoices of its customer), and a customer's page lists the warnings about it.
- Column checks: a configured column missing from the file or empty in every row (most
  likely a wrong title in `oszlopok.toml`), many unreadable values in one column (one
  summary instead of one warning per row), and per invoice: empty `Nettó telj.összeg` (then
  `Végösszeg` stands in), `Nettó telj.összeg` ≠ `Végösszeg`, `Bruttó telj.összeg` ≠
  `Br. végösszeg`, no date, no currency. Each names the invoices.
- Each export is a full snapshot; with several files of one kind the newest wins.
- Files changed in the last 60 s are not read yet (`STABLE_SECONDS`), so a file SAP is
  still writing is never imported half-finished.
- The ⚠ status tab turns red when the export is older than 30 hours, not counting weekends.

## Known limitations

- The 4 FelvDátum columns: the first one is used. Check with real data which is the
  customer's creation date.
- No login. Authentication can be added in front of nginx without changing the app.
- CSV export: Excel drops leading zeros when opening a CSV directly. Use
  Data → From Text/CSV and set ID columns to Text.
