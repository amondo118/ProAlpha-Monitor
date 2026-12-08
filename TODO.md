# Teendők (később)

## Cikkek: cikkenkénti forgalom (számlasorok)

A Cikkek fül most a cikktörzset mutatja (v4.8–4.10). A cikkenkénti forgalomhoz a számlák
sorai kellenek:

- **Minta kell:** proALPHA számlasor-export a valódi oszlopokkal (bizonylat azonosítója vagy
  `V_BelegKopf_Obj`, cikkszám, mennyiség, mértékegység, nettó sorérték, pénznem).
- **Összekötés:** a számlához a bizonylat azonosítója, a cikkhez a cikkszám szerint.
- **Megjelenés:** a cikk lapján forgalom időszakonként és vevőnként; a vevő lapján a vett
  cikkek; a Cikkek fülön forgalom szerinti rendezés. A többi exporthoz hasonlóan elszigetelve
  (saját importer-modul, `oszlopok.toml` szakasz, `funkciok.toml` kapcsoló, ellenőrzés a ⚠ fülön).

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
