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

## Kintlévőségek: negatív tételek kihagyása

A negatív nyitott tételek (eddig „jóváírás”-ként mutatva: 12… jóváírók, régi rendszerből
átvett `MOD-…` módosítók a 20251231 gyűjtőszámon, 11… negatívok, befizetések, kézi
könyvelések) **teljesen maradjanak ki** a Kintlévőségekből: se a táblában, se az
összegekben, se a vevő egyenlegében.

- **Kivétel:** ha a negatív tétel biztosan hozzá van kötve egy számlához (a számlaexport
  hivatkozása alapján, lásd lent), akkor a számla mellett jelenjen meg, és csökkentse azt.
- A kihagyott tételek száma és összege a ⚠ oldalon a forrásnál látszódjon (nem
  figyelmeztetésként).
- Ezzel együtt a v4.1-es azonos számú párosítás kikapcsolandó: a 20251231 nem egyedi szám
  (210 tételnél szerepel), így egy vevőn belül nem összetartozó tételeket is összevonhat.
- A gyűjtőszámú (20251231) tételeknél a `Külső bizonylat` (a régi számlaszám) legyen a
  megjelenített szám.

### Negatív tételek felismerése (a számlaexport alapján)

A nyitott tétel `BizSz`-e a számlaexport `BizSz`-ével párosítható (11…, 12… számok).

| Negatív nyitott tétel | Felismerés | Mi legyen vele |
|---|---|---|
| Jóváírás, eredeti számlával | a számlaexportban az **eredeti számla** sorában: `Helyesb. infó` = „Helyesbítette: … bizonylatszám: <jóváírás száma>” (és `Hely` = Igen) | a számla mellett, csökkenti azt (ha a számla még nyitott) |
| Jóváírás, nyitott számla nélkül | az eredeti számla már ki van egyenlítve vagy nincs meg | kimarad |
| Negatív számla (pl. 11001667, EUR, spanyol vevő) | `SzlT` = Számla, negatív | kimarad |
| Nem számla (befizetés, átvezetés, régi `MOD-…`) | nincs a számlaexportban | kimarad |

Igazolt példa (2026-12-02): a 12000012 jóváírás (3000319, −54 661 Ft, nyitott) a
**11000742** számlát helyesbíti: a 11000742 sorában `Helyesb. infó` = „Helyesbítette:
szamlazas (2026.09.24, 12:23), bizonylatszám: 12000012”. A hivatkozás tehát az eredeti
számla soránál van, nem a jóváírásénál. Még megnézendő: a 12000012 saját sora a
számlaexportban (`SzlT` = Jóváírás? van-e benne visszahivatkozás, pl. `HelysbSzla`).
Igazolt példa a negatív számlára: a **11001667** (3000368, −745,65 EUR, nyitott) a
számlaexportban `BF` = R, `SzlT` = Számla, `Hely` = Nem, `Helyesb. infó` üres, és egyetlen
számla sem hivatkozik rá. Fejszövege: „Claim number: …” – reklamáció miatti negatív
számla (bizonylatdátum 2026.07.16, rögzítve 2026.11.19). Kimarad.
Ha a számlaexport hiányzik: tartalékként a számsor (12… jóváírás) az `oszlopok.toml`-ból.

## Jóváírások: ami még hátravan

A Kintlévőségekben az azonos számú, egyszerre nyitott számla és jóváírás össze van
kapcsolva (v4.1, README: „An invoice and its credit with the same number”). Később:

- Saját számú jóváírás (a szokásos 12… jóváíró számla) összekötése a számlájával a
  számlaexport hivatkozása alapján: a 11001096-os számlánál a `Helyesb. infó` ezt írja:
  „Helyesbítette: … bizonylatszám: 12000066”; esélyes még a `HelysbSzla` és a `StoSzámla`.
  Mintakészítő: `tools/jovairas_minta.py` (a kimenetét kell megnézni).
- A régi rendszerből átvett `MOD-…` módosítók összekötése a `V-…` számlákkal, ha a régi
  hivatkozás valahol megvan.
- Ugyanez az Értékesítés számlalistájában.

## Nyitott kérdések

- Melyik a négy `FelvDátum` oszlop közül a vevő valódi felvételi dátuma?
- Mit jelent a 389999-es számla a nyitott tételekben (devizaváltási vagy elszámolási
  számla)? Most kimarad.
- A proALPHA „Késedelmesek száma” / „ExKés bizonyl. sz.” mutatója mit számol? Ha kell,
  külön mutatóként hozzáadható.
- A befizetések exportja (`fiz`) csak 7 sort tartalmazott: hiányos? A pillanatnyi
  állapothoz nem kell, csak egy esetleges „fizetési fegyelem” mutatóhoz.
