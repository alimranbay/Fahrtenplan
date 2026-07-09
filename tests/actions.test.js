"use strict";

// Tests für js/actions.js – Benutzeraktionen und Import/Export.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp, plain } = require("./harness");

// ---------------------------------------------------------------------
//  Erstellen / Löschen / Zuteilen
// ---------------------------------------------------------------------

test("addCar legt ein Fahrzeug an und leert das Namensfeld", () => {
  const { ctx, setInput } = createApp();
  setInput("#carNameInput", "Mein Bus");
  setInput("#carSeatsInput", "6");
  setInput("#carFromInput", "2026-07-10");
  setInput("#carToInput", "2026-07-20");
  ctx.addCar();

  assert.equal(ctx.state.cars.length, 1);
  assert.equal(ctx.state.cars[0].name, "Mein Bus");
  assert.equal(ctx.state.cars[0].totalSeats, 6);
  assert.equal(ctx.byId("#carNameInput").value, "", "Eingabefeld wird geleert");
});

test("addCar ohne Namen legt nichts an", () => {
  const { ctx, setInput } = createApp();
  setInput("#carNameInput", "   ");
  ctx.addCar();
  assert.equal(ctx.state.cars.length, 0);
});

test("addCar akzeptiert 1 Sitzplatz (inklusive Fahrer:in)", () => {
  const { ctx, setInput } = createApp();
  setInput("#carNameInput", "Kleinwagen");
  setInput("#carSeatsInput", "1");
  ctx.addCar();
  assert.equal(ctx.state.cars[0].totalSeats, 1);
});

test("addCar lehnt weniger als 1 Sitzplatz ab", () => {
  const { ctx, setInput } = createApp();
  setInput("#carNameInput", "Unsinnsauto");
  setInput("#carSeatsInput", "0");
  ctx.addCar();
  assert.equal(ctx.state.cars.length, 0, "kein Fahrzeug bei 0 Plätzen");
});

test("addCar lehnt vertauschte Verfügbarkeits-Daten ab", () => {
  const { ctx, setInput } = createApp();
  setInput("#carNameInput", "Falschauto");
  setInput("#carSeatsInput", "4");
  setInput("#carFromInput", "2026-07-20");
  setInput("#carToInput", "2026-07-10");
  ctx.addCar();
  assert.equal(ctx.state.cars.length, 0, "kein Fahrzeug bei bis < ab");
});

test("addPerson lehnt Abreise vor Anreise ab", () => {
  const { ctx, setInput } = createApp();
  setInput("#personNameInput", "Falschperson");
  setInput("#personFromInput", "2026-07-13");
  setInput("#personToInput", "2026-07-11");
  ctx.addPerson();
  assert.equal(ctx.state.people.length, 0, "keine Person bei Abreise < Anreise");
});

test("addPerson mit fester Zuteilung (beide Richtungen) wird gepinnt", () => {
  const { ctx, setInput } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  setInput("#personNameInput", "Test");
  setInput("#personFromInput", "2026-07-11");
  setInput("#personToInput", "2026-07-13");
  setInput("#personCarHinSelect", "c1");
  setInput("#personCarRueckSelect", "c1");
  ctx.addPerson();

  const p = ctx.state.people[0];
  assert.equal(p.carIdHin, "c1");
  assert.equal(p.carIdRueck, "c1");
  assert.equal(p.pinnedHin, true);
  assert.equal(p.pinnedRueck, true);
});

test("addPerson erlaubt unterschiedliche Autos für Hin und Rück", () => {
  const { ctx, setInput } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "", availableTo: "" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "", availableTo: "" },
  ];
  setInput("#personNameInput", "Test");
  setInput("#personFromInput", "2026-07-11");
  setInput("#personToInput", "2026-07-13");
  setInput("#personCarHinSelect", "c1");
  setInput("#personCarRueckSelect", "c2");
  ctx.addPerson();

  const p = ctx.state.people[0];
  assert.equal(p.carIdHin, "c1");
  assert.equal(p.carIdRueck, "c2");
});

test("addPerson mit ÖV für die Hinfahrt lässt sich speichern (kein Absturz der Kapazitätsprüfung)", () => {
  const { ctx, setInput } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  setInput("#personNameInput", "ÖV-Person");
  setInput("#personFromInput", "2026-07-11");
  setInput("#personToInput", "2026-07-13");
  setInput("#personCarHinSelect", ctx.OEV_VALUE);
  setInput("#personCarRueckSelect", "");
  ctx.addPerson();

  assert.equal(ctx.state.people.length, 1, "Person mit ÖV wird gespeichert");
  assert.equal(ctx.state.people[0].carIdHin, ctx.OEV_VALUE);
  assert.equal(ctx.state.people[0].carIdRueck, null);
});

test("addPerson ohne feste Zuteilung ist nicht gepinnt", () => {
  const { ctx, setInput } = createApp();
  setInput("#personNameInput", "Frei");
  setInput("#personFromInput", "2026-07-11");
  setInput("#personToInput", "2026-07-13");
  setInput("#personCarHinSelect", "");
  setInput("#personCarRueckSelect", "");
  ctx.addPerson();
  assert.equal(ctx.state.people[0].carIdHin, null);
  assert.equal(ctx.state.people[0].carIdRueck, null);
  assert.equal(ctx.state.people[0].pinnedHin, false);
  assert.equal(ctx.state.people[0].pinnedRueck, false);
});

test("deleteCar entfernt das Auto und löst dessen Zuteilungen (beide Richtungen)", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [{ id: "p1", name: "X", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" }];
  ctx.deleteCar("c1");
  assert.equal(ctx.state.cars.length, 0);
  assert.equal(ctx.state.people[0].carIdHin, null);
  assert.equal(ctx.state.people[0].carIdRueck, null);
  assert.equal(ctx.state.people[0].pinnedHin, false);
  assert.equal(ctx.state.people[0].pinnedRueck, false);
});

test("deletePerson entfernt genau eine Person", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.people = [
    { id: "p1", name: "A", travelFrom: "", travelTo: "", carId: null, isPinned: false, carWish: "" },
    { id: "p2", name: "B", travelFrom: "", travelTo: "", carId: null, isPinned: false, carWish: "" },
  ];
  ctx.deletePerson("p1");
  assert.deepEqual(plain(ctx.state.people.map((p) => p.id)), ["p2"]);
});

test("unpinPersonLeg löst die Fixierung einer Richtung", () => {
  const { ctx } = createApp();
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" }];
  ctx.unpinPersonLeg("p1", "hin");
  assert.equal(ctx.state.people[0].pinnedHin, false);
  assert.equal(ctx.state.people[0].pinnedRueck, true, "Rückfahrt bleibt fixiert");
});

test("assignPersonToCarLeg teilt eine Richtung zu und pinnt", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.assignPersonToCarLeg("p1", "rueck", "c1");
  assert.equal(ctx.state.people[0].carIdRueck, "c1");
  assert.equal(ctx.state.people[0].pinnedRueck, true);
  assert.equal(ctx.state.people[0].carIdHin, null, "Hinfahrt unberührt");
});

test("assignPersonToCarLeg mit leerem Wert entfernt die Zuteilung", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" }];
  ctx.assignPersonToCarLeg("p1", "hin", "");
  assert.equal(ctx.state.people[0].carIdHin, null);
  assert.equal(ctx.state.people[0].pinnedHin, false);
});

test("assignPersonToCarLeg mit ÖV setzt die Sonder-Zuteilung und pinnt (kein Auto nötig)", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.assignPersonToCarLeg("p1", "hin", ctx.OEV_VALUE);
  assert.equal(ctx.state.people[0].carIdHin, ctx.OEV_VALUE);
  assert.equal(ctx.state.people[0].pinnedHin, true);
  // Belegt keinen Sitz: taucht in keiner Auto-Zuteilung auf.
  assert.equal(ctx.carPassengers(ctx.state.cars[0], "carIdHin").length, 0);
});

test("assignPersonToCarLeg: ÖV lässt sich wieder entfernen (leerer Wert)", () => {
  const { ctx } = createApp();
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: ctx.OEV_VALUE, carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" }];
  ctx.assignPersonToCarLeg("p1", "hin", "");
  assert.equal(ctx.state.people[0].carIdHin, null);
  assert.equal(ctx.state.people[0].pinnedHin, false);
});

test("copyHinToRueck spiegelt eine ÖV-Hinfahrt auf die Rückfahrt", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [];
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: ctx.OEV_VALUE, carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" }];
  ctx.copyHinToRueck();
  assert.equal(ctx.state.people[0].carIdRueck, ctx.OEV_VALUE);
  assert.equal(ctx.state.people[0].pinnedRueck, true);
});

test("clearAllAssignments setzt alle Zuteilungen (beide Richtungen) zurück", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.people = [
    { id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c2", pinnedHin: true, pinnedRueck: false, carWish: "" },
    { id: "p2", name: "B", travelFrom: "", travelTo: "", carIdHin: "c2", carIdRueck: "c1", pinnedHin: false, pinnedRueck: true, carWish: "" },
  ];
  ctx.clearAllAssignments();
  assert.ok(ctx.state.people.every((p) => p.carIdHin === null && p.carIdRueck === null && p.pinnedHin === false && p.pinnedRueck === false));
});

test("addPerson im Admin-Modus lässt den Eintrag ohne Geräte-Zuordnung", () => {
  const { ctx, setInput } = createApp();
  ctx.setMyOwnerToken("admin-geraet");
  ctx.setAdminMode(true);
  setInput("#personNameInput", "Für jemand anderen");
  setInput("#personFromInput", "2026-07-16");
  setInput("#personToInput", "2026-07-20");
  ctx.addPerson();
  assert.equal(ctx.state.people[0].ownerToken, "", "Admin erfasst für andere → kein Besitz");

  ctx.setAdminMode(false);
  setInput("#personNameInput", "Ich selbst");
  setInput("#personFromInput", "2026-07-16");
  setInput("#personToInput", "2026-07-20");
  ctx.addPerson();
  const self = ctx.state.people.find((p) => p.name === "Ich selbst");
  assert.equal(self.ownerToken, "admin-geraet", "ohne Admin bleibt der eigene Besitz");
});

test("addCar im Admin-Modus lässt das Fahrzeug ohne Geräte-Zuordnung", () => {
  const { ctx, setInput } = createApp();
  ctx.setMyOwnerToken("admin-geraet");
  ctx.setAdminMode(true);
  setInput("#carNameInput", "Fremdes Auto");
  setInput("#carSeatsInput", "4");
  ctx.addCar();
  assert.equal(ctx.state.cars[0].ownerToken, "", "Admin erfasst für andere → kein Besitz");

  ctx.setAdminMode(false);
  setInput("#carNameInput", "Eigenes Auto");
  setInput("#carSeatsInput", "4");
  ctx.addCar();
  const own = ctx.state.cars.find((c) => c.name === "Eigenes Auto");
  assert.equal(own.ownerToken, "admin-geraet", "ohne Admin bleibt der eigene Besitz");
});

test("buildExportJson entfernt alle ownerToken aus dem Export", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "", driverRueck: "", comment: "", ownerToken: "geheim-1" },
  ];
  ctx.state.people = [
    { id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "geheim-2" },
  ];
  const parsed = JSON.parse(ctx.buildExportJson());
  assert.equal(parsed.cars[0].ownerToken, undefined, "Fahrzeug-Token entfernt");
  assert.equal(parsed.people[0].ownerToken, undefined, "Personen-Token entfernt");
  assert.equal(parsed.cars[0].name, "Auto", "übrige Felder bleiben erhalten");
});

test("resetIdentityAssignments löscht alle Geräte-Zuordnungen (nur Admin)", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    { id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "geraet-1" },
    { id: "p2", name: "B", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "geraet-2" },
  ];
  ctx.state.cars = [
    { id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "", driverRueck: "", comment: "", ownerToken: "geraet-1" },
  ];

  ctx.setAdminMode(false);
  ctx.resetIdentityAssignments();
  assert.equal(ctx.state.people[0].ownerToken, "geraet-1", "ohne Admin bleibt alles zugeordnet");

  ctx.setAdminMode(true);
  ctx.resetIdentityAssignments();
  assert.ok(ctx.state.people.every((p) => p.ownerToken === ""), "Personen-Zuordnungen gelöscht");
  assert.ok(ctx.state.cars.every((c) => c.ownerToken === ""), "Fahrzeug-Zuordnungen gelöscht");
});

test("assignCurrentBrowserIdentity verschiebt die Geräte-Zuordnung zur neuen Person", () => {
  const { ctx } = createApp();
  ctx.setMyOwnerToken("geraet-1");
  ctx.state.people = [
    { id: "p1", name: "Alte Person", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "geraet-1" },
    { id: "p2", name: "Neue Person", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "" },
    { id: "p3", name: "Andere Person", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "", ownerToken: "geraet-2" },
  ];
  ctx.state.cars = [
    { id: "c1", name: "Altes Auto", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "Alte Person", driverRueck: "", comment: "", ownerToken: "geraet-1" },
    { id: "c2", name: "Neues Auto", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "", driverRueck: "Neue Person", comment: "", ownerToken: "" },
    { id: "c3", name: "Fremdes Auto", totalSeats: 4, availableFrom: "", availableTo: "", driverHin: "", driverRueck: "", comment: "", ownerToken: "geraet-2" },
  ];

  assert.equal(ctx.assignCurrentBrowserIdentity(ctx.state.people[1]), true);

  assert.equal(ctx.state.people[0].ownerToken, "", "alte Person ist nicht mehr ausgewählt");
  assert.equal(ctx.state.people[1].ownerToken, "geraet-1", "neue Person ist ausgewählt");
  assert.equal(ctx.state.people[2].ownerToken, "geraet-2", "fremde Zuordnung bleibt erhalten");
  assert.equal(ctx.state.cars[0].ownerToken, "", "altes Fahrer:innen-Auto verliert die alte Zuordnung");
  assert.equal(ctx.state.cars[1].ownerToken, "geraet-1", "Auto der neuen Fahrer:in wandert mit");
  assert.equal(ctx.state.cars[2].ownerToken, "geraet-2", "fremdes Auto bleibt unverändert");
});

test("clearAllAssignments ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" }];
  ctx.clearAllAssignments();
  assert.equal(ctx.state.people[0].carIdHin, "c1", "Zuteilung bleibt ohne Admin erhalten");
});

// ---------------------------------------------------------------------
//  CSV-Parser
// ---------------------------------------------------------------------

test("parseCsv: einfache Komma-Datei", () => {
  const { ctx } = createApp();
  const rows = ctx.parseCsv("Name,Anreise\nAnna,2026-07-10\nBen,2026-07-11");
  assert.deepEqual(plain(rows), [
    ["Name", "Anreise"],
    ["Anna", "2026-07-10"],
    ["Ben", "2026-07-11"],
  ]);
});

test("parseCsv: Semikolon als Trenner wird erkannt", () => {
  const { ctx } = createApp();
  const rows = ctx.parseCsv("Name;Anreise\nAnna;2026-07-10");
  assert.deepEqual(plain(rows[1]), ["Anna", "2026-07-10"]);
});

test("parseCsv: Anführungszeichen mit Trennzeichen darin", () => {
  const { ctx } = createApp();
  const rows = ctx.parseCsv('Name,Wunsch\n"Müller, Anna","mit ""dem"" Bus"');
  assert.deepEqual(plain(rows[1]), ["Müller, Anna", 'mit "dem" Bus']);
});

test("parseCsv: CRLF-Zeilenenden und BOM werden verkraftet", () => {
  const { ctx } = createApp();
  const rows = ctx.parseCsv("\uFEFFName,Anreise\r\nAnna,2026-07-10\r\n");
  assert.deepEqual(plain(rows[0]), ["Name", "Anreise"]);
  assert.deepEqual(plain(rows[1]), ["Anna", "2026-07-10"]);
});

test("parseCsv: komplett leere Zeilen werden verworfen", () => {
  const { ctx } = createApp();
  const rows = ctx.parseCsv("Name\n\n\nAnna\n");
  assert.deepEqual(plain(rows), [["Name"], ["Anna"]]);
});

test("detectCsvDelimiter wählt den häufigeren Trenner der ersten Zeile", () => {
  const { ctx } = createApp();
  assert.equal(ctx.detectCsvDelimiter("a;b;c"), ";");
  assert.equal(ctx.detectCsvDelimiter("a,b,c"), ",");
});

test("normalizeDate versteht ISO, deutsches Format und fehlendes Jahr", () => {
  const { ctx } = createApp();
  assert.equal(ctx.normalizeDate("2026-07-16"), "2026-07-16");
  assert.equal(ctx.normalizeDate("16.07.2026"), "2026-07-16");
  assert.equal(ctx.normalizeDate("6.7.2026"), "2026-07-06");
  assert.equal(ctx.normalizeDate("16.07."), `${ctx.DEFAULT_TRAVEL_YEAR}-07-16`);
  assert.equal(ctx.normalizeDate("keine Ahnung"), "");
  assert.equal(ctx.normalizeDate(""), "");
});

test("findColumnIndex findet Spalten unabhängig von Gross-/Kleinschreibung", () => {
  const { ctx } = createApp();
  const header = ["Vorname", "ANREISE", "Abreise"];
  assert.equal(ctx.findColumnIndex(header, ["anreise"]), 1);
  assert.equal(ctx.findColumnIndex(header, ["gibtsnicht"]), -1);
});

// ---------------------------------------------------------------------
//  CSV-Import (über den FileReader-Stub der Harness)
// ---------------------------------------------------------------------

test("importPeopleFromCsv liest Personen ein und normalisiert Daten", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const csv = "Name,Anreise,Abreise,Wunsch\nAnna,16.07.,20.07.,mit Ben\nBen,17.07.2026,19.07.2026,";
  ctx.importPeopleFromCsv(makeFileChangeEvent(csv));

  assert.equal(ctx.state.people.length, 2);
  const anna = ctx.state.people.find((p) => p.name === "Anna");
  assert.equal(anna.travelFrom, `${ctx.DEFAULT_TRAVEL_YEAR}-07-16`);
  assert.equal(anna.carWish, "mit Ben");
});

test("importPeopleFromCsv ist ohne Admin-Modus blockiert", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(false);
  ctx.importPeopleFromCsv(makeFileChangeEvent("Name,Anreise,Abreise\nAnna,10.07.2026,12.07.2026"));
  assert.equal(ctx.state.people.length, 0, "kein Import ohne Admin");
});

test("importPeopleFromCsv überspringt bereits vorhandene Namen", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  ctx.state.people = [{ id: "x", name: "Anna", travelFrom: "", travelTo: "", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.importPeopleFromCsv(makeFileChangeEvent("Name,Anreise,Abreise\nAnna,10.07.2026,12.07.2026\nBen,11.07.2026,13.07.2026"));
  const names = plain(ctx.state.people.map((p) => p.name).sort());
  assert.deepEqual(names, ["Anna", "Ben"], "Anna nicht doppelt");
});

// ---------------------------------------------------------------------
//  Sektionierter CSV-Import (Fahrzeuge + Personen + Zuteilungen)
// ---------------------------------------------------------------------

test("splitCsvSections zerlegt die Datei in benannte Bereiche", () => {
  const { ctx } = createApp();
  const text = "#AUTOS\nName;Plätze\nBus;7\n#PERSONEN\nName;Auto\nAnna;Bus";
  const sections = ctx.splitCsvSections(text);
  assert.equal(sections.AUTOS, "Name;Plätze\nBus;7");
  assert.equal(sections.PERSONEN, "Name;Auto\nAnna;Bus");
});

test("importPlanFromCsv importiert Fahrzeuge, Personen und Zuteilung", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const csv =
    "#AUTOS\n" +
    "Name;Plätze;Verfügbar von;Verfügbar bis;Kommentar 1;Kommentar 2\n" +
    "Lorenzo – VW Bus;7;10.07.2026;13.07.2026;Dachträger;Tempo 100\n" +
    "#PERSONEN\n" +
    "Name;Anreise;Abreise;Auto;Fahrer\n" +
    "Anna;10.07.2026;12.07.2026;Lorenzo – VW Bus;Lorenzo\n" +
    "Ben;11.07.2026;13.07.2026;;";
  ctx.importPlanFromCsv(makeFileChangeEvent(csv));

  assert.equal(ctx.state.cars.length, 1);
  const car = ctx.state.cars[0];
  assert.equal(car.totalSeats, 7);
  assert.equal(car.availableFrom, "2026-07-10");
  assert.equal(car.comment, "Dachträger / Tempo 100");
  assert.equal(car.driverHin, "Lorenzo", "Fahrer:in wird am Fahrzeug hinterlegt (Hin)");
  assert.equal(car.driverRueck, "Lorenzo", "Fahrer:in wird am Fahrzeug hinterlegt (Rück)");

  assert.equal(ctx.state.people.length, 2);
  const anna = ctx.state.people.find((p) => p.name === "Anna");
  assert.equal(anna.carIdHin, car.id, "Anna ist dem Bus auf der Hinfahrt zugeteilt");
  assert.equal(anna.carIdRueck, car.id, "…und auf der Rückfahrt (einfache Auto-Spalte gilt für beide)");
  const ben = ctx.state.people.find((p) => p.name === "Ben");
  assert.equal(ben.carIdHin, null, "Ben bleibt frei");
  assert.equal(ben.carIdRueck, null, "Ben bleibt frei");
});

test("importPlanFromCsv unterstützt getrennte Auto-Spalten für Hin und Rück", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const csv =
    "#AUTOS\nName;Plätze;Verfügbar von;Verfügbar bis\nBus A;5;10.07.2026;20.07.2026\nBus B;5;10.07.2026;20.07.2026\n" +
    "#PERSONEN\nName;Anreise;Abreise;Auto Hin;Auto Rück\n" +
    "Anna;10.07.2026;15.07.2026;Bus A;Bus B";
  ctx.importPlanFromCsv(makeFileChangeEvent(csv));
  const anna = ctx.state.people.find((p) => p.name === "Anna");
  const busA = ctx.state.cars.find((c) => c.name === "Bus A");
  const busB = ctx.state.cars.find((c) => c.name === "Bus B");
  assert.equal(anna.carIdHin, busA.id);
  assert.equal(anna.carIdRueck, busB.id);
});

test("importPlanFromCsv: unbekanntes Auto wird als Wunsch gemerkt", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const csv =
    "#AUTOS\nName;Plätze\nBus;5\n" +
    "#PERSONEN\nName;Anreise;Abreise;Auto\nAnna;10.07.2026;12.07.2026;Geisterauto";
  ctx.importPlanFromCsv(makeFileChangeEvent(csv));
  const anna = ctx.state.people.find((p) => p.name === "Anna");
  assert.equal(anna.carIdHin, null);
  assert.equal(anna.carIdRueck, null);
  assert.equal(anna.carWish, "Geisterauto");
});

test("importPlanFromCsv ohne Bereiche verhält sich wie reine Personenliste", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  ctx.importPlanFromCsv(makeFileChangeEvent("Name,Anreise,Abreise\nAnna,10.07.2026,12.07.2026"));
  assert.equal(ctx.state.cars.length, 0);
  assert.equal(ctx.state.people.length, 1);
  assert.equal(ctx.state.people[0].travelFrom, "2026-07-10");
});

// ---------------------------------------------------------------------
//  Export (JSON)
// ---------------------------------------------------------------------

test("exportStateToFile läuft ohne Fehler und meldet Erfolg", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.exportStateToFile();
  assert.equal(ctx.byId("#toast").textContent, "Exportiert");
});

test("importStateFromFile lädt einen exportierten Zustand wieder ein", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const json = JSON.stringify({ cars: [{ name: "Reimportiert" }], people: [] });
  ctx.importStateFromFile(makeFileChangeEvent(json));
  assert.equal(ctx.state.cars[0].name, "Reimportiert");
  assert.equal(ctx.byId("#toast").textContent, "Importiert (Sicherung angelegt)");
});

test("importStateFromFile ist ohne Admin-Modus blockiert", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(false);
  ctx.importStateFromFile(makeFileChangeEvent(JSON.stringify({ cars: [{ name: "X" }], people: [] })));
  assert.equal(ctx.state.cars.length, 0, "kein Import ohne Admin");
});

test("importStateFromFile meldet ungültige Dateien", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  ctx.importStateFromFile(makeFileChangeEvent("{kaputt"));
  assert.equal(ctx.byId("#toast").textContent, "Ungültige Datei");
});

// ---------------------------------------------------------------------
//  Fahrberechtigung, Kapazität und Fahrer:in-Zuweisung
// ---------------------------------------------------------------------

test("addPerson verlangt Anreise und Abreise", () => {
  const { ctx, setInput } = createApp();
  setInput("#personNameInput", "Ohne Datum");
  setInput("#personFromInput", "");
  setInput("#personToInput", "");
  ctx.addPerson();
  assert.equal(ctx.state.people.length, 0, "keine Person ohne Datum");
  assert.equal(ctx.byId("#toast").textContent, "Anreise und Abreise sind Pflicht");
});

test("addPerson übernimmt die Fahrberechtigung aus der Checkbox", () => {
  const { ctx, setInput, document } = createApp();
  setInput("#personNameInput", "Fahrerin");
  setInput("#personFromInput", "2026-07-10");
  setInput("#personToInput", "2026-07-12");
  document.querySelector("#personCanDriveInput").checked = true;
  ctx.addPerson();
  assert.equal(ctx.state.people[0].canDrive, true);
  assert.equal(document.querySelector("#personCanDriveInput").checked, false, "Checkbox wird zurückgesetzt");
});

test("assignPersonToCarLeg verhindert Überbelegung", () => {
  const { ctx } = createApp();
  // 2 Sitze; die Fahrer:in belegt einen → nur 1 Platz für Mitfahrer:innen.
  ctx.state.cars = [{ id: "c1", name: "Zweisitzer", totalSeats: 2, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Fahra", driverRueck: "Fahra" }];
  ctx.state.people = [
    { id: "d", name: "Fahra", travelFrom: "2026-07-10", travelTo: "2026-07-20", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p1", name: "A", travelFrom: "2026-07-10", travelTo: "2026-07-15", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" },
    // Gleicher Hinfahrt-Tag wie A → A + B + Fahrer:in = 3 > 2 Sitze am selben Tag.
    { id: "p2", name: "B", travelFrom: "2026-07-10", travelTo: "2026-07-14", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.assignPersonToCarLeg("p2", "hin", "c1");
  assert.equal(ctx.state.people.find((p) => p.id === "p2").carIdHin, null, "B bekommt keinen Platz");
});

test("setCarDriver lehnt nicht fahrberechtigte Personen ab", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" }];
  ctx.state.people = [{ id: "p1", name: "Kann nicht", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: null, isPinned: false, canDrive: false, carWish: "" }];
  ctx.setCarDriver("c1", "hin", "Kann nicht");
  assert.equal(ctx.state.cars[0].driverHin, "", "Fahrer:in wird nicht gesetzt");
});

test("setCarDriver akzeptiert eine fahrberechtigte Person", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" }];
  ctx.state.people = [{ id: "p1", name: "Lisa", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: null, isPinned: false, canDrive: true, carWish: "" }];
  ctx.setCarDriver("c1", "hin", "Lisa");
  assert.equal(ctx.state.cars[0].driverHin, "Lisa");
});

test("setCarDriver zieht Fahrer:in bei Überschneidung nach Bestätigung um", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-15", driverHin: "Lisa", driverRueck: "Lisa" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-12", availableTo: "2026-07-18", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "p1", name: "Lisa", travelFrom: "2026-07-10", travelTo: "2026-07-18", carId: null, isPinned: false, canDrive: true, carWish: "" }];
  // Ohne confirm() (Testumgebung) gilt die Umbuchung als bestätigt.
  ctx.setCarDriver("c2", "hin", "Lisa");
  assert.equal(ctx.state.cars[1].driverHin, "Lisa", "Lisa fährt jetzt Auto 2");
  assert.equal(ctx.state.cars[0].driverHin, "", "Auto 1 verliert die Fahrer:in");
});

test("setCarDriver bricht die Umbuchung bei abgelehnter Bestätigung ab", () => {
  const { ctx } = createApp();
  ctx.confirm = () => false; // Nutzer:in klickt "Abbrechen"
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-15", driverHin: "Lisa", driverRueck: "Lisa" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-12", availableTo: "2026-07-18", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "p1", name: "Lisa", travelFrom: "2026-07-10", travelTo: "2026-07-18", carId: null, isPinned: false, canDrive: true, carWish: "" }];
  ctx.setCarDriver("c2", "hin", "Lisa");
  assert.equal(ctx.state.cars[0].driverHin, "Lisa", "Auto 1 behält Lisa");
  assert.equal(ctx.state.cars[1].driverHin, "", "Auto 2 bleibt ohne Fahrer:in");
});

test("setCarDriver löst widersprüchliche Mitfahrt in einem anderen Auto", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: "c2", carIdRueck: "c2", pinnedHin: true, pinnedRueck: true, carWish: "" }];
  ctx.setCarDriver("c1", "hin", "Mara");
  assert.equal(ctx.state.cars[0].driverHin, "Mara");
  // Fahrer:innen sitzen auf ihrer Fahrt im eigenen Auto – die fremde
  // Hin-Mitfahrt wird gelöst und durch die eigene Zuteilung ersetzt.
  assert.equal(ctx.state.people[0].carIdHin, "c1", "Hin: sitzt jetzt im eigenen Auto");
  // Die Rückfahrt fährt Mara NICHT – dort darf sie weiterhin mitfahren.
  assert.equal(ctx.state.people[0].carIdRueck, "c2", "Rück-Mitfahrt bleibt erhalten");
});

test("assignPersonToCarLeg lehnt Fahrer:in als Mitfahrer:in in fremdem Auto ab", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.assignPersonToCarLeg("m", "hin", "c2");
  assert.equal(ctx.state.people[0].carIdHin, null, "Fahrer:in wird nicht in fremdes Auto gesetzt");
  // In das eigene Auto darf die Fahrer:in dagegen zugeteilt werden.
  ctx.assignPersonToCarLeg("m", "hin", "c1");
  assert.equal(ctx.state.people[0].carIdHin, "c1");
});

test("setPersonCanDrive blockiert Entzug, solange die Person fährt", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Max", driverRueck: "Max" }];
  ctx.state.people = [{ id: "p1", name: "Max", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: null, isPinned: false, canDrive: true, carWish: "" }];
  ctx.setPersonCanDrive("p1", false);
  assert.equal(ctx.state.people[0].canDrive, true, "Berechtigung bleibt, solange Max fährt");
});

test("applyPlanPeopleRows lässt Personen ohne Platz unzugeteilt", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  const csv =
    "#AUTOS\nName;Plätze;Verfügbar von;Verfügbar bis\nBus;2;10.07.2026;20.07.2026\n" +
    "#PERSONEN\nName;Anreise;Abreise;Auto\n" +
    "Anna;10.07.2026;15.07.2026;Bus\n" +
    "Ben;10.07.2026;15.07.2026;Bus\n" +
    "Cara;10.07.2026;15.07.2026;Bus";
  ctx.importPlanFromCsv(makeFileChangeEvent(csv));
  const assigned = ctx.state.people.filter((p) => p.carIdHin).length;
  assert.equal(assigned, 2, "nur zwei Personen passen am selben Tag in den Zweisitzer");
});

// ---------------------------------------------------------------------
//  Admin-Gate (weiches ?admin-Gate): Löschen und DB leeren
// ---------------------------------------------------------------------

test("deleteCar ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.deleteCar("c1");
  assert.equal(ctx.state.cars.length, 1, "Auto bleibt ohne Admin erhalten");
});

test("deletePerson ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carId: null, isPinned: false, carWish: "" }];
  ctx.deletePerson("p1");
  assert.equal(ctx.state.people.length, 1, "Person bleibt ohne Admin erhalten");
});

test("clearAllData leert alles im Admin-Modus", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.state.people = [{ id: "p1", name: "A", travelFrom: "", travelTo: "", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" }];
  ctx.clearAllData();
  assert.equal(ctx.state.cars.length, 0);
  assert.equal(ctx.state.people.length, 0);
  assert.equal(ctx.byId("#toast").textContent, "Datenbank geleert (Sicherung angelegt)");
});

test("clearAllData ist ohne Admin-Modus blockiert", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(false);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "", availableTo: "" }];
  ctx.clearAllData();
  assert.equal(ctx.state.cars.length, 1, "Daten bleiben ohne Admin erhalten");
});

// ---------------------------------------------------------------------
//  Referenzielle Konsistenz: Fahrer:in-Verknüpfung & Import
// ---------------------------------------------------------------------

test("deletePerson entfernt die Person als Fahrer:in aus Fahrzeugen", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" }];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.deletePerson("m");
  assert.equal(ctx.state.cars[0].driverHin, "", "keine Geister-Fahrer:in nach dem Löschen");
});

test("Personen-Umbenennung zieht die Fahrer:in-Verknüpfung mit", () => {
  const { ctx, setInput } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" }];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.beginEditPerson("m");
  setInput("#personNameInput", "Maria");
  ctx.addPerson();
  assert.equal(ctx.state.people[0].name, "Maria");
  assert.equal(ctx.state.cars[0].driverHin, "Maria", "car.driver folgt dem neuen Namen");
});

test("Import löst Zuteilungen auf nicht existierende Fahrzeuge und tilgt Geister-Fahrer:innen", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.loadState({
    cars: [{ id: "c1", name: "Auto", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Weg", driverRueck: "Weg" }],
    people: [
      { id: "p1", name: "Anna", travelFrom: "2026-07-11", travelTo: "2026-07-15", carIdHin: "c1", carIdRueck: "ghost", pinnedHin: true, pinnedRueck: true },
    ],
  });
  const anna = ctx.state.people[0];
  assert.equal(anna.carIdHin, "c1", "gültiger Verweis bleibt");
  assert.equal(anna.carIdRueck, null, "verwaister Verweis wird gelöst");
  assert.equal(anna.pinnedRueck, false, "Fixierung des verwaisten Verweises entfernt");
  assert.equal(ctx.state.cars[0].driverHin, "", "Fahrer:in-Name ohne Person wird getilgt");
});

test("Live-Sync bricht die Bearbeitung ab, wenn der Eintrag entfernt wurde", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: false, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.renderEverything();
  ctx.beginEditPerson("m");
  assert.equal(ctx.byId("#personNameInput").value, "Mara", "Bearbeitungsmodus aktiv");
  // Fremdänderung via Live-Sync: die Person wurde anderswo gelöscht.
  ctx.applyRemoteState({ cars: [], people: [] });
  assert.equal(ctx.byId("#personNameInput").value, "", "Bearbeitungsmodus wurde beendet");
  assert.match(ctx.byId("#toast").textContent, /entfernt/);
});

// ---------------------------------------------------------------------
//  addPerson (Bearbeiten): Fahrer:in-Invarianten dürfen nicht umgangen werden
// ---------------------------------------------------------------------

test("addPerson (Edit): Fahrer:in in ein FREMDES Auto zu setzen wird abgelehnt", () => {
  const { ctx, setInput } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.beginEditPerson("m");
  setInput("#personCarHinSelect", "c2"); // fremdes Auto
  ctx.addPerson();

  const mara = ctx.state.people[0];
  assert.equal(mara.carIdHin, null, "Zuteilung ins fremde Auto wurde nicht übernommen");
  assert.equal(ctx.state.cars[0].driverHin, "Mara", "Mara fährt weiterhin Auto 1");
  assert.match(ctx.byId("#toast").textContent, /nicht zusätzlich in/);
});

test("addPerson (Edit): Fahrer:in darf ihr EIGENES Auto behalten", () => {
  const { ctx, setInput } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.beginEditPerson("m");
  setInput("#personCarHinSelect", "c1"); // eigenes Auto
  ctx.addPerson();

  const mara = ctx.state.people[0];
  assert.equal(mara.carIdHin, "c1", "eigenes Auto erlaubt");
});

test("addPerson (Edit): Fahrer:in der Hinfahrt darf auf der Rückfahrt in einem anderen Auto mitfahren", () => {
  const { ctx, setInput } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "" },
    { id: "c2", name: "Auto 2", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: "c1", carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" }];
  ctx.beginEditPerson("m");
  setInput("#personCarHinSelect", "c1");   // fährt die Hinfahrt selbst
  setInput("#personCarRueckSelect", "c2"); // fährt auf der Rückfahrt bei jemand anderem mit
  ctx.addPerson();

  const mara = ctx.state.people[0];
  assert.equal(mara.carIdHin, "c1", "eigene Hinfahrt bleibt erhalten");
  assert.equal(mara.carIdRueck, "c2", "Mitfahrt auf der Rückfahrt wird gespeichert");
  assert.ok(!/kann.*nicht zusätzlich/.test(ctx.byId("#toast").textContent), "keine Fahrer:in-Konflikt-Meldung");
});

test("addPerson (Edit): „kann fahren\" abwählen wird bei aktiver Fahrer:in abgelehnt", () => {
  const { ctx, document } = createApp();
  ctx.setAdminMode(true);
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
  ];
  ctx.state.people = [{ id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" }];
  ctx.beginEditPerson("m");
  document.querySelector("#personCanDriveInput").checked = false; // Haken entfernen
  ctx.addPerson();

  const mara = ctx.state.people[0];
  assert.equal(mara.canDrive, true, "kann fahren bleibt aktiv, solange Mara ein Auto fährt");
  assert.equal(ctx.state.cars[0].driverHin, "Mara", "Fahrer:in unverändert");
  assert.match(ctx.byId("#toast").textContent, /lässt sich erst abwählen/);
});

test("addPerson (Edit): Fahrer:in ins volle EIGENE Auto ist kein Fehler (kein Doppelzählen)", () => {
  const { ctx, setInput } = createApp();
  ctx.setAdminMode(true);
  // 2 Sitze: Fahrer:in (1) + eine mitfahrende Person (1) = exakt voll.
  ctx.state.cars = [
    { id: "c1", name: "Auto 1", totalSeats: 2, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Mara", driverRueck: "Mara" },
  ];
  ctx.state.people = [
    { id: "m", name: "Mara", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: true, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p", name: "Paul", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: false, carIdHin: "c1", carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" },
  ];
  ctx.beginEditPerson("m");
  setInput("#personCarHinSelect", "c1"); // Mara in ihr eigenes (volles) Auto
  ctx.addPerson();

  const mara = ctx.state.people.find((p) => p.id === "m");
  assert.equal(mara.carIdHin, "c1", "kein falsches \"voll\" – eigene Zuteilung gelingt");
  assert.ok(!/freien Platz/.test(ctx.byId("#toast").textContent), "keine \"voll\"-Meldung");
});

test("importPlanFromCsv flippt „kann fahren\" bestehender Personen nicht", () => {
  const { ctx, makeFileChangeEvent } = createApp();
  ctx.setAdminMode(true);
  // Lorenzo existiert bereits – ohne Fahrberechtigung – und ist keine Fahrer:in.
  ctx.state.people = [
    { id: "lo", name: "Lorenzo", travelFrom: "2026-07-11", travelTo: "2026-07-15", canDrive: false, carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  const csv =
    "#AUTOS\nName;Plätze;Verfügbar von;Verfügbar bis\nBus;5;10.07.2026;20.07.2026\n" +
    "#PERSONEN\nName;Anreise;Abreise;Auto;Fahrer\n" +
    "Anna;10.07.2026;12.07.2026;Bus;Lorenzo";
  ctx.importPlanFromCsv(makeFileChangeEvent(csv));

  const lorenzo = ctx.state.people.find((p) => p.name === "Lorenzo");
  assert.equal(lorenzo.canDrive, false, "bestehende Person behält ihre Fahrberechtigung");
});

test("assignPersonToCarLeg warnt bei falschem Fahrttag, teilt aber trotzdem zu", () => {
  const { ctx } = createApp();
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, canDrive: true, carWish: "" },
    { id: "p1", name: "Anna", travelFrom: "2026-07-14", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.assignPersonToCarLeg("p1", "hin", "c1");
  assert.equal(ctx.state.people[1].carIdHin, "c1", "trotz Warnung zugeteilt");
  const toast = ctx.byId("#toast").textContent;
  assert.ok(toast.includes("14.07.") && toast.includes("12.07."), "Toast nennt beide Fahrttage: " + toast);
});

test("copyHinToRueck überspringt Autos mit anderem Rück-Fahrttag", () => {
  const { ctx } = createApp();
  ctx.setAdminMode(true);
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, canDrive: true, carWish: "" },
    // Gleiche Hinfahrt, aber frühere Abreise als die Fahrer:in:
    { id: "p1", name: "Anna", travelFrom: "2026-07-12", travelTo: "2026-07-16", carIdHin: "c1", carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" },
  ];
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, driverHin: "Dora", driverRueck: "Dora", availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.copyHinToRueck();
  assert.equal(ctx.state.people[1].carIdRueck, null, "Rückfahrt nicht übernommen (anderer Fahrttag)");
});
