"use strict";

// Tests für js/render.js – Rendering ist rein lesend, wir prüfen die
// berechneten Werte und den erzeugten HTML-Text.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp, plain } = require("./harness");

function seedSimplePlan(ctx) {
  ctx.state.cars = [
    { id: "c1", name: "Anna – Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20" },
  ];
  ctx.state.people = [
    { id: "p1", name: "Berta", travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: "c1", carIdRueck: "c1", pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
}

test("computeTimelineBounds: ohne Datumsangaben null", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "X", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [];
  assert.equal(ctx.computeTimelineBounds(), null);
});

test("computeTimelineBounds: auf ganze Tage ausgerichtet, letzter Tag sichtbar", () => {
  const { ctx } = createApp();
  seedSimplePlan(ctx);
  const bounds = ctx.computeTimelineBounds();
  // Beginn = Mitternacht des frühesten Datums (kein Polster mehr).
  assert.equal(bounds.start, ctx.dateToMs("2026-07-10"));
  // Ende = Tag nach dem spätesten Datum, damit der letzte Tag voll sichtbar ist.
  assert.equal(bounds.end, ctx.dateToMs("2026-07-21"));
  assert.equal(bounds.dayCount, 11);
  assert.equal(bounds.span, bounds.end - bounds.start);
});

test("buildTimeTicks erzeugt eine Markierung pro Tag", () => {
  const { ctx } = createApp();
  const html = ctx.buildTimeTicks(ctx.dateToMs("2026-07-10"), 11);
  const tickCount = (html.match(/class="tick"/g) || []).length;
  assert.equal(tickCount, 11, "eine Spalte pro Tag");
  // Der letzte Tag (20.) muss beschriftet auf der Achse auftauchen.
  assert.match(html, /20\.07\./);
});

test("stackItemsIntoRows: überlappende Personen bekommen verschiedene Zeilen", () => {
  const { ctx } = createApp();
  const items = [
    { person: { id: "a", name: "A", travelFrom: "2026-07-10", travelTo: "2026-07-14" } },
    { person: { id: "b", name: "B", travelFrom: "2026-07-12", travelTo: "2026-07-16" } },
  ];
  const placed = ctx.stackItemsIntoRows(items);
  const rows = plain(placed.map((x) => x.row)).sort();
  assert.deepEqual(rows, [0, 1]);
});

test("stackItemsIntoRows: nicht überlappende Personen teilen sich eine Zeile", () => {
  const { ctx } = createApp();
  const items = [
    { person: { id: "a", name: "A", travelFrom: "2026-07-10", travelTo: "2026-07-12" } },
    { person: { id: "b", name: "B", travelFrom: "2026-07-13", travelTo: "2026-07-15" } },
  ];
  const placed = ctx.stackItemsIntoRows(items);
  assert.ok(placed.every((x) => x.row === 0));
});

test("renderCarList: leerer Zustand zeigt Hinweis", () => {
  const { ctx } = createApp();
  ctx.renderCarList();
  assert.match(ctx.byId("#carListContainer").innerHTML, /Noch keine Fahrzeuge/);
  assert.equal(ctx.byId("#carCountLabel").textContent, "0");
});

test("renderCarList: zeigt Name und Auslastung", () => {
  const { ctx } = createApp();
  seedSimplePlan(ctx);
  ctx.renderCarList();
  const html = ctx.byId("#carListContainer").innerHTML;
  assert.match(html, /Anna – Bus/);
  assert.match(html, /1\/4/, "1 zugeteilt von 4 Plätzen");
});

test("renderPersonList: escaped HTML in Namen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [];
  ctx.state.people = [
    { id: "p1", name: "<script>", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderPersonList();
  const html = ctx.byId("#personListContainer").innerHTML;
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test("renderPersonList: gepinnte Person bekommt eine Pinnnadel", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [
    { id: "p1", name: "Fix", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" },
  ];
  ctx.renderPersonList();
  assert.match(ctx.byId("#personListContainer").innerHTML, /📌/);
});

test("renderTimeline: ohne Fahrzeuge Leer-Zustand", () => {
  const { ctx } = createApp();
  ctx.renderTimeline();
  assert.match(ctx.byId("#boardBody").innerHTML, /Noch keine Fahrzeuge/);
});

test("renderTimeline: mit Daten wird ein Gantt gezeichnet und der Datumsbereich gesetzt", () => {
  const { ctx } = createApp();
  seedSimplePlan(ctx);
  ctx.renderTimeline();
  assert.match(ctx.byId("#boardBody").innerHTML, /class="gantt"/);
  assert.notEqual(ctx.byId("#dateRangeLabel").textContent, "");
});

test("renderTimeline: gibt die Tagesanzahl als CSS-Variable an das Gantt weiter", () => {
  const { ctx } = createApp();
  seedSimplePlan(ctx);
  ctx.renderTimeline();
  // 10.07.–20.07. → 11 Tage; das CSS nutzt --day-count für die Mindestbreite
  // je Tag auf kleinen Bildschirmen (Namen in den Balken bleiben lesbar).
  assert.match(ctx.byId("#boardBody").innerHTML, /--day-count:11/);
});

test("renderTimeline: das letzte verfügbare Datum bleibt sichtbar", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-20", availableTo: "2026-07-26", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [];
  const bounds = ctx.computeTimelineBounds();
  // Achse endet erst am Tag nach dem 26., der 26. bekommt eine volle Spalte.
  assert.equal(bounds.end, ctx.dateToMs("2026-07-27"));
  ctx.renderTimeline();
  assert.match(ctx.byId("#boardBody").innerHTML, /26\.07\./, "26. ist beschriftet");
});

test("buildLane: Mitfahr-Balken ist nur den Reisetag breit, nicht das ganze Fenster", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  // Berta reist 11.–15., fährt aber nur die Hinfahrt (11.) mit c1.
  ctx.state.people = [
    { id: "b", name: "Berta", travelFrom: "2026-07-11", travelTo: "2026-07-15", carIdHin: "c1", carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderTimeline();
  const html = ctx.byId("#boardBody").innerHTML;
  const bar = html.match(/passenger-bar leg-hin[^"]*"\s*style="left:([\d.]+)%; width:([\d.]+)%/);
  assert.ok(bar, "Hin-Balken vorhanden");
  const left = parseFloat(bar[1]);
  const width = parseFloat(bar[2]);
  const oneDay = 100 / 11; // 11 Tage auf der Achse
  // Beginnt am 11. (ein Tag nach Achsenstart 10.) und ist genau einen Tag breit.
  assert.ok(Math.abs(left - oneDay) < 0.01, `left ${left} ~ ${oneDay}`);
  assert.ok(Math.abs(width - oneDay) < 0.01, `width ${width} ~ ${oneDay} (nur ein Tag)`);
});

test("buildLane zeigt einen eigenen Fahrer:in-Balken", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
  ];
  ctx.state.people = [
    { id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-13", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderTimeline();
  const html = ctx.byId("#boardBody").innerHTML;
  assert.match(html, /driver-bar/, "Fahrer:in bekommt einen eigenen Balken");
  assert.match(html, /Mara/);
});

test("buildLane zeigt eine Verfügbarkeits-Band wenn Datum gesetzt ist und nicht wenn nicht", () => {
  const { ctx } = createApp();
  // Mit Verfügbarkeitsdaten → Verfügbarkeitsband vorhanden
  ctx.state.cars = [ { id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" } ];
  ctx.state.people = [];
  ctx.renderTimeline();
  const htmlWith = ctx.byId("#boardBody").innerHTML;
  assert.match(htmlWith, /availability-band/, "availability-band sollte vorhanden sein, wenn From/To gesetzt sind");

  // Ohne Datumsangaben → kein availability-band
  ctx.state.cars = [ { id: "c2", name: "Bus2", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "", driverRueck: "" } ];
  ctx.renderTimeline();
  const htmlWithout = ctx.byId("#boardBody").innerHTML;
  assert.doesNotMatch(htmlWithout, /availability-band/, "availability-band darf nicht vorhanden sein, wenn From/To fehlen");
});

test("renderEverything ruft alle Teil-Renderer auf (Zähler stimmen)", () => {
  const { ctx } = createApp();
  seedSimplePlan(ctx);
  ctx.renderEverything();
  assert.equal(ctx.byId("#carCountLabel").textContent, "1");
  assert.equal(ctx.byId("#personCountLabel").textContent, "1");
});

test("sortedByName sortiert alphabetisch, ohne die Vorlage zu verändern", () => {
  const { ctx } = createApp();
  const input = [{ name: "Zoe" }, { name: "anna" }, { name: "Örs" }, { name: "Bea" }];
  const out = ctx.sortedByName(input);
  assert.deepEqual(out.map((x) => x.name), ["anna", "Bea", "Örs", "Zoe"]);
  assert.deepEqual(input.map((x) => x.name), ["Zoe", "anna", "Örs", "Bea"], "Original bleibt unberührt");
});

test("renderPersonList listet Personen alphabetisch", () => {
  const { ctx } = createApp();
  ctx.state.cars = [];
  ctx.state.people = [
    { id: "p1", name: "Zora", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p2", name: "Amir", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p3", name: "Mila", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderPersonList();
  const html = ctx.byId("#personListContainer").innerHTML;
  assert.ok(html.indexOf("Amir") < html.indexOf("Mila"), "Amir vor Mila");
  assert.ok(html.indexOf("Mila") < html.indexOf("Zora"), "Mila vor Zora");
});

test("renderTimeline zeichnet die Fahrzeug-Zeilen alphabetisch", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Zebra", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
    { id: "c2", name: "Adler", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [];
  ctx.renderTimeline();
  const html = ctx.byId("#boardBody").innerHTML;
  assert.ok(html.indexOf("Adler") < html.indexOf("Zebra"), "Adler-Zeile vor Zebra-Zeile");
});

test("renderCarDropdowns deaktiviert Autos mit anderem Fahrttag und nennt den Grund", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, canDrive: true, carWish: "" },
  ];
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.byId("#personFromInput").value = "2026-07-14";
  ctx.byId("#personToInput").value   = "2026-07-18";
  ctx.renderCarDropdowns();
  const hinHtml = ctx.byId("#personCarHinSelect").innerHTML;
  assert.ok(hinHtml.includes("disabled"), "Hin-Option deaktiviert");
  assert.ok(hinHtml.includes("fährt am 12.07."), "Grund genannt: " + hinHtml);
  // Rückfahrt passt (18. = Abreise der Fahrer:in) → nicht deaktiviert.
  const rueckHtml = ctx.byId("#personCarRueckSelect").innerHTML;
  assert.ok(!rueckHtml.includes("disabled"), "Rück-Option wählbar");
});

test("renderUnassignedBar nutzt Fahrttag-Gründe in den Optionen", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c1", carIdRueck: "c1", pinnedHin: false, pinnedRueck: false, canDrive: true, carWish: "" },
    { id: "p1", name: "Anna", travelFrom: "2026-07-14", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.renderUnassignedBar();
  const html = ctx.byId("#unassignedBar").innerHTML;
  assert.ok(html.includes("fährt am 12.07."), "Grund im Dropdown: " + html);
});
