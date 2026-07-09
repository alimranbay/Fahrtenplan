"use strict";

// Tests für js/planning.js – die fachlichen Kernregeln.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("./harness");

// Kleine Fabriken für Testdaten (nur die Felder, die die Logik nutzt).
function car(overrides = {}) {
  return {
    id: overrides.id || "car-" + Math.random().toString(36).slice(2, 6),
    name: overrides.name || "Testauto",
    totalSeats: overrides.totalSeats ?? 5,
    availableFrom: overrides.availableFrom ?? "2026-07-10",
    availableTo: overrides.availableTo ?? "2026-07-20",
    driverHin: overrides.driverHin ?? overrides.driver ?? "", driverRueck: overrides.driverRueck ?? overrides.driver ?? "",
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

test("passengerSeats liefert alle Sitze (Fahrer:in zählt als Belegung mit)", () => {
  const { ctx } = createApp();
  assert.equal(ctx.passengerSeats(car({ totalSeats: 5 })), 5);
  assert.equal(ctx.passengerSeats(car({ totalSeats: 1 })), 1);
  assert.equal(ctx.passengerSeats(car({ totalSeats: 0 })), 0);
});

test("personFitsCarWindow: Person liegt vollständig im Fahrzeugfenster", () => {
  const { ctx } = createApp();
  const c = car({ availableFrom: "2026-07-10", availableTo: "2026-07-20" });
  assert.ok(ctx.personFitsCarWindow(person({ travelFrom: "2026-07-11", travelTo: "2026-07-15" }), c));
  // Gleiche Ränder sind erlaubt (<= / >=).
  assert.ok(ctx.personFitsCarWindow(person({ travelFrom: "2026-07-10", travelTo: "2026-07-20" }), c));
});

test("personFitsCarWindow: Person ragt über das Fenster hinaus → false", () => {
  const { ctx } = createApp();
  const c = car({ availableFrom: "2026-07-10", availableTo: "2026-07-20" });
  assert.equal(ctx.personFitsCarWindow(person({ travelFrom: "2026-07-09", travelTo: "2026-07-15" }), c), false);
  assert.equal(ctx.personFitsCarWindow(person({ travelFrom: "2026-07-15", travelTo: "2026-07-21" }), c), false);
});

test("personFitsCarWindow: fehlende Datumsangaben blockieren nicht", () => {
  const { ctx } = createApp();
  assert.ok(ctx.personFitsCarWindow(person({ travelFrom: "", travelTo: "" }), car()));
  assert.ok(ctx.personFitsCarWindow(person(), car({ availableFrom: "", availableTo: "" })));
});

test("personLegFitsCar: prüft nur den Reisetag der jeweiligen Richtung", () => {
  const { ctx } = createApp();
  const c = car({ availableFrom: "2026-07-10", availableTo: "2026-07-12" });
  // Anreisetag 10. liegt im Fenster → Hin passt; Abreisetag 18. nicht → Rück passt nicht.
  const p = person({ travelFrom: "2026-07-10", travelTo: "2026-07-18" });
  assert.equal(ctx.personLegFitsCar(p, c, "hin"), true);
  assert.equal(ctx.personLegFitsCar(p, c, "rueck"), false);
});

test("personLegFitsCar: Rückfahrt darf ein später verfügbares Auto sein", () => {
  const { ctx } = createApp();
  const later = car({ availableFrom: "2026-07-15", availableTo: "2026-07-20" });
  const p = person({ travelFrom: "2026-07-10", travelTo: "2026-07-16" });
  assert.equal(ctx.personLegFitsCar(p, later, "rueck"), true, "Rücktag 16. liegt in 15.–20.");
  assert.equal(ctx.personLegFitsCar(p, later, "hin"), false, "Hintag 10. liegt vor 15.");
});

test("personLegFitsCar: fehlende Datumsangaben blockieren nicht", () => {
  const { ctx } = createApp();
  assert.ok(ctx.personLegFitsCar(person({ travelFrom: "", travelTo: "" }), car(), "hin"));
  assert.ok(ctx.personLegFitsCar(person(), car({ availableFrom: "", availableTo: "" }), "rueck"));
});

test("maxConcurrentPassengers: nicht überlappende Personen teilen sich einen Sitz", () => {
  const { ctx } = createApp();
  const people = [
    person({ travelFrom: "2026-07-10", travelTo: "2026-07-12" }),
    person({ travelFrom: "2026-07-13", travelTo: "2026-07-15" }),
  ];
  assert.equal(ctx.maxConcurrentPassengers(people), 1);
});

test("maxConcurrentPassengers: überlappende Personen zählen zusammen", () => {
  const { ctx } = createApp();
  const people = [
    person({ travelFrom: "2026-07-10", travelTo: "2026-07-14" }),
    person({ travelFrom: "2026-07-12", travelTo: "2026-07-16" }),
    person({ travelFrom: "2026-07-13", travelTo: "2026-07-15" }),
  ];
  assert.equal(ctx.maxConcurrentPassengers(people), 3);
});

test("maxConcurrentPassengers: Wechsel am selben Tag (Ende == Start) zählt nicht doppelt", () => {
  const { ctx } = createApp();
  const people = [
    person({ travelFrom: "2026-07-10", travelTo: "2026-07-13" }),
    person({ travelFrom: "2026-07-13", travelTo: "2026-07-16" }),
  ];
  assert.equal(ctx.maxConcurrentPassengers(people), 1);
});

test("maxConcurrentPassengers: leere Liste und fehlende Daten → 0", () => {
  const { ctx } = createApp();
  assert.equal(ctx.maxConcurrentPassengers([]), 0);
  assert.equal(ctx.maxConcurrentPassengers([person({ travelFrom: "", travelTo: "" })]), 0);
});

test("wouldExceedCapacity: gleicher Reisetag zählt zusammen, versetzter Tag nicht", () => {
  const { ctx } = createApp();
  const c = car({ totalSeats: 2 }); // 2 Plätze, keine Fahrer:in gesetzt
  const assigned = [
    person({ travelFrom: "2026-07-10", travelTo: "2026-07-15" }),
    person({ travelFrom: "2026-07-10", travelTo: "2026-07-15" }),
  ];
  // Dritte Person am SELBEN Hinfahrt-Tag → 3 gleichzeitig > 2 Sitze → voll.
  const sameDay = person({ travelFrom: "2026-07-10", travelTo: "2026-07-14" });
  assert.equal(ctx.wouldExceedCapacity(c, "hin", assigned, sameDay), true);

  // Dritte Person an einem ANDEREN Hinfahrt-Tag → belegt den Sitz nacheinander.
  const otherDay = person({ travelFrom: "2026-07-12", travelTo: "2026-07-14" });
  assert.equal(ctx.wouldExceedCapacity(c, "hin", assigned, otherDay), false);
});

test("wouldExceedCapacity zählt die Fahrer:in als Sitzbelegung", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    person({ id: "d", name: "Fahra", canDrive: true, travelFrom: "2026-07-10", travelTo: "2026-07-20" }),
  ];
  const assigned = [person({ id: "a", travelFrom: "2026-07-11", travelTo: "2026-07-15" })];
  const candidate = person({ id: "b", travelFrom: "2026-07-11", travelTo: "2026-07-15" });
  // 1 Mitfahrer:in + Kandidat:in (beide am 11.) + Fahrer:in = 3 > 2 Sitze → voll.
  const withDriver = car({ id: "c1", totalSeats: 2, driverHin: "Fahra", driverRueck: "Fahra" });
  assert.equal(ctx.wouldExceedCapacity(withDriver, "hin", assigned, candidate), true);
  // Ohne Fahrer:in würden die beiden genau in die 2 Plätze passen.
  const noDriver = car({ id: "c2", totalSeats: 2 });
  assert.equal(ctx.wouldExceedCapacity(noDriver, "hin", assigned, candidate), false);
});

test("peakSeatsOnLeg: unterschiedliche Reisetage überlasten ein 1-Sitz-Auto nicht", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", totalSeats: 1 })];
  ctx.state.people = [
    // Beide dasselbe Auto (Hinfahrt), aber an verschiedenen Tagen unterwegs.
    person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-10", travelTo: "2026-07-20" }),
    person({ id: "b", carIdHin: "c1", travelFrom: "2026-07-12", travelTo: "2026-07-14" }),
  ];
  // Pro Fahrttag sitzt nur eine Person im Auto → 1 Sitz reicht.
  assert.equal(ctx.peakSeatsOnLeg(ctx.state.cars[0], "hin"), 1);
});

test("peakSeatsOnLeg: verschiedene Hin-/Rückfahrt-Tage werden getrennt gezählt", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", totalSeats: 5 })];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", carIdRueck: "c1", travelFrom: "2026-07-10", travelTo: "2026-07-20" }),
    person({ id: "b", carIdHin: "c1", carIdRueck: "c1", travelFrom: "2026-07-10", travelTo: "2026-07-14" }),
  ];
  // Hinfahrt: beide am 10. → 2. Rückfahrt: 20. bzw. 14. → je 1.
  assert.equal(ctx.peakSeatsOnLeg(ctx.state.cars[0], "hin"), 2);
  assert.equal(ctx.peakSeatsOnLeg(ctx.state.cars[0], "rueck"), 1);
});

test("carWindowLength misst die Fensterlänge in Millisekunden", () => {
  const { ctx } = createApp();
  const c = car({ availableFrom: "2026-07-10", availableTo: "2026-07-12" });
  assert.equal(ctx.carWindowLength(c), 2 * ctx.MILLISECONDS_PER_DAY);
});

test("autoAssignPeople teilt alle passenden Personen zu", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1", totalSeats: 5, availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  // Gleiche Reisetage: das Auto fährt je Richtung nur einmal.
  ctx.state.people = [
    person({ id: "a", travelFrom: "2026-07-11", travelTo: "2026-07-14" }),
    person({ id: "b", travelFrom: "2026-07-11", travelTo: "2026-07-14" }),
  ];
  ctx.autoAssignPeople();
  assert.ok(ctx.state.people.every((p) => p.carIdHin === "c1" && p.carIdRueck === "c1"));
});

test("autoAssignPeople trennt Personen mit anderem Fahrttag (Auto fährt nur einmal)", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1", totalSeats: 5, availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  ctx.state.people = [
    person({ id: "a", travelFrom: "2026-07-11", travelTo: "2026-07-12" }),
    person({ id: "b", travelFrom: "2026-07-13", travelTo: "2026-07-14" }),
  ];
  ctx.autoAssignPeople();
  // Die erste Person fixiert den Fahrttag des Autos; die zweite passt nicht mehr.
  assert.equal(ctx.state.people[0].carIdHin, "c1");
  assert.equal(ctx.state.people[1].carIdHin, null);
});

test("autoAssignPeople ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.cars = [car({ id: "c1", totalSeats: 5 })];
  ctx.state.people = [person({ id: "a" })];
  ctx.autoAssignPeople();
  assert.equal(ctx.state.people[0].carIdHin, null, "keine Zuteilung ohne Admin");
});

test("autoAssignPeople lässt Personen ohne passenden Platz unzugeteilt", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [car({ id: "c1", totalSeats: 2, availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  // 3 gleichzeitig Reisende, aber nur 2 Plätze.
  ctx.state.people = [
    person({ id: "a", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
    person({ id: "b", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
    person({ id: "c", travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
  ];
  ctx.autoAssignPeople();
  const assignedHin = ctx.state.people.filter((p) => p.carIdHin).length;
  assert.equal(assignedHin, 2);
});

test("autoAssignPeople respektiert fixierte (gepinnte) Zuteilungen", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    car({ id: "c1", availableFrom: "2026-07-10", availableTo: "2026-07-20" }),
    car({ id: "c2", availableFrom: "2026-07-10", availableTo: "2026-07-20" }),
  ];
  ctx.state.people = [person({ id: "a", carIdHin: "c2", carIdRueck: "c2", pinnedHin: true, pinnedRueck: true })];
  ctx.autoAssignPeople();
  assert.equal(ctx.state.people[0].carIdHin, "c2", "gepinnte Person darf nicht verschoben werden");
  assert.equal(ctx.state.people[0].carIdRueck, "c2");
});

test("autoAssignPeople bevorzugt das Fahrzeug mit dem engeren Fenster", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    car({ id: "weit", availableFrom: "2026-07-01", availableTo: "2026-07-31" }),
    car({ id: "eng", availableFrom: "2026-07-10", availableTo: "2026-07-15" }),
  ];
  ctx.state.people = [person({ id: "a", travelFrom: "2026-07-11", travelTo: "2026-07-14" })];
  ctx.autoAssignPeople();
  assert.equal(ctx.state.people[0].carIdHin, "eng", "engeres Fenster soll zuerst befüllt werden");
});

test("carDrivenBy findet das von einer Person gefahrene Auto", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", driverHin: "Mara", driverRueck: "Mara" }), car({ id: "c2" })];
  ctx.state.people = [person({ id: "p1", name: "Mara", canDrive: true })];
  assert.equal(ctx.carDrivenBy(ctx.state.people[0]).id, "c1");
  assert.equal(ctx.carDrivenBy(person({ name: "Niemand" })), undefined);
});

test("autoAssignPeople teilt Fahrer:innen nicht als Mitfahrer:in fremden Autos zu", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    car({ id: "c1", totalSeats: 4, driverHin: "Mara", driverRueck: "Mara" }),
    car({ id: "c2", totalSeats: 4 }),
  ];
  ctx.state.people = [
    person({ id: "m", name: "Mara", canDrive: true, travelFrom: "2026-07-11", travelTo: "2026-07-15" }),
  ];
  ctx.autoAssignPeople();
  const mara = ctx.state.people[0];
  assert.notEqual(mara.carIdHin, "c2", "Fahrer:in landet nie als Mitfahrer:in in einem fremden Auto");
  assert.notEqual(mara.carIdRueck, "c2");
});

// ---------------------------------------------------------------------
//  legDriverGap / Fahrer:in-Pflicht je Fahrtrichtung
// ---------------------------------------------------------------------

test("legDriverGap: null, wenn eine Richtung keine Mitfahrer:innen hat", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", driverHin: "Mara", driverRueck: "Mara" })];
  ctx.state.people = [person({ id: "d", name: "Mara", canDrive: true })];
  assert.equal(ctx.legDriverGap(ctx.state.cars[0], "hin"), null);
});

test("legDriverGap: 'missing', wenn Mitfahrer:innen ohne Fahrer:in", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", driverHin: "", driverRueck: "" })];
  ctx.state.people = [person({ id: "p1", carIdHin: "c1" })];
  assert.equal(ctx.legDriverGap(ctx.state.cars[0], "hin"), "missing");
});

test("legDriverGap: 'uncovered', wenn Reisedaten der Fahrer:in die Fahrt nicht abdecken", () => {
  const { ctx } = createApp();
  // Fahrer:in reist erst ab 15., Mitfahrer:in will schon am 11. hin.
  ctx.state.cars = [car({ id: "c1", driverHin: "Mara", driverRueck: "Mara" })];
  ctx.state.people = [
    person({ id: "d", name: "Mara", canDrive: true, travelFrom: "2026-07-15", travelTo: "2026-07-18" }),
    person({ id: "p1", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-18" }),
  ];
  assert.equal(ctx.legDriverGap(ctx.state.cars[0], "hin"), "uncovered");
  // Rückfahrt am 18. liegt im Fenster der Fahrer:in → in Ordnung.
  ctx.state.people[1].carIdRueck = "c1";
  assert.equal(ctx.legDriverGap(ctx.state.cars[0], "rueck"), null);
});

test("collectPlanProblems meldet Richtung mit Mitfahrer:innen ohne Fahrer:in", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", driverHin: "", driverRueck: "" })];
  ctx.state.people = [person({ id: "p1", carIdHin: "c1" })];
  const problems = ctx.collectPlanProblems();
  assert.ok(
    problems.some((p) => p.type === "leg-no-driver" && p.carId === "c1" && p.legKey === "hin"),
    "fehlende Fahrer:in je Richtung wird gemeldet",
  );
});

test("carEditWarnings meldet Überbelegung nach Sitz-Reduktion", () => {
  const { ctx } = createApp();
  const c = car({ id: "c1", totalSeats: 5 });
  ctx.state.cars = [c];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1" }),
    person({ id: "b", carIdHin: "c1" }),
    person({ id: "d", carIdHin: "c1" }),
  ];
  assert.equal(ctx.carEditWarnings(c), null, "5 Sitze reichen für 3 Mitfahrer:innen");
  c.totalSeats = 2;
  const warn = ctx.carEditWarnings(c);
  assert.ok(warn && /überbelegt/.test(warn), "zu wenig Sitze wird gemeldet");
});

test("carEditWarnings meldet zeitlich unpassende Zuteilungen nach Fensterverkürzung", () => {
  const { ctx } = createApp();
  const c = car({ id: "c1", availableFrom: "2026-07-10", availableTo: "2026-07-20" });
  ctx.state.cars = [c];
  ctx.state.people = [person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-11", travelTo: "2026-07-15" })];
  assert.equal(ctx.carEditWarnings(c), null);
  // Fenster so verkürzen, dass der Hin-Reisetag (11.) nicht mehr abgedeckt ist.
  c.availableFrom = "2026-07-13";
  const warn = ctx.carEditWarnings(c);
  assert.ok(warn && /passen zeitlich nicht/.test(warn), "unpassende Zuteilung wird gemeldet");
});

// ---------------------------------------------------------------------
//  Zusätzliche Tests (fenster / Fahrer-Konflikte)
// ---------------------------------------------------------------------

test("windowsOverlap: geteilte Grenze gilt als Überschneidung, fehlende Daten → true, klar getrennt → false", () => {
  const { ctx } = createApp();
  // Teilen nur die Grenze (20.) → sollten als überlappend gelten (inklusiv).
  const aFrom = "2026-07-10";
  const aTo = "2026-07-20";
  const bFrom = "2026-07-20";
  const bTo = "2026-07-25";
  assert.equal(ctx.windowsOverlap(aFrom, aTo, bFrom, bTo), true);
  // Symmetrie
  assert.equal(ctx.windowsOverlap(bFrom, bTo, aFrom, aTo), true);

  // Fehlende/leere Daten → konservativ true.
  assert.equal(ctx.windowsOverlap("", "", "2026-07-15", "2026-07-16"), true);

  // Klar nicht überlappend: A endet am 14., B beginnt am 15. → false.
  assert.equal(ctx.windowsOverlap("2026-07-10", "2026-07-14", "2026-07-15", "2026-07-20"), false);
  assert.equal(ctx.windowsOverlap("2026-07-15", "2026-07-20", "2026-07-10", "2026-07-14"), false);
});

test("carsWithDriverConflict ist case-insensitive und beachtet Fensterüberlappung", () => {
  const { ctx } = createApp();
  // Zwei Fahrzeuge mit gleichen Fahrernamen unterschiedlicher Gross-/Kleinschreibung und überlappenden Fenstern.
  ctx.state.cars = [
    { id: "c1", name: "A", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
    { id: "c2", name: "B", totalSeats: 4, availableFrom: "2026-07-15", availableTo: "2026-07-25", driverHin: "mara", driverRueck: "mara" },
  ];
  const conflicts = ctx.carsWithDriverConflict();
  assert.ok(conflicts.has("c1") && conflicts.has("c2"), "Doppelbuchung wird trotz unterschiedlicher Schreibweise erkannt");

  // Nicht überlappend → kein Konflikt, trotz gleicher Namen.
  ctx.state.cars = [
    { id: "c3", name: "C", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-12", driverHin: "Anna", driverRueck: "Anna" },
    { id: "c4", name: "D", totalSeats: 4, availableFrom: "2026-07-13", availableTo: "2026-07-15", driverHin: "anna", driverRueck: "anna" },
  ];
  const conflicts2 = ctx.carsWithDriverConflict();
  assert.equal(conflicts2.size, 0);
});

// ---------------------------------------------------------------------
//  Effektiver Fahrttag (Autos fahren je Richtung genau einmal)
// ---------------------------------------------------------------------

test("effectiveTravelDate: Fahrer:in bestimmt den Fahrttag", () => {
  const { ctx } = createApp();
  ctx.state.people = [person({ id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", canDrive: true })];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", driverRueck: "Dora" })];
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "hin"), "2026-07-12");
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "rueck"), "2026-07-18");
});

test("effectiveTravelDate: ohne Fahrer:in zählt die Mehrheit der Mitfahrer:innen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-16" }),
    person({ id: "b", carIdHin: "c1", travelFrom: "2026-07-16" }),
    person({ id: "c", carIdHin: "c1", travelFrom: "2026-07-18" }),
  ];
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "hin"), "2026-07-16");
});

test("effectiveTravelDate: Gleichstand → frühester Tag; excludePersonId zählt nicht mit", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [
    person({ id: "a", carIdHin: "c1", travelFrom: "2026-07-18" }),
    person({ id: "b", carIdHin: "c1", travelFrom: "2026-07-16" }),
  ];
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "hin"), "2026-07-16");
  // Ohne b's Stimme bleibt nur der 18.
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "hin", "b"), "2026-07-18");
});

test("effectiveTravelDate: ohne Fahrer:in und Mitfahrer:innen null", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [];
  assert.equal(ctx.effectiveTravelDate(ctx.state.cars[0], "hin"), null);
});

test("personLegDateMatch: exakter Fahrttag nötig, sobald er feststeht", () => {
  const { ctx } = createApp();
  ctx.state.people = [person({ id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", canDrive: true })];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", driverRueck: "Dora" })];
  const c = ctx.state.cars[0];
  assert.ok(ctx.personLegDateMatch(person({ travelFrom: "2026-07-12" }), c, "hin"));
  assert.equal(ctx.personLegDateMatch(person({ travelFrom: "2026-07-13" }), c, "hin"), false);
  assert.equal(ctx.personLegDateMatch(person({ travelTo: "2026-07-17" }), c, "rueck"), false);
});

test("personLegDateMatch: ohne festen Fahrttag greift die Fensterprüfung", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1", availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  ctx.state.people = [];
  const c = ctx.state.cars[0];
  assert.ok(ctx.personLegDateMatch(person({ travelFrom: "2026-07-15" }), c, "hin"));
  assert.equal(ctx.personLegDateMatch(person({ travelFrom: "2026-07-25", travelTo: "2026-07-26" }), c, "hin"), false);
});

test("carLegDisableReason: falscher Fahrttag, Fenster, voll", () => {
  const { ctx } = createApp();
  ctx.state.people = [person({ id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", canDrive: true })];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", driverRueck: "Dora", totalSeats: 1 })];
  const c = ctx.state.cars[0];
  // Anderer Reisetag als der Fahrttag:
  assert.equal(ctx.carLegDisableReason(c, "hin", person({ travelFrom: "2026-07-13" })), "fährt am 12.07.");
  // Passender Tag, aber voll (1 Sitz = Fahrer:in):
  assert.equal(ctx.carLegDisableReason(c, "hin", person({ travelFrom: "2026-07-12" })), "voll");
  // Ohne festen Fahrttag: Fensterprüfung.
  ctx.state.cars = [car({ id: "c2", availableFrom: "2026-07-10", availableTo: "2026-07-11" })];
  assert.equal(ctx.carLegDisableReason(ctx.state.cars[0], "hin", person({ travelFrom: "2026-07-15" })), "passt zeitlich nicht");
});

test("carEditWarnings warnt, wenn die Fahrer:in ausserhalb des Fahrzeugfensters reist", () => {
  const { ctx } = createApp();
  ctx.state.people = [person({ id: "d", name: "Dora", travelFrom: "2026-07-08", travelTo: "2026-07-18", canDrive: true })];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  const warning = ctx.carEditWarnings(ctx.state.cars[0]);
  assert.ok(warning && warning.includes("ausserhalb des Verfügbarkeitsfensters"));
});

test("collectPlanProblems meldet date-mismatch mit beiden Fahrttagen", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    person({ id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", canDrive: true }),
    person({ id: "a", name: "Anna", travelFrom: "2026-07-14", travelTo: "2026-07-18", carIdHin: "c1" }),
  ];
  ctx.state.cars = [car({ id: "c1", name: "Bus", driverHin: "Dora", driverRueck: "Dora" })];
  const problems = ctx.collectPlanProblems();
  const mismatch = problems.find((p) => p.type === "date-mismatch");
  assert.ok(mismatch, "date-mismatch erwartet");
  assert.ok(mismatch.message.includes("14.07.") && mismatch.message.includes("12.07."));
});

test("collectPlanProblems meldet car-window-violated, wenn der Fahrttag ausserhalb liegt", () => {
  const { ctx } = createApp();
  ctx.state.people = [person({ id: "d", name: "Dora", travelFrom: "2026-07-08", travelTo: "2026-07-15", canDrive: true })];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" })];
  const problems = ctx.collectPlanProblems();
  assert.ok(problems.some((p) => p.type === "car-window-violated" && p.legKey === "hin"));
});

// ---------------------------------------------------------------------
//  Fahrten-Kartenansicht (Runde 17): tripCardData / buildTripsOverview
// ---------------------------------------------------------------------

test("tripCardData: Fahrer:in belegt einen Sitz, freie Plätze stimmen", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    person({ id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", canDrive: true, carIdHin: "c1" }),
    person({ id: "a", name: "Anna", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c1" }),
  ];
  ctx.state.cars = [car({ id: "c1", driverHin: "Dora", totalSeats: 4 })];
  const data = ctx.tripCardData(ctx.state.cars[0], "hin");
  assert.equal(data.driverName, "Dora");
  assert.equal(data.driverPerson.id, "d");
  // Mitfahrer:innen ohne die Fahrer:in.
  assert.deepEqual(data.passengers.map((p) => p.id), ["a"]);
  assert.equal(data.seats, 4);
  assert.equal(data.usedSeats, 2); // Anna + Fahrer:in
  assert.equal(data.freeSeats, 2);
  assert.equal(data.over, false);
  // Fahrttag = Anreise der Fahrer:in.
  assert.equal(data.travelDate, "2026-07-12");
});

test("tripCardData: ohne Fahrer:in kein Fahrer-Sitz, Fahrttag von Mitfahrer:innen", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    person({ id: "a", name: "Anna", travelFrom: "2026-07-13", travelTo: "2026-07-18", carIdHin: "c1" }),
  ];
  ctx.state.cars = [car({ id: "c1", totalSeats: 3 })];
  const data = ctx.tripCardData(ctx.state.cars[0], "hin");
  assert.equal(data.driverName, "");
  assert.equal(data.driverPerson, null);
  assert.equal(data.usedSeats, 1);
  assert.equal(data.freeSeats, 2);
  assert.equal(data.travelDate, "2026-07-13");
  assert.equal(data.driverGap, "missing");
});

test("tripCardData: Überbelegung wird erkannt (over, freeSeats 0)", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    person({ id: "a", name: "Anna", travelFrom: "2026-07-12", carIdHin: "c1" }),
    person({ id: "b", name: "Berta", travelFrom: "2026-07-12", carIdHin: "c1" }),
  ];
  ctx.state.cars = [car({ id: "c1", totalSeats: 1 })];
  const data = ctx.tripCardData(ctx.state.cars[0], "hin");
  assert.equal(data.over, true);
  assert.equal(data.freeSeats, 0);
});

test("buildTripsOverview: je Richtung Karten, ÖV- und offene Personen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [car({ id: "c1" })];
  ctx.state.people = [
    person({ id: "a", name: "Anna", carIdHin: "c1", carIdRueck: null }),
    person({ id: "b", name: "Berta", carIdHin: "oev", carIdRueck: "c1" }),
  ];
  const overview = ctx.buildTripsOverview();
  assert.equal(overview.legs.length, 2);
  const hin = overview.legs.find((l) => l.leg.key === "hin");
  const rueck = overview.legs.find((l) => l.leg.key === "rueck");
  assert.equal(hin.cards.length, 1);
  assert.deepEqual(hin.oevPeople.map((p) => p.id), ["b"]);
  assert.deepEqual(hin.unassignedPeople.map((p) => p.id), []);
  assert.deepEqual(rueck.unassignedPeople.map((p) => p.id), ["a"]);
  assert.deepEqual(rueck.oevPeople, []);
});
