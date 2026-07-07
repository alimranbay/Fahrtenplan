"use strict";

// =====================================================================
//  Integrations- / Stresstests
//  Erzeugen grosse Zufallspläne, lassen die echte Auto-Zuteilung laufen
//  und prüfen die Invarianten, die immer gelten müssen – egal welche
//  Daten. Mehrere Seeds erhöhen die Abdeckung.
// =====================================================================

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp, plain } = require("./harness");
const { generateRandomPlan } = require("./generate");

const SEEDS = [1, 7, 42, 123, 2026, 88888];

/**
 * Prüft die Invarianten eines fertig zugeteilten Plans.
 * @param {object} ctx  App-Context aus der Harness.
 */
function assertPlanInvariants(ctx) {
  for (const car of ctx.state.cars) {
    for (const leg of ctx.LEGS) {
      const passengers = ctx.state.people.filter((p) => p[leg.carField] === car.id);

      // 1) Kein Auto ist je Fahrtrichtung über seine Kapazität hinaus belegt
      //    (Sitzbedarf pro Fahrttag, nicht über den ganzen Aufenthalt;
      //    Fahrer:in zählt als Belegung mit).
      assert.ok(
        ctx.peakSeatsOnLeg(car, leg.key) <= ctx.passengerSeats(car),
        `Auto "${car.name}" ist auf der ${leg.label} überbelegt`
      );

      // 2) Jede automatisch zugeteilte Person passt zeitlich (je Richtung) ins Fahrzeug.
      for (const passenger of passengers) {
        assert.ok(
          ctx.personLegFitsCar(passenger, car, leg.key),
          `Person "${passenger.name}" passt zeitlich nicht zu "${car.name}" (${leg.label})`
        );
      }
    }
  }

  // 3) Jede Person zeigt je Richtung auf gar kein oder ein existierendes Auto.
  const carIds = new Set(ctx.state.cars.map((c) => c.id));
  for (const person of ctx.state.people) {
    for (const leg of ctx.LEGS) {
      if (person[leg.carField] !== null && person[leg.carField] !== undefined) {
        assert.ok(carIds.has(person[leg.carField]), `Person "${person.name}" zeigt auf ein unbekanntes Auto`);
      }
    }
  }
}

for (const seed of SEEDS) {
  test(`autoAssign hält alle Invarianten ein (Seed ${seed})`, () => {
    const { ctx } = createApp();
    ctx.setAdminMode(true);
    const plan = generateRandomPlan({ carCount: 6, personCount: 40, seed });
    ctx.loadState(plan);
    ctx.autoAssignPeople();
    assertPlanInvariants(ctx);
  });
}

test("grosser Plan: 20 Autos, 300 Personen bleibt konsistent", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.loadState(generateRandomPlan({ carCount: 20, personCount: 300, seed: 999 }));
  ctx.autoAssignPeople();
  assertPlanInvariants(ctx);
  // Es sollte niemand "verschwinden".
  assert.equal(ctx.state.people.length, 300);
});

test("mehrfaches autoAssign ist stabil (idempotent bei gleichen Daten)", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.loadState(generateRandomPlan({ carCount: 5, personCount: 30, seed: 55 }));
  ctx.autoAssignPeople();
  const firstAssignment = ctx.state.people.map((p) => [p.carIdHin, p.carIdRueck]);
  ctx.autoAssignPeople();
  const secondAssignment = ctx.state.people.map((p) => [p.carIdHin, p.carIdRueck]);
  assert.deepEqual(plain(secondAssignment), plain(firstAssignment));
});

test("Gesamtzustand wird nach autoAssign auch persistiert", () => {
  const { ctx, storage } = createApp();
  ctx.setAdminMode(true);
  ctx.loadState(generateRandomPlan({ carCount: 4, personCount: 20, seed: 3 }));
  ctx.autoAssignPeople();
  const stored = JSON.parse(storage.getItem(ctx.STORAGE_KEY));
  assert.equal(stored.people.length, 20);
});

test("generierte Namen sind eindeutig", () => {
  const plan = generateRandomPlan({ carCount: 10, personCount: 100, seed: 17 });
  const names = plan.people.map((p) => p.name);
  assert.equal(new Set(names).size, names.length, "keine doppelten Personennamen");
});
