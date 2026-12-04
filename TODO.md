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
