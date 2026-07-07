# Fahrtenplaner auf einem Wegwerf-VPS

Ziel: ein kleiner Server, der die Fahrtenplanung ein paar Wochen hält, von
überall über einen Link erreichbar ist, mehrere Leute **gleichzeitig und live**
eintragen lässt, und den du **nach der Fahrt komplett löschst** – mitsamt allen
Daten. Kein Admin bei Nextcloud nötig, kein Eingriff in dein Heimnetz.

Zeitaufwand: ca. 30–45 Minuten für das erste Mal.

---

## Überblick: was wird gebaut

```
  Kolleg:innen  ──►  https://fahrt.deinedomain.ch
                          │
                          ▼
              ┌───────────────────────────┐
              │  VPS (CH/EU-Anbieter)      │
              │                            │
              │  Caddy  ──►  server.js     │
              │  (HTTPS)     (Node + SQLite│
              │              + Live-Sync   │
              │              + Passwort)   │
              └───────────────────────────┘
```

- **`server.js`**: dein eigener kleiner Server (nur Node-Bausteine, keine
  npm-Pakete). Er
  - liefert das HTML/CSS/JS aus,
  - speichert alles in einer **SQLite-Datei** (`fahrtenplan.sqlite`),
  - synchronisiert Änderungen **live an alle** (Server-Sent Events),
  - macht **stündlich eine Sicherung** (Ordner `backups/`),
  - schützt optional die ganze App mit **einem geteilten Passwort**.
- **Caddy**: kümmert sich automatisch um HTTPS-Zertifikate. Sehr empfohlen –
  ohne HTTPS reist das Passwort im Klartext.

> Kein PocketBase, keine Datenbank-Installation, kein SDK. Die ganze Logik
> steckt in `server.js` und den Dateien im Ordner `js/`.

---

## 0. Voraussetzungen

- Eine Bank-/Kreditkarte oder TWINT für den VPS (Kosten: ~5 CHF für den Monat).
- Optional eine (Sub-)Domain, z.B. `fahrt.deinedomain.ch`. Ohne Domain geht
  es auch – dann erreichst du es über die IP-Adresse, aber ohne einfaches HTTPS
  (und ohne HTTPS solltest du das Passwort nicht ernst nehmen).
- Dein Projektordner mit `server.js`, `fahrtenplaner.html`, `fahrtenplaner.css`
  und dem Ordner `js/`.

---

## 1. VPS erstellen (CH/EU-Anbieter)

Empfehlenswerte Anbieter mit Rechenzentrum in CH/EU:

- **Infomaniak** (CH, Genf/Wallis) – „Public Cloud", CH-Datenhoheit.
- **Exoscale** (CH, Zürich/Genf) – schweizer Cloud, einfache VMs.
- **Hetzner** (DE/FI) – sehr günstig, gutes Preis-Leistungs-Verhältnis.

Wähle die **kleinste** Instanz (1 vCPU, 1–2 GB RAM, ~10 GB Disk reicht
dreifach). Als Betriebssystem **Ubuntu 24.04 LTS**.

Beim Erstellen:
- **SSH-Key hinterlegen** statt Passwort-Login. Falls du noch keinen hast,
  unter Windows in PowerShell: `ssh-keygen -t ed25519` und den Inhalt von
  `C:\Users\<du>\.ssh\id_ed25519.pub` beim Anbieter einfügen.

Nach dem Erstellen bekommst du eine **öffentliche IP-Adresse**, z.B.
`203.0.113.42`. Die brauchst du gleich.

---

## 2. Mit dem Server verbinden

In der PowerShell (Windows hat SSH eingebaut):

```powershell
ssh root@203.0.113.42
```

Beim ersten Mal „yes" zum Fingerprint bestätigen. Du bist jetzt auf dem Server.

---

## 3. Grundabsicherung (5 Minuten, wichtig)

Alles als `root` eingeben:

```bash
# System aktualisieren
apt update && apt upgrade -y

# Firewall: nur SSH und Web durchlassen
apt install -y ufw
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Automatische Sicherheitsupdates einschalten
apt install -y unattended-upgrades
```

Beachte: Der App-Port (Standard **3000**) wird bewusst **nicht** in der Firewall
geöffnet. Von aussen erreichbar ist nur Caddy (80/443); Caddy reicht intern an
`server.js` weiter. So kommt niemand am HTTPS vorbei direkt an den Node-Server.

---

## 4. Node.js installieren

Der Server braucht ein **aktuelles Node** (für `node:sqlite` mind. Node 22+,
getestet mit Node 26). Über NodeSource:

```bash
apt install -y curl
curl -fsSL https://deb.nodesource.com/setup_current.x | bash -
apt install -y nodejs

node --version   # sollte v22 oder höher zeigen
```

> `node:sqlite` ist eingebaut – es muss **nichts** per npm installiert werden.
> Das Projekt hat bewusst keine Abhängigkeiten.

---

## 5. Projektdateien auf den Server bringen

Arbeitsverzeichnis anlegen (auf dem Server):

```bash
mkdir -p /opt/fahrt
```

Dann von deinem Windows-PC aus (in einer **neuen** PowerShell, nicht in der
SSH-Sitzung) den ganzen Projektordner hochladen. Wechsle in deinen
Projektordner und kopiere die nötigen Dateien:

```powershell
cd "C:\Users\<du>\...\Fahrtenplaner"
scp server.js fahrtenplaner.html fahrtenplaner.css package.json root@203.0.113.42:/opt/fahrt/
scp -r js root@203.0.113.42:/opt/fahrt/
```

> Nicht nötig auf dem Server: `tests/`, `tools/`, die `.md`-Dateien. Es reichen
> `server.js`, `fahrtenplaner.html`, `fahrtenplaner.css` und der Ordner `js/`.
> (`package.json` ist praktisch für `npm start`, aber optional.)

Kurzer Test auf dem Server, ob er startet:

```bash
cd /opt/fahrt
node server.js
# → "Fahrtenplaner läuft auf http://localhost:3000"
# mit Strg+C wieder beenden
```

---

## 6. Passwort festlegen und als Dienst laufen lassen

Damit die App nach dem Ausloggen weiterläuft und nach einem Neustart wieder
hochkommt, richten wir einen systemd-Dienst ein. Das **geteilte Passwort**
kommt über die Umgebungsvariable `FP_PASSWORD` – wer es kennt, kommt rein
(beliebig viele Leute gleichzeitig). Ohne `FP_PASSWORD` wäre die App offen.

Der Dienst wird **`fahrt`** genannt – das brauchst du gleich für die Verwaltung.

```bash
cat > /etc/systemd/system/fahrt.service <<'EOF'
[Unit]
Description=Fahrtenplaner (Node)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/fahrt
Environment=PORT=3000
Environment=FP_PASSWORD=HIER-EUER-GEMEINSAMES-PASSWORT
ExecStart=/usr/bin/node /opt/fahrt/server.js
Restart=always

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now fahrt
systemctl status fahrt --no-pager
```

> **Passwort ändern:** die Zeile `Environment=FP_PASSWORD=...` anpassen, dann
> `systemctl daemon-reload && systemctl restart fahrt`. Alle müssen sich danach
> neu anmelden.

Test (nur zur Kontrolle, direkt auf dem Server):

```bash
curl -s http://127.0.0.1:3000/api/state
# bei gesetztem Passwort → {"ok":false,"error":"Nicht angemeldet"} (401)
```

Das 401 ist hier **richtig** – es zeigt, dass das Passwort-Gate greift.

---

## 7. HTTPS mit Domain (dringend empfohlen)

Ohne Verschlüsselung reisen Passwort und Daten im Klartext. Mit einer Domain
richtet Caddy HTTPS in zwei Minuten automatisch ein.

Zuerst beim Domain-Anbieter einen **A-Record** setzen:
`fahrt.deinedomain.ch → 203.0.113.42`. Dann auf dem Server:

```bash
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

cat > /etc/caddy/Caddyfile <<'EOF'
fahrt.deinedomain.ch {
    reverse_proxy 127.0.0.1:3000
}
EOF

systemctl restart caddy
```

Wichtig: Caddy muss die **SSE-Verbindung** (`/api/events`) offen halten, damit
Live-Sync funktioniert. Das tut es standardmässig – `reverse_proxy` puffert
Server-Sent-Events nicht und lässt die Verbindung dauerhaft offen. Es ist also
keine Zusatzkonfiguration nötig.

Jetzt läuft es unter `https://fahrt.deinedomain.ch` mit gültigem Zertifikat.
Den Link **und das Passwort** verteilst du an die Gruppe.

> Ohne Domain kannst du diesen Schritt überspringen und die App über
> `http://203.0.113.42:3000` nutzen – dann musst du zusätzlich in der Firewall
> `ufw allow 3000/tcp` erlauben. Für ein paar Wochen intern machbar, aber
> Passwort und Daten sind dann unverschlüsselt unterwegs. Mit Domain + HTTPS ist
> es klar sauberer.

---

## 8. Anmeldung, Live-Sync und Admin-Modus

- **Anmelden & Identitäts-Zuordnung:** Beim Öffnen des Links erscheint eine kleine
  Anmeldeseite. Nach Eingabe des Passworts setzt der Server ein Cookie – man
  bleibt ca. 30 Tage angemeldet. Oben rechts gibt es einen **„Abmelden"**-Knopf.
  Gleich nach der erfolgreichen Anmeldung fragt die App einmalig **„Wer bist du?"**
  und zeigt eine Auswahl aller bisherigen Personen (oder die Option, als neue Person
  angelegt zu werden). Diese Zuordnung wird im Browser gemerkt (Cookie), damit die
  App weiss, wessen Einträge du angelegt hast. Der Button **„Wer bin ich?"** öffnet
  diesen Dialog später erneut, falls du deine Zuordnung ändern möchtest.
- **Live-Sync:** Trägt jemand etwas ein, sehen es alle anderen innerhalb einer
  Sekunde. Der Server ist die einzige Wahrheit; beim Speichern gilt
  „last-write-wins" (die letzte Änderung gewinnt). Für ein kleines Team, das
  sich abspricht, ist das genau richtig.
- **Admin-Modus (`?admin`):** Rufst du die Adresse mit `?admin` auf, z.B.
  `https://fahrt.deinedomain.ch/?admin`, schaltest du destruktive und
  planende Aktionen frei:
  - Der Knopf **„Demo laden"** wird sichtbar.
  - Der Knopf **„Datenbank leeren"** (löscht ALLE Fahrzeuge und Personen) wird
    sichtbar und fragt vorher nach.
  - Der Knopf **„Zuteilung leeren"** und **„Auto-Vorschlag"** (automatische
    Zuteilung) werden sichtbar.
  - Die Knöpfe **„Import JSON"** / **„Import CSV"** werden sichtbar (JSON-Import
    fragt zusätzlich nach).
  - Der Knopf **„Backups"** (Backup-Verlauf, siehe unten) wird sichtbar.
  - Die **„bearbeiten"**- und **„löschen"**-Knöpfe an einzelnen Fahrzeugen und
    Personen werden sichtbar.

  Ohne `?admin` sind diese Aktionen ausgeblendet, damit niemand versehentlich
  Daten überschreibt oder löscht. Das ist eine Bequemlichkeits-Sperre, **keine
  echte Sicherheit** – wer die Adresse mit `?admin` kennt, kann sie nutzen. Der
  eigentliche Zugangsschutz ist das gemeinsame Passwort (siehe Anmeldung).
- **Eigene Einträge bearbeiten (ohne Admin):** Wer ein Fahrzeug oder eine Person
  selbst anlegt, bekommt im Browser einen dauerhaften „Besitzer"-Marker
  (Cookie `fp_owner`, ca. 1 Jahr gültig). Diese eigenen Einträge darf man auch
  später wieder **bearbeiten oder löschen** – auch nach einem Neuladen, solange
  das Cookie im selben Browser vorhanden ist.
- **Zwei Zuteilungen – Hin- und Rückfahrt:** Jede Person wird **getrennt** für
  die **Hinfahrt (→)** und die **Rückfahrt (←)** einem Auto zugeteilt. Im
  Personen-Formular gibt es dafür zwei Auswahlfelder („Auto Hin" / „Auto Rück").
  Im Board erscheint pro Person je ein Balken pro Richtung. Kapazität wird je
  Richtung eigenständig geprüft.
- **Sitzplätze & Fahrer:in:** Die Kapazität eines Autos sind **alle** Sitzplätze.
  Die eingetragene Fahrer:in fährt selbst mit und **belegt einen dieser Plätze** –
  sie wird in der Auslastung automatisch mitgezählt (Anzeige z.B. „→3/5"). Ein
  Auto lässt sich nicht über seine Sitzzahl hinaus füllen. Auch **1-Sitzer** sind
  erlaubt (den Platz nimmt dann die Fahrer:in selbst ein). Im Board bekommt die
  Fahrer:in einen eigenen Balken „🚗 Fahrer:in".
- **Fahrer:in sitzt im eigenen Auto:** Wer ein Auto fährt, kann nicht gleichzeitig
  als Mitfahrer:in in einem **anderen** Auto eingetragen sein. Eine solche Zuteilung
  wird blockiert; wird jemand als Fahrer:in gesetzt, werden bestehende Mitfahrten in
  fremden Autos automatisch gelöst. Der Auto-Vorschlag teilt Fahrer:innen nur ihrem
  eigenen Auto zu.
- **Fahrer:in umbuchen:** Fährt eine Person bereits ein zeitlich überlappendes Auto
  und wird als Fahrer:in eines weiteren Autos gewählt, erscheint eine Rückfrage. Nach
  Bestätigung wird sie beim bisherigen Auto als Fahrer:in entfernt und dem neuen Auto
  zugewiesen.
- **Zeitachse (Gantt):** Die Achse ist tagesgenau – jede Spalte ist ein Tag, der
  letzte verfügbare Tag bleibt vollständig sichtbar, und alle Balken sitzen exakt
  auf den Tages-Linien. Fahrten werden **je Tag** dargestellt: Für jede Person
  erscheint die Hinfahrt als Block an ihrem Anreisetag und die Rückfahrt als Block
  an ihrem Abreisetag (nicht als durchgehender Balken über die ganze Woche). Die
  Fahrer:in bekommt für beide Richtungen je einen eigenen Block.
- **Zeitliche Passung je Richtung:** Die Warnung „passt zeitlich nicht" bezieht sich
  nur auf den jeweiligen Reisetag. So darf man mit einem früh verfügbaren Auto
  anreisen und mit einem später verfügbaren Auto zurückfahren, ohne dass fälschlich
  eine Warnung erscheint – geprüft wird, ob der Reisetag im Zeitfenster des gewählten
  Autos liegt.
- **„Rück = Hin":** Dieser Admin-Knopf übernimmt für alle Personen das Auto der
  Hinfahrt auch für die Rückfahrt. Fixierte Rückfahrten (📌) und Autos ohne freien
  Platz werden dabei übersprungen.
- **„kann fahren" gesperrt, solange jemand fährt:** Ist eine Person als Fahrer:in
  eines Autos eingetragen, ist ihre Checkbox „kann fahren" ausgegraut/gesperrt. Ein
  Abwählen erklärt per Hinweis, dass sie zuerst als Fahrer:in entfernt werden muss.
- **Deutliche Warnungen:** Autos **ohne Zeitfenster** oder **ohne Fahrer:in**
  werden in der Liste rot markiert (mit Erklärung beim Überfahren). Wird eine
  Person einem Auto zugeteilt, dessen Zeitfenster nicht passt, erscheint eine
  klare rote Warnung.
- **Sicherung vor destruktiven Aktionen:** Vor „Datenbank leeren", „Zuteilung
  leeren", Import und Wiederherstellen legt der Server automatisch eine neue
  Sicherungsdatei an (siehe Abschnitt 9). Über den Knopf **„Backups"**
  öffnet sich ein Verlauf mit Datum/Uhrzeit und einer kurzen Inhaltsvorschau
  (Anzahl Autos/Personen); von dort kann man auch sofort eine Sicherung
  erstellen oder eine ältere wiederherstellen.
- **Import:** Über „Import CSV" kannst du eine vorbereitete Liste einspielen
  (siehe `anleitung-forms.md` / das Konverter-Skript `tools/xlsx-to-csv.ps1`).
  Für die Zuteilung akzeptiert der CSV-Import je Richtung eigene Spalten
  **„Auto Hin"** und **„Auto Rück"**; gibt es nur eine Spalte **„Auto"**, wird
  diese für beide Richtungen verwendet.
- **Feedback (für alle):** Der Knopf **„Feedback"** ist für jede angemeldete
  Person sichtbar (kein Admin nötig). Er öffnet eine eigene Seite, auf der man
  eine Rückmeldung (mit optionalem Namen) abschicken kann; darunter sind **alle**
  bisherigen Rückmeldungen mit Datum/Uhrzeit sichtbar. Im Admin-Modus (`?admin`)
  erscheint je Rückmeldung ein **„löschen"**-Knopf. Feedback liegt in einer
  eigenen Tabelle (`feedback`) und wird von „Datenbank leeren"/Import/Wieder-
  herstellen **nicht** gelöscht.
- **Drucken / PDF:** Der Knopf **„Drucken"** (für alle) öffnet den Druckdialog
  des Browsers mit einer aufgeräumten Ansicht nur der Zeitachse (ohne
  Bedienleiste und Seitenleiste). Dort lässt sich auch „Als PDF speichern"
  wählen.
- **Live-Hinweis bei Fremdänderung:** Ändert eine andere Person den Plan,
  erscheint bei dir kurz der Hinweis „Der Plan wurde gerade von jemand anderem
  geändert" – die Ansicht aktualisiert sich dabei automatisch. (Es gilt weiter
  „last-write-wins".)
- **Suchen/Filtern:** Über den Listen von Fahrzeugen und Personen gibt es je ein
  Filterfeld. Tippen filtert die Liste sofort (Fahrzeuge nach Name/Fahrer:in/
  Kommentar, Personen nach Name/Wunsch). Der Zähler zeigt dann „gefiltert/gesamt".
- **Probleme-Übersicht (für alle):** Sobald es etwas zu prüfen gibt, erscheint
  oben der Knopf **„⚠ Probleme (N)"**. Er listet Überbelegungen, zeitlich
  unpassende Zuteilungen, Fahrer:innen-Doppelbuchungen, nicht fahrberechtigte
  Fahrer:innen und noch offene Fahrten. Ist alles in Ordnung, ist der Knopf
  ausgeblendet.
- **Kennzahlen in der Kopfzeile:** Neben dem Datumsbereich steht eine kurze
  Zusammenfassung: Anzahl Personen, Sitzplätze insgesamt (inkl. Fahrer:in),
  zugeteilte Fahrten je Richtung (→/←) und wie viele Fahrten noch offen sind.
- **Rückgängig:** Der Knopf **„Rückgängig"** nimmt die zuletzt vorgenommene
  Änderung wieder zurück (mehrere Schritte möglich). Ändert zwischendurch jemand
  anderes den Plan, wird der eigene Verlauf verworfen, damit man keine fremde
  Änderung versehentlich überschreibt.
- **Export CSV:** Der Knopf **„Export CSV"** (für alle) lädt den ganzen Plan als
  Tabelle herunter (Bereiche `#AUTOS`/`#PERSONEN`). Diese Datei kann über „Import
  CSV" auch wieder eingelesen werden (inkl. Zuteilungen).
- **„Rück = Hin" (nur Admin):** Übernimmt für alle Personen die Hinfahrt-Zuteilung
  auch für die Rückfahrt. Bereits fixierte Rückfahrten und volle Autos bleiben
  unangetastet.
- **Meine Fahrten:** Der Knopf **„Meine Fahrten"** (für alle) öffnet eine
  schreibgeschützte Übersicht: Person auswählen → Hin- und Rückfahrt mit
  Fahrzeug, Fahrer:in und Zeitraum. Der angezeigte persönliche Link
  (`…/?person=<id>`) öffnet diese Ansicht direkt.
- **Hell/Dunkel-Umschalter:** Der Knopf **🌙 / ☀️** schaltet zwischen dunklem und
  hellem Design um; die Wahl wird pro Browser gemerkt.

---

## 9. Backups (damit ein Versehen nicht alles killt)

Der Server macht das **automatisch**: beim Start sofort eine Sicherung, danach
**stündlich**. Zusätzlich wird nach jeder Dateneingabe oder Änderung eine
**Eingabe-Sicherung** erstellt (throttled auf höchstens einmal pro Minute), damit
eine gerade eingetragene Person schnell in einer Sicherung erfasst ist, ohne auf
die nächste stündliche Sicherung zu warten. Die Kopien liegen im Ordner `backups/`
neben der Datenbank:

```bash
ls -l /opt/fahrt/backups/
# fahrtenplan-2026-07-04T01-00-00.sqlite        (stündlich)
# fahrtenplan-2026-07-04T01-15-30-chg.sqlite     (Eingabe-Sicherung)
# fahrtenplan-2026-07-04T02-00-00.sqlite        (stündlich)
# ...
```

Es werden automatisch die **neuesten ~300 stündliche** und **neuesten ~200 Eingabe-Sicherungen**
behalten, ältere werden gelöscht. Neben stündlichen Sicherungen und Eingabe-Sicherungen entsteht
auch **vor jeder destruktiven Aktion** (Datenbank/Zuteilung leeren, Import, Wiederherstellen)
automatisch eine neue Kopie. Die Sicherung nutzt die Online-Backup-Funktion von SQLite – die
Kopie ist also auch im laufenden Betrieb unbeschädigt. Am einfachsten verwaltest du den
Verlauf direkt in der App über den Admin-Knopf **„Backups"** (Vorschau,
sofort sichern, wiederherstellen).

**Wiederherstellen** (Beispiel):

```bash
systemctl stop fahrt
cp /opt/fahrt/backups/fahrtenplan-2026-07-04T02-00-00.sqlite /opt/fahrt/fahrtenplan.sqlite
systemctl start fahrt
```

Willst du zusätzlich eine Sicherung vom Server wegziehen (auf deinen PC), in
einer PowerShell auf Windows:

```powershell
scp root@203.0.113.42:/opt/fahrt/fahrtenplan.sqlite C:\Pfad\fahrt-backup.sqlite
```

---

## 10. NACH DER FAHRT: alles löschen

Das ist der Punkt, der Self-Hosting hier sauber macht. Zwei Wege:

**A) Ganzen VPS löschen (empfohlen bei „einmalig"):**
Im Web-Panel deines VPS-Anbieters die Instanz **zerstören/löschen**. Damit sind
Server *und* Daten unwiderruflich weg. Denk daran, den A-Record der Domain
danach auch zu entfernen. Ab dann fallen keine Kosten mehr an.

**B) Nur die Daten löschen (falls du den Server behältst):**
```bash
systemctl stop fahrt
rm -f /opt/fahrt/fahrtenplan.sqlite
rm -rf /opt/fahrt/backups
systemctl start fahrt   # startet mit leerer Datenbank neu
```

Bei „einmalig, danach weg" ist **A** das Richtige: eine Kiste, ein Monat,
ein Klick zum Vernichten.

---

## Kostenübersicht

| Posten            | ungefähr        |
|-------------------|-----------------|
| Kleinster VPS     | 4–6 CHF / Monat |
| Domain (optional) | schon vorhanden oder ~1 CHF/Monat anteilig |
| **Total einmalig**| **~5 CHF**      |

---

## Spickzettel (die wichtigsten Befehle)

```bash
systemctl status fahrt --no-pager     # läuft der Server?
systemctl restart fahrt               # neu starten (z.B. nach Passwortwechsel)
journalctl -u fahrt -n 50 --no-pager  # letzte Log-Zeilen ansehen
ls -l /opt/fahrt/backups/             # vorhandene Sicherungen
```

Fertig. Kein PocketBase, kein SDK, keine externe Datenbank – nur dein
`server.js`, eine SQLite-Datei und (optional) Caddy für HTTPS.
