
## Live-Sync-Feinschliff, Bearbeitung & A11y (Runde 12)
- **#1 SSE-Reconnect ohne Fehlalarm:** Der SSE-Handler (sync.js) reagiert (Fremd-Toast +`n  Undo-Verlauf verwerfen) nur noch, wenn die eingehende `version` neuer ist als die`n  bekannte. Reconnects, die dieselbe Version erneut senden, lösen keinen falschen`n  Toast/Undo-Wipe mehr aus.
- **#2 Bearbeitung bei Fremd-Löschung abbrechen:** neue `reconcileEditState()` (actions.js)`n  beendet den Bearbeitungsmodus sauber (+ Hinweis-Toast), wenn der gerade bearbeitete`n  Eintrag zwischenzeitlich per Live-Sync verschwindet. Aufruf aus `applyRemoteState` (db.js).
- **#3 Hamburger per Escape schliessen:** `initMenuToggle` (main.js) schliesst das Menü bei`n  Escape und gibt den Fokus an den ☰-Knopf zurück (a11y).
- **#4 Warnung beim Fahrzeug-Bearbeiten:** neue `carEditWarnings(car)` (planning.js) meldet`n  nach dem Speichern Überbelegung je Richtung bzw. zeitlich unpassend gewordene`n  Zuteilungen; `addCar` zeigt den Hinweis im Bestätigungs-Toast.
- Tests: +3 (reconcileEditState, carEditWarnings Überbelegung/Zeitfenster). Suite: **175 grün**.
- **Deploy:** `fahrtenplaner.html` -> `index.html` kopieren, dann `systemctl restart fahrt`.

## Identitaet, Sortierung, Mobile-Graph & Backup-on-Entry (Runde 13)
- Wer bist du?: Nach dem Login (initSync) fragt ein Overlay (#identityOverlay) einmalig, wer der Browser ist: Dropdown aller Personen (alphabetisch) + "neue Person hinterlegen". Auswahl setzt ownerToken auf diesen Browser (Bearbeitungsrecht); "neu" springt ins Personen-Formular. Skip/Erledigt via sessionStorage-Flag. Logik in main.js (nicht harness-getestet).
- Alphabetische Sortierung: neuer Helfer sortedByName (render.js), angewandt auf Fahrzeug-/Personenliste, Zeitachse (Lanes), Dropdowns, Fahrer:in-Auswahl und die "nicht zugeteilt"-Leiste. Zustand bleibt unsortiert, nur Anzeige sortiert.
- Mobile Graph: Beschriftungsspalte breiter (--label-width 860px:132->156, 560px:104->132), gantt min-width angehoben (560->620 / 480->560).
- Backup nach jeder Eingabe: Server sichert nach jedem /api/state-POST den NEUEN Stand, gedrosselt auf max. 1/Minute (CHANGE_BACKUP_THROTTLE_MS, in Tests via changeBackupThrottleMs ueberschreibbar). Ergaenzt die stuendliche + Vor-Lösch-Sicherung.
- Tests: +4 (sortedByName, renderPersonList/renderTimeline sortiert, POST->Backup). Suite: 179 gruen.
- Deploy: fahrtenplaner.html -> index.html kopieren, dann systemctl restart fahrt.

## Review-Fixes, Identitaets-Rework, Kontrast & Mobile (Runde 14)
- Multi-Agent-Review, 13 Fixes umgesetzt:
  - Undo/Sync: applyRemoteState (db.js) setzt undoBaseline auf den empfangenen Stand – Undo kann leise Fremdaenderungen (quiet) nicht mehr still zuruecknehmen. Debounce (sync.js) sammelt Sende-Optionen ueber zusammengefasste commits: backup bleibt erhalten, wenn EIN commit es verlangte; quiet nur, wenn ALLE leise waren.
  - Personen-Formular: beginEditPerson fuellt die Hin/Rueck-Dropdowns vor (Speichern loescht Zuteilungen nicht mehr); unveraenderte Zuteilungen behalten ihren Pin-Status; Dropdowns werden nach addPerson und beim Abbrechen zurueckgesetzt.
  - Server (server.js): replaceState filtert Nicht-Objekt-Elemente und lehnt >5000 Eintraege je Liste ab (MAX_STATE_ITEMS -> 400). SSE: broadcast raeumt tote Verbindungen aus (destroyed/writableEnded + try/catch); Cleanup auch auf res-close/-error und bei Ping-Fehlern.
  - setCarDriver warnt via carEditWarnings, wenn der Fahrer:innen-Sitz das Auto ueberbelegt. Plaetze: 1 ist erlaubt (inkl. Fahrer:in), <1 gibt einen Fehler statt stiller Korrektur auf 2. Leerzustand nennt den Demo-Knopf nur im Admin-Modus. Filter-Inputs mit aria-label; .toolbar-button:focus-visible-Umriss.
- Identitaet/Sessions:
  - "Wer bist du?": eine bereits zugeordnete Person laesst sich nach confirm() uebernehmen (Token wandert auf dieses Geraet). Fahrzeuge, die die Person faehrt, wandern automatisch mit (Fahrer:in = Zuordnung; Fahrzeuge haben keinen eigenen Dialog).
  - addPerson/addCar im Admin-Modus: ownerToken bleibt leer (Erfassen fuer andere; Person holt sich den Eintrag spaeter ohne Rueckfrage).
  - Neuer Admin-Menuepunkt "Zuordnungen zuruecksetzen" (#btnResetIdentities -> resetIdentityAssignments, actions.js): loescht alle ownerToken von Personen UND Fahrzeugen (mit Rueckfrage, commit quiet).
  - JSON-Export ohne ownerToken (buildExportJson, actions.js) – Token sind Bearbeitungsrechte und gehoeren nicht in weitergegebene Dateien. localStorage/Server behalten sie.
- Helles Design: neue Tokens --bar-ink und --accent-stripe. Weisse Schrift auf den im hellen Design dunklen Hin-/Rueck-Balken; Fahrer:innen-Streifen angepasst. Dunkles Design unveraendert.
- Mobile Zeitachse: render.js gibt --day-count als CSS-Variable ans Gantt; CSS gibt je Tag eine Mindestbreite (<=860px: 56px/Tag, <=560px: 48px/Tag; seitlich wischbar) – Namen in den Balken bleiben lesbar.
- Listen-Knopf: sitzt jetzt als "Ausblenden/Einblenden" in der Tab-Leiste neben Fahrzeuge/Personen (statt im Zeitachsen-Kopf). Einklappen versteckt nur die Bereichs-Inhalte, die Tab-Leiste bleibt sichtbar. Der Identitaets-Fluss "neue Person" klappt vorher auf (setListsCollapsed(false), main.js).
- Tests: Suite 179 -> 203 gruen. Achtung: braucht Node >= 22.16 (db.backup() aus node:sqlite); lokal liegt Node 24 LTS unter ~/.local/node.
- Deploy: DIESMAL fahrtenplaner.html, fahrtenplaner.css, server.js UND js/ hochladen; dann fahrtenplaner.html -> index.html kopieren, systemctl restart fahrt. Vorher node --version auf dem VPS pruefen (>= 22.16, empfohlen 24 LTS).
- Passwort: liegt NICHT im Code, sondern auf dem VPS in /etc/systemd/system/fahrt.service (Environment=FP_PASSWORD=...). Nach Aenderung: systemctl daemon-reload && systemctl restart fahrt (ohne daemon-reload gilt das alte Passwort weiter).
- Nach dem Deploy einmalig: ?admin oeffnen und "Zuordnungen zuruecksetzen" ausfuehren, damit sich alle per "Wer bin ich?" ihrem eigenen Geraet zuordnen.

## Exakte Fahrttage: Autos fahren je Richtung genau einmal (Runde 15)
- Neues Modell: Ein Auto faehrt genau EINMAL hin und EINMAL zurueck. Der effektive Fahrttag je Richtung (effectiveTravelDate, planning.js): Reisetag der Fahrer:in (Hin = Anreise, Rueck = Abreise); ohne Fahrer:in der haeufigste Reisetag der zugeteilten Mitfahrer:innen (Gleichstand → fruehester); sonst offen (null → weiche Fensterpruefung wie bisher).
- personLegDateMatch (planning.js): exakter Datumsabgleich gegen den Fahrttag; bei der Pruefung einer konkreten Person zaehlt deren eigene Stimme nicht mit (excludePersonId), sonst wuerde sie ihren eigenen Fahrttag bestaetigen.
- Auto-Vorschlag respektiert den Fahrttag; die erste zugeteilte Person fixiert bei fahrerlosen Autos den Tag, spaetere muessen passen. "Rueck = Hin" ueberspringt Autos mit anderem Rueck-Fahrttag.
- Dropdowns (Personenformular + "nicht zugeteilt"-Leiste): unpassende Autos bleiben sichtbar, sind aber deaktiviert mit Grund — "(faehrt am 16.07.)", "(passt zeitlich nicht)", "(voll)" (carLegDisableReason, planning.js). Formular-Dropdowns reagieren live auf Datumsaenderungen (oninput, main.js); die aktuell gewaehlte Zuteilung bleibt beim Bearbeiten waehlbar.
- Bestehende Verstoesse werden NIE automatisch geloest, nur gemeldet: neuer Problemtyp date-mismatch ("Anna: Hinfahrt am 14.07. – Bus faehrt am 12.07.") und car-window-violated (Fahrttag ausserhalb des Verfuegbarkeitsfensters); manuelles Zuteilen warnt per Toast mit beiden Daten, teilt aber zu. carEditWarnings warnt, wenn die Fahrer:in ausserhalb des Fahrzeugfensters reist. Zeitachse/Personenliste faerben nach dem neuen Abgleich.
- Demo-Daten umgebaut: zwei Reisegruppen (Anreise 10. bzw. 11.) mit Fahrer:innen Roberto/Charlotte/Paolo; Nadia faehrt hin mit der einen, zurueck mit der anderen Gruppe (zeigt getrennte Hin-/Rueck-Autos).
- Tests: 203 → 218 gruen (effectiveTravelDate-Praezedenz/Mehrheit/Gleichstand, Datumsabgleich, Disable-Gruende, Warnungen, Problemtypen, Dropdown-Rendering, Toast-Reihenfolge check-before-mutate).
- Mobile: Die Tab-Leiste (Fahrzeuge/Personen + Ausblenden-Knopf) klebt beim Scrollen unter der Kopfzeile. Dafür aside auf overflow: visible (<=860px; sonst wäre die nie scrollende Seitenleiste der sticky-Bezugsrahmen) und .tabs top: var(--header-h) – die Kopfzeilen-Höhe misst main.js per ResizeObserver (border-box, variabel wegen Umbruch). Zusätzlich html/body auf height: auto (<=860px): sticky hält nur innerhalb der Eltern-Box; bei height: 100% (eine Bildschirmhöhe) wurde die Kopfzeile beim Scrollen hinausgeschoben.
- Cache-Bugfix (server.js): Statische Dateien kamen OHNE Cache-Control – Browser cachen dann heuristisch und liefern nach einem Deploy tagelang alte JS/CSS aus ("alte Version trotz Upload"). Jetzt Cache-Control: no-cache (speichern erlaubt, aber vor Nutzung nachfragen). Nach DIESEM Deploy einmalig Hard-Reload (Strg+Shift+R) noetig, danach nie wieder.
- Deploy: fahrtenplaner.html, fahrtenplaner.css, server.js UND js/ hochladen; index.html kopieren; systemctl restart fahrt.

## Getrennte Fahrer:innen je Richtung & Mobile-Overflow-Fixes (Runde 16)
- Fahrer:innen je Richtung: car.driver -> driverHin/driverRueck (jemand faehrt hin, jemand anderes zurueck). Abwaertskompatibel auf ALLEN Ebenen: db.js-Normalisierung, server.js (neue Spalten + idempotentes Backfill wie bei carId->carIdHin/Rueck; alte driver-Spalte bleibt stehen), JSON-/CSV-Import akzeptieren weiter "driver"/"Fahrer".
- Regeln jetzt je Richtung: carDrivenBy(person, legKey?), driverIsAllowed, findDriverClash, carsWithDriverConflict (Konflikt nur bei DERSELBEN Richtung), legDriverGap, effectiveTravelDate (Hin = Anreise der Hin-Fahrer:in, Rueck = Abreise der Rueck-Fahrer:in). Wer nur hin faehrt, darf auf der Rueckfahrt woanders mitfahren.
- setCarDriver(carId, legKey, name): setzt die Fahrer:in EINER Richtung, loest fremde Mitfahrt nur auf dieser Richtung und setzt die eigene Zuteilung aufs eigene Auto (Fahrer:innen sitzen auf ihrer Fahrt im eigenen Auto -> kein falsches "noch nicht zugeteilt").
- UI: Fahrzeugkarte hat zwei Fahrer:innen-Dropdowns (-> Hin / <- Rueck, two-columns); Zeitachsen-Label zeigt "-> Paolo · <- Nadia" bei geteilten Fahrer:innen, sonst nur den Namen; "Meine Fahrten" nennt die Fahrer:in der jeweiligen Richtung; CSV exportiert "Fahrer Hin"/"Fahrer Rueck".
- Mobile-Overflow-Fixes (Tab wurde "groesser", Ausblenden-Knopf wanderte nach rechts): (1) .two-columns > .field { min-width: 0 } - Grid-Kinder weigern sich sonst, schmaler als die laengste select-Option zu werden; (2) Tooltips (.info::after) von opacity:0 auf display:none - unsichtbare 220px-Kaesten am rechten Formularrand machten die Seite seitlich scrollbar. Einblendung via @starting-style.
- Tests: 219 gruen (Fixtures auf driverHin/driverRueck, setCarDriver-3-Arg, neue Erwartungen: Rueck-Mitfahrt bleibt bei Hin-Fahrer:in erhalten, Fahrer:in sitzt im eigenen Auto, SQLite-Roundtrip legacy driver -> beide Richtungen).
- Deploy: fahrtenplaner.html, fahrtenplaner.css, server.js UND js/ hochladen; index.html kopieren; systemctl restart fahrt. (DB migriert sich beim Start selbst.)
