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

// ---------------------------------------------------------------------
//  Robustheit gegen sehr lange / gefährliche Eingaben
//  Frei eingebbare Felder (Namen, Wünsche, Kommentare, Fahrer:in) dürfen
//  das Rendern weder zum Absturz bringen noch HTML einschleusen, und der
//  Inhalt darf nicht still verschluckt werden.
// ---------------------------------------------------------------------
const fs = require("node:fs");
const path = require("node:path");

const XSS = '<script>alert("x")</script>';
/** Ein sehr langer, umbruchloser Text mit gefährlichen HTML-Zeichen + Marker. */
function longEvil(marker) {
  return marker + "-" + "L".repeat(5000) + XSS + "&\"<>";
}

function seedEvilPlan(ctx) {
  ctx.state.cars = [
    {
      id: "c1",
      name: longEvil("CARNAME"),
      totalSeats: 4,
      availableFrom: "2026-07-10",
      availableTo: "2026-07-20",
      driverHin: longEvil("DRIVER"),
      driverRueck: longEvil("DRIVER"),
      comment: longEvil("COMMENT"),
    },
  ];
  ctx.state.people = [
    {
      id: "p1",
      name: longEvil("PNAME"),
      travelFrom: "2026-07-11",
      travelTo: "2026-07-13",
      carIdHin: "c1",
      carIdRueck: "c1",
      pinnedHin: true,
      pinnedRueck: true,
      canDrive: false,
      carWish: longEvil("WISH"),
    },
    // Eine unzugeteilte Person, damit die "Nicht zugeteilt"-Leiste mitläuft.
    {
      id: "p2",
      name: longEvil("OPEN"),
      travelFrom: "2026-07-12",
      travelTo: "2026-07-14",
      carIdHin: null,
      carIdRueck: null,
      pinnedHin: false,
      pinnedRueck: false,
      canDrive: false,
      carWish: "",
    },
  ];
}

/** Sammelt das erzeugte HTML aller Bereiche zu einem String. */
function renderedHtml(ctx) {
  return [
    "#carListContainer", "#personListContainer", "#boardBody",
    "#unassignedBar", "#personCarHinSelect", "#personCarRueckSelect",
  ].map((sel) => ctx.byId(sel).innerHTML).join("\n");
}

test("Robustheit: sehr lange, gefährliche Eingaben bringen das Rendern nicht zum Absturz", () => {
  const { ctx } = createApp();
  seedEvilPlan(ctx);
  assert.doesNotThrow(() => ctx.renderEverything());
});

test("Robustheit: lange Eingaben werden HTML-escaped (keine Skript-Injektion)", () => {
  const { ctx } = createApp();
  seedEvilPlan(ctx);
  ctx.renderEverything();
  const html = renderedHtml(ctx);
  // Der rohe <script>-Tag darf nirgends unescaped auftauchen …
  assert.doesNotMatch(html, /<script>/, "roher <script>-Tag darf nicht durchrutschen");
  // … sondern nur in entschärfter Form.
  assert.match(html, /&lt;script&gt;/, "gefährliche Zeichen werden escaped");
});

test("Robustheit: langer Inhalt wird nicht stillschweigend abgeschnitten", () => {
  const { ctx } = createApp();
  seedEvilPlan(ctx);
  ctx.renderEverything();
  const html = renderedHtml(ctx);
  // Marker aus allen Feldern müssen ankommen (nichts verschluckt).
  for (const marker of ["CARNAME", "PNAME", "WISH", "COMMENT", "OPEN"]) {
    assert.ok(html.includes(marker), `Feld-Marker ${marker} fehlt im Ausgabe-HTML`);
  }
  // Der lange, umbruchlose Block bleibt vollständig erhalten.
  assert.ok(html.includes("L".repeat(5000)), "langer Text wurde gekürzt");
});

test("Robustheit: Anführungszeichen in Namen sprengen keine Attribute", () => {
  const { ctx } = createApp();
  ctx.state.cars = [
    { id: "c1", name: 'A" onerror="x', totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" },
  ];
  ctx.state.people = [
    { id: "p1", name: 'B" onclick="y', travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: true, carWish: "" },
  ];
  ctx.renderEverything();
  const html = renderedHtml(ctx);
  // Das " im Namen muss escaped sein, sonst bräche es aus title="…" aus.
  assert.doesNotMatch(html, /onerror="x/, "Attribut-Ausbruch über Auto-Namen");
  assert.doesNotMatch(html, /onclick="y/, "Attribut-Ausbruch über Personen-Namen");
  assert.match(html, /&quot;/, "Anführungszeichen werden escaped");
});

test("Robustheit: CSS bricht lange, umbruchlose Eingaben um (kein seitliches Sprengen)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "fahrtenplaner.css"), "utf8");
  // Die Text-Container der Listen brechen notfalls im Wort um.
  assert.match(css, /overflow-wrap:\s*anywhere/, "overflow-wrap: anywhere fehlt für lange Eingaben");
  for (const sel of ["#carListContainer", "#personListContainer", ".unassigned-person", ".combo-list"]) {
    assert.ok(css.includes(sel), `Umbruch-Regel deckt ${sel} nicht ab`);
  }
});

// ---------------------------------------------------------------------
//  Hervorhebung der eigenen Person ("ich") über alle Ansichten
//  Die eigene Person ergibt sich aus der Besitz-Kennung (ownerToken ==
//  myOwnerToken) und wird überall gleich markiert – ohne Klick, ohne Auswahl.
// ---------------------------------------------------------------------
function seedSelfPlan(ctx) {
  ctx.state.cars = [
    { id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20" },
  ];
  ctx.state.people = [
    { id: "p1", name: "Berta", ownerToken: "me",  travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: "c1", carIdRueck: "c1", pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p2", name: "Cara",  ownerToken: "other", travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: "c1", carIdRueck: "c1", pinnedHin: false, pinnedRueck: false, carWish: "" },
    { id: "p3", name: "Doris", ownerToken: "",     travelFrom: "2026-07-12", travelTo: "2026-07-14", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
}

test("Fokus: ohne bekannte Identität ist nichts hervorgehoben", () => {
  const { ctx } = createApp();
  seedSelfPlan(ctx);
  ctx.setMyOwnerToken("");
  ctx.renderEverything();
  const board = ctx.byId("#boardBody").innerHTML;
  const list = ctx.byId("#personListContainer").innerHTML;
  assert.doesNotMatch(board, /has-selection/);
  assert.doesNotMatch(board, /selected"/);
  assert.doesNotMatch(list, /person-card selected/);
});

test("Fokus: nur die eigene Person ist in Liste und Zeitachse markiert, andere gedimmt", () => {
  const { ctx } = createApp();
  seedSelfPlan(ctx);
  ctx.setMyOwnerToken("me");
  ctx.renderEverything();
  const board = ctx.byId("#boardBody").innerHTML;
  const list = ctx.byId("#personListContainer").innerHTML;
  // Genau die eigene Karte (Berta) trägt die Markierung, keine andere.
  assert.equal((list.match(/person-card selected/g) || []).length, 1);
  // Die Zeitachse schaltet in den Fokus-Modus (dimmt die fremden Balken).
  assert.match(board, /gantt has-selection/);
  // Genau die zwei Balken (Hin + Rück) der eigenen Person sind markiert.
  assert.equal((board.match(/selected"/g) || []).length, 2);
});

test("Fokus: eigene unzugeteilte Person wird in der 'Nicht zugeteilt'-Leiste markiert", () => {
  const { ctx } = createApp();
  seedSelfPlan(ctx);
  // Doris ist unzugeteilt – sie zur eigenen Person machen.
  ctx.state.people[2].ownerToken = "me2";
  ctx.setMyOwnerToken("me2");
  ctx.renderEverything();
  const bar = ctx.byId("#unassignedBar").innerHTML;
  assert.match(bar, /unassigned-person selected/);
  // Doris hat beide Richtungen offen → zwei eigene Zeilen, beide markiert;
  // fremde Zeilen gibt es hier nicht.
  assert.equal((bar.match(/unassigned-person selected/g) || []).length, 2);
  assert.equal((bar.match(/unassigned-person"/g) || []).length, 0);
});

// ---------------------------------------------------------------------
//  Öffentlicher Verkehr (ÖV) als Zuteilungs-Option
// ---------------------------------------------------------------------
test("ÖV: die Auswahl im Formular bietet die Option 'Fährt mit dem ÖV' an", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.renderCarDropdowns();
  const hin = ctx.byId("#personCarHinSelect").innerHTML;
  assert.match(hin, new RegExp(`value="${ctx.OEV_VALUE}"`));
  assert.ok(hin.includes(ctx.OEV_LABEL), "ÖV-Beschriftung fehlt im Formular-Dropdown");
});

test("ÖV: die 'Nicht zugeteilt'-Leiste bietet ÖV an; wer ÖV wählt, ist nicht mehr offen", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.state.people = [
    { id: "p1", name: "Berta", travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: null, carIdRueck: null, pinnedHin: false, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderUnassignedBar();
  const before = ctx.byId("#unassignedBar").innerHTML;
  assert.ok(before.includes(ctx.OEV_LABEL), "ÖV-Option fehlt in der Nicht-zugeteilt-Leiste");
  // Beide Richtungen offen → zwei Zeilen.
  assert.equal((before.match(/unassigned-person/g) || []).length, 2);
  // ÖV für die Hinfahrt setzen: nur noch die Rückfahrt bleibt offen.
  ctx.state.people[0].carIdHin = ctx.OEV_VALUE;
  ctx.renderUnassignedBar();
  const after = ctx.byId("#unassignedBar").innerHTML;
  assert.equal((after.match(/unassigned-person/g) || []).length, 1);
});

test("ÖV: die Personen-Liste zeigt einen ÖV-Chip mit 'entfernen' statt eines Auto-Chips", () => {
  const { ctx } = createApp();
  ctx.state.cars = [{ id: "c1", name: "Bus", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20" }];
  ctx.state.people = [
    { id: "p1", name: "Berta", travelFrom: "2026-07-11", travelTo: "2026-07-13", carIdHin: ctx.OEV_VALUE, carIdRueck: null, pinnedHin: true, pinnedRueck: false, carWish: "" },
  ];
  ctx.renderPersonList();
  const html = ctx.byId("#personListContainer").innerHTML;
  assert.match(html, /chip oev/);
  assert.match(html, /assignPersonToCarLeg\('p1', 'hin', ''\)/);
});

// ---------------------------------------------------------------------
//  Fahrten-Kartenansicht (Runde 17): renderTripsView
// ---------------------------------------------------------------------

function seedTripsPlan(ctx) {
  ctx.state.cars = [
    { id: "c1", name: "Anna – Bus", totalSeats: 3, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Dora", driverRueck: "Dora" },
  ];
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c1", carIdRueck: "c1", canDrive: true, ownerToken: "" },
    { id: "p1", name: "Berta", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c1", carIdRueck: null, ownerToken: "tok-berta" },
  ];
}

test("renderTripsView: Karten je Richtung mit Fahrer:in, Personen und freien Plätzen", () => {
  const { ctx, document } = createApp();
  seedTripsPlan(ctx);
  ctx.renderTripsView();
  const html = document.querySelector("#tripsBody").innerHTML;
  assert.match(html, /Hinfahrt/);
  assert.match(html, /Rückfahrt/);
  assert.match(html, /Anna – Bus/);
  assert.match(html, /Fahrer:in: Dora/);
  assert.match(html, /data-person-id="p1"/);
  // Hinfahrt: 3 Plätze, Dora + Berta belegt → 1 frei; Rückfahrt: nur Dora → 2 frei.
  const freeSeats = (html.match(/class="seat free"/g) || []).length;
  assert.equal(freeSeats, 3);
  assert.match(html, /fährt am 12\.07\./);
  // Berta ist auf der Rückfahrt offen.
  assert.match(html, /Nicht zugeteilt \(1\)/);
  assert.match(html, /class="trip-person open[^"]*"[\s\S]*?data-person-id="p1" data-leg-key="rueck"/);
});

test("renderTripsView: eigene Person markiert die Karte als 'mine' und pinnt sie nach oben", () => {
  const { ctx, document } = createApp();
  seedTripsPlan(ctx);
  ctx.state.cars.push({ id: "c0", name: "AAA – Kombi", totalSeats: 2, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "", driverRueck: "" });
  ctx.setMyOwnerToken("tok-berta");
  ctx.renderTripsView();
  const html = document.querySelector("#tripsBody").innerHTML;
  assert.match(html, /trip-card mine/);
  assert.match(html, /Dein Auto/);
  // Trotz alphabetisch späterem Namen steht Bertas Auto (Anna – Bus) zuerst.
  const hinSection = html.split("Rückfahrt")[0];
  assert.ok(hinSection.indexOf("Anna – Bus") < hinSection.indexOf("AAA – Kombi"));
  // Berta selbst ist als "me" hervorgehoben.
  assert.match(html, /trip-person me[^"]*"[\s\S]*?data-person-id="p1"/);
});

test("renderTripsView: leerer Zustand zeigt Hinweis", () => {
  const { ctx, document } = createApp();
  ctx.state.cars = [];
  ctx.state.people = [];
  ctx.renderTripsView();
  assert.match(document.querySelector("#tripsBody").innerHTML, /Noch keine Fahrten/);
});

test("renderTripsView: ÖV-Reisende erscheinen im ÖV-Block, nicht als offen", () => {
  const { ctx, document } = createApp();
  seedTripsPlan(ctx);
  ctx.state.people.push({ id: "p2", name: "Carla", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "oev", carIdRueck: "oev", ownerToken: "" });
  ctx.renderTripsView();
  const html = document.querySelector("#tripsBody").innerHTML;
  assert.match(html, /Mit dem ÖV/);
  assert.match(html, /Carla/);
  // Carla ist versorgt – nur Berta (Rückfahrt) bleibt offen.
  assert.match(html, /Nicht zugeteilt \(1\)/);
});

// ---------------------------------------------------------------------
//  Zuteilungs-Auswahl (Runde 17): buildSeatPickerHtml / buildCarPickerHtml
// ---------------------------------------------------------------------

function seedPickerPlan(ctx) {
  ctx.state.cars = [
    { id: "c1", name: "Anna – Bus", totalSeats: 2, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Dora", driverRueck: "Dora" },
    { id: "c2", name: "Zoe – Kombi", totalSeats: 4, availableFrom: "2026-07-10", availableTo: "2026-07-20", driverHin: "Zoe", driverRueck: "Zoe" },
  ];
  ctx.state.people = [
    { id: "d", name: "Dora", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c1", carIdRueck: "c1", canDrive: true },
    { id: "z", name: "Zoe", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "c2", carIdRueck: "c2", canDrive: true },
    { id: "a", name: "Anna", travelFrom: "2026-07-13", travelTo: "2026-07-18", carIdHin: null, carIdRueck: null },
    { id: "b", name: "Berta", travelFrom: "2026-07-12", travelTo: "2026-07-18", carIdHin: "oev", carIdRueck: null },
  ];
}

test("buildSeatPickerHtml: Gründe deaktivieren, Hinweise für ÖV/anderes Auto, Fahrer:innen anderer Autos gesperrt", () => {
  const { ctx } = createApp();
  seedPickerPlan(ctx);
  const html = ctx.buildSeatPickerHtml(ctx.state.cars[0], "hin");
  // Dora sitzt schon in c1 → taucht nicht auf.
  assert.ok(!html.includes('data-pick-person="d"'));
  // Anna reist am 13., c1 fährt (Dora) am 12. → deaktiviert mit Fahrttag-Grund.
  assert.match(html, /data-pick-person="a"[\s\S]*?disabled[\s\S]*?fährt am 12\.07\./);
  // Berta (ÖV) ist wählbar mit ÖV-Hinweis.
  assert.match(html, /data-pick-person="b"\n\s*>Berta[\s\S]*?ÖV/);
  assert.ok(!/data-pick-person="b"[^>]*disabled/.test(html));
  // Zoe fährt c2 auf der Hinfahrt → in c1 gesperrt.
  assert.match(html, /data-pick-person="z"[\s\S]*?disabled[\s\S]*?fährt Zoe/);
});

test("buildCarPickerHtml: aktuelle Wahl markiert und wählbar, ÖV vorhanden, volle Autos deaktiviert", () => {
  const { ctx } = createApp();
  seedPickerPlan(ctx);
  // Berta auf c1-Rückfahrt setzen und c1 damit voll machen (2 Plätze: Dora+Berta).
  ctx.state.people.find((p) => p.id === "b").carIdRueck = "c1";
  const berta = ctx.state.people.find((p) => p.id === "b");
  const html = ctx.buildCarPickerHtml(berta, "rueck");
  // "keine Zuteilung" und ÖV stehen zur Wahl.
  assert.match(html, /data-pick-car=""/);
  assert.match(html, /data-pick-car="oev"/);
  // Aktuelle Wahl (c1) markiert (✓) und trotz "voll" NICHT deaktiviert.
  assert.match(html, /data-pick-car="c1"\n\s*>Anna – Bus ✓/);
  assert.ok(!/data-pick-car="c1"[^>]*disabled/.test(html));
  // c2 hat Platz und passenden Fahrttag (Zoe reist am 18.) → wählbar.
  assert.ok(!/data-pick-car="c2"[^>]*disabled/.test(html));
});

test("buildCarPickerHtml: Fahrer:in ist auf ihrer Richtung überall sonst gesperrt (inkl. ÖV)", () => {
  const { ctx } = createApp();
  seedPickerPlan(ctx);
  const zoe = ctx.state.people.find((p) => p.id === "z");
  const html = ctx.buildCarPickerHtml(zoe, "hin");
  // Eigenes Auto wählbar; fremdes Auto und ÖV gesperrt ("fährt selbst").
  assert.ok(!/data-pick-car="c2"[^>]*disabled/.test(html));
  assert.match(html, /data-pick-car="c1"[\s\S]*?disabled/);
  assert.match(html, /data-pick-car="oev" disabled/);
  assert.match(html, /fährt selbst/);
});
