"use strict";

// =====================================================================
//  Konfiguration & Typdefinitionen
//  Zentrale Konstanten und JSDoc-Typen für das ganze Projekt.
//  Dieses Skript muss als erstes geladen werden.
// =====================================================================

/**
 * Ein Fahrzeug. `totalSeats` zählt ALLE Plätze inkl. Fahrer:in.
 * Verfügbarkeit ist datumsgenau (keine Uhrzeiten).
 * @typedef {Object} Car
 * @property {string} id
 * @property {string} name
 * @property {number} totalSeats     Alle Plätze inkl. Fahrer:in.
 * @property {string} availableFrom  ISO-Datum "YYYY-MM-DD" oder "".
 * @property {string} availableTo    ISO-Datum "YYYY-MM-DD" oder "".
 * @property {string} driver         Name der Person, die das Fahrzeug fährt/besitzt (optional).
 * @property {string} comment        Freitext-Bemerkung zum Fahrzeug (optional).
 * @property {string} ownerToken     Wer dieses Fahrzeug angelegt hat (Cookie-Kennung).
 */

/**
 * Eine reisende Person mit eigenem Reisefenster (datumsgenau).
 * Die Zuteilung erfolgt getrennt für Hinfahrt (Anreise) und Rückfahrt
 * (Abreise): eine Person kann auf dem Hinweg in einem anderen Fahrzeug
 * mitfahren als auf dem Rückweg.
 * @typedef {Object} Person
 * @property {string}      id
 * @property {string}      name
 * @property {string}      travelFrom    ISO-Datum "YYYY-MM-DD" oder "".
 * @property {string}      travelTo      ISO-Datum "YYYY-MM-DD" oder "".
 * @property {string|null} carIdHin      Fahrzeug auf der Hinfahrt oder null.
 * @property {string|null} carIdRueck    Fahrzeug auf der Rückfahrt oder null.
 * @property {boolean}     pinnedHin     Hinfahrt manuell fixiert → überlebt Auto-Vorschlag.
 * @property {boolean}     pinnedRueck   Rückfahrt manuell fixiert.
 * @property {boolean}     canDrive      Darf ein Fahrzeug fahren (fahrberechtigt).
 * @property {string}      carWish       Unverbindlicher Wunsch aus dem Formular.
 * @property {string}      ownerToken    Wer diesen Eintrag angelegt hat (Cookie-Kennung).
 */

// Die beiden Fahrtrichtungen. Ein einziger Ort für alles, was sich pro
// Richtung unterscheidet – Planung, Anzeige und Aktionen iterieren darüber,
// statt Hin-/Rückfahrt getrennt auszuprogrammieren.
const LEGS = [
  { key: "hin",   carField: "carIdHin",   pinField: "pinnedHin",   label: "Hinfahrt",  short: "Hin",  arrow: "→" },
  { key: "rueck", carField: "carIdRueck", pinField: "pinnedRueck", label: "Rückfahrt", short: "Rück", arrow: "←" },
];

// Sonder-"Fahrzeug" für Personen, die eine Richtung mit dem öffentlichen
// Verkehr zurücklegen. Wird wie eine feste Zuteilung in carIdHin/carIdRueck
// gespeichert, verweist aber auf kein echtes Auto: die Person gilt als versorgt
// (nicht "offen"), belegt aber keinen Sitz und taucht in keiner Auto-Spur auf.
const OEV_VALUE = "oev";
const OEV_LABEL = "Fährt mit dem ÖV";

/** true, wenn dieser Zuteilungswert für den öffentlichen Verkehr steht. */
function isOevValue(value) {
  return value === OEV_VALUE;
}

// Die Fahrer:in belegt genau einen Sitz (sie fährt selbst mit). Die Kapazität
// eines Autos sind alle Sitze; die Fahrer:in wird als Belegung mitgezählt
// (siehe planning.js: carOccupants / includeDriverOccupant).
const SEATS_TAKEN_BY_DRIVER = 1;

// Anzahl Datums-Markierungen auf der Zeitachse.
const TARGET_TICK_COUNT = 7;

const MILLISECONDS_PER_DAY = 86_400_000;

// Ergänzt fehlende Jahreszahl beim CSV-Import (z.B. "16.07.").
const DEFAULT_TRAVEL_YEAR = 2026;

// Schlüssel, unter dem der Zustand im Browser (localStorage) abgelegt wird.
// Version im Namen, falls sich das Datenformat später ändert.
const STORAGE_KEY = "fahrtenplaner:v1";

// Admin-Modus (weiches Gate über "?admin" in der Adresse). KEINE echte
// Sicherheit – blendet nur destruktive Aktionen (Löschen, DB leeren) für
// technisch weniger versierte Personen aus. Wird von main.js gesetzt.
let adminMode = false;

/** Schaltet den Admin-Modus um (nur weiches Gate, keine echte Sicherheit). */
function setAdminMode(value) {
  adminMode = Boolean(value);
}

// Kennung dieses Browsers (aus einem Cookie), um "eigene" Einträge zu
// erkennen. Wer einen Eintrag angelegt hat, darf ihn später bearbeiten
// oder löschen – auch nach einem erneuten Besuch, solange das Cookie da
// ist. Wird im Browser von main.js gesetzt; in Tests bleibt es leer.
let myOwnerToken = "";

/** Hinterlegt die Besitz-Kennung dieses Browsers. */
function setMyOwnerToken(token) {
  myOwnerToken = String(token || "");
}

/**
 * Darf der aktuelle Nutzer diesen Eintrag (Person/Fahrzeug) ändern oder
 * löschen? Admins dürfen alles; sonst nur eigene Einträge (gleicher
 * ownerToken). Einträge ohne Besitzer (z.B. Alt-/Importdaten) sind nur
 * für Admins editierbar.
 * @param {{ ownerToken?: string }} entry
 * @returns {boolean}
 */
function canModify(entry) {
  if (adminMode) return true;
  return Boolean(entry && entry.ownerToken && entry.ownerToken === myOwnerToken);
}

// Server-Sicherung vor destruktiven Aktionen. Im Browser überschreibt
// sync.js dies mit einem echten Aufruf; in Tests bleibt es ein No-Op.
let requestServerBackup = async () => {};

/** Ersetzt die Sicherungs-Funktion (wird von sync.js im Browser gesetzt). */
function setServerBackupFn(fn) {
  if (typeof fn === "function") requestServerBackup = fn;
}
