"use strict";

// Tests für die Komfort-Funktionen: Problem-Auswertung, Kennzahlen,
// CSV-Export (mit Rückimport), Rück=Hin-Übernahme und Rückgängig (Undo).

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp, makeFileChangeEvent } = require("./harness");

function car(overrides = {}) {
  return {
    id: overrides.id || "car-" + Math.random().toString(36).slice(2, 6),
    name: overrides.name || "Testauto",
    totalSeats: overrides.totalSeats ?? 5,
    availableFrom: overrides.availableFrom ?? "2026-07-10",
    availableTo: overrides.availableTo ?? "2026-07-20",
    driverHin: overrides.driverHin ?? overrides.driver ?? "", driverRueck: overrides.driverRueck ?? overrides.driver ?? "",
    comment: overrides.comment ?? "",
  };
}
function person(overrides = {}) {
  return {
    id: overrides.id || "p-" + Math.random().toString(36).slice(2, 6),
    name: overrides.name || "Testperson",
    travelFrom: overrides.travelFrom ?? "2026-07-11",
    travelTo: overrides.travelTo ?? "2026-07-15",
    carIdHin: overrides.carIdHin ?? null,
    carIdRueck: overrides.carIdRueck ?? null,
    pinnedHin: overrides.pinnedHin ?? false,
    pinnedRueck: overrides.pinnedRueck ?? false,
    canDrive: overrides.canDrive ?? false,
    carWish: overrides.carWish ?? "",
  };
}

// ---------------------------------------------------------------------
//  collectPlanProblems
// ---------------------------------------------------------------------

test("collectPlanProblems: leerer Plan hat keine Probleme", () => {
  const { ctx } = createApp();
  assert.equal(ctx.collectPlanProblems().length, 0);
});

test("collectPlanProblems: erkennt offene (nicht zugeteilte) Fahrten", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [person({ id: "a" })];
  const unassigned = ctx.collectPlanProblems().filter((p) => p.type === "unassigned");
  assert.equal(unassigned.length, 2, "Hin und Rück offen");
});

test("collectPlanProblems: erkennt Überbelegung", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", totalSeats: 2 })]; // 2 Plätze
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
    person({ id: "b", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
    person({ id: "c", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
  ];
  const over = ctx.collectPlanProblems().filter((p) => p.type === "over-capacity");
  assert.equal(over.length, 1);
  assert.equal(over[0].severity, "bad");
});

test("collectPlanProblems: Fahrer:in belegt einen Sitz und kann Überbelegung auslösen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", totalSeats: 2, driverHin: "Fahra", driverRueck: "Fahra" })]; // 2 Plätze, Fahrer:in belegt einen
  ctx.state.people = [
    person({ id: "d", name: "Fahra", canDrive: true, travelFrom: "2026-07-10", travelTo: "2026-07-20" }),
    person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
    person({ id: "b", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
  ];
  // 2 Mitfahrer:innen + Fahrer:in = 3 > 2 Sitze.
  const over = ctx.collectPlanProblems().filter((p) => p.type === "over-capacity");
  assert.equal(over.length, 1);
});

test("collectPlanProblems: erkennt zeitlich unpassende Zuteilung (pro Richtung)", () => {
  const { ctx } = createApp();
  // Auto nur 10.–12. verfügbar; die Person reist aber erst am 14. an.
  ctx.state.cars = [car({ id: "c1", availableFrom: "2026-07-10", availableTo: "2026-07-12" })];
  ctx.state.people = [person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-14", travelTo: "2026-07-18" })];
  const badFit = ctx.collectPlanProblems().filter((p) => p.type === "bad-fit");
  assert.equal(badFit.length, 1);
  assert.equal(badFit[0].legKey, "hin");
});

test("collectPlanProblems: Rückfahrt mit späterem Auto ist kein zeitlicher Fehler", () => {
  const { ctx } = createApp();
  // Hinfahrt am 10. mit Auto A (10.–12.), Rückfahrt am 16. mit Auto B (15.–18.).
  // Der Rücktag liegt zwar nach A's Fenster, aber im Fenster von B → kein Fehler.
  ctx.state.cars = [
    car({ id: "a", availableFrom: "2026-07-10", availableTo: "2026-07-12" }),
    car({ id: "b", availableFrom: "2026-07-15", availableTo: "2026-07-18" }),
  ];
  ctx.state.people = [
    person({ id: "p", carIdHin: "a", carIdRueck: "b", travelFrom: "2026-07-10", travelTo: "2026-07-16" }),
  ];
  const badFit = ctx.collectPlanProblems().filter((p) => p.type === "bad-fit");
  assert.equal(badFit.length, 0);
});

test("collectPlanProblems: Fahrer:in als Mitfahrer:in in einem anderen Auto", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", driverHin: "Mara", driverRueck: "Mara" }), car({ id: "c2" })];
  ctx.state.people = [
    person({ id: "m", name: "Mara", canDrive: true, carIdHin: "c2", carIdRueck: "c1" }),
  ];
  const conflict = ctx.collectPlanProblems().filter((p) => p.type === "driver-as-passenger");
  // Nur die Hinfahrt (fremdes Auto c2) ist widersprüchlich; die Rückfahrt im
  // eigenen Auto c1 ist in Ordnung.
  assert.equal(conflict.length, 1);
  assert.equal(conflict[0].severity, "bad");
  assert.equal(conflict[0].legKey, "hin");
});

// ---------------------------------------------------------------------
//  computePlanSummary
// ---------------------------------------------------------------------

test("computePlanSummary: zählt Plätze, Zuteilungen und offene Fahrten", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", totalSeats: 5 }), car({ id: "c2", totalSeats: 3 })]; // 5 + 3 = 8 Plätze
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", carIdRueck: "c1" }),
    person({ id: "b", carIdHin: "c2" }),
  ];
  const summary = ctx.computePlanSummary();
  assert.equal(summary.totalSeats, 8);
  assert.equal(summary.peopleCount, 2);
  const hin = summary.legs.find((l) => l.key === "hin");
  const rueck = summary.legs.find((l) => l.key === "rueck");
  assert.equal(hin.assigned, 2);
  assert.equal(rueck.assigned, 1);
  // Offene Fahrten: Hin 0 offen, Rück 1 offen → 1.
  assert.equal(summary.openLegs, 1);
});

// ---------------------------------------------------------------------
//  buildPlanCsv (+ Rückimport)
// ---------------------------------------------------------------------

test("buildPlanCsv: enthält beide Bereiche und die Kopfzeilen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", name: "Anna – Bus" })];
  ctx.state.people = [person({ id: "a", name: "Lea", carIdHin: "c1" })];
  const csv = ctx.buildPlanCsv();
  assert.ok(csv.includes("#AUTOS"));
  assert.ok(csv.includes("#PERSONEN"));
  assert.ok(csv.includes("Auto Hin"));
  assert.ok(csv.includes("Anna – Bus"));
  assert.ok(csv.includes("Lea"));
});

test("buildPlanCsv → CSV-Import: Fahrzeuge, Personen und Zuteilung überleben den Umweg", () => {
  const source = createApp();
  source.ctx.state.cars = [car({ id: "c1", name: "Anna Bus", totalSeats: 5 })];
  source.ctx.state.people = [
    person({ id: "a", name: "Lea", carIdHin: "c1", carIdRueck: "c1",
             travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
  ];
  const csv = source.ctx.buildPlanCsv();

  const target = createApp();
  target.ctx.setAdminMode(true);
  target.ctx.importPlanFromCsv(makeFileChangeEvent(csv));

  assert.equal(target.ctx.state.cars.length, 1);
  assert.equal(target.ctx.state.people.length, 1);
  const importedCar = target.ctx.state.cars[0];
  const importedPerson = target.ctx.state.people[0];
  assert.equal(importedCar.name, "Anna Bus");
  assert.equal(importedPerson.name, "Lea");
  assert.equal(importedPerson.carIdHin, importedCar.id, "Hin-Zuteilung wiederhergestellt");
  assert.equal(importedPerson.carIdRueck, importedCar.id, "Rück-Zuteilung wiederhergestellt");
});

// ---------------------------------------------------------------------
//  copyHinToRueck (Rück = Hin)
// ---------------------------------------------------------------------

test("copyHinToRueck: spiegelt Hin-Zuteilungen auf die Rückfahrt (nur Admin)", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1", totalSeats: 5 })];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", carIdRueck: null }),
    person({ id: "b", carIdHin: "c1", carIdRueck: null }),
  ];
  ctx.copyHinToRueck();
  assert.ok(ctx.state.people.every((p) => p.carIdRueck === "c1"));
});

test("copyHinToRueck: ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [person({ id: "a", carIdHin: "c1" })];
  ctx.copyHinToRueck();
  assert.equal(ctx.state.people[0].carIdRueck, null, "keine Übernahme ohne Admin");
});

test("copyHinToRueck: überschreibt fixierte Rückfahrten nicht", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1" }), car({ id: "c2" })];
  ctx.state.people = [person({ id: "a", carIdHin: "c1", carIdRueck: "c2", pinnedRueck: true })];
  ctx.copyHinToRueck();
  assert.equal(ctx.state.people[0].carIdRueck, "c2", "gepinnte Rückfahrt bleibt unverändert");
});

test("copyHinToRueck: pinnt die übernommene Rückfahrt, sodass autoAssign sie nicht verwirft", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1", totalSeats: 5 })];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", pinnedHin: true, carIdRueck: null, pinnedRueck: false }),
  ];
  ctx.copyHinToRueck();
  assert.equal(ctx.state.people[0].carIdRueck, "c1", "Rückfahrt übernommen");
  assert.equal(ctx.state.people[0].pinnedRueck, true, "übernommene Rückfahrt ist fixiert");

  // Die automatische Zuteilung darf die kopierte Rückfahrt nicht wieder lösen.
  ctx.autoAssignPeople();
  assert.equal(ctx.state.people[0].carIdRueck, "c1", "kopierte Rückfahrt überlebt autoAssign");
  assert.equal(ctx.state.people[0].pinnedRueck, true, "Fixierung bleibt erhalten");
});

// ---------------------------------------------------------------------
//  Rückgängig (Undo)
// ---------------------------------------------------------------------

test("undoLastChange: nimmt die letzte Änderung zurück", () => {
  const { ctx } = createApp();
  ctx.applyRemoteState({ cars: [], people: [] }); // Ausgangsbasis setzen
  assert.equal(ctx.canUndo(), false);

  ctx.state.cars = [car({ id: "c1" })];
  ctx.commit();
  ctx.state.people = [person({ id: "a" })];
  ctx.commit();

  assert.equal(ctx.canUndo(), true);
  assert.equal(ctx.state.people.length, 1);

  ctx.undoLastChange();
  assert.equal(ctx.state.people.length, 0, "Person wieder entfernt");
  assert.equal(ctx.state.cars.length, 1, "Fahrzeug bleibt");

  ctx.undoLastChange();
  assert.equal(ctx.state.cars.length, 0, "auch das Fahrzeug ist zurückgenommen");
  assert.equal(ctx.canUndo(), false);
});

test("undoLastChange: ohne Verlauf passiert nichts", () => {
  const { ctx } = createApp();
  assert.equal(ctx.canUndo(), false);
  assert.equal(ctx.undoLastChange(), false);
});
