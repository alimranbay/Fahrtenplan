"use strict";

// =====================================================================
//  Seed-Skript  ("die Datenbank füllen")
//  Erzeugt einen zufälligen Plan, lässt die echte Auto-Zuteilung laufen
//  und schreibt das Ergebnis als JSON-Datei. Diese Datei kann in der App
//  über "Import JSON" geladen werden.
//
//  Aufruf:
//    node tests/seed.js [personen] [autos] [seed]
//  Beispiele:
//    node tests/seed.js                 → 30 Personen, 6 Autos, Zufallsseed
//    node tests/seed.js 100 12          → 100 Personen, 12 Autos
//    node tests/seed.js 50 8 42         → reproduzierbar (Seed 42)
// =====================================================================

const fs = require("node:fs");
const path = require("node:path");
const { createApp } = require("./harness");
const { generateRandomPlan } = require("./generate");

const personCount = Number(process.argv[2]) || 30;
const carCount = Number(process.argv[3]) || 6;
const seed = process.argv[4] !== undefined ? Number(process.argv[4]) : Date.now() % 100000;

console.log(`Erzeuge Plan: ${personCount} Personen, ${carCount} Autos (Seed ${seed}) …`);

const app = createApp();
app.ctx.loadState(generateRandomPlan({ personCount, carCount, seed }));
app.ctx.autoAssignPeople();

const { cars, people } = app.ctx.state;
const assigned = people.filter((p) => p.carId).length;
const unassigned = people.length - assigned;

// Auslastung je Auto zusammenfassen.
console.log("\nAuslastung:");
for (const car of cars) {
  const count = people.filter((p) => p.carId === car.id).length;
  console.log(`  ${car.name.padEnd(28)} ${count}/${app.ctx.passengerSeats(car)} Plätze`);
}
console.log(`\nZugeteilt: ${assigned}   Nicht zugeteilt: ${unassigned}`);

// Ergebnis in eine importierbare Datei schreiben (nur cars/people, wie beim Export).
const outputPath = path.join(__dirname, "..", "fahrtenplan-seed.json");
fs.writeFileSync(outputPath, JSON.stringify({ cars, people }, null, 2), "utf8");
console.log(`\nGespeichert: ${outputPath}`);
console.log('In der App über "Import JSON" laden, um den Plan zu sehen.');
