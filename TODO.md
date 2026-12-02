# Teendők (később)

## Keresés: speciális esetek

A felső keresőmező és a listák keresője legyen elnézőbb az írásmódra.

- **Írásjelek:** az `A.A.P.` nevű vevőt találja meg `aap`-ra is, és fordítva. A pontokat,
  vesszőket, kötőjeleket, perjeleket és `&`-et hagyja figyelmen kívül
  (pl. `A-B Kft` = `AB Kft` = `A.B. Kft.`).
- **Ékezetek:** `szabo` találja a `Szabó`-t, `gepgyar` a `Gépgyár`-t.
- **Szóközök:** dupla vagy hiányzó szóköz ne számítson (`ProForm` = `Pro Form`).
- **Cégforma:** a `Kft`, `Kft.`, `Zrt.`, `GmbH` stb. ne zavarja a találatot; a név
  önmagában is elég legyen.
- **Szavak sorrendje:** a `kft szamos` is találja a „Szamos … Kft.”-t (részben már így van).
- **Számok:**
  - vevőszám vezető nullákkal vagy nélkülük;
  - adószám kötőjelekkel vagy nélkülük (`12345678-2-13` = `12345678213`);
  - EU-adószám országkóddal vagy anélkül.
- **Rangsor:** a pontos egyezés kerüljön előre, a névkezdet után a szó közbeni egyezés.
- **Egyéb esetek összegyűjtése:** amit a használat közben találunk, ide írjuk.
- Az ügyintéző-, partner- és számlaszám-keresésre is ugyanez vonatkozzon (Értékesítés,
  Kintlévőségek, Ügyintézők).

## Belépés: később

A meghívásos belépés a v4.0-ban elkészült (README: „Sign-in and roles”). Később:

- **HTTPS**, ha lesz belső tanúsítvány (Apache), utána `COOKIE_SECURE=1`.
- Esetleg második faktor (authenticator app vagy passkey); a passkeyhez HTTPS kell.

## Kintlévőségek: Outlook felszólítás sablon

A Kintlévőségek fülről egy kattintással felszólító e-mail egy partnernek.

- **Hogyan nyílik:** `mailto:` link vagy letölthető `.eml` / `.oft` fájl, ami Outlookban
  kész levélként nyílik meg (címzett, tárgy, szöveg); elküldeni az ügyintéző maga
  küldi el.
- **Címzett:** a vevő e-mail címe a vevőtörzsből.
- **Tartalom:** a partner lejárt tételei táblázatban (számlaszám, kelt, esedékesség,
  késés napokban, nyitott összeg pénznemenként), végösszeg.
- **Sablon:** magyar és angol (devizás / külföldi vevőknek), a szöveg egy
  config fájlban szerkeszthető (megszólítás, aláírás, bankszámlaszám).
- **Levelező:** felhasználónként a Beállításokban (Outlook asztali `.eml` – alap, Outlook web,
  Gmail, alapértelmezett `mailto:`).
- **Mely tételek:** csak a felszólíthatók (FSz), vagy minden lejárt – választható.
- **Ki küldheti:** vezető és admin (a belépés szerepkörei szerint).
- **Kérdés:** van-e céges levélsablon / arculat, amit követni kell?

## Sablonok szerkesztése a Beállításokban

A levélsablonok (meghívó, felszólítás magyarul és angolul) szövegét vezető és admin
szerkesztheti.

- **Presetek:** egy sablon lehet **saját** (csak a létrehozója látja és használja) vagy
  **közös** (mindenkinek). Közöset vezető és admin hozhat létre és módosíthat.
- **Küldéskor** választható a sablon; van egy alapértelmezett.
- **Helyőrzők:** pl. `{vevő}`, `{tételek}`, `{összesen}`, `{ügyintéző}`, `{aláírás}`.
- A sablonok a szerveren tárolódnak (az auth szolgáltatás adatbázisában), nem a böngészőben.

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

Az importer már besorol minden nyitott tételt (v4.2, README: „What each open item is”):
számla, negatív számla, helyesbítő számla (az eredeti számlához kötve, ha az még nyitott),
átvett tétel (régi rendszer, `Külső bizonylat`), egyéb. Semmi nem marad ki, az összeg
egyezik a proALPHA-val. A felület ezt még nem használja; terv:

- Partnerenként korosítás: nem lejárt, 1–30 … 90+, **párosítatlan negatív**, **egyenleg**.
- Felszólítható: jelzés, ha a párosítatlan negatív fedezi a lejártat.
- Tételesen a valódi megnevezés (helyesbítő számla / negatív számla / átvett tétel /
  egyéb), a helyesbítő számla az eredeti alatt, Helyesbítve / Maradék oszloppal.
- „Párosítatlan negatív tételek” lista a könyvelésnek, kor szerint.
- ⚠ oldal: egyeztető sor (összes nyitott = pozitív + negatív), fajtánként.
- A v4.1-es „jóváírás” feliratok és a „Jóváírással párosítva” gomb helyett a fenti.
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
