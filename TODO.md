# Teendők (később)

## Keresés: amit még érdemes lehet

A megengedő keresés a v4.7-ben elkészült (`web/public/js/core/search.js`, teszt:
`node web/tests/search_test.js`): ékezetek, írásjelek, szóközök, cégforma, vezető nullák,
adószám kötőjelekkel vagy nélkül, EU-adószám országkóddal vagy nélkül, rangsor; minden
keresőmezőben, az Értékesítésben számlaszámra is. Ha használat közben új eset jön elő,
ide írjuk (pl. elírások, rövidítések: „Szolg.” = „Szolgáltató”).

## Belépés: később

A meghívásos belépés a v4.0-ban elkészült (README: „Sign-in and roles”). Később:

- **HTTPS**, ha lesz belső tanúsítvány (Apache), utána `COOKIE_SECURE=1`.
- Esetleg második faktor (authenticator app vagy passkey); a passkeyhez HTTPS kell.

## Kintlévőségek: felszólítás – ami még hátravan

Kész (v4.4–4.5): felszólítás ablak (tételek kiválasztása, nyelv HU/EN/DE, sablon, előnézet),
mentett sablonok a Beállításokban (saját / közös, alapértelmezett nyelvenként), napló
(„utoljára felszólítva”). Később, ha kell:

- HTML-táblázat a levélben (Outlook `.eml`); most sima szöveg, hogy a webes levelezők is vigyék.
- Céges arculat / aláírás / bankszámlaszám mint külön beállítás (most a sablon szövegébe írható).
- Szűrő a Kintlévőségekben: „felszólítva” / „még nem felszólítva”, és a napló külön listája.
- Másolat (CC) az ügyintézőnek.

## Cikkek: később

Kész (v4.8): cikktörzs lista, szűrők (cikkfajta, gyártott / beszerzett, cikkcsoport- és
üzletág-fa, termékmenedzser, állapot), bontás, cikk lapja, ügyintézőnél „Termékei” kártya.
Később, ha kell:

- Értékáramlás-csoport (a cikkexport értékáramlás oszlopai) – egyelőre kimaradt.
- Összekötés a számlákkal / számlasorokkal (cikkenkénti forgalom) – ehhez számlasor-export kell.
- A Keresőfogalomban szereplő vevőszám linkje a vevő lapjára.

## NAV adatszolgáltatás (számlák beküldése)

Új export / oszlop jön arról, hogy a számla be lett-e küldve a NAV-nak (Online Számla).
Terv, ha megvan a minta:

- **Minta kell:** az export valódi oszlopaival (bizonylatszám vagy `V_BelegKopf_Obj`,
  beküldés állapota, ideje, NAV tranzakcióazonosító, hibaüzenet, ha van).
- **Ha csak egy oszlop a számlaexportban:** új mező a `[szamlak.oszlopok]`-ban; ha külön
  export: saját importer-modul, `oszlopok.toml` szakasz, `funkciok.toml` kapcsoló, elszigetelve.
- **Megjelenítés:** állapot a számla sorában (beküldve / hiba / nincs beküldve), szűrő az
  Értékesítésben, a ⚠ oldalon ellenőrzés: régebbi, még be nem küldött vagy hibás számlák.
- **Kérdések:** mely számlafajták kötelezők (belföldi, külföldi, helyesbítő)? Mennyi idő
  után számít késésnek?

## Könyvelési export bevezetése

Új proALPHA export a könyvelésből (főkönyvi tételek), új adatforrásként, a többihez
hasonlóan elszigetelve (saját importer-modul, `oszlopok.toml` szakasz, `funkciok.toml`
kapcsoló, ellenőrzések a ⚠ fülön).

- **Először tisztázni:** mi a cél vele? Például árbevétel a könyvelés szerint (és
  egyeztetés a számlákkal), költségek, fedezet / eredmény, ÁFA, vevő- és
  szállítóegyenlegek.
- **Minta kell:** egy kis, egymásra hivatkozó export a valódi oszlopokkal (mint a
  nyitott tételeknél), és a proALPHA-ban egy összeg, amivel ellenőrizni lehet.
- **Összekötés:** a meglévő adatokkal bizonylatszám, vevőszám és főkönyvi szám szerint.
- **Megjelenés:** külön fül vagy az Áttekintés / Értékesítés kiegészítése, a céltól függően.

## Kintlévőségek: negatív tételek megjelenítése (pénzügyi vezetői nézet)

Kész (v4.2–4.3): minden nyitott tétel besorolva (számla, negatív számla, helyesbítő számla,
átvett tétel, egyéb), semmi nem marad ki; a helyesbítő számla az eredeti alatt, az azonos
számú, pontosan ellentétes tételek ellentételezve; a táblában a fajta, a kifizetett eredeti
számla linkje; szűrők: Összes, Lejárt, Éppen lejárt, Felszólítható, Nem lejárt, Negatív,
Összekapcsolt. Még hátravan:

- Partnerenként korosítás: nem lejárt, 1–30 … 90+, **párosítatlan negatív**, **egyenleg**.
- Felszólítható: jelzés, ha a párosítatlan negatív fedezi a lejártat.
- „Párosítatlan negatív tételek” lista a könyvelésnek, kor szerint.
- ⚠ oldal: egyeztető sor (összes nyitott = pozitív + negatív), fajtánként.
- Kérdések: mik a 20…, 70… és rövid számú negatív tételek (befizetés, pénztár, kézi)?
  Felszólítás fedezett lejártnál? Lejárt bruttó vagy nettó a csempéken?

### Az igazolt példák (a besorolás alapja)

- **12000012** (3000319, −54 661 Ft, nyitott) helyesbítő számla: a **11000742** számlát
  helyesbíti. A hivatkozás az eredeti számla sorában van: `Helyesb. infó` = „Helyesbítette:
  szamlazas (2026.09.24, 12:23), bizonylatszám: 12000012”. Megnézendő még a 12000012
  saját sora (`SzlT` = Jóváírás? van-e visszahivatkozás, pl. `HelysbSzla`).
- **11001667** (3000368, −745,65 EUR, nyitott) negatív számla: `SzlT` = Számla, `Hely` =
  Nem, semmi nem hivatkozik rá; fejszöveg „Claim number: …” (reklamáció).
- **20251231**: 210 nyitott tétel közös száma, a régi rendszerből átvett tételek; a régi
  szám a `Külső bizonylat`-ban (`V-DEV-…`, `V-EU-…` számla, `MOD-…` módosító).

### Még hátravan

- A régi rendszerből átvett `MOD-…` módosítók összekötése a `V-…` számlákkal, ha a régi
  hivatkozás valahol megvan.
- A helyesbítő számla és az eredetije az Értékesítés számlalistájában is.
- Mintakészítő a valódi adatok ellenőrzéséhez: `tools/jovairas_minta.py`.

## Nyitott kérdések

- Melyik a négy `FelvDátum` oszlop közül a vevő valódi felvételi dátuma?
- Mit jelent a 389999-es számla a nyitott tételekben (devizaváltási vagy elszámolási
  számla)? Most kimarad.
- A proALPHA „Késedelmesek száma” / „ExKés bizonyl. sz.” mutatója mit számol? Ha kell,
  külön mutatóként hozzáadható.
- A befizetések exportja (`fiz`) csak 7 sort tartalmazott: hiányos? A pillanatnyi
  állapothoz nem kell, csak egy esetleges „fizetési fegyelem” mutatóhoz.
