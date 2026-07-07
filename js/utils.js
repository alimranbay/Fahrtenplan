"use strict";

// =====================================================================
//  Allgemeine Hilfsfunktionen (ohne Fachlogik)
//  Kleine, wiederverwendbare Bausteine: IDs, DOM-Zugriff, Datumsformate
//  und die Toast-Meldung.
// =====================================================================

/** Erzeugt eine kurze, praktisch eindeutige ID. */
const generateId = () => Math.random().toString(36).slice(2, 9);

/** Kürzer als document.querySelector. */
const byId = (/** @type {string} */ selector) => document.querySelector(selector);

/** ISO-Datum → Millisekunden. Leerer String → NaN. */
function dateToMs(/** @type {string} */ isoDate) {
  return isoDate ? new Date(isoDate).getTime() : NaN;
}

/** Escaped Text für sicheres Einsetzen in HTML-Strings. */
function escapeHtml(/** @type {string} */ text) {
  const replacements = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  return String(text).replace(/[&<>"]/g, (char) => replacements[char]);
}

/**
 * Bereitet ein einzelnes CSV-Feld auf: enthält es das Trennzeichen,
 * Anführungszeichen oder einen Zeilenumbruch, wird es in Anführungszeichen
 * gesetzt und enthaltene Anführungszeichen verdoppelt (RFC-4180-Stil).
 * @param {any} value
 * @param {string} [delimiter]
 * @returns {string}
 */
function csvField(value, delimiter = ";") {
  const text = value === null || value === undefined ? "" : String(value);
  if (text.includes('"') || text.includes(delimiter) || /[\r\n]/.test(text)) {
    return '"' + text.replace(/"/g, '""') + '"';
  }
  return text;
}

/** "YYYY-MM-DD" → "12.07." für kompakte Anzeige. */
function formatShortDate(/** @type {string} */ isoDate) {
  if (!isoDate) return "?";
  const date = new Date(isoDate);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.`;
}

/** "YYYY-MM-DD" → "12.07.2026" (Schweizer Format mit Jahr, immer mit Punkten). */
function formatSwissDate(/** @type {string} */ isoDate) {
  if (!isoDate) return "?";
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "?";
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
}

/** Reisefenster als Text, z.B. "12.07. → 14.07." */
function formatDateRange(/** @type {string} */ from, /** @type {string} */ to) {
  if (!from || !to) return "kein Zeitfenster";
  return `${formatShortDate(from)} → ${formatShortDate(to)}`;
}

/** Zeigt eine temporäre Rückmeldung am unteren Bildschirmrand. */
function showToast(/** @type {string} */ message, /** @type {boolean} */ isWarning = false) {
  const toast = byId("#toast");
  toast.textContent = message;
  toast.className = "show" + (isWarning ? " warn" : "");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => (toast.className = ""), 2600);
}
