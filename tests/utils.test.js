"use strict";

// Tests für js/utils.js – generische Helfer ohne Fachlogik.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("./harness");

test("generateId liefert nicht-leere Strings und praktisch keine Duplikate", () => {
  const { ctx } = createApp();
  const ids = new Set();
  for (let i = 0; i < 1000; i++) {
    const id = ctx.generateId();
    assert.equal(typeof id, "string");
    assert.ok(id.length > 0);
    ids.add(id);
  }
  // Bei 1000 IDs erwarten wir so gut wie keine Kollisionen.
  assert.ok(ids.size > 995, `zu viele Duplikate: ${1000 - ids.size}`);
});

test("dateToMs: gültiges Datum → Zahl, leerer String → NaN", () => {
  const { ctx } = createApp();
  assert.equal(ctx.dateToMs("2026-07-16"), new Date("2026-07-16").getTime());
  assert.ok(Number.isNaN(ctx.dateToMs("")));
});

test("escapeHtml entschärft alle gefährlichen Zeichen", () => {
  const { ctx } = createApp();
  assert.equal(ctx.escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  assert.equal(ctx.escapeHtml("harmlos"), "harmlos");
  // Auch Nicht-Strings werden robust behandelt.
  assert.equal(ctx.escapeHtml(42), "42");
});

test("csvField: quotet nur bei Trenner, Anführungszeichen oder Zeilenumbruch", () => {
  const { ctx } = createApp();
  assert.equal(ctx.csvField("Anna"), "Anna");
  assert.equal(ctx.csvField(5), "5");
  assert.equal(ctx.csvField("", ";"), "");
  assert.equal(ctx.csvField(null), "");
  // Trennzeichen im Feld → in Anführungszeichen setzen.
  assert.equal(ctx.csvField("a;b", ";"), '"a;b"');
  // Enthaltene Anführungszeichen verdoppeln.
  assert.equal(ctx.csvField('sagt "hallo"', ";"), '"sagt ""hallo"""');
  // Zeilenumbruch → quoten.
  assert.equal(ctx.csvField("Zeile1\nZeile2", ";"), '"Zeile1\nZeile2"');
});

test("formatShortDate: ISO → TT.MM. mit führenden Nullen", () => {
  const { ctx } = createApp();
  assert.equal(ctx.formatShortDate("2026-07-05"), "05.07.");
  assert.equal(ctx.formatShortDate("2026-12-31"), "31.12.");
  assert.equal(ctx.formatShortDate(""), "?");
});

test("formatShortDate: reines ISO-Datum wird UTC-konsistent gelesen (kein Tag-Versatz)", () => {
  const { ctx } = createApp();
  // ISO-Datumsstrings parsen als UTC-Mitternacht. formatShortDate muss dieselbe
  // (UTC-)Zeitbasis wie formatSwissDate nutzen, sonst zeigt eine Zeitzone hinter
  // UTC den Vortag an. Der Tag/Monat-Teil muss daher übereinstimmen.
  assert.equal(ctx.formatShortDate("2026-07-16"), "16.07.");
  assert.equal(ctx.formatShortDate("2026-01-01"), "01.01.");
  assert.equal(
    ctx.formatShortDate("2026-07-16"),
    ctx.formatSwissDate("2026-07-16").slice(0, 6),
  );
});

test("formatDateRange: vollständig vs. unvollständig", () => {
  const { ctx } = createApp();
  assert.equal(ctx.formatDateRange("2026-07-10", "2026-07-12"), "10.07. → 12.07.");
  assert.equal(ctx.formatDateRange("", "2026-07-12"), "kein Zeitfenster");
  assert.equal(ctx.formatDateRange("2026-07-10", ""), "kein Zeitfenster");
});

test("formatSwissDate: ISO → TT.MM.JJJJ mit Punkten", () => {
  const { ctx } = createApp();
  assert.equal(ctx.formatSwissDate("2026-07-05"), "05.07.2026");
  assert.equal(ctx.formatSwissDate("2026-12-31"), "31.12.2026");
  assert.equal(ctx.formatSwissDate(""), "?");
});

test("showToast schreibt Text und Klasse in das Toast-Element", () => {
  const { ctx, document } = createApp();
  ctx.showToast("Gespeichert");
  const toast = document.querySelector("#toast");
  assert.equal(toast.textContent, "Gespeichert");
  assert.equal(toast.className, "show");

  ctx.showToast("Fehler", true);
  assert.equal(toast.className, "show warn");
});
