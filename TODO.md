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

## Belépés: meghívásos regisztráció, szerepkörökkel

Belépés nélkül semmi ne legyen elérhető: se az oldal, se a `/data/` alatti adatok.
Az ötletelés eredménye (2026-12-01):

- **Meghívás:** admin vagy vezető a „Felhasználók” oldalon megadja az e-mail-címet és a
  szerepkört. A rendszer nem küld levelet: elkészíti a linket, a „Küldés Outlookból” gomb
  megnyit egy kész levelet a saját Outlookban (nem kell SMTP).
- **A link:** egyszer használható, 48 óráig érvényes, egy e-mail-címhez kötött; a
  szerveren csak a hash-e tárolódik. Meghívó nélkül nincs regisztráció.
- **Regisztráció:** az e-mail-cím ki van töltve, nem módosítható; név és jelszó
  (legalább 8 karakter).
  Authenticator app (2. faktor) egyelőre nem kell.
- **Belépés:** e-mail és jelszó. Hibás próbálkozások után ideiglenes kitiltás, a
  munkamenet lejár, HttpOnly süti.
- **Szerepkörök:** mindenki minden adatot lát.

  | | Admin | Vezető | Ügyintéző |
  |---|---|---|---|
  | Adatok megtekintése | ✅ | ✅ | ✅ |
  | Meghívó küldése | ✅ | ✅ | – |
  | Felszólítás sablonnal | ✅ | ✅ | – |
  | Minden más (felhasználók letiltása, beállítások, ⚠ állapot) | ✅ | – | – |

- **Első admin:** a szerveren futtatott paranccsal jön létre.
- **Napló:** ki mikor lépett be, ki kit hívott meg.
- **Technika:** új `auth` konténer (Python, SQLite, argon2 jelszó-hash), az nginx
  `auth_request`-tel minden kérésnél megkérdezi. A webes port csak `127.0.0.1:100`-on
  figyeljen, hogy az Apache-ot ne lehessen megkerülni.
- **HTTPS:** egyelőre nincs (a SAP-nál sincs). Ha később lesz belső tanúsítvány, az
  Apache-ba tesszük; a süti akkor kapja meg a `Secure` jelzőt.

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

## Kintlévőségek: azonos számú számla és jóváírás

Ha ugyanannál a vevőnél ugyanaz a bizonylatszám egyszer pozitív, egyszer negatív
összeggel nyitott (pl. NORSI, 20251231, +536 296 / −536 296 Ft), a kettő ellentételezze
egymást. Ha nettó 0, mindkettő maradjon ki a lejártakból (tájékoztatás a ⚠ fülön); ha
különbözet marad, egy tétel maradjon a nettó összeggel. Egyelőre nem kell
(2026-12-01); a kész változat egyszer már elkészült és ki volt próbálva.

## Nyitott kérdések

- Melyik a négy `FelvDátum` oszlop közül a vevő valódi felvételi dátuma?
- Mit jelent a 389999-es számla a nyitott tételekben (devizaváltási vagy elszámolási
  számla)? Most kimarad.
- A proALPHA „Késedelmesek száma” / „ExKés bizonyl. sz.” mutatója mit számol? Ha kell,
  külön mutatóként hozzáadható.
- A befizetések exportja (`fiz`) csak 7 sort tartalmazott: hiányos? A pillanatnyi
  állapothoz nem kell, csak egy esetleges „fizetési fegyelem” mutatóhoz.
