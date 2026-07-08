"use strict";

// Tests für server.js – SQLite-Persistenz, JSON-API und Live-Broadcast.
// Nutzt nur Node-Bausteine: node:test, node:http, global fetch, node:sqlite.

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const { createServer, initDb, readState, replaceState, backupDatabase, pruneBackups, listFeedback, addFeedback, deleteFeedback } = require("../server");

/** Legt einen frischen, temporären DB-Pfad an (pro Test isoliert). */
function tempDbPath() {
  return path.join(os.tmpdir(), `fahrtenplan-test-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`);
}

/** Startet den Server auf einem freien Port und liefert Basis-URL + Aufräumer. */
function startServer() {
  const dbPath = tempDbPath();
  const app = createServer({ dbPath, staticDir: path.join(__dirname, "..") });
  return new Promise((resolve) => {
    app.server.listen(0, "127.0.0.1", () => {
      const { port } = app.server.address();
      resolve({
        base: `http://127.0.0.1:${port}`,
        stop: () => {
          app.close();
          try {
            fs.rmSync(dbPath, { force: true });
          } catch {
            // Windows gibt die Datei manchmal erst verzögert frei – die
            // Temp-Datei aufzuräumen ist nur „nice to have".
          }
        },
      });
    });
  });
}

// ---------------------------------------------------------------------
//  Reine Datenbank-Funktionen (ohne HTTP)
// ---------------------------------------------------------------------

test("replaceState + readState: Fahrzeuge und Personen überstehen den Umweg über SQLite", () => {
  const db = initDb(":memory:");
  replaceState(db, {
    cars: [{ id: "c1", name: "Bus", totalSeats: 7, availableFrom: "2026-07-10", availableTo: "2026-07-13", driver: "Lea", comment: "Dachträger" }],
    people: [{ id: "p1", name: "Anna", travelFrom: "2026-07-10", travelTo: "2026-07-12", carIdHin: "c1", carIdRueck: "c1", pinnedHin: true, pinnedRueck: false, carWish: "" }],
  });

  const state = readState(db);
  assert.equal(state.cars.length, 1);
  // Alte Einzel-Fahrer:in (driver) wird auf beide Richtungen übernommen.
  assert.equal(state.cars[0].driverHin, "Lea");
  assert.equal(state.cars[0].driverRueck, "Lea");
  assert.equal(state.cars[0].totalSeats, 7);
  assert.equal(state.people[0].carIdHin, "c1");
  assert.equal(state.people[0].carIdRueck, "c1");
  assert.equal(state.people[0].pinnedHin, true, "pinnedHin kommt als Boolean zurück");
  assert.equal(state.people[0].pinnedRueck, false, "pinnedRueck kommt als Boolean zurück");
  db.close();
});

test("replaceState: alte Einzel-Zuteilung (carId/isPinned) wird auf beide Fahrten übernommen", () => {
  const db = initDb(":memory:");
  replaceState(db, {
    cars: [{ id: "c1", name: "Bus", totalSeats: 5 }],
    people: [{ id: "p1", name: "Anna", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: "c1", isPinned: true, carWish: "" }],
  });
  const state = readState(db);
  assert.equal(state.people[0].carIdHin, "c1", "Hinfahrt aus Alt-Feld");
  assert.equal(state.people[0].carIdRueck, "c1", "Rückfahrt aus Alt-Feld");
  assert.equal(state.people[0].pinnedHin, true);
  assert.equal(state.people[0].pinnedRueck, true);
  db.close();
});

test("replaceState + readState: canDrive überlebt den Umweg über SQLite", () => {
  const db = initDb(":memory:");
  replaceState(db, {
    cars: [],
    people: [
      { id: "p1", name: "Fahrerin", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: null, isPinned: false, canDrive: true, carWish: "" },
      { id: "p2", name: "Mitfahrer", travelFrom: "2026-07-10", travelTo: "2026-07-12", carId: null, isPinned: false, canDrive: false, carWish: "" },
    ],
  });

  const state = readState(db);
  const fahrerin  = state.people.find((p) => p.name === "Fahrerin");
  const mitfahrer = state.people.find((p) => p.name === "Mitfahrer");
  assert.equal(fahrerin.canDrive, true, "canDrive kommt als true zurück");
  assert.equal(mitfahrer.canDrive, false, "canDrive kommt als false zurück");
  db.close();
});

test("replaceState ersetzt vollständig (keine Reste vom vorherigen Stand)", () => {
  const db = initDb(":memory:");
  replaceState(db, { cars: [{ id: "a", name: "A" }], people: [] });
  replaceState(db, { cars: [{ id: "b", name: "B" }], people: [] });
  const state = readState(db);
  assert.equal(state.cars.length, 1);
  assert.equal(state.cars[0].id, "b");
  db.close();
});

test("readState behält die Reihenfolge (ord)", () => {
  const db = initDb(":memory:");
  replaceState(db, {
    cars: [],
    people: [{ id: "p1", name: "Erste" }, { id: "p2", name: "Zweite" }, { id: "p3", name: "Dritte" }],
  });
  const names = readState(db).people.map((p) => p.name);
  assert.deepEqual(names, ["Erste", "Zweite", "Dritte"]);
  db.close();
});

// ---------------------------------------------------------------------
//  HTTP-API
// ---------------------------------------------------------------------

test("GET /api/state liefert anfangs einen leeren Plan", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/api/state`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.cars, []);
    assert.deepEqual(body.people, []);
  } finally {
    srv.stop();
  }
});

test("POST /api/state speichert und ein erneutes GET liefert die Daten", async () => {
  const srv = await startServer();
  try {
    const post = await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Bus", totalSeats: 5 }], people: [{ id: "p1", name: "Anna" }] }),
    });
    assert.equal(post.status, 200);
    const postBody = await post.json();
    assert.equal(postBody.ok, true);
    assert.ok(postBody.version >= 1, "Version wird hochgezählt");

    const get = await fetch(`${srv.base}/api/state`);
    const state = await get.json();
    assert.equal(state.cars[0].name, "Bus");
    assert.equal(state.people[0].name, "Anna");
  } finally {
    srv.stop();
  }
});

test("POST /api/state mit veraltetem ?base= → 409, Stand bleibt unverändert", async () => {
  const srv = await startServer();
  try {
    // Erste Speicherung → Version 1.
    const first = await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Original", totalSeats: 5 }], people: [] }),
    });
    const v1 = (await first.json()).version;

    // Speicherung mit veralteter base (0) → Konflikt, keine Überschreibung.
    const stale = await fetch(`${srv.base}/api/state?base=0`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Überschrieben", totalSeats: 5 }], people: [] }),
    });
    assert.equal(stale.status, 409, "veraltete base wird abgelehnt");
    const staleBody = await stale.json();
    assert.equal(staleBody.conflict, true);

    const afterStale = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(afterStale.cars[0].name, "Original", "Stand wurde NICHT überschrieben");
    assert.equal(afterStale.version, v1, "Version unverändert nach Konflikt");

    // Speicherung mit korrekter base → geht durch, Version steigt.
    const ok = await fetch(`${srv.base}/api/state?base=${v1}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Neu", totalSeats: 5 }], people: [] }),
    });
    assert.equal(ok.status, 200);
    assert.ok((await ok.json()).version > v1, "Version steigt bei passender base");
  } finally {
    srv.stop();
  }
});

test("POST /api/state mit ?client= meldet den Editor bei GET zurück", async () => {
  const srv = await startServer();
  try {
    await fetch(`${srv.base}/api/state?client=browser-42`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [], people: [] }),
    });
    const state = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(state.editor, "browser-42", "der zuletzt speichernde Client wird gemeldet");
  } finally {
    srv.stop();
  }
});

test("POST /api/state mit kaputtem JSON → 400, kein Absturz", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{das ist kein json",
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.ok, false);
  } finally {
    srv.stop();
  }
});

test("GET / liefert die HTML-Seite aus", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/);
    const html = await res.text();
    assert.match(html, /Fahrtenplaner|fahrtenplaner\.css/i);
  } finally {
    srv.stop();
  }
});

test("server.js selbst wird NICHT ausgeliefert (Positivliste)", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/server.js`);
    assert.equal(res.status, 404, "Serverquelltext ist nicht abrufbar");

    const pkg = await fetch(`${srv.base}/package.json`);
    assert.equal(pkg.status, 404, "package.json ist nicht abrufbar");

    const css = await fetch(`${srv.base}/fahrtenplaner.css`);
    assert.equal(css.status, 200, "erlaubte Datei wird ausgeliefert");
  } finally {
    srv.stop();
  }
});

test("Wurzel / liefert die Startseite (index.html oder fahrtenplaner.html)", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/`);
    assert.equal(res.status, 200, "die Startseite wird ausgeliefert");
    const html = await res.text();
    assert.ok(/<html/i.test(html), "es ist eine HTML-Seite");
  } finally {
    srv.stop();
  }
});

// ---------------------------------------------------------------------
//  Live-Sync über Server-Sent-Events
// ---------------------------------------------------------------------

test("SSE: nach einem POST erhalten verbundene Clients den neuen Stand", async () => {
  const srv = await startServer();

  // Ersten "data:"-Block aus dem SSE-Strom lesen, der NACH connectDone kommt.
  function waitForBroadcast(onConnected) {
    return new Promise((resolve, reject) => {
      const url = new URL(`${srv.base}/api/events`);
      const req = http.get(
        { hostname: url.hostname, port: url.port, path: url.pathname, headers: { Accept: "text/event-stream" } },
        (res) => {
          let buffer = "";
          let sawInitial = false;
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            buffer += chunk;
            let index;
            while ((index = buffer.indexOf("\n\n")) !== -1) {
              const rawEvent = buffer.slice(0, index);
              buffer = buffer.slice(index + 2);
              const dataLine = rawEvent.split("\n").find((line) => line.startsWith("data:"));
              if (!dataLine) continue;
              const payload = JSON.parse(dataLine.slice(5).trim());
              if (!sawInitial) {
                // Das ist der initiale Stand direkt nach dem Verbinden.
                sawInitial = true;
                onConnected();
              } else {
                req.destroy();
                resolve(payload);
                return;
              }
            }
          });
          res.on("error", reject);
        }
      );
      req.on("error", reject);
      setTimeout(() => {
        req.destroy();
        reject(new Error("SSE-Timeout"));
      }, 4000);
    });
  }

  try {
    const broadcast = await waitForBroadcast(() => {
      // Sobald wir verbunden sind: eine Änderung posten.
      fetch(`${srv.base}/api/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cars: [{ id: "cX", name: "Live-Bus" }], people: [] }),
      }).catch(() => {});
    });

    assert.equal(broadcast.cars[0].name, "Live-Bus", "die Änderung kam live an");
    assert.ok(broadcast.version >= 1);
    assert.ok(!broadcast.quiet, "eine normale Änderung ist nicht 'leise'");
  } finally {
    srv.stop();
  }
});

test("SSE: eine ?quiet=1-Änderung wird als leise markiert", async () => {
  const srv = await startServer();

  function firstBroadcastAfter(onConnected) {
    return new Promise((resolve, reject) => {
      const url = new URL(`${srv.base}/api/events`);
      const req = http.get(
        { hostname: url.hostname, port: url.port, path: url.pathname, headers: { Accept: "text/event-stream" } },
        (res) => {
          let buffer = "";
          let sawInitial = false;
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            buffer += chunk;
            let index;
            while ((index = buffer.indexOf("\n\n")) !== -1) {
              const rawEvent = buffer.slice(0, index);
              buffer = buffer.slice(index + 2);
              const dataLine = rawEvent.split("\n").find((line) => line.startsWith("data:"));
              if (!dataLine) continue;
              const payload = JSON.parse(dataLine.slice(5).trim());
              if (!sawInitial) { sawInitial = true; onConnected(); }
              else { req.destroy(); resolve(payload); return; }
            }
          });
          res.on("error", reject);
        }
      );
      req.on("error", reject);
      setTimeout(() => { req.destroy(); reject(new Error("SSE-Timeout")); }, 4000);
    });
  }

  try {
    const broadcast = await firstBroadcastAfter(() => {
      fetch(`${srv.base}/api/state?quiet=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cars: [], people: [{ id: "p1", name: "Leise" }] }),
      }).catch(() => {});
    });
    assert.equal(broadcast.quiet, true, "die leise Änderung ist als quiet markiert");
  } finally {
    srv.stop();
  }
});

// ---------------------------------------------------------------------
//  Sicherung (Backup)
// ---------------------------------------------------------------------

test("backupDatabase legt eine benutzbare Kopie im backups-Ordner an", async () => {
  const dir = path.join(os.tmpdir(), `bk-test-${process.pid}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, "fahrtenplan.sqlite");
  const db = initDb(dbPath);
  replaceState(db, { cars: [{ id: "c1", name: "Bus", totalSeats: 5 }], people: [] });

  const target = await backupDatabase(db, dbPath);
  try {
    assert.ok(target, "es wurde ein Pfad zurückgegeben");
    assert.equal(path.basename(path.dirname(target)), "backups");
    assert.ok(fs.existsSync(target), "Sicherungsdatei existiert");

    // Die Kopie muss die Daten enthalten und lesbar sein.
    const copyDb = initDb(target);
    const copyState = readState(copyDb);
    assert.equal(copyState.cars[0].name, "Bus");
    copyDb.close();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("backupDatabase macht bei :memory: nichts (nichts zu sichern)", async () => {
  const db = initDb(":memory:");
  const result = await backupDatabase(db, ":memory:");
  assert.equal(result, null);
  db.close();
});

test("POST /api/state legt nach der Eingabe automatisch eine Sicherung an", async () => {
  const dir = path.join(os.tmpdir(), `bk-onchange-${process.pid}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, "fahrtenplan.sqlite");
  // Drossel auf 0 → jede Eingabe sichert sofort.
  const app = createServer({ dbPath, staticDir: path.join(__dirname, ".."), changeBackupThrottleMs: 0 });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const uniqueName = "Sicherungstest-" + Math.random().toString(36).slice(2);

  try {
    const res = await fetch(`${base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [], people: [{ id: "p1", name: uniqueName, travelFrom: "2026-07-11", travelTo: "2026-07-15" }] }),
    });
    assert.equal(res.status, 200);

    // Die Sicherung entsteht asynchron – kurz darauf warten und prüfen, dass
    // eine Sicherungsdatei den gerade eingegebenen Namen enthält.
    const backupsDir = path.join(dir, "backups");
    let found = false;
    for (let attempt = 0; attempt < 40 && !found; attempt++) {
      await new Promise((r) => setTimeout(r, 50));
      let files = [];
      try { files = fs.readdirSync(backupsDir).filter((f) => f.endsWith(".sqlite")); } catch { /* noch nicht da */ }
      for (const file of files) {
        try {
          const copy = initDb(path.join(backupsDir, file));
          const contained = readState(copy).people.some((p) => p.name === uniqueName);
          copy.close();
          if (contained) { found = true; break; }
        } catch { /* Datei evtl. noch im Schreibvorgang */ }
      }
    }
    assert.ok(found, "eine Sicherung enthält die frisch eingegebenen Daten");
  } finally {
    app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneBackups behält nur die neuesten N Sicherungen", () => {
  const dir = path.join(os.tmpdir(), `bk-prune-${process.pid}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  try {
    // Zeitlich aufsteigende Namen anlegen.
    const names = [
      "fahrtenplan-2026-07-03T20-00-00.sqlite",
      "fahrtenplan-2026-07-03T21-00-00.sqlite",
      "fahrtenplan-2026-07-03T22-00-00.sqlite",
      "fahrtenplan-2026-07-03T23-00-00.sqlite",
    ];
    for (const name of names) fs.writeFileSync(path.join(dir, name), "x");

    pruneBackups(dir, "fahrtenplan", 2);

    const remaining = fs.readdirSync(dir).sort();
    assert.deepEqual(remaining, [
      "fahrtenplan-2026-07-03T22-00-00.sqlite",
      "fahrtenplan-2026-07-03T23-00-00.sqlite",
    ], "die zwei ältesten wurden gelöscht");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneBackups prunt Änderungs-Sicherungen (-chg-) getrennt von den vollen", () => {
  const dir = path.join(os.tmpdir(), `bk-prune-chg-${process.pid}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  try {
    // 3 volle + 2 Änderungs-Sicherungen anlegen.
    const full = [
      "fahrtenplan-2026-07-03T20-00-00.sqlite",
      "fahrtenplan-2026-07-03T21-00-00.sqlite",
      "fahrtenplan-2026-07-03T22-00-00.sqlite",
    ];
    const change = [
      "fahrtenplan-chg-2026-07-03T20-30-00.sqlite",
      "fahrtenplan-chg-2026-07-03T21-30-00.sqlite",
    ];
    for (const name of [...full, ...change]) fs.writeFileSync(path.join(dir, name), "x");

    // Volle auf 1 begrenzen; die Änderungs-Sicherungen (unter ihrem eigenen,
    // grossen Limit) bleiben davon unberührt.
    pruneBackups(dir, "fahrtenplan", 1);

    const remaining = fs.readdirSync(dir).sort();
    assert.deepEqual(remaining, [
      "fahrtenplan-2026-07-03T22-00-00.sqlite", // neueste volle bleibt
      "fahrtenplan-chg-2026-07-03T20-30-00.sqlite", // beide -chg- bleiben
      "fahrtenplan-chg-2026-07-03T21-30-00.sqlite",
    ], "nur die vollen wurden auf 1 gestutzt, die -chg- blieben erhalten");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------
//  Feedback
// ---------------------------------------------------------------------

test("addFeedback + listFeedback: Rückmeldung übersteht den Umweg über SQLite", () => {
  const db = initDb(":memory:");
  addFeedback(db, "  Tolle App!  ", "  Lea  ");
  const list = listFeedback(db);
  assert.equal(list.length, 1);
  assert.equal(list[0].message, "Tolle App!", "Nachricht wird getrimmt");
  assert.equal(list[0].author, "Lea", "Name wird getrimmt");
  assert.ok(list[0].createdAt, "Zeitstempel wird gesetzt");
  db.close();
});

test("addFeedback lehnt leere Nachrichten ab", () => {
  const db = initDb(":memory:");
  assert.throws(() => addFeedback(db, "   ", "Lea"));
  assert.equal(listFeedback(db).length, 0);
  db.close();
});

test("listFeedback liefert neueste Rückmeldung zuerst", () => {
  const db = initDb(":memory:");
  addFeedback(db, "erste", "A");
  addFeedback(db, "zweite", "B");
  const list = listFeedback(db);
  assert.equal(list[0].message, "zweite", "neueste zuerst");
  db.close();
});

test("Feedback bleibt bei replaceState (Plan-Ersatz) erhalten", () => {
  const db = initDb(":memory:");
  addFeedback(db, "bleibt bestehen", "Lea");
  replaceState(db, { cars: [{ id: "c1", name: "Bus" }], people: [] });
  assert.equal(listFeedback(db).length, 1, "Feedback wird nicht vom Plan-Ersatz gelöscht");
  db.close();
});

test("POST /api/feedback speichert, GET /api/feedback liefert die Liste", async () => {
  const srv = await startServer();
  try {
    const post = await fetch(`${srv.base}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Bitte dunklen Modus behalten", author: "Sam" }),
    });
    assert.equal(post.status, 200);
    assert.equal((await post.json()).ok, true);

    const get = await fetch(`${srv.base}/api/feedback`);
    const body = await get.json();
    assert.equal(body.feedback.length, 1);
    assert.equal(body.feedback[0].message, "Bitte dunklen Modus behalten");
    assert.equal(body.feedback[0].author, "Sam");
  } finally {
    srv.stop();
  }
});

test("POST /api/feedback mit leerer Nachricht → 400", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "   " }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).ok, false);
  } finally {
    srv.stop();
  }
});

test("deleteFeedback entfernt genau einen Eintrag", () => {
  const db = initDb(":memory:");
  const a = addFeedback(db, "eins", "A");
  addFeedback(db, "zwei", "B");
  deleteFeedback(db, a.id);
  const list = listFeedback(db);
  assert.equal(list.length, 1);
  assert.equal(list[0].message, "zwei");
  db.close();
});

test("DELETE /api/feedback löscht eine Rückmeldung", async () => {
  const srv = await startServer();
  try {
    const post = await fetch(`${srv.base}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "zu löschen" }),
    });
    const id = (await post.json()).entry.id;

    const del = await fetch(`${srv.base}/api/feedback`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    assert.equal(del.status, 200);

    const list = (await (await fetch(`${srv.base}/api/feedback`)).json()).feedback;
    assert.equal(list.length, 0, "Eintrag ist entfernt");
  } finally {
    srv.stop();
  }
});

// ---------------------------------------------------------------------
//  Robustheit: SSE-quiet beim Verbinden & backup-Nebenläufigkeit
// ---------------------------------------------------------------------

/** Liest den INITIALEN "data:"-Block einer frischen SSE-Verbindung. */
function firstSseMessage(base) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${base}/api/events`);
    const req = http.get(
      { hostname: url.hostname, port: url.port, path: url.pathname, headers: { Accept: "text/event-stream" } },
      (res) => {
        let buffer = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          buffer += chunk;
          const index = buffer.indexOf("\n\n");
          if (index === -1) return;
          const rawEvent = buffer.slice(0, index);
          const dataLine = rawEvent.split("\n").find((line) => line.startsWith("data:"));
          if (!dataLine) return;
          req.destroy();
          resolve(JSON.parse(dataLine.slice(5).trim()));
        });
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    setTimeout(() => { req.destroy(); reject(new Error("SSE-Timeout")); }, 4000);
  });
}

test("SSE: eine FRISCHE Verbindung nach ?quiet=1 sendet quiet:true im ersten Block (S3)", async () => {
  const srv = await startServer();
  try {
    // Eine leise Änderung speichern, BEVOR verbunden wird.
    const post = await fetch(`${srv.base}/api/state?quiet=1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [], people: [{ id: "p1", name: "Leise" }] }),
    });
    assert.equal(post.status, 200);

    // Erst JETZT verbinden: der initiale Block muss quiet:true widerspiegeln,
    // damit ein reconnectender Client die leise Änderung nicht als echte
    // Fremdänderung wertet (und seinen Undo-Verlauf verwirft).
    const initial = await firstSseMessage(srv.base);
    assert.equal(initial.quiet, true, "initialer SSE-Block spiegelt lastQuiet wider");
    assert.equal(initial.people[0].name, "Leise", "und trägt den aktuellen Stand");
  } finally {
    srv.stop();
  }
});

test("SSE: eine FRISCHE Verbindung nach normaler Änderung sendet quiet:false", async () => {
  const srv = await startServer();
  try {
    await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Bus" }], people: [] }),
    });
    const initial = await firstSseMessage(srv.base);
    assert.equal(initial.quiet, false, "normale Änderung ist im initialen Block nicht leise");
  } finally {
    srv.stop();
  }
});

test("POST /api/state?backup=1: zwei nebenläufige Schreibvorgänge auf dieselbe base → genau einer gewinnt, einer bekommt 409 (S2)", async () => {
  const srv = await startServer();
  try {
    // Ausgangsstand → Version 1.
    const first = await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Start" }], people: [] }),
    });
    const v1 = (await first.json()).version;

    // Zwei ?backup=1-Schreibvorgänge, beide auf base=v1 aufbauend, gleichzeitig
    // abschicken. Das await auf die Sicherung darf die Versionsprüfung NICHT
    // umgehen: genau einer darf durchkommen, der andere muss 409 erhalten.
    const [a, b] = await Promise.all([
      fetch(`${srv.base}/api/state?backup=1&base=${v1}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cars: [{ id: "c1", name: "A" }], people: [] }),
      }),
      fetch(`${srv.base}/api/state?backup=1&base=${v1}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cars: [{ id: "c1", name: "B" }], people: [] }),
      }),
    ]);

    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409], "genau einer gewinnt, der andere kollidiert");

    // Der Gewinner-Stand steht konsistent in der DB (keine stille Vermischung).
    const afterState = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(afterState.version, v1 + 1, "die Version stieg nur um genau eins");
    assert.ok(["A", "B"].includes(afterState.cars[0].name), "einer der beiden Schreibvorgänge gewann sauber");
  } finally {
    srv.stop();
  }
});

test("POST /api/state?backup=1 mit inzwischen veralteter base → 409 (S2, deterministisch)", async () => {
  const srv = await startServer();
  try {
    const first = await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Start" }], people: [] }),
    });
    const v1 = (await first.json()).version;

    // Jemand anderes speichert dazwischen → Version steigt.
    await fetch(`${srv.base}/api/state?base=${v1}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Fremd" }], people: [] }),
    });

    // Nun ein ?backup=1-Schreibvorgang mit veralteter base → muss 409 sein.
    const stale = await fetch(`${srv.base}/api/state?backup=1&base=${v1}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Überschrieben" }], people: [] }),
    });
    assert.equal(stale.status, 409, "veraltete base wird auch mit ?backup=1 abgelehnt");

    const afterState = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(afterState.cars[0].name, "Fremd", "der fremde Stand blieb erhalten");
  } finally {
    srv.stop();
  }
});

// ---------------------------------------------------------------------
//  Admin-Endpunkte: Sicherung anlegen / auflisten / wiederherstellen
// ---------------------------------------------------------------------

test("POST /api/backup legt eine Sicherung an, GET /api/backups listet sie, POST /api/restore stellt sie wieder her", async () => {
  const srv = await startServer();
  try {
    // 1) Stand "Alpha" speichern.
    await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c1", name: "Alpha" }], people: [{ id: "p1", name: "Anna" }] }),
    });

    // 2) Sicherung dieses Standes anlegen.
    const backupRes = await fetch(`${srv.base}/api/backup`, { method: "POST" });
    assert.equal(backupRes.status, 200, "Sicherung wird angelegt");
    const backupBody = await backupRes.json();
    assert.equal(backupBody.ok, true);
    assert.ok(backupBody.file, "eine Sicherungsdatei wird gemeldet");

    // 3) Liste enthält die neue Sicherung.
    const listRes = await fetch(`${srv.base}/api/backups`);
    assert.equal(listRes.status, 200);
    const backups = (await listRes.json()).backups;
    assert.ok(Array.isArray(backups) && backups.length >= 1, "Sicherungen werden aufgelistet");
    assert.ok(backups.some((b) => b.file === backupBody.file), "die eben angelegte Sicherung ist in der Liste");

    // 4) Stand nachträglich auf "Beta" ändern.
    await fetch(`${srv.base}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cars: [{ id: "c2", name: "Beta" }], people: [] }),
    });
    const beforeRestore = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(beforeRestore.cars[0].name, "Beta", "Zwischenstand ist Beta");

    // 5) Die "Alpha"-Sicherung wiederherstellen.
    const restoreRes = await fetch(`${srv.base}/api/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: backupBody.file }),
    });
    assert.equal(restoreRes.status, 200, "Wiederherstellung erfolgreich");
    assert.equal((await restoreRes.json()).ok, true);

    // 6) GET /api/state spiegelt den wiederhergestellten "Alpha"-Stand.
    const afterRestore = await (await fetch(`${srv.base}/api/state`)).json();
    assert.equal(afterRestore.cars[0].name, "Alpha", "Stand ist auf Alpha wiederhergestellt");
    assert.equal(afterRestore.people[0].name, "Anna", "auch die Personen sind wiederhergestellt");
  } finally {
    srv.stop();
  }
});

// ---------------------------------------------------------------------
//  Passwort-Gate
// ---------------------------------------------------------------------

/** Startet den Server mit gesetztem Passwort (In-Memory-DB, keine Sicherungen). */
function startServerWithAuth(password) {
  const app = createServer({ dbPath: ":memory:", staticDir: path.join(__dirname, ".."), password });
  return new Promise((resolve) => {
    app.server.listen(0, "127.0.0.1", () => {
      const { port } = app.server.address();
      resolve({
        base: `http://127.0.0.1:${port}`,
        stop: () => app.close(),
      });
    });
  });
}

test("ohne Passwort ist die API weiterhin offen erreichbar", async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.base}/api/state`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.authEnabled, false, "ohne Passwort meldet der Server authEnabled=false");
  } finally {
    srv.stop();
  }
});

test("mit Passwort: API ohne Anmeldung liefert 401", async () => {
  const srv = await startServerWithAuth("geheim123");
  try {
    const res = await fetch(`${srv.base}/api/state`);
    assert.equal(res.status, 401);
  } finally {
    srv.stop();
  }
});

test("mit Passwort: Browser-Seitenaufruf zeigt die Anmeldeseite", async () => {
  const srv = await startServerWithAuth("geheim123");
  try {
    const res = await fetch(`${srv.base}/`, { headers: { Accept: "text/html" } });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes("Anmelden"), "die Anmeldeseite wird ausgeliefert");
  } finally {
    srv.stop();
  }
});

test("falsches Passwort wird abgelehnt (401, kein Cookie)", async () => {
  const srv = await startServerWithAuth("geheim123");
  try {
    const res = await fetch(`${srv.base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "falsch" }),
    });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("set-cookie"), null);
  } finally {
    srv.stop();
  }
});

test("richtiges Passwort: Cookie freigeben, danach API erreichbar", async () => {
  const srv = await startServerWithAuth("geheim123");
  try {
    const login = await fetch(`${srv.base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "geheim123" }),
    });
    assert.equal(login.status, 200);
    const setCookie = login.headers.get("set-cookie");
    assert.ok(setCookie && setCookie.includes("fp_auth="), "Anmelde-Cookie gesetzt");
    assert.ok(setCookie.includes("HttpOnly"), "Cookie ist HttpOnly");

    // Cookie extrahieren und für den Folge-Request mitschicken.
    const cookie = setCookie.split(";")[0];
    const res = await fetch(`${srv.base}/api/state`, { headers: { Cookie: cookie } });
    assert.equal(res.status, 200, "mit gültigem Cookie ist die API offen");
    const body = await res.json();
    assert.ok(Array.isArray(body.cars));
    assert.equal(body.authEnabled, true, "mit Passwort meldet der Server authEnabled=true");
  } finally {
    srv.stop();
  }
});

test("Abmelden löscht das Cookie (Max-Age=0)", async () => {
  const srv = await startServerWithAuth("geheim123");
  try {
    const res = await fetch(`${srv.base}/api/logout`, { method: "POST" });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie.includes("Max-Age=0"), "Cookie wird geleert");
  } finally {
    srv.stop();
  }
});

test("statische Dateien kommen mit Cache-Control: no-cache (kein Stale-JS nach Deploy)", async () => {
  const { base, stop } = await startServer();
  try {
    const res = await fetch(`${base}/js/main.js`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-cache");
  } finally {
    stop();
  }
});
