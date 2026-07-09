"use strict";

// Tests für js/db.js – Zustand, Persistenz und commit().

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("./harness");

test("loadState füllt fehlende Felder mit Standardwerten auf", () => {
  const { ctx } = createApp();
  ctx.loadState({
    cars: [{ name: "Nur Name" }],
    people: [{ name: "Nur Name" }],
  });

  const car = ctx.state.cars[0];
  assert.ok(car.id, "id wird ergänzt");
  assert.equal(car.totalSeats, 2, "Standard-Sitzzahl");
  assert.equal(car.availableFrom, "");
  assert.equal(car.availableTo, "");

  const person = ctx.state.people[0];
  assert.ok(person.id, "id wird ergänzt");
  assert.equal(person.carIdHin, null);
  assert.equal(person.carIdRueck, null);
  assert.equal(person.pinnedHin, false);
  assert.equal(person.pinnedRueck, false);
  assert.equal(person.carWish, "");
});

test("pruneDanglingReferences behält ÖV, entfernt aber Verweise auf gelöschte Autos", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [
    { id: "p1", name: "A", carIdHin: ctx.OEV_VALUE, carIdRueck: "weg", pinnedHin: true, pinnedRueck: true, travelFrom: "", travelTo: "", carWish: "" },
  ];
  ctx.pruneDanglingReferences();
  assert.equal(ctx.state.people[0].carIdHin, ctx.OEV_VALUE, "ÖV bleibt erhalten");
  assert.equal(ctx.state.people[0].pinnedHin, true);
  assert.equal(ctx.state.people[0].carIdRueck, null, "Verweis auf gelöschtes Auto wird entfernt");
  assert.equal(ctx.state.people[0].pinnedRueck, false);
});

test("loadState verkraftet komplett leere Eingaben", () => {
  const { ctx } = createApp();
  ctx.loadState({});
  assert.equal(ctx.state.cars.length, 0);
  assert.equal(ctx.state.people.length, 0);
});

test("loadState wandelt eine unbrauchbare Sitzzahl in den Standard um", () => {
  const { ctx } = createApp();
  ctx.loadState({ cars: [{ name: "X", totalSeats: "abc" }] });
  assert.equal(ctx.state.cars[0].totalSeats, 2);
});

test("serializeState liefert gültiges, wiedereinlesbares JSON", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [];
  const json = ctx.serializeState();
  const parsed = JSON.parse(json);
  assert.equal(parsed.cars[0].id, "c1");
});

test("saveState schreibt den Zustand in den localStorage", () => {
  const { ctx, storage } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.saveState();
  const raw = storage.getItem(ctx.STORAGE_KEY);
  assert.ok(raw, "es wurde etwas gespeichert");
  assert.equal(JSON.parse(raw).cars[0].id, "c1");
});

test("loadFromStorage: leerer Speicher → false", () => {
  const { ctx } = createApp();
  assert.equal(ctx.loadFromStorage(), false);
});

test("loadFromStorage: gültiger Eintrag wird geladen", () => {
  const { ctx, storage } = createApp();
  storage.setItem(ctx.STORAGE_KEY, JSON.stringify({ cars: [{ name: "Geladen" }], people: [] }));
  assert.equal(ctx.loadFromStorage(), true);
  assert.equal(ctx.state.cars[0].name, "Geladen");
});

test("loadFromStorage: beschädigter Eintrag → false, kein Absturz", () => {
  const { ctx, storage } = createApp();
  storage.setItem(ctx.STORAGE_KEY, "{kaputt");
  assert.equal(ctx.loadFromStorage(), false);
});

test("loadFromStorage: resilient gegenüber Exceptions aus storage.getItem (z.B. privater Modus)", () => {
  const { ctx, storage } = createApp();
  const orig = storage.getItem;
  try {
    storage.getItem = () => { throw new Error("Zugriff verweigert"); };
    assert.equal(ctx.loadFromStorage(), false, "bei Exception beim Zugriff auf storage darf nicht geworfen werden und soll false zurückgeben");
  } finally {
    storage.getItem = orig;
  }
});

test("commit speichert den Zustand und zeichnet neu", () => {
  const { ctx, storage } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [];
  ctx.commit();
  // Persistiert …
  assert.ok(storage.getItem(ctx.STORAGE_KEY));
  // … und die Zähler in der Oberfläche wurden aktualisiert.
  assert.equal(ctx.byId("#carCountLabel").textContent, "1");
});

test("Zustand übersteht einen simulierten Neuladen (save → neue App → load)", () => {
  const first = createApp();
  first.ctx.loadDemoData();
  const savedJson = first.storage.getItem(first.ctx.STORAGE_KEY);

  // Neue App-Instanz, aber denselben gespeicherten Wert einlesen.
  const second = createApp();
  second.storage.setItem(second.ctx.STORAGE_KEY, savedJson);
  assert.equal(second.ctx.loadFromStorage(), true);
  assert.equal(second.ctx.state.people.length, 8);
  assert.equal(second.ctx.state.cars.length, 3);
});

// ---------------------------------------------------------------------
//  Server-Anbindung (setSyncBackend / commit / applyRemoteState)
// ---------------------------------------------------------------------

test("commit schreibt an den Server, wenn eine Anbindung gesetzt ist", () => {
  const { ctx } = createApp();
  const pushed = [];
  ctx.setSyncBackend({ push: (s) => pushed.push(JSON.parse(JSON.stringify(s))) });

  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.commit();

  assert.equal(pushed.length, 1, "genau ein Push an den Server");
  assert.equal(pushed[0].cars[0].id, "c1");
});

test("commit nutzt localStorage NICHT mehr, sobald ein Server verbunden ist", () => {
  const { ctx, storage } = createApp();
  ctx.setSyncBackend({ push: () => {} });
  ctx.state.cars = [{ id: "c9", name: "X", totalSeats: 2, availableFrom: "", availableTo: "" }];
  ctx.commit();
  assert.equal(storage.getItem(ctx.STORAGE_KEY), null, "nichts im Browser gespeichert");
});

test("applyRemoteState übernimmt Server-Daten, ohne zurückzuschreiben (kein Echo)", () => {
  const { ctx } = createApp();
  let pushCount = 0;
  ctx.setSyncBackend({ push: () => pushCount++ });

  ctx.applyRemoteState({ cars: [{ name: "Vom Server" }], people: [] });

  assert.equal(ctx.state.cars[0].name, "Vom Server");
  assert.equal(pushCount, 0, "kein erneutes Senden beim Empfangen");
  assert.equal(ctx.byId("#carCountLabel").textContent, "1", "Oberfläche wurde neu gezeichnet");
});
