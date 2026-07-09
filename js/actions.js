"use strict";

// =====================================================================
//  Benutzeraktionen
//  Alles, was der Zustand auf Wunsch der Nutzer:in verändert:
//  Anlegen, Löschen, Zuteilen sowie Import/Export (JSON und CSV).
//  Jede verändernde Funktion ruft am Ende commit() auf.
// =====================================================================

// ---------------------------------------------------------------------
//  Erstellen / Löschen / Zuteilen
// ---------------------------------------------------------------------

// Bearbeitungsmodus: Ist eine ID gesetzt, aktualisiert das Formular den
// vorhandenen Eintrag statt einen neuen anzulegen.
let editingCarId = null;
let editingPersonId = null;

function addCar() {
  const name = byId("#carNameInput").value.trim();
  if (!name) return showToast("Name fehlt", true);

  // Plätze explizit prüfen statt still auf 2 anzuheben: das Eingabefeld
  // erlaubt min=1 (Plätze inklusive Fahrer:in), also ist 1 ein gültiger Wert.
  const totalSeats = Math.floor(Number(byId("#carSeatsInput").value));
  if (!Number.isFinite(totalSeats) || totalSeats < 1) {
    return showToast("Plätze müssen mindestens 1 sein (inklusive Fahrer:in)", true);
  }
  const availableFrom = byId("#carFromInput").value;
  const availableTo   = byId("#carToInput").value;

  if (availableFrom && availableTo && dateToMs(availableFrom) > dateToMs(availableTo)) {
    return showToast("„Verfügbar bis“ liegt vor „Verfügbar ab“", true);
  }

  if (editingCarId) {
    const car = state.cars.find((c) => c.id === editingCarId);
    if (!car) return cancelCarEdit();
    if (!canModify(car)) return showToast("Nur eigene Fahrzeuge lassen sich bearbeiten", true);
    Object.assign(car, { name, totalSeats, availableFrom, availableTo });
    cancelCarEdit();
    commit();
    const warn = carEditWarnings(car);
    return showToast(
      warn ? `Fahrzeug aktualisiert – Achtung: ${warn}` : "Fahrzeug aktualisiert",
      Boolean(warn),
    );
  }

  state.cars.push({
    id:            generateId(),
    name,
    totalSeats,
    availableFrom,
    availableTo,
    driverHin:     "",
    driverRueck:   "",
    comment:       "",
    // Wie bei addPerson: Im Admin-Modus wird oft für andere erfasst – das
    // Fahrzeug bleibt dann ohne Besitz. Es wird automatisch dem Gerät der
    // Fahrer:in zugeordnet, sobald diese sich über "Wer bist du?" meldet.
    ownerToken:    adminMode ? "" : myOwnerToken,
  });

  byId("#carNameInput").value = "";
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("car", false);
  commit();
  showToast("Fahrzeug hinzugefügt");
}

function addPerson() {
  const name = byId("#personNameInput").value.trim();
  if (!name) return showToast("Name fehlt", true);

  const travelFrom = byId("#personFromInput").value;
  const travelTo   = byId("#personToInput").value;
  if (!travelFrom || !travelTo) {
    return showToast("Anreise und Abreise sind Pflicht", true);
  }
  if (dateToMs(travelFrom) > dateToMs(travelTo)) {
    return showToast("„Abreise“ liegt vor „Anreise“", true);
  }

  const canDrive = Boolean(byId("#personCanDriveInput").checked);
  const chosen = {
    hin:   byId("#personCarHinSelect").value   || null,
    rueck: byId("#personCarRueckSelect").value || null,
  };

  // Kapazität je Richtung prüfen, bevor fest zugeteilt wird. Beim Bearbeiten
  // trägt der Kandidat die eigene id, damit peakSeatsOnLeg die Person nicht
  // zusätzlich zum eigenen Fahrer:in-Sitz als Mitfahrer:in zählt.
  const candidate = editingPersonId
    ? { id: editingPersonId, travelFrom, travelTo }
    : { travelFrom, travelTo };
  for (const leg of LEGS) {
    const carId = chosen[leg.key];
    // Kein Auto oder ÖV → kein Sitzplatz, also keine Kapazitätsprüfung.
    if (!carId || isOevValue(carId)) continue;
    const car = state.cars.find((c) => c.id === carId);
    if (!car) continue;
    const assigned = carPassengers(car, leg.carField).filter((p) => p.id !== editingPersonId);
    if (wouldExceedCapacity(car, leg.key, assigned, candidate)) {
      return showToast(`${car.name} hat auf der ${leg.label} keinen freien Platz`, true);
    }
  }

  if (editingPersonId) {
    const person = state.people.find((p) => p.id === editingPersonId);
    if (!person) return cancelPersonEdit();
    if (!canModify(person)) return showToast("Nur eigene Einträge lassen sich bearbeiten", true);

    // Fährt die Person selbst ein Auto, gelten dieselben Regeln wie bei der
    // direkten Zuteilung bzw. beim Umschalten von „kann fahren".
    // Wichtig: Die Prüfung erfolgt JE RICHTUNG. Wer nur die Hinfahrt eines
    // Autos fährt, darf auf der Rückfahrt problemlos in einem anderen Auto
    // mitfahren – nur für die selbst gefahrene Richtung ist das ausgeschlossen.
    for (const leg of LEGS) {
      const drivenOnLeg = carDrivenBy(person, leg.key);
      if (!drivenOnLeg) continue;
      const target = chosen[leg.key];
      if (target && target !== drivenOnLeg.id) {
        const targetCar = state.cars.find((c) => c.id === target);
        return showToast(
          `${person.name} fährt die ${leg.label} von ${drivenOnLeg.name} und kann für diese ` +
          `Fahrt nicht zusätzlich in ${targetCar ? targetCar.name : "einem anderen Auto"} mitfahren`,
          true
        );
      }
    }
    // „kann fahren" lässt sich nicht abwählen, solange die Person irgendeine
    // Richtung fährt.
    const drivenCarAnyLeg = carDrivenBy(person);
    if (drivenCarAnyLeg && !canDrive) {
      return showToast(
        `${person.name} fährt ${drivenCarAnyLeg.name} – „kann fahren" lässt sich erst abwählen, ` +
        `wenn die Person dort als Fahrer:in entfernt (bzw. dem Auto ausgeplant) wurde`,
        true
      );
    }

    const previousName = person.name;
    Object.assign(person, {
      name, travelFrom, travelTo, canDrive,
      carIdHin:    chosen.hin,
      carIdRueck:  chosen.rueck,
      // Unveränderte Zuteilungen behalten ihren Fixier-Status (eine automatisch
      // zugeteilte Fahrt wird durch blosses Speichern nicht plötzlich fixiert);
      // nur eine im Formular NEU gewählte Zuteilung wird fixiert.
      pinnedHin:   chosen.hin   ? (chosen.hin   === person.carIdHin   ? person.pinnedHin   : true) : false,
      pinnedRueck: chosen.rueck ? (chosen.rueck === person.carIdRueck ? person.pinnedRueck : true) : false,
    });
    // Fahrer:in-Verweise (per Name) mitziehen, falls sich der Name geändert
    // hat – sonst zeigten die Fahrer:in-Felder auf den alten Namen.
    const oldKey = previousName.trim().toLowerCase();
    if (oldKey !== name.trim().toLowerCase()) {
      for (const car of state.cars) {
        if ((car.driverHin || "").trim().toLowerCase() === oldKey) car.driverHin = name;
        if ((car.driverRueck || "").trim().toLowerCase() === oldKey) car.driverRueck = name;
      }
    }
    cancelPersonEdit();
    commit();
    return showToast("Person aktualisiert");
  }

  state.people.push({
    id:          generateId(),
    name,
    travelFrom,
    travelTo,
    carIdHin:    chosen.hin,
    carIdRueck:  chosen.rueck,
    pinnedHin:   Boolean(chosen.hin),
    pinnedRueck: Boolean(chosen.rueck),
    canDrive,
    carWish:     "",
    // Im Admin-Modus werden Personen typischerweise FÜR ANDERE erfasst –
    // dann bleibt der Eintrag ohne Besitz, damit die Person ihn später über
    // "Wer bist du?" ohne Rückfrage ihrem eigenen Gerät zuordnen kann.
    ownerToken:  adminMode ? "" : myOwnerToken,
  });

  byId("#personNameInput").value = "";
  byId("#personCanDriveInput").checked = false;
  // Auch die Fahrzeug-Auswahl zurücksetzen: sonst würden mehrere nacheinander
  // erfasste Personen unbemerkt alle demselben Auto fest zugeteilt.
  byId("#personCarHinSelect").value   = "";
  byId("#personCarRueckSelect").value = "";
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("person", false);
  commit();
  showToast("Person hinzugefügt");
}

/** Lädt ein Fahrzeug zum Bearbeiten in das Formular. */
function beginEditCar(/** @type {string} */ carId) {
  const car = state.cars.find((c) => c.id === carId);
  if (!car) return;
  if (!canModify(car)) return showToast("Nur eigene Fahrzeuge lassen sich bearbeiten", true);
  editingCarId = carId;
  byId("#carNameInput").value  = car.name;
  byId("#carSeatsInput").value = String(car.totalSeats);
  byId("#carFromInput").value  = car.availableFrom;
  byId("#carToInput").value    = car.availableTo;
  if (typeof onEditModeChange === "function") onEditModeChange();
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("car", true);
  renderEverything();
  if (typeof scrollEditFormIntoView === "function") scrollEditFormIntoView("car");
}

/** Beendet den Fahrzeug-Bearbeitungsmodus. */
function cancelCarEdit() {
  editingCarId = null;
  byId("#carNameInput").value = "";
  if (typeof onEditModeChange === "function") onEditModeChange();
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("car", false);
  renderEverything();
}

/** Lädt eine Person zum Bearbeiten in das Formular. */
function beginEditPerson(/** @type {string} */ personId) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return;
  if (!canModify(person)) return showToast("Nur eigene Einträge lassen sich bearbeiten", true);
  editingPersonId = personId;
  byId("#personNameInput").value = person.name;
  byId("#personFromInput").value = person.travelFrom;
  byId("#personToInput").value   = person.travelTo;
  byId("#personCanDriveInput").checked = Boolean(person.canDrive);
  // Bestehende Zuteilungen ins Formular übernehmen – sonst würde ein blosses
  // Speichern (z.B. Tippfehler im Namen korrigieren) die Hin-/Rück-Zuteilung
  // stillschweigend auf "automatisch" zurücksetzen.
  byId("#personCarHinSelect").value   = person.carIdHin   || "";
  byId("#personCarRueckSelect").value = person.carIdRueck || "";
  if (typeof onEditModeChange === "function") onEditModeChange();
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("person", true);
  renderEverything();
  if (typeof scrollEditFormIntoView === "function") scrollEditFormIntoView("person");
}

/** Beendet den Personen-Bearbeitungsmodus. */
function cancelPersonEdit() {
  editingPersonId = null;
  byId("#personNameInput").value = "";
  byId("#personCanDriveInput").checked = false;
  byId("#personCarHinSelect").value   = "";
  byId("#personCarRueckSelect").value = "";
  if (typeof onEditModeChange === "function") onEditModeChange();
  if (typeof setEntryFormVisible === "function") setEntryFormVisible("person", false);
  renderEverything();
}

/**
 * Nach einer Fremdänderung (Live-Sync) aufräumen: Wird der gerade bearbeitete
 * Eintrag zwischenzeitlich von jemand anderem gelöscht, verlassen wir den
 * Bearbeitungsmodus sauber und weisen darauf hin – sonst zielte das Speichern
 * ins Leere. Wird aus applyRemoteState (db.js) aufgerufen.
 */
function reconcileEditState() {
  if (editingPersonId && !state.people.some((p) => p.id === editingPersonId)) {
    cancelPersonEdit();
    if (typeof showToast === "function") {
      showToast("Der bearbeitete Eintrag wurde zwischenzeitlich entfernt", true);
    }
  }
  if (editingCarId && !state.cars.some((c) => c.id === editingCarId)) {
    cancelCarEdit();
    if (typeof showToast === "function") {
      showToast("Das bearbeitete Fahrzeug wurde zwischenzeitlich entfernt", true);
    }
  }
}

/** Löscht ein Fahrzeug und löst alle Zuteilungen dazu. (Admin oder Besitzer.) */
function deleteCar(/** @type {string} */ carId) {
  const car = state.cars.find((c) => c.id === carId);
  if (!car) return;
  if (!canModify(car)) return showToast("Nur eigene Fahrzeuge lassen sich löschen", true);
  state.cars = state.cars.filter((c) => c.id !== carId);
  for (const person of state.people) {
    for (const leg of LEGS) {
      if (person[leg.carField] === carId) {
        person[leg.carField] = null;
        person[leg.pinField] = false;
      }
    }
  }
  commit();
}

/** Löscht eine Person. (Admin oder Besitzer.) */
function deletePerson(/** @type {string} */ personId) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return;
  if (!canModify(person)) return showToast("Nur eigene Einträge lassen sich löschen", true);
  state.people = state.people.filter((p) => p.id !== personId);
  // Fahrer:in-Verweise (per Name) auf diese Person entfernen, damit keine
  // „Geister-Fahrer:in" zurückbleibt (Fahrer:innen werden über den Namen
  // verknüpft, nicht über die ID).
  const goneKey = person.name.trim().toLowerCase();
  for (const car of state.cars) {
    if ((car.driverHin || "").trim().toLowerCase() === goneKey) car.driverHin = "";
    if ((car.driverRueck || "").trim().toLowerCase() === goneKey) car.driverRueck = "";
  }
  commit();
}

/**
 * Leert die gesamte Datenbank (alle Fahrzeuge und Personen). Nur Admin.
 * Fragt im Browser vorher nach; ausserhalb des Browsers (Tests) läuft es
 * direkt durch. Vor dem Leeren legt der Server eine Sicherung an.
 */
function clearAllData() {
  if (!adminMode) return showToast("Datenbank leeren ist nur im Admin-Modus möglich", true);
  if (state.cars.length === 0 && state.people.length === 0) {
    return showToast("Datenbank ist bereits leer");
  }
  if (
    typeof confirm === "function" &&
    !confirm("Wirklich ALLE Fahrzeuge und Personen löschen? Vorher wird automatisch eine Sicherung angelegt.")
  ) {
    return;
  }
  state.cars   = [];
  state.people = [];
  commit({ backup: true });
  showToast("Datenbank geleert (Sicherung angelegt)");
}

/** Fixierung einer Richtung lösen (📌 entfernen). */
function unpinPersonLeg(/** @type {string} */ personId, /** @type {string} */ legKey) {
  const person = state.people.find((p) => p.id === personId);
  const leg = LEGS.find((l) => l.key === legKey);
  if (!person || !leg) return;
  person[leg.pinField] = false;
  commit();
}

/**
 * Person manuell einem Fahrzeug für eine Fahrtrichtung zuteilen.
 * @param {string} personId
 * @param {string} legKey "hin" | "rueck"
 * @param {string} carId
 */
function assignPersonToCarLeg(personId, legKey, carId) {
  const person = state.people.find((p) => p.id === personId);
  const leg = LEGS.find((l) => l.key === legKey);
  if (!person || !leg) return;

  // Leerer Wert = Zuteilung dieser Richtung entfernen.
  if (!carId) {
    person[leg.carField] = null;
    person[leg.pinField] = false;
    commit();
    return;
  }

  // Öffentlicher Verkehr: feste Zuteilung ohne echtes Auto. Wer diese Richtung
  // selbst fährt, kann nicht gleichzeitig mit dem ÖV reisen.
  if (isOevValue(carId)) {
    if (carDrivenBy(person, leg.key)) {
      return showToast(`${person.name} fährt die ${leg.label} selbst und reist daher nicht mit dem ÖV`, true);
    }
    person[leg.carField] = OEV_VALUE;
    person[leg.pinField] = true;
    commit();
    return;
  }

  const car = state.cars.find((c) => c.id === carId);
  if (!car) return;

  // Wer DIESE Richtung eines anderen Autos fährt, kann hier nicht mitfahren
  // (die andere Richtung bleibt frei – Hin fahren, Rück mitfahren ist ok).
  const drivenCar = carDrivenBy(person, leg.key);
  if (drivenCar && drivenCar.id !== carId) {
    return showToast(
      `${person.name} fährt die ${leg.label} von ${drivenCar.name} und kann nicht zusätzlich in ${car.name} mitfahren`,
      true
    );
  }

  const assigned = carPassengers(car, leg.carField).filter((p) => p.id !== personId);
  if (wouldExceedCapacity(car, leg.key, assigned, person)) {
    return showToast(`${car.name} ist auf der ${leg.label} voll`, true);
  }

  // VOR dem Eintragen prüfen: Sobald die Person zugeteilt ist, würde ihr
  // eigener Reisetag den Mehrheits-Fahrttag des Autos mitbestimmen.
  const matchesDate = personLegDateMatch(person, car, leg.key);
  const effective   = effectiveTravelDate(car, leg.key, person.id);

  person[leg.carField] = carId;
  person[leg.pinField] = true;
  commit();
  if (!matchesDate) {
    const personDay = leg.key === "rueck" ? person.travelTo : person.travelFrom;
    showToast(
      effective
        ? `⚠ ${person.name} reist am ${formatShortDate(personDay)}, ${car.name} fährt die ${leg.label} aber am ${formatShortDate(effective)} – trotzdem zugeteilt`
        : `⚠ ${person.name} passt zeitlich nicht zu ${car.name} (${leg.label}) – trotzdem zugeteilt`,
      true
    );
  } else {
    showToast(`${person.name} · ${leg.label} → ${car.name}`);
  }
}

/** Schaltet die Fahrberechtigung einer Person um. */
function setPersonCanDrive(/** @type {string} */ personId, /** @type {boolean} */ value) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return;

  // Wird die Berechtigung entzogen, darf die Person kein Fahrzeug mehr fahren.
  // Solange sie ein Auto fährt, ist die Checkbox gesperrt – wir erklären das
  // per Toast und stellen den Haken durch ein Neu-Zeichnen wieder her.
  if (!value) {
    const drivenCar = carDrivenBy(person);
    if (drivenCar) {
      showToast(
        `${person.name} fährt ${drivenCar.name} – „kann fahren" lässt sich erst abwählen, ` +
        `wenn die Person dort als Fahrer:in entfernt (bzw. dem Auto ausgeplant) wurde`,
        true
      );
      if (typeof renderPersonList === "function") renderPersonList();
      return;
    }
  }

  person.canDrive = Boolean(value);
  commit();
}

/**
 * Legt die Fahrer:in eines Fahrzeugs fest (leerer Wert = keine Fahrer:in).
 * Erlaubt nur fahrberechtigte Personen und verhindert Doppelbuchungen
 * (dieselbe Fahrer:in auf zwei zeitlich überlappenden Fahrzeugen).
 * @param {string} carId
 * @param {string} legKey "hin" oder "rueck" – Hin- und Rückfahrt können
 *   verschiedene Fahrer:innen haben.
 * @param {string} driverName
 */
function setCarDriver(carId, legKey, driverName) {
  const car = state.cars.find((c) => c.id === carId);
  const leg = LEGS.find((l) => l.key === legKey);
  if (!car || !leg) return;
  const driverField = legKey === "rueck" ? "driverRueck" : "driverHin";

  const name = (driverName || "").trim();
  if (!name) {
    car[driverField] = "";
    commit();
    return;
  }

  const person = findPersonByName(name);
  if (!person || !person.canDrive) {
    return showToast(`${name} ist nicht als fahrberechtigt markiert`, true);
  }

  const clash = findDriverClash(car, name, legKey);
  if (clash) {
    // Statt zu blockieren: nachfragen und die Fahrer:in vom bisherigen Auto
    // auf dieses umziehen. (In Tests ohne confirm() gilt es als bestätigt.)
    const proceed =
      typeof confirm !== "function" ||
      confirm(
        `${name} fährt die ${leg.label} bereits bei „${clash.name}".\n\n` +
        `Wenn du fortfährst, wird ${name} dort als ${leg.label}-Fahrer:in entfernt ` +
        `und stattdessen „${car.name}" zugewiesen.`
      );
    if (!proceed) return;
    clash[driverField] = "";
  }

  car[driverField] = person.name;

  // Wer diese Richtung fährt, sitzt auf dieser Fahrt im eigenen Auto: eine
  // Mitfahrt in einem FREMDEN Auto wird gelöst, die eigene Zuteilung gesetzt.
  // Die andere Richtung bleibt unberührt (Hin fahren, Rück mitfahren ist ok).
  let clearedElsewhere = 0;
  const assignedCarId = person[leg.carField];
  if (assignedCarId && assignedCarId !== car.id) {
    clearedElsewhere++;
  }
  person[leg.carField] = car.id;
  person[leg.pinField] = true;

  commit();
  const notes = [];
  if (clash) notes.push(`bisher Fahrer:in von „${clash.name}"`);
  if (clearedElsewhere) notes.push(`bisherige ${leg.label}-Mitfahrt in einem anderen Auto wurde gelöst`);
  // Die Fahrer:in belegt selbst einen Sitz – bei einem bereits vollen Auto
  // entsteht so eine Überbelegung, auf die wir (wie beim Bearbeiten) hinweisen.
  const warn = carEditWarnings(car);
  if (warn) notes.push(`Achtung: ${warn}`);
  showToast(
    notes.length
      ? `${person.name} fährt jetzt die ${leg.label} von ${car.name} · ${notes.join(" · ")}`
      : `${person.name} fährt die ${leg.label} von ${car.name}`,
    Boolean(warn)
  );
}

/**
 * Löst alle Geräte-Zuordnungen (ownerToken) von Personen UND Fahrzeugen.
 * Danach ist kein Eintrag mehr einem Browser zugeordnet – jede Person kann
 * sich über "Wer bist du?" neu zuordnen. Nur Admin; die Zuordnung ist keine
 * Planänderung, deshalb "leise" (kein Hinweis-Toast bei anderen Clients).
 */
function resetIdentityAssignments() {
  if (!adminMode) return showToast("Zuordnungen zurücksetzen ist nur im Admin-Modus möglich", true);
  const owned =
    state.people.filter((p) => p.ownerToken).length +
    state.cars.filter((c) => c.ownerToken).length;
  if (owned === 0) return showToast("Keine Geräte-Zuordnungen vorhanden");
  if (
    typeof confirm === "function" &&
    !confirm(
      "Alle Geräte-Zuordnungen zurücksetzen? Niemand verliert Daten, aber alle " +
      "müssen sich über „Wer bin ich?“ neu zuordnen, um ihre Einträge zu bearbeiten."
    )
  ) {
    return;
  }
  for (const person of state.people) person.ownerToken = "";
  for (const car of state.cars) car.ownerToken = "";
  commit({ quiet: true });
  showToast(`${owned} Geräte-Zuordnung(en) zurückgesetzt`);
}

/**
 * Ordnet diesen Browser genau einer Person zu. Falls derselbe ownerToken schon
 * an einer anderen Person oder deren Fahrzeugen hängt, wird er dort entfernt.
 * So bleibt beim Wechsel über "Wer bin ich?" nur die neue Person im Fokus.
 * @param {Person} person
 * @returns {boolean}
 */
function assignCurrentBrowserIdentity(person) {
  if (!person || !myOwnerToken) return false;
  const nameKey = person.name.trim().toLowerCase();

  for (const p of state.people) {
    if (p.ownerToken === myOwnerToken && p.id !== person.id) p.ownerToken = "";
  }
  person.ownerToken = myOwnerToken;

  for (const car of state.cars) {
    const drivesLeg =
      carDriverName(car, "hin").toLowerCase() === nameKey ||
      carDriverName(car, "rueck").toLowerCase() === nameKey;
    if (car.ownerToken === myOwnerToken && !drivesLeg) car.ownerToken = "";
    if (drivesLeg) car.ownerToken = myOwnerToken;
  }

  return true;
}

/** Löst alle Zuteilungen und Fixierungen (beide Richtungen). (Nur Admin.) */
function clearAllAssignments() {
  if (!adminMode) return showToast("Zuteilung leeren ist nur im Admin-Modus möglich", true);
  for (const person of state.people) {
    for (const leg of LEGS) {
      person[leg.carField] = null;
      person[leg.pinField] = false;
    }
  }
  commit();
  showToast("Zuteilung geleert");
}

// ---------------------------------------------------------------------
//  Import / Export (JSON)
// ---------------------------------------------------------------------

/**
 * Baut das Export-JSON OHNE die Besitz-Token (ownerToken): Die Token sind
 * Bearbeitungsrechte der jeweiligen Browser – in einer weitergegebenen Datei
 * hätten sie nichts verloren (wer die Datei liest, könnte sich sonst als
 * fremdes Gerät ausgeben). Der Import kommt mit fehlenden Token klar.
 * @returns {string}
 */
function buildExportJson() {
  return JSON.stringify(
    state,
    (key, value) => (key === "ownerToken" ? undefined : value),
    2
  );
}

function exportStateToFile() {
  const blob = new Blob([buildExportJson()], { type: "application/json" });
  const link = document.createElement("a");
  link.href     = URL.createObjectURL(blob);
  link.download = "fahrtenplan-" + new Date().toISOString().slice(0, 10) + ".json";
  link.click();
  showToast("Exportiert");
}

/**
 * Baut den ganzen Plan als sektionierte CSV (#AUTOS / #PERSONEN) im
 * gleichen Format, das der CSV-Import wieder einliest. Trennzeichen ";"
 * (Excel/LibreOffice-freundlich).
 * @returns {string}
 */
function buildPlanCsv() {
  const nameOfCar = (id) => {
    const car = state.cars.find((c) => c.id === id);
    return car ? car.name : "";
  };
  const row = (values) => values.map((value) => csvField(value)).join(";");
  const lines = [];

  lines.push("#AUTOS");
  lines.push(row(["Name", "Plätze", "Verfügbar von", "Verfügbar bis", "Fahrer Hin", "Fahrer Rück", "Kommentar"]));
  for (const car of state.cars) {
    lines.push(row([car.name, car.totalSeats, car.availableFrom, car.availableTo, car.driverHin, car.driverRueck, car.comment]));
  }

  lines.push("");
  lines.push("#PERSONEN");
  lines.push(row(["Name", "Anreise", "Abreise", "Auto Hin", "Auto Rück", "Fahrer", "Fahrberechtigt"]));
  for (const person of state.people) {
    // Fahrer:in des zugeteilten Fahrzeugs (Hin bevorzugt) für den Rückimport.
    const car = state.cars.find((c) => c.id === (person.carIdHin || person.carIdRueck));
    lines.push(row([
      person.name,
      person.travelFrom,
      person.travelTo,
      nameOfCar(person.carIdHin),
      nameOfCar(person.carIdRueck),
      car ? (carDriverName(car, "hin") || carDriverName(car, "rueck")) : "",
      person.canDrive ? "ja" : "nein",
    ]));
  }

  return lines.join("\r\n") + "\r\n";
}

/** Lädt den ganzen Plan als CSV-Tabelle herunter. */
function exportPlanToCsv() {
  const blob = new Blob(["\uFEFF" + buildPlanCsv()], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href     = URL.createObjectURL(blob);
  link.download = "fahrtenplan-" + new Date().toISOString().slice(0, 10) + ".csv";
  link.click();
  showToast("Als CSV exportiert");
}

/**
 * Übernimmt die Hin-Zuteilung jeder Person für die Rückfahrt (spiegeln).
 * Bereits fixierte Rück-Zuteilungen bleiben unverändert; Fahrzeuge ohne
 * Platz werden übersprungen. (Nur Admin, da es viele Zuteilungen ändert.)
 */
function copyHinToRueck() {
  if (!adminMode) return showToast("Nur im Admin-Modus möglich", true);

  let copied = 0;
  let skipped = 0;
  for (const person of state.people) {
    if (person.pinnedRueck) continue;             // fixierte Rückfahrt nicht überschreiben
    if (!person.carIdHin) continue;               // nichts zu spiegeln
    if (person.carIdRueck === person.carIdHin) continue;

    // Öffentlicher Verkehr spiegelt sich direkt (kein Auto, keine Kapazität).
    if (isOevValue(person.carIdHin)) {
      person.carIdRueck = OEV_VALUE;
      person.pinnedRueck = true;
      copied++;
      continue;
    }

    const car = state.cars.find((c) => c.id === person.carIdHin);
    if (!car) continue;
    // Autos fahren die Rückfahrt genau einmal: falscher Fahrttag → überspringen.
    if (!personLegDateMatch(person, car, "rueck")) {
      skipped++;
      continue;
    }
    const assigned = carPassengers(car, "carIdRueck").filter((p) => p.id !== person.id);
    if (wouldExceedCapacity(car, "rueck", assigned, person)) {
      skipped++;
      continue;
    }
    person.carIdRueck = person.carIdHin;
    person.pinnedRueck = true;
    copied++;
  }

  if (copied === 0 && skipped === 0) {
    return showToast("Nichts zu übernehmen");
  }
  commit();
  showToast(
    skipped
      ? `${copied} Rückfahrten übernommen, ${skipped} übersprungen (voll oder anderer Fahrttag)`
      : `${copied} Rückfahrten von der Hinfahrt übernommen`,
    skipped > 0
  );
}

function importStateFromFile(/** @type {Event} */ event) {
  const file = event.target.files[0];
  if (!file) return;
  if (!adminMode) {
    event.target.value = "";
    return showToast("JSON-Import ist nur im Admin-Modus möglich", true);
  }
  if (
    typeof confirm === "function" &&
    !confirm("JSON-Import ersetzt die GESAMTE Datenbank. Vorher wird automatisch eine Sicherung angelegt. Fortfahren?")
  ) {
    event.target.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      loadState(JSON.parse(reader.result), { backup: true });
      showToast("Importiert (Sicherung angelegt)");
    } catch {
      showToast("Ungültige Datei", true);
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

// ---------------------------------------------------------------------
//  CSV-Import (Nextcloud-Forms-Export)
// ---------------------------------------------------------------------
//
//  Erwartete Spalten (Gross-/Kleinschreibung und Reihenfolge egal):
//    Name    → name
//    Anreise → travelFrom
//    Abreise → travelTo
//    Wunsch  → carWish   (unverbindlicher Freitext, optional)
//
//  Der Parser ist bewusst selbst geschrieben (keine externe Library),
//  damit die Datei offline und ohne CDN funktioniert. Er beherrscht
//  Anführungszeichen, Felder mit Trennzeichen darin, sowie "" als
//  escapetes Anführungszeichen.

/**
 * Zerlegt CSV-Text in Zeilen aus Feldern.
 * Erkennt , oder ; als Trenner automatisch anhand der ersten Zeile.
 * @param {string} text
 * @returns {string[][]}
 */
function parseCsv(text) {
  const withoutBom = text.replace(/^\uFEFF/, ""); // Byte-Order-Mark entfernen
  const delimiter  = detectCsvDelimiter(withoutBom);

  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let currentRow   = [];
  let currentField = "";
  let insideQuotes = false;

  for (let i = 0; i < withoutBom.length; i++) {
    const char     = withoutBom[i];
    const nextChar = withoutBom[i + 1];

    if (insideQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"'; // escapetes Anführungszeichen ("" → ")
        i++;
      } else if (char === '"') {
        insideQuotes = false;
      } else {
        currentField += char;
      }
      continue;
    }

    if (char === '"') {
      insideQuotes = true;
    } else if (char === delimiter) {
      currentRow.push(currentField);
      currentField = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && nextChar === "\n") i++; // CRLF als ein Zeilenende behandeln
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow   = [];
      currentField = "";
    } else {
      currentField += char;
    }
  }

  // Letztes Feld / letzte Zeile nachtragen, falls kein abschliessendes Newline.
  if (currentField !== "" || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Komplett leere Zeilen entfernen.
  return rows.filter((row) => row.some((cell) => cell.trim() !== ""));
}

/**
 * Wählt , oder ; anhand dessen, was in der ersten Zeile häufiger vorkommt.
 * @param {string} text
 * @returns {"," | ";"}
 */
function detectCsvDelimiter(text) {
  const firstLine  = text.split(/\r?\n/, 1)[0] || "";
  const semicolons = (firstLine.match(/;/g) || []).length;
  const commas     = (firstLine.match(/,/g) || []).length;
  return semicolons > commas ? ";" : ",";
}

/**
 * Wandelt verschiedene Datumsschreibweisen in ISO "YYYY-MM-DD" um.
 * Akzeptiert "16.07.2026", "16.7.2026", "2026-07-16" und "16.07."
 * (Jahreszahl wird dann aus DEFAULT_TRAVEL_YEAR ergänzt).
 * @param {string} raw
 * @returns {string} ISO-Datum oder "" wenn nicht erkennbar.
 */
function normalizeDate(raw) {
  const text = (raw || "").trim();
  if (!text) return "";

  // Bereits ISO?
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // Deutsch: TT.MM.JJJJ oder TT.MM. (Jahr optional)
  const germanMatch = text.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?/);
  if (germanMatch) {
    const day   = germanMatch[1].padStart(2, "0");
    const month = germanMatch[2].padStart(2, "0");
    const year  = germanMatch[3] || String(DEFAULT_TRAVEL_YEAR);
    return `${year}-${month}-${day}`;
  }
  return "";
}

/**
 * Findet den Spaltenindex, dessen Überschrift eines der Stichworte enthält.
 * @param {string[]} headerRow
 * @param {string[]} keywords
 * @returns {number} -1 wenn nicht gefunden.
 */
function findColumnIndex(headerRow, keywords) {
  return headerRow.findIndex((title) => {
    const normalized = title.trim().toLowerCase();
    return keywords.some((keyword) => normalized.includes(keyword));
  });
}

/**
 * Liest einen Nextcloud-Forms-CSV-Export ein und ergänzt die Personen.
 * Bestehende Personen bleiben erhalten; gleiche Namen werden nicht
 * doppelt angelegt (Name als einfacher Schlüssel).
 * @param {Event} event
 */
function importPeopleFromCsv(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (!adminMode) {
    event.target.value = "";
    return showToast("CSV-Import ist nur im Admin-Modus möglich", true);
  }

  const reader = new FileReader();
  reader.onload = () => {
    const rows = parseCsv(String(reader.result));
    if (rows.length < 2) {
      showToast("CSV enthält keine Datenzeilen", true);
      return;
    }

    const { addedCount, skippedCount, skippedNoDate } = applyPeopleRows(rows);
    commit({ backup: true });
    const extras = [];
    if (skippedCount)  extras.push(`${skippedCount} bereits vorhanden`);
    if (skippedNoDate) extras.push(`${skippedNoDate} ohne Anreise/Abreise`);
    showToast(
      `${addedCount} Personen importiert` + (extras.length ? ` (${extras.join(", ")})` : ""),
      addedCount === 0
    );
  };
  reader.readAsText(file);
  event.target.value = "";
}

/**
 * Verarbeitet Personen-Zeilen (erste Zeile = Kopf) und hängt neue
 * Personen an den Zustand an. Zeitunabhängig von Datei/FileReader,
 * damit dieselbe Logik für die einfache und die sektionierte Datei gilt.
 * Anreise UND Abreise sind Pflicht – Zeilen ohne beide Daten werden
 * übersprungen und gezählt.
 * @param {string[][]} rows
 * @returns {{ addedCount: number, skippedCount: number, skippedNoDate: number }}
 */
function applyPeopleRows(rows) {
  const headerRow = rows[0];
  const nameCol = findColumnIndex(headerRow, ["name"]);
  const fromCol = findColumnIndex(headerRow, ["anreise", "ankunft", "von", "from"]);
  const toCol   = findColumnIndex(headerRow, ["abreise", "rückreise", "bis", "to"]);
  const wishCol = findColumnIndex(headerRow, ["wunsch", "auto", "fahrgemeinschaft", "wish"]);

  if (nameCol === -1) {
    showToast('Spalte "Name" nicht gefunden', true);
    return { addedCount: 0, skippedCount: 0, skippedNoDate: 0 };
  }

  const existingNames = new Set(state.people.map((p) => p.name.trim().toLowerCase()));
  let addedCount = 0;
  let skippedCount = 0;
  let skippedNoDate = 0;

  for (const row of rows.slice(1)) {
    const name = (row[nameCol] || "").trim();
    if (!name) continue;
    if (existingNames.has(name.toLowerCase())) {
      skippedCount++;
      continue;
    }

    const travelFrom = fromCol !== -1 ? normalizeDate(row[fromCol]) : "";
    const travelTo   = toCol   !== -1 ? normalizeDate(row[toCol])   : "";
    if (!travelFrom || !travelTo) {
      skippedNoDate++;
      continue;
    }

    state.people.push({
      id:          generateId(),
      name,
      travelFrom,
      travelTo,
      carIdHin:    null,
      carIdRueck:  null,
      pinnedHin:   false,
      pinnedRueck: false,
      canDrive:    false,
      carWish:     wishCol !== -1 ? (row[wishCol] || "").trim() : "",
      ownerToken:  "",
    });
    existingNames.add(name.toLowerCase());
    addedCount++;
  }

  return { addedCount, skippedCount, skippedNoDate };
}

// ---------------------------------------------------------------------
//  Sektionierter CSV-Import (ganzer Plan: Fahrzeuge + Personen)
// ---------------------------------------------------------------------
//
//  Eine einzelne Datei kann mehrere Bereiche enthalten. Ein Bereich
//  beginnt mit einer Zeile, die mit "#" startet (z.B. "#AUTOS"):
//
//    #AUTOS
//    Name;Plätze;Verfügbar von;Verfügbar bis;Kommentar 1;Kommentar 2
//    …
//    #PERSONEN
//    Name;Anreise;Abreise;Auto;Fahrer
//    …
//
//  Im Personen-Bereich verweist die Spalte "Auto" auf einen Fahrzeugnamen
//  aus dem AUTOS-Bereich: Die Person wird diesem Fahrzeug fest zugeteilt.
//  Die Spalte "Fahrer" trägt sich als Fahrer:in des jeweiligen Fahrzeugs ein.
//
//  Fehlen die "#"-Bereiche vollständig, wird die Datei wie bisher als
//  reine Personenliste behandelt (abwärtskompatibel).

/**
 * Zerlegt CSV-Text in benannte Bereiche. Zeilen, die mit "#" beginnen,
 * eröffnen einen neuen Bereich (Name = Rest der Zeile, GROSS geschrieben).
 * @param {string} text
 * @returns {Record<string, string>} Bereichsname → CSV-Text des Bereichs.
 */
function splitCsvSections(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  /** @type {Record<string, string[]>} */
  const sections = {};
  let current = "";

  for (const line of lines) {
    if (line.trim().startsWith("#")) {
      current = line.trim().replace(/^#+/, "").trim().toUpperCase();
      sections[current] = sections[current] || [];
    } else if (current) {
      sections[current].push(line);
    }
  }

  /** @type {Record<string, string>} */
  const result = {};
  for (const [name, sectionLines] of Object.entries(sections)) {
    result[name] = sectionLines.join("\n");
  }
  return result;
}

/**
 * Verarbeitet Fahrzeug-Zeilen (erste Zeile = Kopf) und legt neue
 * Fahrzeuge an. Bereits vorhandene Namen werden übersprungen.
 * @param {string[][]} rows
 * @returns {{ addedCount: number, skippedCount: number }}
 */
function applyCarRows(rows) {
  const headerRow = rows[0];
  const nameCol  = findColumnIndex(headerRow, ["name", "fahrzeug"]);
  const seatsCol = findColumnIndex(headerRow, ["platz", "plätze", "plaetze", "sitz", "seats", "anzahl"]);
  const fromCol  = findColumnIndex(headerRow, ["von", "ab", "verfügbar", "from"]);
  const toCol    = findColumnIndex(headerRow, ["bis", "to"]);
  // Erst die richtungs-spezifischen Spalten suchen; nur wenn es KEINE gibt,
  // gilt die alte einzelne "Fahrer"-Spalte für beide Richtungen. (Reihenfolge
  // wichtig: "Fahrer Hin" enthält auch das Wort "fahrer".)
  const hinSpecific    = findColumnIndex(headerRow, ["fahrer hin"]);
  const rueckSpecific  = findColumnIndex(headerRow, ["fahrer rück", "fahrer rueck"]);
  const legacyDriver   = hinSpecific === -1 && rueckSpecific === -1
    ? findColumnIndex(headerRow, ["fahrer"])
    : -1;
  const driverHinCol   = hinSpecific   !== -1 ? hinSpecific   : legacyDriver;
  const driverRueckCol = rueckSpecific !== -1 ? rueckSpecific : legacyDriver;
  const commentCols = headerRow
    .map((title, index) => ({ title: title.trim().toLowerCase(), index }))
    .filter(({ title }) => ["kommentar", "bemerkung", "comment", "notiz"].some((k) => title.includes(k)))
    .map(({ index }) => index);

  if (nameCol === -1) {
    showToast('Fahrzeug-Bereich: Spalte "Name" fehlt', true);
    return { addedCount: 0, skippedCount: 0 };
  }

  const existingNames = new Set(state.cars.map((c) => c.name.trim().toLowerCase()));
  let addedCount = 0;
  let skippedCount = 0;

  for (const row of rows.slice(1)) {
    const name = (row[nameCol] || "").trim();
    if (!name) continue;
    if (existingNames.has(name.toLowerCase())) {
      skippedCount++;
      continue;
    }

    const comment = commentCols
      .map((index) => (row[index] || "").trim())
      .filter(Boolean)
      .join(" / ");

    state.cars.push({
      id:            generateId(),
      name,
      totalSeats:    seatsCol !== -1 ? Math.max(2, Number(row[seatsCol]) || 2) : 2,
      availableFrom: fromCol !== -1 ? normalizeDate(row[fromCol]) : "",
      availableTo:   toCol   !== -1 ? normalizeDate(row[toCol])   : "",
      driverHin:     driverHinCol   !== -1 ? (row[driverHinCol]   || "").trim() : "",
      driverRueck:   driverRueckCol !== -1 ? (row[driverRueckCol] || "").trim() : "",
      comment,
      ownerToken:    "",
    });
    existingNames.add(name.toLowerCase());
    addedCount++;
  }

  return { addedCount, skippedCount };
}

/**
 * Verarbeitet den Personen-Bereich der sektionierten Datei: legt neue
 * Personen an und wertet die Spalten "Auto" (Zuteilung) und "Fahrer"
 * (Fahrer:in des Fahrzeugs) aus. Anreise UND Abreise sind Pflicht.
 * Eine Zuteilung wird nur gesetzt, wenn das Fahrzeug im Zeitraum noch
 * Platz hat (keine Überbelegung). Wer als Fahrer:in genannt wird, wird
 * als fahrberechtigt markiert.
 * @param {string[][]} rows
 * @returns {{ addedCount: number, skippedCount: number, skippedNoDate: number, overCapacity: number }}
 */
function applyPlanPeopleRows(rows) {
  const headerRow = rows[0];
  const nameCol   = findColumnIndex(headerRow, ["name"]);
  const fromCol   = findColumnIndex(headerRow, ["anreise", "ankunft", "von", "from"]);
  const toCol     = findColumnIndex(headerRow, ["abreise", "rückreise", "bis", "to"]);
  const carHinCol   = findColumnIndex(headerRow, ["auto hin", "auto anreise", "hinfahrt", "car hin"]);
  const carRueckCol = findColumnIndex(headerRow, ["auto rück", "auto rueck", "auto abreise", "rückfahrt", "rueckfahrt", "car rück"]);
  const carCol    = findColumnIndex(headerRow, ["auto", "fahrzeug", "car"]);
  const driverCol = findColumnIndex(headerRow, ["fahrer", "driver"]);

  if (nameCol === -1) {
    showToast('Personen-Bereich: Spalte "Name" fehlt', true);
    return { addedCount: 0, skippedCount: 0, skippedNoDate: 0, overCapacity: 0 };
  }

  const carByName = new Map(state.cars.map((c) => [c.name.trim().toLowerCase(), c]));
  const existingNames = new Set(state.people.map((p) => p.name.trim().toLowerCase()));
  // Namen, die als Fahrer:in genannt werden → später als fahrberechtigt markieren.
  const driverNames = new Set();
  const addedPeople = [];
  let addedCount = 0;
  let skippedCount = 0;
  let skippedNoDate = 0;
  let overCapacity = 0;

  for (const row of rows.slice(1)) {
    const name = (row[nameCol] || "").trim();
    if (!name) continue;
    if (existingNames.has(name.toLowerCase())) {
      skippedCount++;
      continue;
    }

    const travelFrom = fromCol !== -1 ? normalizeDate(row[fromCol]) : "";
    const travelTo   = toCol   !== -1 ? normalizeDate(row[toCol])   : "";
    if (!travelFrom || !travelTo) {
      skippedNoDate++;
      continue;
    }

    // Fällt keine getrennte Hin/Rück-Spalte vor, gilt die einfache
    // "Auto"-Spalte für beide Richtungen (abwärtskompatibel).
    const nameHin   = carHinCol   !== -1 ? (row[carHinCol]   || "").trim()
                    : carCol      !== -1 ? (row[carCol]      || "").trim() : "";
    const nameRueck = carRueckCol !== -1 ? (row[carRueckCol] || "").trim()
                    : carCol      !== -1 ? (row[carCol]      || "").trim() : "";
    const driver = driverCol !== -1 ? (row[driverCol] || "").trim() : "";

    if (driver) driverNames.add(driver.trim().toLowerCase());

    const person = {
      id:          generateId(),
      name,
      travelFrom,
      travelTo,
      carIdHin:    null,
      carIdRueck:  null,
      pinnedHin:   false,
      pinnedRueck: false,
      canDrive:    false,
      carWish:     "",
      ownerToken:  "",
    };

    const wishes = [];
    const legInputs = { hin: nameHin, rueck: nameRueck };
    for (const leg of LEGS) {
      const carName = legInputs[leg.key];
      if (!carName) continue;
      const car = carByName.get(carName.toLowerCase());
      if (!car) {
        if (!wishes.includes(carName)) wishes.push(carName);
        continue;
      }
      // Fahrer:in am Fahrzeug hinterlegen (erste Nennung gewinnt, beide
      // Richtungen – die alte Personen-Spalte kennt keine Trennung).
      if (driver && !car.driverHin) car.driverHin = driver;
      if (driver && !car.driverRueck) car.driverRueck = driver;

      const assigned = state.people.filter((p) => p[leg.carField] === car.id);
      if (wouldExceedCapacity(car, leg.key, assigned, person)) {
        overCapacity++;
        if (!wishes.includes(car.name)) wishes.push(car.name);
      } else {
        person[leg.carField] = car.id;
        person[leg.pinField] = true;
      }
    }
    person.carWish = wishes.join(" / ");

    state.people.push(person);
    addedPeople.push(person);
    existingNames.add(name.toLowerCase());
    addedCount++;
  }

  // Genannte Fahrer:innen als fahrberechtigt markieren – aber nur die in
  // diesem Import neu angelegten Personen, damit bestehende Einträge ihre
  // Fahrberechtigung behalten.
  for (const person of addedPeople) {
    if (driverNames.has(person.name.trim().toLowerCase())) person.canDrive = true;
  }

  return { addedCount, skippedCount, skippedNoDate, overCapacity };
}

/**
 * Liest eine CSV-Datei ein. Enthält sie "#AUTOS"/"#PERSONEN"-Bereiche,
 * wird der ganze Plan (Fahrzeuge + Personen + Zuteilungen) importiert.
 * Andernfalls wird die Datei wie bisher als reine Personenliste gelesen.
 * @param {Event} event
 */
function importPlanFromCsv(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (!adminMode) {
    event.target.value = "";
    return showToast("CSV-Import ist nur im Admin-Modus möglich", true);
  }

  const reader = new FileReader();
  reader.onload = () => {
    const text     = String(reader.result);
    const sections = splitCsvSections(text);
    const hasPlan  = "AUTOS" in sections || "PERSONEN" in sections;

    if (!hasPlan) {
      // Abwärtskompatibel: keine Bereiche → reine Personenliste.
      const rows = parseCsv(text);
      if (rows.length < 2) {
        showToast("CSV enthält keine Datenzeilen", true);
        return;
      }
      const { addedCount, skippedCount, skippedNoDate } = applyPeopleRows(rows);
      commit({ backup: true });
      const extras = [];
      if (skippedCount)  extras.push(`${skippedCount} bereits vorhanden`);
      if (skippedNoDate) extras.push(`${skippedNoDate} ohne Anreise/Abreise`);
      showToast(
        `${addedCount} Personen importiert` + (extras.length ? ` (${extras.join(", ")})` : ""),
        addedCount === 0
      );
      return;
    }

    let cars = { addedCount: 0, skippedCount: 0 };
    let people = { addedCount: 0, skippedCount: 0, skippedNoDate: 0, overCapacity: 0 };

    // Fahrzeuge zuerst, damit die Personen darauf verweisen können.
    if (sections.AUTOS) {
      const carRows = parseCsv(sections.AUTOS);
      if (carRows.length >= 2) cars = applyCarRows(carRows);
    }
    if (sections.PERSONEN) {
      const personRows = parseCsv(sections.PERSONEN);
      if (personRows.length >= 2) people = applyPlanPeopleRows(personRows);
    }

    commit({ backup: true });
    const extras = [];
    const skipped = cars.skippedCount + people.skippedCount;
    if (skipped)             extras.push(`${skipped} bereits vorhanden`);
    if (people.skippedNoDate) extras.push(`${people.skippedNoDate} ohne Anreise/Abreise`);
    if (people.overCapacity)  extras.push(`${people.overCapacity} ohne Platz (Auto voll)`);
    showToast(
      `${cars.addedCount} Fahrzeuge, ${people.addedCount} Personen importiert` +
        (extras.length ? ` (${extras.join(", ")})` : ""),
      cars.addedCount === 0 && people.addedCount === 0
    );
  };
  reader.readAsText(file);
  event.target.value = "";
}
