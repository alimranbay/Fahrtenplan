"use strict";

// =====================================================================
//  Datenbank / Persistenz
//  Hält den gesamten Anwendungszustand und speichert ihn im Browser
//  (localStorage), damit ein Plan einen Seiten-Neuladen übersteht.
//
//  Der Zustand wird nie direkt gespeichert – stattdessen ruft jede
//  Datenänderung `commit()` auf, das speichert UND die Oberfläche neu
//  zeichnet. So bleiben Daten und Anzeige immer synchron.
// =====================================================================

/** @type {{ cars: Car[], people: Person[] }} */
const state = { cars: [], people: [] };

// Optionale Sync-Anbindung an den Server. Wird im Browser von sync.js
// gesetzt; in Tests und im reinen Offline-Betrieb bleibt sie null, dann
// dient der localStorage als Rückfall-Speicher.
/** @type {{ push: (state: { cars: Car[], people: Person[] }, opts?: { backup?: boolean }) => void } | null} */
let syncBackend = null;

/**
 * Hinterlegt die Server-Anbindung. Sobald gesetzt, schreibt commit() den
 * Zustand an den Server statt in den localStorage.
 * @param {{ push: (state: { cars: Car[], people: Person[] }, opts?: { backup?: boolean }) => void } | null} backend
 */
function setSyncBackend(backend) {
  syncBackend = backend;
}

/** Serialisiert den aktuellen Zustand als hübsch formatiertes JSON. */
function serializeState() {
  return JSON.stringify(state, null, 2);
}

/**
 * Füllt `state` aus einem (evtl. unvollständigen) Rohobjekt, ohne zu
 * rendern oder zu speichern. Gemeinsame Basis von loadState() und
 * applyRemoteState().
 * @param {any} raw
 */
function fillStateFrom(raw) {
  state.cars = (raw.cars || []).map((car) => {
    // Abwärtskompatibel: früher gab es EINE Fahrer:in (driver) für beide
    // Richtungen. Fehlen die neuen Felder, fährt sie weiterhin hin UND zurück.
    const legacyDriver = car.driver || "";
    return {
      id:            car.id || generateId(),
      name:          car.name || "Fahrzeug",
      totalSeats:    Number(car.totalSeats) || 2,
      availableFrom: car.availableFrom || "",
      availableTo:   car.availableTo   || "",
      driverHin:     car.driverHin   !== undefined ? (car.driverHin   || "") : legacyDriver,
      driverRueck:   car.driverRueck !== undefined ? (car.driverRueck || "") : legacyDriver,
      comment:       car.comment || "",
      ownerToken:    car.ownerToken || "",
    };
  });
  state.people = (raw.people || []).map((person) => {
    // Abwärtskompatibel: früher gab es nur ein Fahrzeug (carId) und ein
    // Fixier-Flag (isPinned) für die ganze Reise. Fehlen die neuen Felder,
    // gilt die alte Zuteilung für BEIDE Richtungen.
    const legacyCar = person.carId || null;
    const legacyPin = Boolean(person.isPinned);
    return {
      id:          person.id         || generateId(),
      name:        person.name       || "Person",
      travelFrom:  person.travelFrom || "",
      travelTo:    person.travelTo   || "",
      carIdHin:    person.carIdHin   !== undefined ? (person.carIdHin   || null) : legacyCar,
      carIdRueck:  person.carIdRueck !== undefined ? (person.carIdRueck || null) : legacyCar,
      pinnedHin:   person.pinnedHin  !== undefined ? Boolean(person.pinnedHin)   : legacyPin,
      pinnedRueck: person.pinnedRueck!== undefined ? Boolean(person.pinnedRueck) : legacyPin,
      canDrive:    Boolean(person.canDrive),
      carWish:     person.carWish    || "",
      ownerToken:  person.ownerToken || "",
    };
  });
  pruneDanglingReferences();
}

/**
 * Säubert verwaiste Verweise nach dem Einlesen eines (möglicherweise
 * inkonsistenten) Zustands – vor allem nach einem JSON-Import:
 *  - Zuteilungen auf nicht (mehr) existierende Fahrzeuge werden gelöst,
 *  - Fahrer:in-Namen ohne passende Person werden entfernt.
 * So bleibt der Zustand referenziell konsistent.
 */
function pruneDanglingReferences() {
  const carIds = new Set(state.cars.map((c) => c.id));
  for (const person of state.people) {
    if (person.carIdHin && !isOevValue(person.carIdHin) && !carIds.has(person.carIdHin)) {
      person.carIdHin = null;
      person.pinnedHin = false;
    }
    if (person.carIdRueck && !isOevValue(person.carIdRueck) && !carIds.has(person.carIdRueck)) {
      person.carIdRueck = null;
      person.pinnedRueck = false;
    }
  }
  const personNames = new Set(state.people.map((p) => p.name.trim().toLowerCase()));
  for (const car of state.cars) {
    if (car.driverHin && !personNames.has(car.driverHin.trim().toLowerCase())) {
      car.driverHin = "";
    }
    if (car.driverRueck && !personNames.has(car.driverRueck.trim().toLowerCase())) {
      car.driverRueck = "";
    }
  }
}

/**
 * Lädt einen (möglicherweise unvollständigen) Zustand robust ein und
 * schreibt ihn anschliessend zurück (commit): Server bzw. localStorage.
 * Für lokal ausgelöste Ladevorgänge (Import, Demo).
 * @param {any} raw
 */
function loadState(raw, opts) {
  fillStateFrom(raw);
  commit(opts);
}

/**
 * Übernimmt einen vom Server empfangenen Zustand: rendert neu, schreibt
 * ihn aber NICHT zurück – sonst entstünde eine Endlosschleife aus
 * Empfangen und erneutem Senden.
 * @param {any} raw
 */
function applyRemoteState(raw) {
  fillStateFrom(raw);
  // Basis auf den empfangenen Stand setzen: sonst zeigte undoBaseline nach
  // einer leisen Fremdänderung (quiet, z.B. Identitäts-Zuordnung) weiter auf
  // den alten Stand, und der nächste eigene commit() schöbe diesen veralteten
  // Schnappschuss auf den Undo-Stapel – Undo würde die Fremdänderung still
  // rückgängig machen.
  undoBaseline = cloneCurrentState();
  if (typeof reconcileEditState === "function") reconcileEditState();
  renderEverything();
}

// ---------------------------------------------------------------------
//  Rückgängig (Undo)
//  Vor jeder lokalen Änderung merken wir uns den vorherigen Stand.
//  So kann die zuletzt vorgenommene Änderung wieder zurückgenommen
//  werden. Der zurückgenommene Stand wird ganz normal an den Server
//  verteilt (letzter Schreibzugriff gewinnt).
// ---------------------------------------------------------------------

const UNDO_LIMIT = 30;
/** @type {{ cars: Car[], people: Person[] }[]} */
let undoStack = [];
/** @type {{ cars: Car[], people: Person[] } | null} */
let undoBaseline = null;

/** Tiefe (flache Objekt-)Kopie des aktuellen Zustands. */
function cloneCurrentState() {
  return {
    cars: state.cars.map((car) => ({ ...car })),
    people: state.people.map((person) => ({ ...person })),
  };
}

/**
 * Merkt sich vor einer Änderung den bisherigen Stand als Undo-Punkt.
 * Wird zu Beginn jedes commit() aufgerufen.
 */
function noteUndoPoint() {
  if (undoBaseline) {
    undoStack.push(undoBaseline);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  }
  undoBaseline = cloneCurrentState();
}

/** Setzt die Ausgangsbasis, falls noch keine existiert (z.B. beim Laden). */
function ensureUndoBaseline() {
  if (!undoBaseline) undoBaseline = cloneCurrentState();
}

/**
 * Verwirft den Undo-Verlauf und setzt die Basis neu. Wird bei
 * Fremdänderungen genutzt, damit man nicht versehentlich mit einem
 * veralteten Stand die Änderung anderer überschreibt.
 */
function clearUndoHistory() {
  undoStack = [];
  undoBaseline = cloneCurrentState();
  if (typeof updateUndoButton === "function") updateUndoButton();
}

/** Gibt es etwas zum Rückgängigmachen? */
function canUndo() {
  return undoStack.length > 0;
}

/**
 * Nimmt die zuletzt vorgenommene Änderung zurück und verteilt den
 * wiederhergestellten Stand (ohne dabei einen neuen Undo-Punkt zu setzen).
 * @returns {boolean} true, wenn etwas zurückgenommen wurde.
 */
function undoLastChange() {
  if (undoStack.length === 0) {
    if (typeof showToast === "function") showToast("Nichts zum Rückgängigmachen");
    return false;
  }
  const previous = undoStack.pop();
  fillStateFrom(previous);
  undoBaseline = cloneCurrentState();
  // Wie commit(), aber ohne noteUndoPoint() (sonst gäbe es eine Schleife).
  if (syncBackend) {
    syncBackend.push(state, {});
  } else {
    saveState();
  }
  renderEverything();
  if (typeof updateUndoButton === "function") updateUndoButton();
  return true;
}

/**
 * Schreibt den aktuellen Zustand in den localStorage.
 * Fehler (privater Modus, deaktivierter Speicher, file://-Sonderfälle)
 * werden bewusst nur protokolliert, nicht geworfen – Speichern ist ein
 * "nice to have", die App funktioniert auch ohne.
 */
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, serializeState());
  } catch (error) {
    console.warn("Zustand konnte nicht gespeichert werden:", error);
  }
}

/**
 * Lädt den zuletzt gespeicherten Zustand aus dem localStorage.
 * @returns {boolean} true, wenn ein gültiger Zustand geladen wurde.
 */
function loadFromStorage() {
  let stored;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Zustand konnte nicht gelesen werden:", error);
    return false;
  }
  if (!stored) return false;

  try {
    loadState(JSON.parse(stored)); // loadState() rendert und speichert erneut (harmlos)
    return true;
  } catch {
    return false; // beschädigter Eintrag → ignorieren, leer starten
  }
}

/**
 * Nach jeder Datenänderung aufrufen: schreibt den Zustand zurück und
 * zeichnet die komplette Oberfläche neu.
 * - Mit Server-Anbindung (Browser): schickt den Zustand an den Server,
 *   der ihn speichert und an alle anderen verteilt.
 * - Ohne Anbindung (Offline/Test): legt ihn im localStorage ab.
 * `renderEverything()` stammt aus render.js.
 * @param {{ backup?: boolean, quiet?: boolean }} [opts] backup:true → der Server
 *        legt vor dem Überschreiben eine Sicherung an (für destruktive Aktionen).
 *        quiet:true → andere Clients bekommen keinen Hinweis-Toast und behalten
 *        ihren Rückgängig-Verlauf (für Nebensächliches wie die Identitäts-Zuordnung).
 */
function commit(opts) {
  noteUndoPoint();
  if (syncBackend) {
    syncBackend.push(state, opts);
  } else {
    saveState();
  }
  renderEverything();
  if (typeof updateUndoButton === "function") updateUndoButton();
}
