"use strict";

// =====================================================================
//  Zufalls-Datengenerator (für Stresstests und zum Befüllen der DB)
//  Erzeugt plausible, aber zufällige Fahrzeuge und Personen im Juli 2026.
//  Optionaler Seed für reproduzierbare Läufe.
// =====================================================================

const FIRST_NAMES = [
  "Alma", "Bruno", "Carla", "Diego", "Elif", "Felix", "Greta", "Hugo",
  "Iris", "Jonas", "Kira", "Luca", "Mara", "Nils", "Olga", "Pavel",
  "Quirin", "Rosa", "Sven", "Tara", "Uwe", "Vera", "Willi", "Xenia",
  "Yves", "Zoe", "Amir", "Bea", "Cato", "Dora", "Enno", "Freya",
  "Gani", "Hedi", "Ivo", "Juna", "Kaspar", "Lena", "Milo", "Nora",
];

const VEHICLE_TYPES = ["VW Bus", "Kombi", "Limousine", "SUV", "Van", "Cabrio", "Pick-up", "Elektroauto"];

/**
 * Kleiner deterministischer Pseudozufallsgenerator (Mulberry32).
 * Gleicher Seed → gleiche Zahlenfolge, praktisch für reproduzierbare Tests.
 * @param {number} seed
 * @returns {() => number} Funktion, die Zahlen in [0, 1) liefert.
 */
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Erzeugt einen zufälligen Plan (nur Rohdaten, keine Zuteilungen).
 * @param {{ carCount?: number, personCount?: number, seed?: number }} [options]
 * @returns {{ cars: object[], people: object[] }}
 */
function generateRandomPlan(options = {}) {
  const carCount = options.carCount ?? 5;
  const personCount = options.personCount ?? 25;
  const rng = createRng(options.seed ?? Date.now());

  const pick = (list) => list[Math.floor(rng() * list.length)];
  const day = (d) => `2026-07-${String(d).padStart(2, "0")}`;

  // Eindeutige Namen ziehen (mit Nummern-Suffix, falls der Pool zu klein ist).
  const usedNames = new Set();
  const uniqueName = () => {
    let name = pick(FIRST_NAMES);
    let suffix = 2;
    let candidate = name;
    while (usedNames.has(candidate)) candidate = `${name} ${suffix++}`;
    usedNames.add(candidate);
    return candidate;
  };

  const cars = [];
  for (let i = 0; i < carCount; i++) {
    const from = 8 + Math.floor(rng() * 6);           // 8..13
    const to = from + 2 + Math.floor(rng() * 8);      // mind. 2 Tage Fenster
    cars.push({
      name: `${uniqueName()} – ${pick(VEHICLE_TYPES)}`,
      totalSeats: 3 + Math.floor(rng() * 6),          // 3..8
      availableFrom: day(from),
      availableTo: day(Math.min(to, 30)),
    });
  }

  const people = [];
  for (let i = 0; i < personCount; i++) {
    const from = 9 + Math.floor(rng() * 8);           // 9..16
    const to = from + Math.floor(rng() * 6);          // 0..5 Tage
    people.push({
      name: uniqueName(),
      travelFrom: day(from),
      travelTo: day(Math.min(to, 29)),
      carId: null,
      isPinned: false,
      carWish: "",
    });
  }

  return { cars, people };
}

module.exports = { generateRandomPlan, createRng, FIRST_NAMES, VEHICLE_TYPES };
