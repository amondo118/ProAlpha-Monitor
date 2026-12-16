# Teendők (később)

## Modulok (ötletek a Control után, v4.19)

- **Szerepkör-szerkesztő modulonként:** a lapok jelölőnégyzetei modulok szerint csoportosítva
  (Pénzügy, Értékesítés), és a Control-jogok (meghívás, felszólítás, ⚠) „Control” csoportban.
- **`#modul/lap` címek** (pl. `#finance/receivables`); a régiek átirányítással maradjanak.
- **Laponként eltérő szalagvezérlők:** most csak a Control rejti el az időszakot és a
  Nettó/Bruttót; pl. a Cikkek és a NAV lapon sem kellenek.
- **Elrendezés élőben:** a Modulok lap változását a többiek csak újratöltéskor látják; a
  10 perces adatfrissítés-ellenőrzés a `/me`-t is újraolvashatná.
- **Ki-be kapcsolás a felületen:** ma csak a `funkciok.toml`; ha kell, a Modulok lapon is,
  de akkor egy helyen (pl. a felület felülírja, a fájl csak alapérték).
- **Apró hibák, amiket útközben láttam:** a `settings.js` minden megnyitáskor új kattintás-figyelőt
  tesz a `#view`-ra (halmozódik; ártalmatlan, de javítandó); a táblákban lévő lenyílók
  (Felhasználók: szerepkör) natív kinézetűek; a mintaadat-sáv még „SAP”-ot ír.
- **Modulszínek:** most bármely színárnyalat választható; ha kell, javasolt paletta (a terv
  Raktár/Gyártás/Beszerzés színei) gyors választóként, és figyelmeztetés, ha két modul túl
  hasonló árnyalatú.
- **Új modul felvétele** (Raktár stb.): `MODULES` + alapszín a `core/color.js` `MOD_DEFAULT_COLOR`-ban + szín (`:root[data-module=…]` mindhárom
  témára, OKLCH-ban a többivel azonos világosság) + `.mod-dot` + `index.html` előrajzoló regex.

## Számlatételek (számlasorok): cikkenkénti forgalom

A Cikkek fül most a cikktörzset mutatja (v4.8–4.10). A cikkenkénti forgalomhoz a számlák
sorai kellenek:

- **Minta kell:** proALPHA számlasor-export a valódi oszlopokkal (bizonylat azonosítója vagy
  `V_BelegKopf_Obj`, cikkszám, mennyiség, mértékegység, nettó sorérték, pénznem).
- **Összekötés:** a számlához a bizonylat azonosítója, a cikkhez a cikkszám szerint.
- **Megjelenés:** a cikk lapján forgalom időszakonként és vevőnként; a vevő lapján a vett
  cikkek; a Cikkek fülön forgalom szerinti rendezés. A többi exporthoz hasonlóan elszigetelve
  (saját importer-modul, `oszlopok.toml` szakasz, `funkciok.toml` kapcsoló, ellenőrzés a ⚠ fülön).

## Termékár

A cikkek eladási ára (árlista / vevőnkénti ár) a cikk lapján és a Cikkek táblában.

- **Minta kell:** proALPHA árlista-export (cikkszám, vevő vagy árlista, ár, pénznem, árazási
  egység, érvényesség kezdete/vége, mennyiségi sávok, ha vannak).
- **Tisztázni:** listaár vagy vevőnkénti ár kell; melyik érvényes ár számít „a” termékárnak;
  a számlasorokból számolt tényleges átlagár (lásd Számlatételek) elég-e helyette vagy mellé.
- **Megjelenés:** a cikk lapján az érvényes ár(ak), a Cikkek táblában oszlopként; később
  ár / gramm (az egységtömegből) összehasonlításhoz.

## Térfogat és szín a cikk nevéből

A cikk nevéből (Megnevezés1–3) kiolvasni a térfogatot és a színt, hogy szűrni, csoportosítani
és összehasonlítani lehessen (pl. Cikkek fül, cikk lapja, később ár / liter).

- **Előbb megnézni:** a cikktörzsben van `Térfogat` (dm³) mező (`cikkek.volume`). Ha ki van
  töltve, az a megbízhatóbb forrás, és a névből csak a hiányzókat kell pótolni.
- **Minta kell:** 30–50 jellemző cikknév (kitalált változatban kerül a tesztekbe), hogy
  milyen írásmódok vannak: `500 ml`, `500ML`, `0,5 l`, `0.5L`, `1 liter`, `5 kg` (ez nem
  térfogat!), szín teljes névvel vagy rövidítve (`fehér`, `feh.`, `RAL 9010`, `fek`).
- **Felépítés:** az importer `articles.py`-ban, a szabályok egy új `config/cikknev.toml`-ban
  (térfogat-minták és mértékegységek → liter/dm³; színnevek és rövidítéseik → egységes név),
  így bővíthető kódváltozás nélkül. Kimenet: `volume_from_name`, `color` mezők.
- **Ellenőrzés:** a ⚠ fülön hány cikknél sikerült / nem sikerült, és ahol a név és a
  `Térfogat` mező ellentmond; a fel nem ismert nevek listája CSV-ben letölthető.
- **Megjelenés:** Térfogat és Szín oszlop + szűrő a Cikkek fülön, a cikk lapján is.
- **Tisztázni:** milyen mértékegységben mutassuk (ml / l / dm³); kell-e szín a késztermékeken
  kívül; mi legyen, ha egy névben két szín vagy két méret szerepel.

## Adatgyűjtés ODBC / SQL-ből CSV helyett

A proALPHA adatbázisából közvetlenül olvasni (ODBC / SQL lekérdezés), a kézi vagy ütemezett
CSV-exportok helyett.

- **Tisztázni:** milyen adatbázis és meghajtó (Progress OpenEdge ODBC?), van-e csak olvasó
  felhasználó, elérhető-e a szerverről a hálózaton, és mennyire terheli a lekérdezés az ERP-t.
- **Felépítés:** az importer mellé egy „gyűjtő” réteg, amely a lekérdezések eredményét
  ugyanabba a formába teszi, mint a CSV-k (ugyanazok az oszlopnevek), így a mostani
  importer-modulok, ellenőrzések és a ⚠ oldal változatlanul maradnak; exportonként
  választható, hogy CSV-ből vagy SQL-ből jön.
- **Biztonság:** a jelszó csak `.env`-ben / Docker secretben, csak olvasási jog, időkorlát
  és sorlimit a lekérdezéseken.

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

## Cashflow lap (likviditás-előrejelzés)

Mai pénzkészlet + várható befizetések − várható kifizetések, naponta / hetente a jövőbe,
egyenleggörbe csúszkákkal.

- **Kiindulás:** a mai bank- és pénztáregyenleg (pénznemenként, HUF-ra váltva is).
- **Bejövő:** a vevői nyitott tételek a fizetési határidő szerint (ez megvan: Kintlévőségek),
  a lejártak „ma + késés” napra; később a nyitott vevői rendelések várható számlázása.
- **Kimenő:** a szállítói nyitott tételek a fizetési határidő szerint; ismétlődő kiadások
  (bér, járulék, ÁFA, hitel, bérleti díj) kézzel, `config/cashflow.toml`-ban vagy a Beállításokban.
- **Csúszkák:** időtáv (1–26 hét), vevői késés (+0…60 nap, vagy vevőnkénti átlag a befizetésekből),
  behajtási arány a lejártakra (pl. 90+ nap 50%), EUR árfolyam; minimum-egyenleg vonal, figyelmeztetés,
  ha a görbe alá megy. Hover: az adott nap/hét be- és kifizetései; kattintás: a tételek listája.
- **Exportok:** bank/pénztár egyenleg (főkönyv 38x számlák vagy bankkivonat: számla, pénznem,
  egyenleg, dátum); szállítói nyitott tételek + fizetési határidők (FO_OP / FO_ZahlZiel szállítói
  oldala – lehet, hogy a mostani nyitott tételek exportban már benne van, az importer most kihagyja);
  befizetések előzménye (FO_Zahlung, a késési szokásokhoz); később vevői és beszerzési rendelések.
- **Lépések:** 1) csak vevői oldal + kézzel megadott kezdő egyenleg (export nélkül is megy);
  2) bankegyenleg-export; 3) szállítói tételek; 4) ismétlődő kiadások és késési modell.
- **Tisztázni:** mi számít „tőkének” (csak bank + pénztár, vagy a folyószámlahitel-keret is)?
  Pénznemenként vagy összevonva? Ki láthatja (csak vezető / admin)?
