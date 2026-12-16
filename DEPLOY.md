# Telepítés Debian / Ubuntu szerverre (apt, SSH-n bent a szerveren)

A lépések apt-alapú rendszerre vonatkoznak: Ubuntu 22.04 / 24.04 vagy Debian 12. Minden
parancs `root`-ként vagy `sudo`-val fut. A rendszer két konténer: `web` (nginx, az oldal) és
`importer` (Python, a CSV-k feldolgozása). A szerverre csak Docker és Git kell.

## 1. Docker és Git telepítése (egyszer)

A Docker hivatalos apt tárolójából (az Ubuntu/Debian saját `docker.io` csomagja régi
Compose-t hoz). Előbb a szükséges eszközök:

```bash
sudo apt-get update
```

```bash
sudo apt-get install -y ca-certificates curl git
```

A Docker aláíró kulcsa (a parancs magától felismeri, hogy Ubuntu vagy Debian fut):

```bash
sudo install -m 0755 -d /etc/apt/keyrings
```

```bash
sudo curl -fsSL "https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg" -o /etc/apt/keyrings/docker.asc
```

```bash
sudo chmod a+r /etc/apt/keyrings/docker.asc
```

A tároló felvétele:

```bash
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

Telepítés:

```bash
sudo apt-get update
```

```bash
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Éles szerveren a Docker induljon el bootoláskor is (apt-tal telepítve ez alapból így van;
a konténerek `restart: unless-stopped` beállítással maguktól újraindulnak):

```bash
sudo systemctl enable --now docker
```

Ellenőrzés (Compose 2.24 vagy újabb kell):

```bash
docker compose version
```

## 2. A projekt letöltése

```bash
sudo git clone https://github.com/amondo118/ProAlpha-Monitor.git /srv/proalpha-monitor
```

```bash
cd /srv/proalpha-monitor
```

Ha a repó privát, a `git clone` felhasználónevet és jelszót kér: a jelszó helyére egy
GitHub Personal Access Token kell (GitHub → Settings → Developer settings → Tokens,
csak olvasási joggal), vagy SSH deploy key.

## 3. Beállítások (`.env`)

```bash
sudo cp .env.example .env
```

```bash
sudo nano .env
```

A fontos sor: **`EXPORTS_DIR`**, az a mappa, ahová a SAP/proALPHA a napi CSV-ket menti,
például:

```
EXPORTS_DIR=/srv/sap-exports
WEB_PORT=100
```

Ebbe a mappába kerül minden export: vevők, számlák, és a Kintlévőségek fülhöz a
**nyitott tételek** és a **fizetési határidők** exportja (pontosvesszővel tagolt CSV), a
Cikkek fülhöz a **cikkexport** (`parts_webd`), a NAV fülhöz az **OSZLA export**
(`oszla_status_webdash`).
A fájlneveknek nincs jelentősége: a program az oszlopaikról ismeri fel őket. A
Kintlévőségek fül csak akkor jelenik meg, ha mindkét export ott van.

`WEB_PORT`: ezen a porton érhető el az oldal; éles indításnál alapból **100** (ha a
`.env`-ben nincs megadva). Ha a hálózat ezt a portot nem engedi át (a ping átmegy, a
böngésző mégsem éri el), állíts be másikat, pl. `WEB_PORT=8080`.

Ha a mappa még nem létezik:

```bash
sudo mkdir -p /srv/sap-exports
```

### Ha az export hálózati megosztáson van (SMB/CIFS)

A megosztást a szerveren kell felcsatolni, a Compose ezt a mappát látja. Kell hozzá a
`cifs-utils` csomag:

```bash
sudo apt-get install -y cifs-utils
```

Bejegyzés az `/etc/fstab`-ban (csak olvasásra elég):

```
//fajlszerver/sap-export  /srv/sap-exports  cifs  credentials=/root/.smb-sap,ro,uid=0,gid=0,_netdev,nofail  0  0
```

A `/root/.smb-sap` fájlba kerül a felhasználó és a jelszó (`username=…`, `password=…`,
jogosultság: `sudo chmod 600 /root/.smb-sap`). Felcsatolás:

```bash
sudo mount -a
```

## 4. Indítás

```bash
sudo docker compose -f compose.yaml -f compose.prod.yaml up -d --build
```

Az éles indítás **nem** használja a fejlesztői `compose.override.yaml`-t: nincs mintaadat
(`FAKE_DATA=0`), a frontend a képbe van építve, a naplók méretkorlátosak.

Állapot: három konténer fut (`web`, `auth`, `importer`), a `web` mellett `healthy` kell álljon:

```bash
sudo docker compose ps
```

Importer napló (itt látszik, ha egy CSV-t beolvasott, vagy ha valami hibás):

```bash
sudo docker compose logs -f importer
```

### Az első admin létrehozása (egyszer)

Az oldal **csak belépés után** nyílik meg, és fiók csak meghívóval jön létre. Az első
admin meghívóját a szerveren adja ki ez a parancs (a saját e-mail-címeddel):

```bash
sudo docker compose exec auth python auth.py create-admin te@ceg.hu
```

Kiír egy linket (`http://<a szerver címe>/auth/register?t=…`). A `<a szerver címe>` helyére
írd azt a címet, amin az oldalt a böngészőben eléred (pl. `http://192.168.1.20`; ha az
Apache mögött alcímen fut, azzal együtt: `http://192.168.1.20/proalpha`), nyisd meg, add meg a neved és egy jelszót (legalább 8 karakter). A link 48 óráig érvényes és
egyszer használható. Utána a többieket a **Control › Felhasználók** lapon hívod meg.

Az első exportig az oldal ezt írja: „Még nincs importált adat”. Amint egy CSV megjelenik
az `EXPORTS_DIR`-ben, kb. 1–2 percen belül beolvassa (megvárja, hogy a fájl 60 másodpercig
ne változzon, hogy félig írt fájlt ne olvasson be).

## 5. Tűzfal

Ha a szerveren `ufw` fut (Ubuntun gyakori), nyisd meg a HTTP portot:

```bash
sudo ufw allow 100/tcp
```

Állapot:

```bash
sudo ufw status
```

Az oldal ezután: `http://<szerver-neve-vagy-IP>:100/` (más `WEB_PORT` esetén azzal a számmal).

## 5b. Ha a 80-as porton már fut Apache

Az oldal a meglévő Apache-on keresztül is elérhető egy alcímen
(`http://<szerver>/proalpha/`); a dashboard saját portja (`WEB_PORT`) ilyenkor
kívülről nem is kell. A proxy modulok bekapcsolása:

```bash
sudo a2enmod proxy proxy_http
```

Az `/etc/apache2/sites-enabled/000-default.conf` fájlban a `<VirtualHost *:80>` blokkon
belülre (a `WEB_PORT` értékével):

```
ProxyPass        /proalpha/ http://127.0.0.1:100/
ProxyPassReverse /proalpha/ http://127.0.0.1:100/
```

Ellenőrzés és újratöltés:

```bash
sudo apache2ctl configtest
```

```bash
sudo systemctl reload apache2
```

A belépés is működik az alcím alatt (minden cím relatív): a belépő oldal
`http://<szerver>/proalpha/auth/login`, a meghívó linkek is `/proalpha/…`-val készülnek.
Az Apache magától továbbadja a látogató IP-címét (`X-Forwarded-For`), ez kerül a belépési
naplóba. A dashboard saját portját ilyenkor elég a szerveren belül elérni.

Ha az Apache-ra semmi más nem épül, le is állítható (`sudo systemctl disable --now apache2`),
és akkor `WEB_PORT=80` közvetlenül használható.

## 6. Frissítés új verzióra

```bash
cd /srv/proalpha-monitor
```

```bash
sudo git pull
```

```bash
sudo docker compose -f compose.yaml -f compose.prod.yaml up -d --build
```

Az adatok nem vesznek el: az importer a meglévő exportokból újra előállítja őket.

### Verziók és visszaállás

Az éles szerverre érdemes megjelölt verziót telepíteni (`v1.0`, `v1.1`, …). A
verziók listája:

```bash
sudo git fetch --tags && git tag --sort=-v:refname | head
```

Egy adott verzió telepítése (pl. `v1.1`):

```bash
sudo git checkout v1.1
```

```bash
sudo docker compose -f compose.yaml -f compose.prod.yaml up -d --build
```

**Ha az új verzióval gond van**, ugyanígy vissza lehet állni az előzőre
(`sudo git checkout v1.0`, majd az indító parancs). Egy-egy hibás új rész verzióváltás
nélkül is kikapcsolható a `config/funkciok.toml`-ban (egy percen belül érvényes).
Visszatérés a legfrissebb fejlesztői állapotra: `sudo git checkout main && sudo git pull`.

Régi, már nem használt image-ek törlése időnként (helyet szabadít fel):

```bash
sudo docker image prune -f
```

### Frissítés v1-ről v2-re

A v2 a szokásos frissítéssel telepíthető (`git pull`, majd az indító parancs `--build`
kapcsolóval: **mindkét konténert újra kell építeni**). Amire figyelni kell:

- **Port:** éles indításnál az alapértelmezett port **100** lett. Ha a `.env`-ben van
  `WEB_PORT=…`, az marad érvényben.
- **Új config fájl:** `config/funkciok.toml` (részek ki-be kapcsolása). A `git pull` hozza;
  ha a szerveren a `config/` mappában helyi módosítás van, lásd a 7. pontot.
- **Átváltás forintra:** az `oszlopok.toml` `[szamlak.oszlopok]` részében kell lennie egy
  `rate = "Valutaárf."` sornak. A repóban benne van; ha a szerveren saját változat van,
  add hozzá kézzel.
- **Táblák:** a Vevők, az Ügyintézők és az ügyintéző vevői táblája egyszer visszaáll az
  alap oszlopsorrendre (új oszlopok).
- **v4.8 (Cikkek):** új `[cikkek]` szakasz az `oszlopok.toml`-ban és új kódlisták a
  `kodlistak.toml`-ban (`[cikkfajtak]`, `[cikkfajta_tar]`, `[cikkcsoportok]`, `[uzletagak]`,
  `[mertekegysegek]`); a `git pull` hozza. A cikkexportot (`parts_webd.csv`) az exports
  mappába kell tenni; amíg nincs ott, a Cikkek fül nem jelenik meg. A termékmenedzserek
  felhasználóneveit (pl. `zoltan.lovas`) a `[ugyintezok]` listában lehet az ügyintéző
  nevéhez párosítani, így a cikknél a név az ügyintéző lapjára visz.
- **v4.9 (NAV):** új `[oszla]` szakasz az `oszlopok.toml`-ban, új `[oszla_allapotok]` lista a
  `kodlistak.toml`-ban (0, 1, 2, 3, 5, 6; ha új kód jelenik meg, ide kell beírni). Az OSZLA
  exportot az exports mappába kell tenni; a számlaexport is kell hozzá. Ha az oszlopcím nem
  pontosan `OSZLA St`, az `oszlopok.toml`-ban kell átírni (a ⚠ oldal jelzi, ha nem ismeri fel).
- **v5.1 (táblázatok):** a táblázatok kiférnek a lapra: a hosszú szövegek és a fejlécek két
  sorba törnek, szűk helyen kisebb margó és betű; oszlop nem rejtőzik el. Az ügyintéző lapján a
  vevőlista teljes szélességű, az Értékesítés grafikonja és időszaktáblája szűk ablakban egymás alá kerül.
- **v5.0:** címek `#modul/lap` formában (a régi `#lap` könyvjelzők is működnek);
  szerepkör-szerkesztő modulonként csoportosítva; a Modulok lap változása a 10 perces
  ellenőrzéskor mindenkinél frissül; pasztell színpaletta és figyelmeztetés a túl hasonló
  modulszínekre. Nincs teendő, csak `up -d --build`.
- **v4.22:** **Eszközök modul** a Control fölött (Táblázat-igazító, mindenkinek; a fejléc
  csavarkulcsa megszűnt); az Értékesítés lap alján **Bontás / Számlák kapcsoló**; egységesítés
  (proALPHA feliratok, Control-hivatkozások, a Beállítások kattintás-hibája). Nincs teendő, csak
  `up -d --build`.
- **v4.21.1:** a táblázatok oszlopszélessége nem ugrál lapozáskor, rendezéskor, szűréskor
  (egyszer, az összes sorból számolva). Nincs teendő.
- **v4.21 (sor/oldal):** minden táblázat jobb felső sarkában csúszka: 10, 25, 50, 100 vagy
  200 sor egy oldalon, táblázatonként a böngészőben megjegyezve. Nincs teendő, csak `up -d --build`.
- **v4.20 (modulszínek):** a Control › Modulok lapon a modulok színe állítható (modulonként
  egy szín; a világosságot a téma adja, így minden témában olvasható). Nincs teendő, csak
  `up -d --build`.
- **v4.19 (Control modul):** a Beállítások admin részei a **Control** modulba kerültek
  (Felhasználók, Szerepkörök, Levélsablonok, Levelezés, Adatbetöltés = a ⚠ lap, Bejelentések,
  Modulok). A lapok jogosultsághoz kötöttek: a vezető a Felhasználókat és a Levélsablonokat
  látja. Új **Modulok** lap (admin): modulok és fülek sorrendje, alapmodul szerepkörönként; az
  auth adatbázisába ment (új `settings` tábla, magától létrejön). Nincs teendő, csak `up -d --build`.
- **v4.18 (modulok):** a fülek két modulba kerültek: **Pénzügy** (Kintlévőségek, Nem
  véglegesített, NAV) és **Értékesítés** (Áttekintés, Értékesítés, Vevők, Cikkek, Ügyintézők).
  A fejléc alatt a modul színében sáv: modulnév (lenyíló váltó), időszak, Nettó/Bruttó, fülek.
  A saját színválasztás megszűnt, a szín a modulé; a Beállítások a fiókmenübe került.
  Nincs teendő, csak `up -d --build`; a régi címek (`#receivables` stb.) továbbra is működnek.
- **v4.17 (Beállítások):** a nagy kártyák (Levélsablonok, Felhasználók, Szerepkörök, E-mail küldés)
  a címükre kattintva nyithatók-csukhatók; alapból csukva, a böngésző megjegyzi. Adatváltozás nincs.
- **v4.16.1 (levélküldés):** egy körben az összes esedékes levél egy SMTP-kapcsolaton megy ki
  (Gmailnél a gyors egymás utáni kapcsolatokat a szerver bonthatja); ha a kapcsolat megszakad,
  egyszer újra kapcsolódik. Nincs teendő, csak `up -d --build`.
- **v4.16 (Eszközök):** a felső sávban csavarkulcs: ProAlpha táblázat-igazító, mindenkinek.
  Nincs teendő; a `funkciok.toml`-ban `eszkozok = false` kikapcsolja.
- **v4.15 (Nem véglegesített fül):** a számlaexportba kell egy igen/nem oszlop, ami jelöli a
  nyitott (nem véglegesített) számlákat, és az `Adatrögzítő` oszlop. Az `oszlopok.toml`
  `[szamlak.oszlopok]` részébe: `open_flag = "Ny."` és `creator = "Adatrögzítő"`;
  ha fordítva jelöl (pl. „Véglegesítve”), a `[szamlak]` részbe `nyitott_ertekek = ["Nem", "N"]`.
  Az eltelt napok a bizonylatdátumtól számítanak. Amíg az oszlop
  nincs az exportban, a fül nem látszik (a ⚠ oldal jelzi, hogy nem találja). A szerepkörök közül
  mindegyik megkapja, amelyik a Kintlévőségeket látja; a Beállításokban elvehető.
- **v4.14 (osTicket):** új, nem kötelező `.env` sorok (`OSTICKET_URL`, `OSTICKET_API_KEY`,
  lásd 7b); nélkülük minden a régi módon működik.
- **v4.13 (szerepkörök, adatszűkítés):** a szerepkörök az adatbázisba kerülnek; az első
  induláskor létrejönnek (Admin, Vezető, Ügyintéző – a régi jogokkal –, plusz Könyvelés,
  Műszakvezető, Gyári munkás, Vendég), a meglévő felhasználók szerepköre nem változik. Az
  adatot ezentúl az `auth` konténer szolgálja ki szerepkör szerint szűrve: az `auth` és a
  `web` is újraépül (`up -d --build`). Beállítás: Beállítások › Szerepkörök (csak admin).
- **v4.12 (e-mail, elfelejtett jelszó, hibabejelentés):** új `.env` sorok a levélküldéshez
  (lásd 7b); beállítás nélkül is frissíthető, akkor a levelek nem mennek ki. Új adatbázis-
  táblák (automatikusan jönnek létre). Az nginx konfiguráció is változott: `web` újraépül.
- **v4.10 (cikkfajta a cikkszám elejéből):** új `[cikkszam_fajtak]` és `[cikkszam_tar]` lista a
  `kodlistak.toml`-ban. Ha új cikkszám-kezdet jelenik meg, a ⚠ oldal jelzi; ide kell beírni.
- **v4.11 (egységtömeg):** a késztermékeknél (91…) a Cikkek táblában és a cikk lapján az
  egységtömeg grammban, kerekítés nélkül (a `Tömeg/RME` oszlopból). Beállítani nem kell semmit.
- **Ellenőrzés:** a ⚠ oldal alján a „Verzió: oldal v2.x · importer v2.x” sor (a két szám egyezzen). Ha a kettő
  eltér, valamelyik konténer nem épült újra.

### Frissítés v3-ról v4-re (belépés)

A v4-től az oldal és az adatok **csak belépés után** érhetők el. A szokásos frissítés
(`git pull`, indító parancs `--build`-del) egy új konténert is elindít (`auth`).

1. Frissítés után az oldal a belépő képernyőt mutatja, és **senki nem tud belépni**,
   amíg nincs admin. Rögtön utána hozd létre az elsőt (lásd 4. pont, „Az első admin
   létrehozása”).
2. A többieket a Control › Felhasználók lapon hívd meg (vezető vagy admin):
   a gomb megnyit egy kész levelet a saját leveleződben a linkkel.
3. **Ellenőrzés:** belépés nélkül a `http://<szerver>/data/data.json` címre 401-et kell
   kapni (`curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:100/data/data.json`).

### Frissítés v4.x-en belül (v4.0 → v4.9)

A szokásos frissítés elég (`git pull`, indító parancs `--build`-del). Amire figyelni kell:

- **Két új oszlop az `oszlopok.toml`-ban (v4.2):** `[szamlak.oszlopok]`:
  `corrected_by = "Helyesb. infó"`, `[nyitott_tetelek.oszlopok]`: `external = "Külső bizonylat"`.
  A `git pull` hozza; ha a szerveren saját `config/` változat van, add hozzá kézzel (lásd 7. pont).
  Nélkülük az importer működik, csak a helyesbítő számlák és az átvett tételek nem
  ismerhetők fel.
- **A `web` és az `auth` konténert is újra kell építeni** (az indító parancs `--build`-del ezt teszi).
- **v4.5:** a levélsablonok és a felszólítási napló az `auth` adatbázisába kerülnek (az
  `auth-data` kötetbe, a fiókok mellé). Az új táblákat az `auth` induláskor magától
  létrehozza, a meglévő fiókokhoz nem nyúl. Mentéskor ez is benne van (lásd 7b).
- **v4.8 (Cikkek):** új `[cikkek]` szakasz az `oszlopok.toml`-ban és új kódlisták a
  `kodlistak.toml`-ban (`[cikkfajtak]`, `[cikkfajta_tar]`, `[cikkcsoportok]`, `[uzletagak]`,
  `[mertekegysegek]`); a `git pull` hozza. A cikkexportot (`parts_webd.csv`) az exports
  mappába kell tenni; amíg nincs ott, a Cikkek fül nem jelenik meg. A termékmenedzserek
  felhasználóneveit (pl. `zoltan.lovas`) a `[ugyintezok]` listában lehet az ügyintéző
  nevéhez párosítani, így a cikknél a név az ügyintéző lapjára visz.
- **Ellenőrzés:** a ⚠ oldal alján „Verzió: oldal v4.x · importer v4.x”, a kettő egyezzen;
  belépés nélkül a `data/data.json` 401-et ad (lásd fent).

### Frissítés, ha már vannak felhasználók

A fiókok, jelszavak, belépések, sablonok és a felszólítási napló az `auth-data` Docker-kötetben
vannak (`/data/auth.db`), **nem a kódban**: a `git pull` és az újraépítés nem nyúl hozzájuk.

1. **Mentés előtte** (biztonság kedvéért):

   ```bash
   sudo docker compose exec auth python -c "import sqlite3; s=sqlite3.connect('/data/auth.db'); s.backup(sqlite3.connect('/data/auth-backup.db'))"
   ```

   ```bash
   sudo docker compose cp auth:/data/auth-backup.db ./auth-backup-$(date +%F).db
   ```

2. **Frissítés:** `sudo git pull`, majd az indító parancs `--build`-del (6. pont).
3. **Az adatbázis-migráció magától fut** az `auth` indulásakor: az új táblákat
   (`CREATE TABLE IF NOT EXISTS`) és oszlopokat (`ALTER TABLE … ADD COLUMN`, ha hiányzik)
   hozzáadja, a meglévő sorokhoz nem nyúl. A bejelentkezett felhasználók bent maradnak.
4. **Ellenőrzés:** `sudo docker compose exec auth python auth.py list` (megvannak-e a fiókok),
   és belépés a böngészőben.

**Soha ne futtasd a `docker compose down -v`-t:** a `-v` a köteteket (a fiókokat is) törli.
Sima `down` / `restart` / `up -d --build` biztonságos.

**Visszaállás egy régebbi verzióra** (`git checkout <verzió>` + indítás): a régebbi `auth` a
neki ismeretlen új táblákat és oszlopot egyszerűen nem használja, a fiókok működnek.
Ha mégis a mentésből kell visszaállni:

```bash
sudo docker compose cp ./auth-backup-ÉÉÉÉ-HH-NN.db auth:/data/auth.db
```

```bash
sudo docker compose -f compose.yaml -f compose.prod.yaml restart auth
```

## 7. Konfiguráció módosítása (`config/*.toml`)

Az oszlopnevek, kódlisták, időszakok, a felszólító levél szövege (`felszolitas.toml`) a `config/` mappában vannak, és **újraindítás
nélkül** érvényesek: az importer egy percen belül észleli a változást és újra beolvas.

Ajánlott a módosítást a repóban végezni (commit + push), majd a szerveren `git pull`.
Ha a szerveren közvetlenül szerkesztesz, a következő `git pull` ütközhet; ilyenkor:

```bash
sudo git stash
```

```bash
sudo git pull
```

```bash
sudo git stash pop
```

Hibás config esetén az importer a naplóba írja a hibát, és a legutóbbi jó adat marad fent.

## 7b. Felhasználók és belépés

- **Szerepkörök:** Control › Szerepkörök (csak admin). Szerepkörönként: mely lapokat
  látja, minden vevőt vagy csak a sajátjait, kiket hívhat meg, felszólíthat-e, exportálhat-e
  CSV-t, látja-e a ⚠ oldalt. Új szerepkör egy meglévő másolataként jön létre; törléskor a
  felhasználói másik szerepkörbe kerülnek. A felhasználók, szerepkörök, bejelentések és az
  e-mail beállítás mindig csak adminé. Amit egy szerepkör nem láthat, annak az adatát a
  szerver el sem küldi.
- **Csak a saját vevők:** a Felhasználók táblában a „Saját ügyintéző” oszlopban kell
  megadni, melyik ügyintéző vevőit lássa (a név, ahogy az adatokban szerepel). Amíg nincs
  megadva, egy ilyen szerepkörű felhasználó egy vevőt sem lát.
- **Elfelejtett jelszó:** egy admin a Felhasználók táblában „Új jelszó link”-et készít,
  és elküldi. Ha az egyetlen admin felejtette el, a szerveren:

  ```bash
  sudo docker compose exec auth python auth.py reset te@ceg.hu
  ```

- **Fiókok listája** a szerveren: `sudo docker compose exec auth python auth.py list`
- **A fiókok** egy SQLite fájlban vannak az `auth-data` kötetben (jelszavak csak
  hash-elve). Mentés:

  ```bash
  sudo docker compose exec auth python -c "import sqlite3; s=sqlite3.connect('/data/auth.db'); s.backup(sqlite3.connect('/data/auth-backup.db'))"
  ```

  ```bash
  sudo docker compose cp auth:/data/auth-backup.db ./auth-backup.db
  ```

- **Biztonság:** 5 hibás jelszó után az adott fiók 15 percre zárolódik; 12 óra
  tétlenség után, és legkésőbb 7 nap múlva újra be kell lépni (`.env`:
  `SESSION_IDLE_HOURS`, `SESSION_MAX_DAYS`).
- **E-mail (noreply):** a meghívó, az új jelszó link, az „Elfelejtett jelszó” és a
  hibabejelentések e-mailjei. Amíg nincs beállítva, minden a régi módon működik (másolható
  link), és a belépő oldalon nincs „Elfelejtett jelszó”. Beállítás a `.env`-ben (az
  `.env.example` alján a minta), az adatokat az IT adja:

  ```
  SITE_URL=http://szerver-cime:100
  MAIL_FROM=ProAlpha Monitor <noreply@ceg.hu>
  SMTP_HOST=smtp.ceg.hu
  SMTP_PORT=587
  SMTP_TLS=starttls
  SMTP_USER=noreply@ceg.hu
  SMTP_PASSWORD=...
  ```

  A `SITE_URL` az a cím, ahogy a felhasználók megnyitják az oldalt (alútvonallal együtt,
  pl. `http://szerver/proalpha`); a levelekben lévő linkek erre mutatnak. Belső relay-nél
  (jelszó nélkül, a szerver IP-címe alapján) `SMTP_PORT=25`, `SMTP_TLS=none`, a
  felhasználó és a jelszó üres. Microsoft 365-nél a jelszavas SMTP helyett „SMTP relay
  connector” javasolt. A feladó domainjén legyen SPF/DKIM, különben a levelek spambe
  kerülhetnek. A szervernek ki kell jutnia a levelezőszerver portjára (587/465/25).
  Módosítás után: `sudo docker compose -f compose.yaml -f compose.prod.yaml up -d auth`.
  Ellenőrzés: Control › **Levelezés** › „Próbalevél”; a kimenő levelek
  állapota (elküldve / sorban / sikertelen, a hibaüzenettel) ugyanott látszik.
- **Hibabejelentések:** a felső sáv zászló ikonja; minden admin e-mailt kap róla. Az
  adminok a Bejelentések oldalon állítják az állapotot.
- **osTicket:** a bejelentések az osTicketben is létrejönnek, a bejelentő nevével (az
  osTicket küldi neki a visszaigazolást, és ott válaszoltok). Beállítás:
  1. osTicketben: Admin Panel › Manage › **API Keys** › Add New API Key: IP-cím = a
     ProAlpha Monitor szerverének címe (ahogy az osTicket látja), „Can Create Tickets” be.
  2. A `.env`-ben:

     ```
     OSTICKET_URL=https://helpdesk.ceg.hu
     OSTICKET_API_KEY=a-kapott-kulcs
     OSTICKET_TOPIC_ID=
     ```

     `OSTICKET_TOPIC_ID`: ha a jegyek egy adott súgótémába (Help Topic) menjenek, annak
     száma (Admin Panel › Manage › Help Topics, a téma szerkesztésekor az `id=` az
     címsorban). `OSTICKET_AUTORESPOND=0`: az osTicket ne küldjön visszaigazolást.
  3. `sudo docker compose -f compose.yaml -f compose.prod.yaml up -d auth`, majd egy próba-
     bejelentés: a Bejelentések oldalon megjelenik az osTicket-szám. Ha nem, ugyanott a
     hibaüzenet (pl. „API key not authorized”: rossz kulcs vagy IP-cím); javítás után
     „Újraküldés”.

  Az osTicket API csak létrehozni tud jegyet: a további munka és az állapot az osTicketben
  követhető, a ProAlpha Monitor Bejelentések oldala ettől függetlenül megmarad.
- **HTTPS:** most nincs. Belső hálózaton elfogadható, de a jelszó titkosítás nélkül megy
  át a hálózaton. Ha később lesz tanúsítvány (pl. a céges belső tanúsítványkiadótól), az
  Apache-ba kerül, és a `.env`-ben `COOKIE_SECURE=1`.

## 8. Hasznos parancsok

| Mit | Parancs |
|---|---|
| Első admin / új jelszó link | `sudo docker compose exec auth python auth.py create-admin EMAIL` / `… reset EMAIL` |
| Napló, belépés | `sudo docker compose logs --tail 50 auth` |
| Leállítás | `sudo docker compose -f compose.yaml -f compose.prod.yaml down` |
| Újraindítás | `sudo docker compose -f compose.yaml -f compose.prod.yaml restart` |
| Napló, web | `sudo docker compose logs --tail 50 web` |
| Importer tesztek | `sudo docker compose -f compose.yaml -f compose.prod.yaml run --rm importer python -m unittest` |
| Milyen fájlokat lát az importer | `sudo docker compose exec importer ls -l /exports` |

## Hibakeresés

- **„Permission denied” az exports mappára:** a fájlok nem olvashatók: `ls -l /srv/sap-exports`;
  hálózati megosztásnál ellenőrizd, hogy fel van-e csatolva: `mount | grep sap-exports`.
- **Nem jön be az oldal:** `sudo docker compose ps` (fut-e a `web`), tűzfal (5. pont),
  foglalt-e a port: `sudo ss -ltnp | grep :80` (pl. egy előre telepített `apache2` vagy `nginx`).
- **Az oldalon a ⚠ ikon piros:** az export 30 óránál régebbi (hétvégét nem számolva), vagy
  egy ellenőrzés nem stimmel. Részletek a ⚠ fülön és az importer naplójában.
- **A ping átmegy, a böngésző nem éri el:** a hálózat szűri azt a portot. Próbáld ki
  Dockertől függetlenül: a szerveren `python3 -m http.server 8099`, a másik gépről
  `curl -I http://<szerver-IP>:8099`. Ha ez sem jut át, válassz más portot (pl. 8080)
  vagy kérj portnyitást a hálózat gazdájától.
- **Minden oldal „500 Internal Server Error”:** a belépés-szolgáltatás nem fut. `sudo docker
  compose ps` (fut-e az `auth`), napló: `sudo docker compose logs --tail 30 auth`. Újraindítás:
  `sudo docker compose -f compose.yaml -f compose.prod.yaml up -d auth`. Amíg nem fut, az
  oldal zárva marad (nem nyílik meg belépés nélkül).
- **A belépő oldal stílus nélkül jelenik meg, vagy a belépés után 404:** alcím alatt
  (Apache) ellenőrizd, hogy a `ProxyPass` sor `/`-re végződik mindkét oldalon
  (`/proalpha/ http://127.0.0.1:100/`).
- **Senki nem tud belépni (nincs admin, vagy elfelejtette a jelszót):** lásd 7b
  (`auth.py create-admin` / `auth.py reset`).
- **„port is already allocated”:** más szolgáltatás (pl. egy másik webszerver) használja
  a 80-as portot; állíts be másik `WEB_PORT`-ot a `.env`-ben.
