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
