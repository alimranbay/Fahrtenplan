"use strict";

// =====================================================================
//  Test-Harness
//  Lädt die klassischen Browser-Skripte (js/*.js, ohne main.js) in einen
//  isolierten Node-vm-Context und stellt einfache Stubs für die Browser-
//  APIs bereit (DOM, localStorage, FileReader, Blob, URL).
//
//  Jeder Aufruf von createApp() liefert eine frische, unabhängige App –
//  so beeinflussen sich Tests nicht gegenseitig.
// =====================================================================

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Reihenfolge wie im HTML. main.js bleibt aussen vor: es verdrahtet nur
// echte Bedienelemente und würde beim Testen sofort loslaufen.
const LOAD_ORDER = ["config", "utils", "db", "planning", "render", "actions", "demo"];

const JS_DIR = path.join(__dirname, "..", "js");

/**
 * Ein sehr einfaches DOM-Element mit genau den Feldern, die der Code nutzt.
 * @returns {object}
 */
function createElementStub() {
  return {
    style: {},
    dataset: {},
    _timer: null,
    textContent: "",
    innerHTML: "",
    value: "",
    href: "",
    download: "",
    onclick: null,
    onchange: null,
    classList: {
      _set: new Set(),
      add(name) { this._set.add(name); },
      remove(name) { this._set.delete(name); },
      contains(name) { return this._set.has(name); },
    },
    click() {},
    appendChild() {},
  };
}

/**
 * Minimales document. Elemente werden je Selektor gecached, damit
 * querySelector("#x") und getElementById("x") dasselbe Objekt liefern
 * und Tests geschriebene Werte wieder auslesen können.
 */
function createDocumentStub() {
  const cache = new Map();
  const get = (key) => {
    if (!cache.has(key)) cache.set(key, createElementStub());
    return cache.get(key);
  };
  return {
    _cache: cache,
    querySelector: (selector) => get(selector),
    getElementById: (id) => get("#" + id),
    createElement: () => createElementStub(),
    querySelectorAll: (selector) => {
      // Für Tabs/Panes zwei Dummy-Elemente, sonst leer.
      if (selector === ".tab" || selector === ".pane") {
        return [createElementStub(), createElementStub()];
      }
      return [];
    },
  };
}

/** localStorage-Stub im Arbeitsspeicher. */
function createLocalStorageStub() {
  const store = {};
  return {
    _store: store,
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { for (const key of Object.keys(store)) delete store[key]; },
  };
}

/**
 * FileReader-Stub: liest den Text, den wir vorher in file._content
 * abgelegt haben, und ruft onload synchron auf.
 */
class FileReaderStub {
  readAsText(file) {
    this.result = file && file._content !== undefined ? file._content : "";
    if (typeof this.onload === "function") this.onload();
  }
}

/** Baut ein "Datei"-Objekt für die Import-Tests. */
function makeFile(content) {
  return { _content: content };
}

/** Baut ein change-Event, wie es <input type=file>.onchange erhält. */
function makeFileChangeEvent(content) {
  return { target: { files: [makeFile(content)], value: "x" } };
}

/**
 * Wandelt einen (evtl. aus dem vm-Context stammenden) Wert in ein
 * "normales" Objekt der Testrealm um. Nötig, weil Arrays/Objekte aus dem
 * vm-Context einen anderen Prototyp haben und assert.deepStrictEqual sie
 * sonst als ungleich betrachtet.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Erzeugt eine frische App-Instanz.
 * @returns {{
 *   ctx: object,           // globaler Scope mit allen Funktionen und `state`
 *   storage: object,       // localStorage-Stub (Zugriff via _store)
 *   document: object,      // document-Stub (Zugriff via _cache)
 *   setInput: (selector: string, value: string) => void,
 *   makeFile: typeof makeFile,
 *   makeFileChangeEvent: typeof makeFileChangeEvent,
 * }}
 */
function createApp() {
  const documentStub = createDocumentStub();
  const localStorageStub = createLocalStorageStub();

  const sandbox = {
    document: documentStub,
    localStorage: localStorageStub,
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    FileReader: FileReaderStub,
    Blob: class Blob { constructor(parts, options) { this.parts = parts; this.options = options; } },
    URL: { createObjectURL: () => "blob:mock", revokeObjectURL: () => {} },
  };

  // Funktions-Deklarationen landen automatisch im globalen Scope des
  // vm-Contexts. `const`/`let` und const-Arrow-Funktionen dagegen nicht –
  // die machen wir per Epilog explizit sichtbar, damit Tests darauf
  // zugreifen können (state, Konstanten, generateId, byId).
  const EXPOSE_EPILOGUE = `
    ;globalThis.state = state;
    globalThis.generateId = generateId;
    globalThis.byId = byId;
    globalThis.SEATS_TAKEN_BY_DRIVER = SEATS_TAKEN_BY_DRIVER;
    globalThis.TARGET_TICK_COUNT = TARGET_TICK_COUNT;
    globalThis.MILLISECONDS_PER_DAY = MILLISECONDS_PER_DAY;
    globalThis.DEFAULT_TRAVEL_YEAR = DEFAULT_TRAVEL_YEAR;
    globalThis.STORAGE_KEY = STORAGE_KEY;
    globalThis.LEGS = LEGS;
    globalThis.OEV_VALUE = OEV_VALUE;
    globalThis.OEV_LABEL = OEV_LABEL;
  `;

  const combined = LOAD_ORDER
    .map((name) => fs.readFileSync(path.join(JS_DIR, name + ".js"), "utf8"))
    .join("\n;\n") + EXPOSE_EPILOGUE;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(combined, ctx, { filename: "fahrtenplaner-combined.js" });

  return {
    ctx,
    storage: localStorageStub,
    document: documentStub,
    setInput: (selector, value) => { documentStub.querySelector(selector).value = value; },
    makeFile,
    makeFileChangeEvent,
  };
}

module.exports = { createApp, makeFile, makeFileChangeEvent, plain };
