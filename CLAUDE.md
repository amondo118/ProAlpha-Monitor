# ProAlpha Monitor – útmutató Claude-nak

Csak olvasó irányítópult a napi proALPHA CSV-exportokra. Az export, ill. a régebbi
szövegekben (README, mintaadat-sáv) néha „SAP” szerepel; a forrás ma a proALPHA.
Részletes leírás: `README.md` (angol), telepítés és frissítés: `DEPLOY.md` (magyar),
későbbi ötletek: `TODO.md`.

## Kötelező szabályok

- **Nyelv:** a felhasználónak magyarul válaszolj. A kód, a kommentek és a commitüzenetek angolul.
- **Verzió:** minden változás verzióemeléssel megy. Ennek a háromnak mindig egyeznie kell:
  `VERSION`, `CONFIG.version` a `web/public/js/core/base.js`-ben, `VERSION` az
  `importer/importer.py`-ban. Hibajavítás: patch (5.1.0 → 5.1.1), új funkció: minor (új modul is),
  major csak nagy, törő változásnál (pl. címrendszer, ahogy a v5-ben).
  Új funkciónál egy sor a `DEPLOY.md` verziós megjegyzései közé (a legfrissebb felül).
- **Git:** közvetlenül a `main` ágra, push után jelezd. Nincs PR, nincs külön ág, ha nem kérik.
- **Valódi adat soha nem kerülhet a repóba.** Valódi CSV-mintát csak a scratchpadben tarts;
  a felhasználó által feltöltött fájlokból a valódi vevő-, termék- és ároadatokat cseréld
  kitaláltra, mielőtt bármi bekerül. Tesztekbe és mintákba csak kitalált adat.
- **Titkok:** `.env` nincs a repóban (gitignore). `SMTP_PASSWORD`, `OSTICKET_API_KEY` és
  társai csak a szerveren a `.env`-ben; chatbe se kérd el őket.
- **Soha ne futtasd:** `docker compose down -v` – törli a fiókok kötetét (auth adatbázis).
- **Csak olvasó:** a monitor nem ír vissza a proALPHA-ba. Ami ezt kérné, azt jelezd.

## Környezetek

- **Dev:** a felhasználó a saját gépén, `http://localhost:8080`. `docker compose up --build`
  (a `compose.override.yaml` automatikusan bekerül). Üres `./exports` → kitalált adat (MINTA).
  - Minta fiókok, jelszó `minta1234`: `admin@`, `vezeto@`, `ugyintezo@`, `konyveles@`,
    `muszakvezeto@`, `gyari@`, `vendeg@minta.hu`.
  - Mailpit (kimenő levelek): `localhost:8025`; kamu osTicket: `localhost:8026`.
- **Prod:** belső szerver, `/srv/proalpha-monitor`, `WEB_PORT=100`. Frissítés:
  ```bash
  cd /srv/proalpha-monitor
  sudo git pull
  sudo docker compose -f compose.yaml -f compose.prod.yaml up -d --build
  ```
  A válasz végén mindig add meg ezt, és írd le, kell-e bármi más (pl. új `.env` sor,
  új export az exports mappába, `config/*.toml` módosítás a szerveren).

## Felépítés

```
proALPHA CSV (./exports) ─► importer (Python) ─► data.json + meta.json ─► auth szűri szerepkör szerint ─► nginx ─► böngésző
                              config/*.toml
```

- `importer/` – exportonként egy modul (`customers.py`, `invoices.py`, `receivables.py`,
  `articles.py`, `nav.py`). Az exportot az oszlopai alapján ismeri fel. Mezők és típusok:
  `datasets.py` (`FIELDS`), oszlopnevek: `config/oszlopok.toml`. Számok, dátumok,
  kódolás: `sap_parse.py`. Kitalált adat: `fake_data.py`. Belépési pont: `importer.py` `build()`.
  Egy hibás export csak magát rontja el (try/except, előző adat megmarad).
- `auth/` – Python stdlib + SQLite. `auth.py`: meghívó, fiók, munkamenet, API.
  `access.py`: `PAGES`, szerepkörök, `cut_data()` (szerepkör szerint vágja az adatot),
  `NEW_PAGES` (új lap egyszeri hozzáadása a meglévő szerepkörökhöz). `mailer.py`: SMTP
  (körönként egy kapcsolat). `osticket.py`: hibabejelentés.
- `web/public/` – sima script tagek, **nincs build lépés**; a sorrend az `index.html`-ben.
  - `js/i18n.js` – minden szöveg (`hu` és `en`), plusz a súgó (`HELP`).
  - `js/core/` – alap segédek, pénz, időszak, formázás, keresés, adat-indexelés
    (`data.js`), munkamenet, router (`VIEWS`, `TABS`).
  - `js/ui/` – fejléc (`chrome.js`), táblázat/szűrők/csempék (`components.js`), grafikonok, modal, felszólítás.
  - `js/views/` – lapnként egy fájl, `registerView(név, render, "funkció")`.
  - `js/tools/` – önálló eszközök tiszta logikája (pl. `aligner-core.js`).
  - `css/style.css` – egy fájl, színek tokenekből (téma: világos/szürke/sötét).
- `config/` – kézzel szerkesztett TOML, a szerveren is: `oszlopok.toml`, `kodlistak.toml`,
  `felszolitas.toml`, `funkciok.toml` (lapok ki-be), `idoszakok.toml`.

Egy lap nem függhet másik laptól: közös kód csak a `core/`-ba vagy `ui/`-ba kerül.

## Kinézet (design)

- **Betűk** (helyben tárolva, `web/public/fonts/`, mert a gyári hálózat nem éri el a Google Fontsot):
  IBM Plex Sans (szöveg, 400/600), IBM Plex Sans Condensed 700 (címek, nagy számok),
  IBM Plex Mono (kódok, azonosítók).
- **Színek csak tokenekből** (`css/style.css` eleje): `--bg`, `--surface`, `--surface-2`, `--border`,
  `--text`/`-2`/`-3`, `--accent` (+ `-hover`, `-soft`, `-text`), `--bar`, jelentésszínek
  `--good`/`--warning`/`--critical`, pillek `--pill-bad`/`-warn`/`-ok`. Új színt ne írj be
  közvetlenül, hanem tokent.
- **Témák:** világos, szürke, sötét (`data-theme`), plusz automatikus (rendszer szerint).
  **Kiemelőszín:** a modulé (`data-module`), minden témára külön értékkel (az admin a Control › Modulok lapon átállíthatja). Minden változtatást mind a három témában nézz meg.
- **Építőelemek** (`ui/components.js`): `filteredView()` (szűrősor + tartalom), `drawTable()`
  (rendezés, oszlopválasztás, CSV, sor/oldal csúszka), csempék, pillek, `refLink()`; kártyák `section.card` +
  `.card-head` (h2 + `.head-right`); ablak: `ui/modal.js`. Új lap ezekből épüljön.
- **Szabályok:** magyar szöveg mondatkezdő nagybetűvel; pénz `money.js`-sel (nettó/bruttó, HUF);
  dátum, szám `format.js`-sel; 390 px szélességen nincs vízszintes görgetés; billentyűzettel
  is használható (fókusz, `aria-*`); `prefers-reduced-motion` tiszteletben tartva.

## Modulszerkezet (v5)

Első terv: https://claude.ai/artifact/MVdHVjkj95aH1GhHtPLjcW. A választott kinézet (C2,
„Modulszalag”) tervvászna és pontos tervleírása (tokenek, méretek, viselkedés):
https://claude.ai/artifact/9GJgKpgC6p5hSZkGnzjZkd. Mindkettő az Artifact eszközzel olvasható.

**Kész (v4.18):** Pénzügy és Értékesítés modul (`MODULES` a `router.js`-ben), modulszalag a
fejléc alatt (modulnév + váltó, időszak, Nettó/Bruttó, fülek), modulszínek
(`:root[data-module=…]`, témánként), a saját színválasztás megszűnt, a Beállítások a fiókmenüben.
**Kész (v4.19):** Control modul (`views/control.js`, `views/modules.js`), lapjai a
`CONTROL_CAN` szerint (`router.js`); a Control sávján nincs időszak és Nettó/Bruttó. Modulok lap:
`S.user.layout` (auth `settings` tábla, `POST /auth/api/layout`); a Control mindig utolsó; a
ki-be kapcsolás maradt a `funkciok.toml`-ban (a Modulok lap csak mutatja). A váltó leírása a
látható lapok neve.
**Kész (v4.20):** modulszínek a Modulok lapon (`layout.colors`, modulonként egy hex);
`core/color.js` a színárnyalatból és (max. 0,11) telítettségből témánként rögzített OKLCH-
világossággal készíti a tokeneket, `html:root[...]` szabályokkal felülírja a CSS-beli alapot;
a kész CSS a `localStorage` `modcss` kulcsán is megvan, az `index.html` rajzolás előtt beteszi.
**Kész (v4.22):** Eszközök modul (`tools`, olívazöld `#57612d`) a Control fölött; a `FIXED_MODULES`
(Eszközök, Control) mindig alul, a Modulok lapon nem rendezhető; az Eszközök lapjai (`FREE_PAGES`)
mindenkinek látszanak. A fejléc csavarkulcsa megszűnt (az eredeti tervben az Eszközök még közös volt).
**Kész (v5.0):** címek `#modul/lap?…` (`pageHref()`, `parseHash()` a `router.js`-ben); a rövid
`#lap` forma (régi könyvjelzők, levelek, a kód saját linkjei) továbbra is működik, a `route()`
visszaírja a teljes formát (`replaceState`). Közös lap (vevő, súgó…) a címben szereplő modulban
nyílik. Szerepkör-szerkesztő: lapok modulonként, Control-jogok (felszólítás, Adatbetöltés,
meghívás) külön csoportban. Az elrendezés a 10 perces ellenőrzéskor (`poll` → `refreshLayout`)
mindenkinél frissül. Pasztell paletta (`MOD_PALETTE`, `core/color.js`) és figyelmeztetés a túl
hasonló színekre (`similarColors`). **Döntés:** a szalagvezérlők (időszak, Nettó/Bruttó)
legfeljebb modulonként térnek el, laponként nem (ma: Eszközök és Control nélkülük, CSS).
**Még nincs:** Raktár/Gyártás/Beszerzés (exportra vár), a C2 lapelemek (összesítő sáv stb.).
Ötletek a folytatáshoz: `TODO.md` › Modulok.

**Döntések:** az Értékesítés külön modul; a saját színválasztás megszűnt; a modulnevek egyelőre
a lenti listáéi. A Control adminisztrációs modul (nem csak adminé): lapjai jogosultsághoz kötöttek,
és csak az látja a modult, akinek legalább egy lapjához joga van.

**Control (v4.19):**

| Lap | Ki látja |
|---|---|
| Felhasználók | `invite` (vezető: meghívás a megengedett szerepkörökbe, saját meghívók; admin: teljes kezelés) |
| Levélsablonok | `dunning` |
| Adatbetöltés (a mai ⚠ lap) | `status` |
| Szerepkörök, Levelezés, Hibajelentések | csak admin |
| Modulok | csak admin: modulok sorrendje, lapok sorrendje modulon belül, a ki-be kapcsolás csak mutatva (marad a `funkciok.toml`-ban), alapmodul szerepkörönként (első belépés; utána az utoljára használt), színek (pasztell paletta vagy saját) |

Új jogosultság nem kell, a meglévők (`invite`, `dunning`, `status`) a szerveren is így ellenőriznek.
A Modulok beállítás az auth adatbázisába kerül, belépéskor a felhasználóval érkezik; ha üres,
a kódbeli sorrend marad. **Nem lesz:** lap áthelyezése másik modulba, modul átnevezése,
felhasználónkénti elrendezés. A Beállításokban csak a személyes rész marad.

Az eredeti terv lényege:

- A fejlécben „ProAlpha Monitor” mellett színes modulgomb (pl. **Pénzügy ▾**), lenyíló listával;
  csak a jogosult modulok látszanak, egy modulnál nem nyílik le. Lista alján, elválasztva: **Control**.
- Modulok és kiemelőszín: Pénzügy `#006c62`, Értékesítés `#315c92`, Raktár `#824c11`,
  Gyártás `#565190`, Beszerzés `#7f426c`, Control `#505c6c` (C2: azonos OKLCH-világosság). Csak a kiemelőszín vált;
  a piros/sárga/zöld jelentése mindenhol azonos.
- Modulonként saját fülsor és saját felső vezérlők (időszak, Nettó/Bruttó csak ahol kell).
  Közös: kereső, vevő- és cikklap, fiók (az Eszközök v4.22 óta külön modul). Cím: `#modul/lap`. Belépéskor az utoljára használt modul.
- Control: lásd fent a Control tervet.
- Javasolt elosztás: Értékesítés = Áttekintés, Értékesítés, Vevők, Cikkek, Ügyintézők;
  Pénzügy = Kintlévőségek, Nem véglegesített, NAV.
- **Nyitott kérdés:** végleges modulnevek.

## Új lap felvétele (ellenőrzőlista)

1. `web/public/js/views/<lap>.js` + `<script>` az `index.html`-ben.
2. `router.js`: `VIEWS`, és a modulja a `MODULES`-ban (ha fül: `TABS`; Control-lapnál
   `CONTROL_CAN` + `VIEW_CAN`); `chrome.js`, ha a fül adattól függ.
3. `auth/access.py`: `PAGES`, alap szerepkörök, `cut_data()`, és `NEW_PAGES`, hogy a
   meglévő szerepkörök is megkapják; `views/control.js`: `ROLE_PAGES`.
4. `config/funkciok.toml` kapcsoló; `i18n.js` szövegek hu+en, súgószakasz hu+en.
5. Ha új export kell: importer-modul, `datasets.FIELDS`, `oszlopok.toml` szakasz,
   kitalált adat a `fake_data.py`-ban, megjelenítés a ⚠ (status) lapon, teszt.
6. README szakasz, `DEPLOY.md` megjegyzés, verzióemelés.

## Tesztek

```bash
cd importer && python3 -m unittest
cd auth && python3 -m unittest
node web/tests/search_test.js
node web/tests/aligner_test.js
```

Felületi változásnál böngészőben is ellenőrizz (Playwright, a felhasználó bejelentkezése:
`POST /auth/api/login` `X-Requested-With: pam` fejléccel). Nézd meg asztali és mobil
(390 px, nincs vízszintes görgetés) szélességen, és hogy nincs JS-hiba.

## Docker a felhőben futó Claude-munkamenetben

A dockerd gyakran leáll. Újraindítás (az első parancs külön fusson):
```bash
rm -f /var/run/docker.pid
```
```bash
pkill containerd; (nohup dockerd > /tmp/dockerd.log 2>&1 &); until docker info >/dev/null 2>&1; do sleep 1; done
docker compose up -d --build
```
A frontend élőben csatolt (elég frissíteni), az importer és az auth képből fut:
kódváltozás után `docker compose up -d --build importer` (ill. `auth`), nem `restart`.

## Munkamód

- Egy beszélgetés = egy téma (pl. „Raktár lap”, „DNS”, „Termékár”). Hosszú
  beszélgetésekben elvesznek a részletek; ami tartósan fontos, az ide vagy a `TODO.md`-be kerüljön.
- Új export előtt kérj mintafejlécet (csak az oszlopnevek), és tisztázd, melyik oszlop mit jelent;
  a felhasználó a proALPHA-ban ellenőrizni tudja.
- A tervezett irány: munkakörönkénti munkaterületek (Pénzügy, Értékesítés, Raktár, Gyártás,
  Beszerzés) egy közös kereten belül, modulokként – nem külön projektek.
