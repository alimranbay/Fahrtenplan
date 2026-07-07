# Fahrtenplaner: Eintragen über Nextcloud Forms

Dieser Ablauf braucht **keine Admin-Rechte** und **keine Datenbank**. Die
Kolleg:innen tragen ihre Reisedaten in ein Nextcloud-Formular ein, du
exportierst die Antworten als CSV und lädst sie mit einem Klick in den
Fahrtenplaner. Die Auto-Zuteilung bleibt dein Werkzeug – nur du planst.

## 1. Formular in Nextcloud anlegen

Öffne in Nextcloud die App **Forms** und erstelle ein neues Formular.
Lege genau diese Fragen an (die Reihenfolge ist egal, die Bezeichnung zählt):

| Frage (Titel)        | Fragetyp        | Pflicht |
|----------------------|-----------------|---------|
| **Name**             | Kurztext        | ja      |
| **Anreise**          | Datum           | ja      |
| **Abreise**          | Datum           | ja      |
| **Wunsch**           | Langtext        | nein    |

Wichtig ist nur, dass die Titel die Stichworte enthalten – der Import erkennt
Spalten anhand dieser Wörter (Gross-/Kleinschreibung egal):

- **Name** → erkennt "Name"
- **Anreise** → erkennt "Anreise", "Ankunft", "von"
- **Abreise** → erkennt "Abreise", "Rückreise", "bis"
- **Wunsch** → erkennt "Wunsch", "Auto", "Fahrgemeinschaft"

Beim **Wunsch**-Feld kannst du im Fragetext ergänzen: *"Optional: mit wem oder
in welchem Auto möchtest du mitfahren? (unverbindlich)"* – dieser Text wird im
Tool nur als Hinweis angezeigt, nicht automatisch zugeordnet.

## 2. Formular teilen

In den Formular-Einstellungen den **Freigabe-Link** aktivieren und – falls
vorhanden – "Antworten ohne Anmeldung erlauben" anschalten. Diesen Link
verteilst du an die Gruppe. Kein Login nötig.

## 3. Antworten als CSV exportieren

Im Formular unter **Antworten** gibt es die Option **Exportieren** →
**CSV-Datei herunterladen**. (Alternativ speichert Forms die Antworten direkt
als Tabelle in deinen Nextcloud-Dateien; auch diese lässt sich als CSV
herunterladen.)

## 4. In den Fahrtenplaner importieren

1. Fahrtenplaner öffnen.
2. Oben auf **Personen aus CSV** klicken und die heruntergeladene Datei wählen.
3. Alle Personen erscheinen mit Anreise/Abreise; ein Wunsch wird als
   💭-Hinweis bei der Person angezeigt.
4. Fahrzeuge wie gewohnt anlegen, dann **Auto-Vorschlag** starten und bei
   Bedarf einzelne Personen manuell zuteilen.

Der Import ist **additiv**: bereits vorhandene Namen werden übersprungen, nicht
doppelt angelegt. Du kannst also zwischendurch neue Antworten nachladen, ohne
die bestehende Planung zu verlieren.

**CSV-Spalten für Fahrzeug-Zuteilung:** Für fortgeschrittene Szenarien kannst du im
CSV separate Spalten **„Auto Hin"** und **„Auto Rück"** hinzufügen, um pro Person
unterschiedliche Fahrzeuge für Anreise und Abreise vorzugeben. Gibt es nur eine
Spalte **„Auto"**, wird diese automatisch für beide Richtungen verwendet. Weitere
Details findest du in `anleitung-vps.md` (Abschnitt 8, Punkt „Import").

## Format-Hinweise (falls mal etwas klemmt)

- Trennzeichen **;** und **,** werden beide automatisch erkannt.
- Datumsformate **16.07.2026**, **16.7.2026** und **2026-07-16** funktionieren.
  Fehlt die Jahreszahl ("16.07."), wird 2026 ergänzt.
- Nicht erkennbare Daten bleiben leer – die Person wird trotzdem angelegt und
  du kannst das Datum von Hand nachtragen.
