"use strict";

// =====================================================================
//  Fahrtenplaner-Server
//  Ein winziger, abhängigkeitsfreier Server (nur Node-Bausteine):
//    - liefert die statischen Dateien (HTML/CSS/JS) aus,
//    - stellt eine kleine JSON-API bereit (Zustand lesen/schreiben),
//    - schiebt Aenderungen per Server-Sent-Events (SSE) sofort an ALLE
//      verbundenen Browser (Live-Synchronisation).
//
//  Die Daten liegen in einer SQLite-Datei auf dem Server – NICHT im
//  Browser. Damit teilen sich mehrere Personen denselben Plan.
//
//  Nebenläufigkeit: Der Server ist die einzige Wahrheit. Ein Speichern
//  ersetzt den gesamten Zustand (last-write-wins) und wird sofort an
//  alle verteilt, sodass alle innerhalb einer Sekunde denselben Stand
//  sehen. Für ein kleines Planungsteam ist das ausreichend; es gibt
//  bewusst keine feldgenaue Zusammenführung.
// =====================================================================

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync, backup } = require("node:sqlite");

const PROJECT_ROOT = __dirname;

// Sicherung: einmal pro Stunde, alte Sicherungen begrenzt aufheben.
const BACKUP_INTERVAL_MS = 60 * 60 * 1000; // 1 Stunde
const BACKUP_KEEP = 300; // stündliche + manuelle + Vor-Lösch-Sicherungen

// Zusätzlich zur stündlichen Sicherung: Nach jeder Dateneingabe (state-POST)
// wird der neue Stand gesichert – aber gedrosselt, damit schnelle
// Änderungsserien (z.B. Drag&Drop oder mehrere Speicherungen kurz
// hintereinander) nicht hunderte Dateien erzeugen. So ist die Eingabe einer
// Person sofort in einer Sicherung, ohne die stündliche Sicherung abzuwarten.
const CHANGE_BACKUP_THROTTLE_MS = 60 * 1000; // höchstens einmal pro Minute

// Obergrenze je Liste (Fahrzeuge/Personen) beim Ersetzen des Zustands: schützt
// den Server davor, dass ein präpariertes JSON (innerhalb des Body-Limits)
// hunderttausende Datensätze einschleust und die Event-Schleife blockiert.
const MAX_STATE_ITEMS = 5000;

// Eingabe-Sicherungen (Kind "change") haben einen eigenen Aufbewahrungs-Topf,
// damit sie an einem regen Bearbeitungstag nicht die langlebigen stündlichen
// Sicherungen verdrängen. Beide Töpfe werden getrennt begrenzt.
const CHANGE_BACKUP_KEEP = 200; // reine Eingabe-Sicherungen (…-chg-…)
const CHANGE_BACKUP_MARKER = "chg"; // Dateinamens-Kennzeichen der Eingabe-Sicherungen

// Welche statischen Dateien ausgeliefert werden dürfen und mit welchem
// Content-Type. Alles andere wird mit 404 beantwortet (kein Verzeichnis-
// Durchlauf möglich).
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

/**
 * Öffnet (bzw. erstellt) die SQLite-Datenbank und legt die Tabellen an.
 * @param {string} dbPath Pfad zur .sqlite-Datei (":memory:" für Tests).
 * @returns {import("node:sqlite").DatabaseSync}
 */
function initDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS cars (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      totalSeats    INTEGER NOT NULL DEFAULT 2,
      availableFrom TEXT NOT NULL DEFAULT '',
      availableTo   TEXT NOT NULL DEFAULT '',
      driver        TEXT NOT NULL DEFAULT '',
      comment       TEXT NOT NULL DEFAULT '',
      ownerToken    TEXT NOT NULL DEFAULT '',
      ord           INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS people (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      travelFrom  TEXT NOT NULL DEFAULT '',
      travelTo    TEXT NOT NULL DEFAULT '',
      carId       TEXT,
      isPinned    INTEGER NOT NULL DEFAULT 0,
      carIdHin    TEXT,
      carIdRueck  TEXT,
      pinnedHin   INTEGER,
      pinnedRueck INTEGER,
      canDrive    INTEGER NOT NULL DEFAULT 0,
      carWish     TEXT NOT NULL DEFAULT '',
      ownerToken  TEXT NOT NULL DEFAULT '',
      ord         INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS feedback (
      id        TEXT PRIMARY KEY,
      author    TEXT NOT NULL DEFAULT '',
      message   TEXT NOT NULL,
      createdAt TEXT NOT NULL DEFAULT ''
    );
  `);
  // Sanfte Migration für bestehende Datenbanken: fehlende Spalten ergänzen,
  // ohne Daten zu verlieren (frühere Versionen kannten canDrive/Zwei-Fahrten
  // noch nicht). Neue Zuteilungsspalten sind bewusst NULL-fähig, damit das
  // einmalige Backfill unten erkennt, welche Zeilen noch nicht migriert sind.
  ensureColumn(db, "people", "canDrive", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "cars", "driver", "TEXT NOT NULL DEFAULT ''");
  // Getrennte Fahrer:innen je Richtung; NULL-fähig, damit das Backfill unten
  // erkennt, welche Zeilen noch nicht von der Einzel-Fahrer:in migriert sind.
  ensureColumn(db, "cars", "driverHin", "TEXT");
  ensureColumn(db, "cars", "driverRueck", "TEXT");
  ensureColumn(db, "cars", "comment", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "cars", "ownerToken", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "people", "carIdHin", "TEXT");
  ensureColumn(db, "people", "carIdRueck", "TEXT");
  ensureColumn(db, "people", "pinnedHin", "INTEGER");
  ensureColumn(db, "people", "pinnedRueck", "INTEGER");
  ensureColumn(db, "people", "ownerToken", "TEXT NOT NULL DEFAULT ''");

  // Einmaliges, idempotentes Backfill: alte Einzel-Zuteilung (carId/isPinned)
  // auf beide Fahrtrichtungen übertragen. Läuft nur für noch nicht migrierte
  // Zeilen (pinnedHin/pinnedRueck IS NULL).
  db.exec(`
    UPDATE people SET carIdHin = carId
      WHERE carIdHin IS NULL AND carId IS NOT NULL;
    UPDATE people SET carIdRueck = carId
      WHERE carIdRueck IS NULL AND carId IS NOT NULL;
    UPDATE people SET pinnedHin = isPinned
      WHERE pinnedHin IS NULL;
    UPDATE people SET pinnedRueck = isPinned
      WHERE pinnedRueck IS NULL;
    UPDATE cars SET driverHin = driver
      WHERE driverHin IS NULL;
    UPDATE cars SET driverRueck = driver
      WHERE driverRueck IS NULL;
  `);
  return db;
}

/**
 * Ergänzt eine Spalte, falls sie noch nicht existiert (idempotent).
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string} table
 * @param {string} column
 * @param {string} definition SQL-Typ inkl. Default.
 */
function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = columns.some((col) => col.name === column);
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Liest den kompletten Zustand aus der Datenbank.
 * @param {import("node:sqlite").DatabaseSync} db
 * @returns {{ cars: object[], people: object[] }}
 */
function readState(db) {
  const cars = db.prepare("SELECT * FROM cars ORDER BY ord, rowid").all().map((row) => ({
    id: row.id,
    name: row.name,
    totalSeats: Number(row.totalSeats),
    availableFrom: row.availableFrom,
    availableTo: row.availableTo,
    driverHin: row.driverHin || "",
    driverRueck: row.driverRueck || "",
    comment: row.comment,
    ownerToken: row.ownerToken || "",
  }));
  const people = db.prepare("SELECT * FROM people ORDER BY ord, rowid").all().map((row) => ({
    id: row.id,
    name: row.name,
    travelFrom: row.travelFrom,
    travelTo: row.travelTo,
    carIdHin: row.carIdHin || null,
    carIdRueck: row.carIdRueck || null,
    pinnedHin: Boolean(row.pinnedHin),
    pinnedRueck: Boolean(row.pinnedRueck),
    canDrive: Boolean(row.canDrive),
    carWish: row.carWish,
    ownerToken: row.ownerToken || "",
  }));
  return { cars, people };
}

/**
 * Ersetzt den gesamten Zustand in einer Transaktion (last-write-wins).
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {{ cars?: object[], people?: object[] }} incoming
 */
function replaceState(db, incoming) {
  // Nur echte Objekte übernehmen – null/Strings/Zahlen im Array würden sonst
  // zu leeren Datensätzen mit id "" verstümmelt.
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const cars = (Array.isArray(incoming.cars) ? incoming.cars : []).filter(isRecord);
  const people = (Array.isArray(incoming.people) ? incoming.people : []).filter(isRecord);
  if (cars.length > MAX_STATE_ITEMS || people.length > MAX_STATE_ITEMS) {
    throw new Error(`Zu viele Einträge (max. ${MAX_STATE_ITEMS} je Liste)`);
  }

  const insertCar = db.prepare(
    `INSERT INTO cars (id, name, totalSeats, availableFrom, availableTo, driverHin, driverRueck, comment, ownerToken, ord)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertPerson = db.prepare(
    `INSERT INTO people (id, name, travelFrom, travelTo, carIdHin, carIdRueck, pinnedHin, pinnedRueck, canDrive, carWish, ownerToken, ord)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM cars");
    db.exec("DELETE FROM people");
    cars.forEach((car, index) => {
      // Abwärtskompatibel: akzeptiert auch die alte Einzel-Fahrer:in (driver).
      const driverHin = car.driverHin !== undefined ? car.driverHin : car.driver;
      const driverRueck = car.driverRueck !== undefined ? car.driverRueck : car.driver;
      insertCar.run(
        String(car.id || ""),
        String(car.name || "Fahrzeug"),
        Number(car.totalSeats) || 2,
        String(car.availableFrom || ""),
        String(car.availableTo || ""),
        String(driverHin || ""),
        String(driverRueck || ""),
        String(car.comment || ""),
        String(car.ownerToken || ""),
        index
      );
    });
    people.forEach((person, index) => {
      // Abwärtskompatibel: akzeptiert auch alte Einzel-Zuteilung (carId/isPinned).
      const carIdHin = person.carIdHin !== undefined ? person.carIdHin : person.carId;
      const carIdRueck = person.carIdRueck !== undefined ? person.carIdRueck : person.carId;
      const pinnedHin = person.pinnedHin !== undefined ? person.pinnedHin : person.isPinned;
      const pinnedRueck = person.pinnedRueck !== undefined ? person.pinnedRueck : person.isPinned;
      insertPerson.run(
        String(person.id || ""),
        String(person.name || "Person"),
        String(person.travelFrom || ""),
        String(person.travelTo || ""),
        carIdHin ? String(carIdHin) : null,
        carIdRueck ? String(carIdRueck) : null,
        pinnedHin ? 1 : 0,
        pinnedRueck ? 1 : 0,
        person.canDrive ? 1 : 0,
        String(person.carWish || ""),
        String(person.ownerToken || ""),
        index
      );
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Liest alle Rückmeldungen (Feedback), neueste zuerst.
 * @param {import("node:sqlite").DatabaseSync} db
 * @returns {{ id: string, author: string, message: string, createdAt: string }[]}
 */
function listFeedback(db) {
  return db
    .prepare("SELECT * FROM feedback ORDER BY createdAt DESC, rowid DESC")
    .all()
    .map((row) => ({
      id: row.id,
      author: row.author || "",
      message: row.message,
      createdAt: row.createdAt || "",
    }));
}

/**
 * Legt einen neuen Feedback-Eintrag an.
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string} message  Pflicht, nicht leer (max. 4000 Zeichen).
 * @param {string} [author] Optionaler Name (max. 80 Zeichen).
 * @returns {{ id: string, author: string, message: string, createdAt: string }}
 */
function addFeedback(db, message, author) {
  const text = String(message == null ? "" : message).trim();
  if (!text) throw new Error("Feedback darf nicht leer sein");
  const entry = {
    id:
      (crypto.randomUUID && crypto.randomUUID()) ||
      String(Date.now()) + Math.random().toString(16).slice(2),
    author: String(author == null ? "" : author).trim().slice(0, 80),
    message: text.slice(0, 4000),
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    "INSERT INTO feedback (id, author, message, createdAt) VALUES (?, ?, ?, ?)"
  ).run(entry.id, entry.author, entry.message, entry.createdAt);
  return entry;
}

/**
 * Löscht eine Rückmeldung anhand ihrer id (No-Op, wenn nicht vorhanden).
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string} id
 */
function deleteFeedback(db, id) {
  db.prepare("DELETE FROM feedback WHERE id = ?").run(String(id == null ? "" : id));
}

/** Liest den Body einer Anfrage vollständig als String ein (max. 5 MB). */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 5_000_000) {
        reject(new Error("Body zu gross"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Antwortet mit JSON. */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

// =====================================================================
//  Einfaches Passwort-Gate (optional)
//  Ein einziges, geteiltes Passwort schützt die App. Wer es kennt,
//  bekommt ein signiertes Cookie und ist dann angemeldet – beliebig
//  viele Personen gleichzeitig. Es gibt bewusst keine Benutzerkonten.
//
//  Das Passwort kommt aus options.password oder der Umgebungsvariablen
//  FP_PASSWORD. Ist keines gesetzt, bleibt die App offen (z. B. lokal
//  oder in Tests).
//
//  WICHTIG: Ein Passwort ist nur über HTTPS wirklich sicher. Auf einem
//  VPS am besten einen Reverse-Proxy (Caddy/nginx) für HTTPS davor
//  setzen.
// =====================================================================

const AUTH_COOKIE = "fp_auth";
const AUTH_MESSAGE = "fahrtenplaner-auth-v1"; // konstante, signierte Marke
const AUTH_MAX_AGE = 30 * 24 * 60 * 60; // 30 Tage in Sekunden

/**
 * Berechnet das erwartete Cookie-Token für ein Passwort. Nur der Server
 * (der das Passwort kennt) kann diesen Wert erzeugen – ein geratenes
 * Cookie ohne Passwort ist wertlos.
 * @param {string} password
 * @returns {string} hex-HMAC
 */
function expectedToken(password) {
  return crypto.createHmac("sha256", password).update(AUTH_MESSAGE).digest("hex");
}

/** Zerlegt den Cookie-Header in ein einfaches Objekt. */
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

/**
 * Prüft (zeitkonstant), ob die Anfrage ein gültiges Anmelde-Cookie hat.
 * @param {http.IncomingMessage} req
 * @param {string} password Das konfigurierte Passwort.
 * @returns {boolean}
 */
function isAuthed(req, password) {
  const token = parseCookies(req)[AUTH_COOKIE];
  if (!token) return false;
  const expected = expectedToken(password);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Kleine, eigenständige Anmeldeseite (nicht von der Platte geladen). */
const LOGIN_PAGE = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Fahrtenplaner – Anmeldung</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f3f4f6; display: flex;
           min-height: 100vh; align-items: center; justify-content: center; margin: 0; }
    form { background: #fff; padding: 2rem; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,.1);
           display: flex; flex-direction: column; gap: 1rem; width: min(90vw, 320px); }
    h1 { font-size: 1.25rem; margin: 0; }
    input { padding: .6rem .75rem; font-size: 1rem; border: 1px solid #cbd5e1; border-radius: 8px; }
    button { padding: .6rem; font-size: 1rem; border: 0; border-radius: 8px; background: #2563eb;
             color: #fff; cursor: pointer; }
    button:hover { background: #1d4ed8; }
    .err { color: #dc2626; font-size: .9rem; min-height: 1.2em; margin: 0; }
  </style>
</head>
<body>
  <form id="login">
    <h1>🚐 Fahrtenplaner</h1>
    <input type="password" id="pw" placeholder="Passwort" autofocus autocomplete="current-password">
    <button type="submit">Anmelden</button>
    <p class="err" id="err"></p>
  </form>
  <script>
    const form = document.getElementById("login");
    const err = document.getElementById("err");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: document.getElementById("pw").value }),
      });
      if (res.ok) {
        location.href = "/";
      } else {
        err.textContent = "Falsches Passwort.";
      }
    });
  </script>
</body>
</html>`;

/**
 * Legt eine konsistente Kopie der Datenbank im selben Ordner an
 * (Unterordner "backups"). Nutzt die Online-Backup-Funktion von SQLite,
 * daher ist die Kopie auch während des Betriebs unbeschädigt.
 * Für ":memory:"-Datenbanken (Tests) gibt es nichts zu sichern.
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string} dbPath Pfad der Quell-Datenbank.
 * @param {{ kind?: "change" }} [opts] kind:"change" → Eingabe-Sicherung mit
 *        eigenem Aufbewahrungs-Topf (Dateiname bekommt den chg-Marker).
 * @returns {Promise<string|null>} Pfad der Sicherung oder null.
 */
async function backupDatabase(db, dbPath, opts = {}) {
  if (!dbPath || dbPath === ":memory:") return null;

  const dir = path.join(path.dirname(dbPath), "backups");
  fs.mkdirSync(dir, { recursive: true });

  const base = path.basename(dbPath, path.extname(dbPath));
  const isChange = opts && opts.kind === "change";
  // Zeitstempel inkl. Millisekunden, damit zwei Sicherungen in derselben
  // Sekunde nicht kollidieren: 2026-07-03T22-30-00-123
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").replace("Z", "");
  const marker = isChange ? `-${CHANGE_BACKUP_MARKER}` : "";
  const target = path.join(dir, `${base}${marker}-${stamp}.sqlite`);

  await backup(db, target);
  // Beide Töpfe getrennt begrenzen, damit häufige Eingabe-Sicherungen die
  // langlebigen stündlichen/manuellen Sicherungen nicht verdrängen.
  pruneBackups(dir, base, BACKUP_KEEP);
  return target;
}

/**
 * Behält nur die neuesten Sicherungen und löscht ältere – getrennt nach
 * Eingabe-Sicherungen (…-chg-…) und übrigen (stündlich/manuell/Vor-Lösch).
 * @param {string} dir
 * @param {string} base Namenspräfix der Sicherungsdateien.
 * @param {number} keep Anzahl der übrigen Sicherungen, die erhalten bleiben.
 */
function pruneBackups(dir, base, keep) {
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch {
    return;
  }
  const all = files
    .filter((name) => name.startsWith(base + "-") && name.endsWith(".sqlite"))
    .sort(); // Zeitstempel-Namen sortieren chronologisch

  const changePrefix = `${base}-${CHANGE_BACKUP_MARKER}-`;
  const changeBackups = all.filter((name) => name.startsWith(changePrefix));
  const fullBackups = all.filter((name) => !name.startsWith(changePrefix));

  const removeOldest = (list, keepCount) => {
    const tooMany = list.length - keepCount;
    for (let i = 0; i < tooMany; i++) {
      try {
        fs.rmSync(path.join(dir, list[i]), { force: true });
      } catch {
        // Einzelne nicht löschbare Datei ignorieren.
      }
    }
  };

  removeOldest(fullBackups, keep);
  removeOldest(changeBackups, CHANGE_BACKUP_KEEP);
}

/**
 * Listet vorhandene Sicherungen mit kurzer Vorschau (Anzahl Fahrzeuge/Personen,
 * einige Namen) und Zeitstempel. Neueste zuerst.
 * @param {string} dbPath Pfad der Quell-Datenbank.
 * @returns {Array<{file:string,datetime:string,size:number,cars:number,people:number,sample:string[]}>}
 */
function listBackups(dbPath) {
  if (!dbPath || dbPath === ":memory:") return [];
  const dir = path.join(path.dirname(dbPath), "backups");
  const base = path.basename(dbPath, path.extname(dbPath));
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const names = files
    .filter((name) => name.startsWith(base + "-") && name.endsWith(".sqlite"))
    .sort()
    .reverse();

  return names.map((name) => {
    const full = path.join(dir, name);
    const entry = { file: name, datetime: "", size: 0, cars: 0, people: 0, sample: [] };
    try {
      const stat = fs.statSync(full);
      entry.size = stat.size;
      entry.datetime = stat.mtime.toISOString();
    } catch {
      // Zeitstempel notfalls aus dem Dateinamen ableiten.
    }
    try {
      const bdb = new DatabaseSync(full, { readOnly: true });
      entry.cars = Number(bdb.prepare("SELECT COUNT(*) AS n FROM cars").get().n) || 0;
      entry.people = Number(bdb.prepare("SELECT COUNT(*) AS n FROM people").get().n) || 0;
      entry.sample = bdb
        .prepare("SELECT name FROM people ORDER BY ord, rowid LIMIT 5")
        .all()
        .map((r) => r.name);
      bdb.close();
    } catch {
      // Beschädigte/fremde Datei überspringen (Vorschau bleibt leer).
    }
    return entry;
  });
}

/**
 * Stellt eine Sicherung wieder her. Legt zuerst eine frische Sicherung des
 * aktuellen Standes an, lädt dann die gewählte Datei in die laufende DB.
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string} dbPath
 * @param {string} file Reiner Dateiname der Sicherung (kein Pfad).
 * @returns {Promise<{cars:object[],people:object[]}>}
 */
async function restoreBackup(db, dbPath, file) {
  if (!dbPath || dbPath === ":memory:") throw new Error("Wiederherstellung nicht möglich");
  const safe = path.basename(String(file || "")); // Pfad-Traversal verhindern
  const dir = path.join(path.dirname(dbPath), "backups");
  const source = path.join(dir, safe);
  if (!fs.existsSync(source)) throw new Error("Sicherung nicht gefunden");

  // Aktuellen Stand vor dem Überschreiben sichern.
  await backupDatabase(db, dbPath);

  const bdb = new DatabaseSync(source, { readOnly: true });
  const incoming = readState(bdb);
  bdb.close();
  replaceState(db, incoming);
  return incoming;
}

/**
 * Baut den Fahrtenplaner-Server (ohne ihn zu starten).
 * @param {{ dbPath?: string, staticDir?: string, password?: string, changeBackupThrottleMs?: number }} [options]
 * @returns {{ server: http.Server, db: import("node:sqlite").DatabaseSync, close: () => void }}
 */
function createServer(options = {}) {
  const dbPath = options.dbPath || path.join(PROJECT_ROOT, "fahrtenplan.sqlite");
  const staticDir = options.staticDir || PROJECT_ROOT;
  const password = options.password || process.env.FP_PASSWORD || "";
  const authRequired = Boolean(password);
  // Drossel für die Sicherung-nach-Eingabe (in Tests überschreibbar).
  const changeBackupThrottleMs =
    typeof options.changeBackupThrottleMs === "number"
      ? options.changeBackupThrottleMs
      : CHANGE_BACKUP_THROTTLE_MS;
  const db = initDb(dbPath);

  // Alle verbundenen SSE-Clients (offene Antwort-Streams).
  const sseClients = new Set();
  let version = 0;
  // Kennung des Browsers, der zuletzt gespeichert hat. Wird an alle Clients
  // mitgesendet, damit sie eine Fremdänderung ("jemand anderes hat geändert")
  // von der eigenen unterscheiden können.
  let lastEditor = null;
  // Zeitpunkt der letzten Sicherung-nach-Eingabe (für die Drosselung).
  let lastChangeBackupMs = 0;
  // Ob die letzte Änderung "leise" war (z.B. nur eine Identitäts-Zuordnung).
  // Leise Änderungen lösen bei anderen Clients keinen Hinweis-Toast aus und
  // verwerfen deren Rückgängig-Verlauf nicht.
  let lastQuiet = false;
  /** Schiebt den aktuellen Zustand an alle verbundenen Browser. */
  function broadcast() {
    const message = `data: ${JSON.stringify({ version, editor: lastEditor, quiet: lastQuiet, ...readState(db) })}\n\n`;
    for (const client of sseClients) {
      // Tote Verbindungen aussortieren: Hängt ein Client ohne sauberes
      // close-Event fest, bliebe er sonst für immer im Set (Speicherleck).
      if (client.destroyed || client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(message);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname;

    // ---------- Anmeldung / Abmeldung ----------
    if (authRequired && pathname === "/api/login" && req.method === "POST") {
      try {
        const { password: given } = JSON.parse(await readBody(req));
        const ok =
          typeof given === "string" &&
          given.length === password.length &&
          crypto.timingSafeEqual(Buffer.from(given), Buffer.from(password));
        if (!ok) {
          sendJson(res, 401, { ok: false });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Set-Cookie": `${AUTH_COOKIE}=${expectedToken(password)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${AUTH_MAX_AGE}`,
        });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        sendJson(res, 400, { ok: false });
      }
      return;
    }

    if (authRequired && pathname === "/api/logout" && req.method === "POST") {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": `${AUTH_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // ---------- Gate: alles Weitere erfordert Anmeldung ----------
    if (authRequired && !isAuthed(req, password)) {
      // Browser, die die Seite laden wollen, bekommen die Anmeldeseite.
      const wantsPage =
        (req.method === "GET" || req.method === "HEAD") &&
        (req.headers.accept || "").includes("text/html");
      if (wantsPage) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(req.method === "HEAD" ? undefined : LOGIN_PAGE);
      } else {
        sendJson(res, 401, { ok: false, error: "Nicht angemeldet" });
      }
      return;
    }

    // ---------- API ----------
    if (pathname === "/api/state" && req.method === "GET") {
      sendJson(res, 200, { version, editor: lastEditor, authEnabled: authRequired, ...readState(db) });
      return;
    }

    if (pathname === "/api/state" && req.method === "POST") {
      try {
        const parsed = JSON.parse(await readBody(req));
        // Optimistische Nebenläufigkeitsprüfung: Schickt der Client die Version
        // mit, auf der er seine Änderung aufbaut (?base=), und ist der Server
        // inzwischen weiter, hat jemand anderes zwischenzeitlich gespeichert.
        // Dann NICHT überschreiben, sondern 409 melden – der Client lädt neu.
        const base = url.searchParams.get("base");
        const baseProvided = base !== null && base !== "";
        if (baseProvided && Number(base) !== version) {
          sendJson(res, 409, { ok: false, conflict: true, version });
          return;
        }
        // Vor destruktiven Änderungen (Leeren/Import) sichert der Server auf
        // Wunsch (?backup=1) den aktuellen Stand, bevor er ihn ersetzt.
        if (url.searchParams.get("backup") === "1" && dbPath !== ":memory:") {
          await backupDatabase(db, dbPath).catch(() => {});
          // Das await oben unterbricht die synchrone Prüf-und-Schreib-Kette:
          // ein parallel laufender ?backup=1-Request könnte in der Zwischenzeit
          // die Version erhöht haben. Erneut prüfen (TOCTOU), damit die
          // Sicherung-Variante die optimistische Nebenläufigkeitsprüfung nicht
          // umgeht und der zweite Schreibvorgang den ersten still überschreibt.
          if (baseProvided && Number(base) !== version) {
            sendJson(res, 409, { ok: false, conflict: true, version });
            return;
          }
        }
        replaceState(db, parsed);
        lastEditor = url.searchParams.get("client") || null;
        lastQuiet = url.searchParams.get("quiet") === "1";
        version++;
        broadcast();
        sendJson(res, 200, { ok: true, version });
        // Nach jeder Dateneingabe den NEUEN Stand sichern (gedrosselt). Die
        // ?backup=1-Sicherung oben sichert den ALTEN Stand vor destruktiven
        // Aktionen; diese hier stellt sicher, dass eingegebene Daten sofort in
        // einer Sicherung landen und nicht erst zur nächsten vollen Stunde.
        if (dbPath !== ":memory:") {
          const now = Date.now();
          if (now - lastChangeBackupMs >= changeBackupThrottleMs) {
            lastChangeBackupMs = now;
            backupDatabase(db, dbPath, { kind: "change" }).catch(() => {});
          }
        }
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    // ---------- Sicherungen ----------
    if (pathname === "/api/backup" && req.method === "POST") {
      try {
        const target = await backupDatabase(db, dbPath);
        sendJson(res, 200, { ok: true, file: target ? path.basename(target) : null });
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (pathname === "/api/backups" && req.method === "GET") {
      sendJson(res, 200, { backups: listBackups(dbPath) });
      return;
    }

    if (pathname === "/api/restore" && req.method === "POST") {
      try {
        const { file } = JSON.parse(await readBody(req));
        await restoreBackup(db, dbPath, file);
        lastEditor = null;
        lastQuiet = false; // Wiederherstellung ist eine große Änderung, kein "leise"
        version++;
        broadcast();
        sendJson(res, 200, { ok: true, version });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    // ---------- Feedback ----------
    if (pathname === "/api/feedback" && req.method === "GET") {
      sendJson(res, 200, { feedback: listFeedback(db) });
      return;
    }

    if (pathname === "/api/feedback" && req.method === "POST") {
      try {
        const { message, author } = JSON.parse(await readBody(req));
        const entry = addFeedback(db, message, author);
        sendJson(res, 200, { ok: true, entry });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (pathname === "/api/feedback" && req.method === "DELETE") {
      try {
        const { id } = JSON.parse(await readBody(req));
        deleteFeedback(db, id);
        sendJson(res, 200, { ok: true });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (pathname === "/api/events" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      // Aktuellen Stand sofort senden, danach bei jeder Änderung. Enthält
      // (wie broadcast()) auch das quiet-Flag, damit ein Client, der direkt
      // nach einer leisen Änderung neu verbindet, diese nicht fälschlich als
      // echte Fremdänderung wertet und seinen Rückgängig-Verlauf verwirft.
      res.write(`data: ${JSON.stringify({ version, editor: lastEditor, quiet: lastQuiet, ...readState(db) })}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(": ping\n\n");
        } catch {
          cleanup();
        }
      }, 25_000);
      const cleanup = () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      };
      // Auf beiden Seiten aufräumen: manche Abbrüche (Fehler, halb offene
      // Verbindungen) feuern nur auf der Antwort, nicht auf der Anfrage.
      req.on("close", cleanup);
      res.on("close", cleanup);
      res.on("error", cleanup);
      return;
    }

    // ---------- Statische Dateien ----------
    if (req.method === "GET" || req.method === "HEAD") {
      serveStatic(res, staticDir, pathname);
      return;
    }

    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Methode nicht erlaubt");
  });

  function close() {
    clearInterval(backupTimer);
    for (const client of sseClients) client.end();
    sseClients.clear();
    server.close();
    db.close();
  }

  // Stündliche Sicherung starten (nicht bei In-Memory-Datenbanken).
  let backupTimer = null;
  if (dbPath !== ":memory:") {
    // Eine erste Sicherung sofort, danach stündlich.
    backupDatabase(db, dbPath).catch(() => {});
    backupTimer = setInterval(() => {
      backupDatabase(db, dbPath).catch((error) =>
        console.warn("Sicherung fehlgeschlagen:", error.message)
      );
    }, BACKUP_INTERVAL_MS);
    // Den Prozess nicht wegen des Timers am Leben halten.
    if (typeof backupTimer.unref === "function") backupTimer.unref();
  }

  return { server, db, close, backup: () => backupDatabase(db, dbPath) };
}

/**
 * Liefert eine statische Datei aus. Aus Sicherheitsgründen werden nur
 * die tatsächlich benötigten Dateien ausgeliefert (Positivliste): die
 * HTML-Seite, das Stylesheet und die Skripte unter js/. Damit gelangen
 * weder Serverquelltext noch Datenbank oder package.json nach aussen.
 */
function serveStatic(res, staticDir, pathname) {
  // Wurzel "/" bevorzugt index.html, fällt aber auf fahrtenplaner.html
  // zurück – je nachdem, wie die Startseite auf dem Server heisst.
  let relativePath;
  if (pathname === "/") {
    relativePath = fs.existsSync(path.resolve(staticDir, "index.html"))
      ? "index.html"
      : "fahrtenplaner.html";
  } else {
    relativePath = pathname.replace(/^\/+/, "");
  }
  const normalized = relativePath.replace(/\\/g, "/");

  const isAllowed =
    normalized === "index.html" ||
    normalized === "fahrtenplaner.html" ||
    normalized === "fahrtenplaner.css" ||
    (normalized.startsWith("js/") && normalized.endsWith(".js") && !normalized.includes(".."));

  const resolved = path.resolve(staticDir, normalized);
  const insideRoot = resolved.startsWith(path.resolve(staticDir) + path.sep);

  if (!isAllowed || !insideRoot) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Nicht gefunden");
    return;
  }

  fs.readFile(resolved, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Nicht gefunden");
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      // Ohne Cache-Header raten Browser die Gültigkeit (heuristisches Caching)
      // und liefern nach einem Deploy tagelang alte JS/CSS-Dateien aus.
      // no-cache = darf gespeichert werden, muss aber vor jeder Nutzung beim
      // Server nachfragen. Die Dateien sind klein, Korrektheit geht vor.
      "Cache-Control": "no-cache",
    });
    res.end(content);
  });
}

// Direkt gestartet? → Server hochfahren.
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createServer();
  server.listen(port, () => {
    console.log(`Fahrtenplaner läuft auf http://localhost:${port}`);
  });
}

module.exports = { createServer, initDb, readState, replaceState, backupDatabase, pruneBackups, listBackups, restoreBackup, listFeedback, addFeedback, deleteFeedback };
