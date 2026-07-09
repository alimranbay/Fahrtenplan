"use strict";

// =====================================================================
//  Einstiegspunkt
//  Verknüpft alle Bedienelemente mit ihren Funktionen und startet die
//  App. Muss als letztes Skript geladen werden, wenn alle anderen
//  Funktionen bereits definiert sind.
// =====================================================================

// ---------- Bedienelemente verknüpfen ----------
byId("#btnAddCar").onclick           = addCar;
byId("#btnAddPerson").onclick        = addPerson;
byId("#btnAutoAssign").onclick       = autoAssignPeople;
byId("#btnClearAssignments").onclick = clearAllAssignments;
byId("#btnCopyLegs").onclick         = copyHinToRueck;
byId("#btnUndo").onclick             = undoLastChange;
byId("#btnExport").onclick           = exportStateToFile;
byId("#btnExportCsv").onclick        = exportPlanToCsv;
byId("#importFileInput").onchange    = importStateFromFile;
byId("#importCsvInput").onchange     = importPlanFromCsv;
byId("#btnLoadDemo").onclick         = loadDemoData;
byId("#btnClearAll").onclick         = clearAllData;
byId("#btnCancelCarEdit").onclick    = cancelCarEdit;
byId("#btnResetIdentities").onclick  = resetIdentityAssignments;
byId("#btnCancelPersonEdit").onclick = cancelPersonEdit;

// Die Auto-Dropdowns hängen von den Reisedaten im Formular ab
// (Fahrttag-Prüfung): bei Datumsänderung neu aufbauen.
byId("#personFromInput").oninput = renderCarDropdowns;
byId("#personToInput").oninput   = renderCarDropdowns;

// Kopfzeilen-Höhe als CSS-Variable bereitstellen: Die Tab-Leiste klebt auf
// dem Handy direkt darunter (siehe .tabs im CSS). Die Höhe ist variabel,
// weil die Kopfzeile je nach Breite umbricht.
(function trackHeaderHeight() {
  const header = document.querySelector("header");
  if (!header) return;
  const update = () =>
    document.documentElement.style.setProperty("--header-h", header.offsetHeight + "px");
  update();
  // ResizeObserver misst das Element selbst: erfasst auch Höhenänderungen
  // ohne Fenster-Resize (z.B. Umbruch nach dem Laden der Schriften).
  if (typeof ResizeObserver === "function") {
    // border-box beobachten – gemessen wird offsetHeight (ebenfalls Border-Box);
    // die Standard-Content-Box würde z.B. Padding-Änderungen verpassen.
    new ResizeObserver(update).observe(header, { box: "border-box" });
  } else {
    window.addEventListener("resize", update);
  }
})();

// ---------- Besitz-Token (Cookie) ----------
// Jeder Browser erhält ein zufälliges, langlebiges Token. Damit lassen sich
// selbst angelegte Einträge später wiedererkennen und bearbeiten/löschen –
// auch nach einem Reload. Keine echte Identität, nur ein Wiedererkennungs-Merkmal.
(function initOwnerToken() {
  const COOKIE = "fp_owner";
  const match = document.cookie.match(/(?:^|;\s*)fp_owner=([^;]+)/);
  let token = match ? decodeURIComponent(match[1]) : "";
  if (!token) {
    token =
      (crypto.randomUUID && crypto.randomUUID()) ||
      String(Date.now()) + Math.random().toString(16).slice(2);
  }
  // Cookie (auf ~1 Jahr) erneuern, damit es nicht abläuft.
  const oneYear = 60 * 60 * 24 * 365;
  document.cookie = `${COOKIE}=${encodeURIComponent(token)}; Max-Age=${oneYear}; Path=/; SameSite=Strict`;
  setMyOwnerToken(token);
})();

// ---------- Formulare hinter Knöpfen (Listen zuerst) ----------
// Die Anlege-Formulare sind standardmässig zugeklappt; ein Knopf (oder das
// Bearbeiten eines Eintrags) öffnet sie. Wird auch von actions.js über die
// typeof-Prüfung aufgerufen (beginEdit*/cancel*/add* – Tests laden main.js nicht).
function setEntryFormVisible(kind, visible) {
  const isCar = kind === "car";
  const form  = byId(isCar ? "#carForm" : "#personForm");
  const btn   = byId(isCar ? "#btnShowCarForm" : "#btnShowPersonForm");
  if (!form || !btn) return;
  form.hidden = !visible;
  btn.setAttribute("aria-expanded", String(visible));
  btn.textContent = visible
    ? "Formular schliessen"
    : isCar ? "+ Neues Fahrzeug" : "+ Neue Person";
}

byId("#btnShowCarForm").onclick = () => {
  const willShow = byId("#carForm").hidden;
  setEntryFormVisible("car", willShow);
  if (willShow) byId("#carNameInput").focus();
};
byId("#btnShowPersonForm").onclick = () => {
  const willShow = byId("#personForm").hidden;
  setEntryFormVisible("person", willShow);
  if (willShow) byId("#personNameInput").focus();
};

// Blendet die Abbrechen-Knöpfe je nach Bearbeitungsmodus ein/aus und passt
// die Beschriftung der Anlegen-Knöpfe an. Wird von actions.js aufgerufen.
function onEditModeChange() {
  const carEditing = typeof editingCarId !== "undefined" && editingCarId;
  const personEditing = typeof editingPersonId !== "undefined" && editingPersonId;
  byId("#btnCancelCarEdit").style.display    = carEditing ? "" : "none";
  byId("#btnCancelPersonEdit").style.display = personEditing ? "" : "none";
  byId("#btnAddCar").textContent    = carEditing ? "Fahrzeug speichern" : "Fahrzeug hinzufügen";
  byId("#btnAddPerson").textContent = personEditing ? "Person speichern" : "Person hinzufügen";
}

// Aktiviert/deaktiviert den Rückgängig-Knopf. Wird von db.js (commit/undo)
// über typeof-Prüfung aufgerufen.
function updateUndoButton() {
  const btn = byId("#btnUndo");
  if (btn) btn.disabled = typeof canUndo === "function" ? !canUndo() : true;
}

// Bringt beim Bearbeiten das Formular oben in Sicht und hebt es kurz hervor,
// damit klar wird, dass man dort weitertippen muss. Wird von actions.js
// (beginEditCar/beginEditPerson) über eine typeof-Prüfung aufgerufen.
function scrollEditFormIntoView(kind) {
  const paneId  = kind === "car" ? "#pane-cars" : "#pane-people";
  const inputId = kind === "car" ? "#carNameInput" : "#personNameInput";
  const heading = document.querySelector(`${paneId} h2`);
  const input   = byId(inputId);
  const target  = heading || input;
  if (target && typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (target && target.classList) {
    target.classList.remove("edit-highlight");
    // Neustart der Animation erzwingen.
    void target.offsetWidth;
    target.classList.add("edit-highlight");
    setTimeout(() => target.classList.remove("edit-highlight"), 1700);
  }
  if (input && typeof input.focus === "function") input.focus();
}

// Admin-Modus über "?admin" in der Adresse. Das ist bewusst KEINE echte
// Sicherheit, sondern blendet destruktive Aktionen (Demo laden, Datenbank
// leeren, Einträge löschen, Auto-Vorschlag, Import) für technisch weniger
// versierte Personen aus.
(function guardAdminActions() {
  const isAdmin = /(^|[?&#])admin(=|&|$)/.test(location.search + location.hash);
  setAdminMode(isAdmin);
  const adminOnly = [
    "#btnLoadDemo", "#btnClearAll", "#btnClearAssignments",
    "#btnAutoAssign", "#btnImportJson", "#btnImportCsv", "#btnBackups",
    "#btnCopyLegs", "#btnResetIdentities",
  ];
  for (const id of adminOnly) {
    const el = byId(id);
    if (el) el.style.display = isAdmin ? "" : "none";
  }
})();

// =====================================================================
//  Overlay-Helfer: Fokus-Falle, Fokus-Rückgabe und Escape
//  Gemeinsame modale Logik für alle Overlays: Escape schliesst dokument-
//  weit (auch wenn der Fokus die Kopfzeile erreicht hat), Tab/Shift-Tab
//  bleiben innerhalb des Panels gefangen, und der Fokus kehrt nach dem
//  Schliessen zum auslösenden Element zurück.
// =====================================================================
const OVERLAY_SELECTORS = [
  "#backupOverlay", "#feedbackOverlay", "#problemOverlay",
  "#identityOverlay", "#myTripsOverlay", "#personDetailOverlay",
  "#pickerOverlay",
];
const FOCUSABLE_SELECTOR =
  'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
const overlayReturnFocus = new WeakMap();

/** true, wenn das Overlay gerade sichtbar ist. */
function overlayIsOpen(overlay) {
  return !!overlay && overlay.style.display !== "none";
}

/** Sichtbare, bedienbare Fokus-Ziele innerhalb des Overlay-Panels. */
function overlayFocusables(overlay) {
  const panel = overlay.querySelector(".overlay-panel") || overlay;
  return Array.from(panel.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.disabled && el.tabIndex !== -1 && el.offsetParent !== null
  );
}

/** Das aktuell offene Overlay (es ist stets höchstens eines sichtbar). */
function currentOpenOverlay() {
  for (const selector of OVERLAY_SELECTORS) {
    const overlay = byId(selector);
    if (overlayIsOpen(overlay)) return overlay;
  }
  return null;
}

/** Setzt den Fokus auf das erste bedienbare Element im Overlay. */
function focusOverlay(overlay) {
  if (!overlay) return;
  const focusables = overlayFocusables(overlay);
  if (focusables.length) focusables[0].focus();
}

/** Merkt sich das auslösende Element, damit der Fokus später zurückkehren kann. */
function rememberOverlayReturn(overlay) {
  if (overlay) overlayReturnFocus.set(overlay, document.activeElement);
}

/** Merkt sich den Fokus, blendet das Overlay ein und fokussiert es. */
function openOverlay(overlay) {
  if (!overlay) return;
  rememberOverlayReturn(overlay);
  overlay.style.display = "flex";
  focusOverlay(overlay);
}

/** Blendet das Overlay aus und gibt den Fokus an das auslösende Element zurück. */
function closeOverlay(overlay) {
  if (!overlay) return;
  overlay.style.display = "none";
  const returnTo = overlayReturnFocus.get(overlay);
  overlayReturnFocus.delete(overlay);
  if (returnTo && typeof returnTo.focus === "function") returnTo.focus();
}

// Dokumentweite Tastatursteuerung für offene Overlays: Escape schliesst,
// Tab/Shift-Tab bleiben im Panel gefangen. Das Klappmenü hat einen eigenen
// Escape-Handler und ist hiervon unberührt.
document.addEventListener("keydown", (event) => {
  const overlay = currentOpenOverlay();
  if (!overlay) return;

  if (event.key === "Escape") {
    event.preventDefault();
    if (overlay.id === "identityOverlay") closeIdentityPrompt();
    else closeOverlay(overlay);
    return;
  }

  if (event.key === "Tab") {
    const focusables = overlayFocusables(overlay);
    if (!focusables.length) return;
    const first  = focusables[0];
    const last   = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !overlay.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !overlay.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }
});

// ---------- Sicherungs-Verlauf (nur Admin) ----------
byId("#btnBackups").onclick     = () => {
  rememberOverlayReturn(byId("#backupOverlay"));
  openBackupOverlay();
  focusOverlay(byId("#backupOverlay"));
};
byId("#btnCloseBackups").onclick = () => closeOverlay(byId("#backupOverlay"));
byId("#btnBackupNow").onclick   = createBackupNow;

// ---------- Feedback (für alle) ----------
byId("#btnFeedback").onclick       = () => {
  rememberOverlayReturn(byId("#feedbackOverlay"));
  openFeedbackOverlay();
  focusOverlay(byId("#feedbackOverlay"));
};
byId("#btnCloseFeedback").onclick  = () => closeOverlay(byId("#feedbackOverlay"));
byId("#btnSubmitFeedback").onclick = submitFeedback;

// ---------- Drucken / PDF ----------
byId("#btnPrint").onclick = () => window.print();

// ---------- Klappmenü (Werkzeugleiste) ----------
// Zwei Öffner für dasselbe Menü: der ☰-Knopf in der Kopfzeile (Desktop) und
// "Mehr" in der unteren Navigation (Handy). Es gibt nur EIN Menü-Markup.
(function initMenuToggle() {
  const menu    = byId("#toolbarActions");
  const buttons = [byId("#btnMenu"), byId("#btnNavMore")].filter(Boolean);
  if (!menu || buttons.length === 0) return;
  let lastOpener = buttons[0];
  const close = () => {
    menu.classList.remove("open");
    for (const b of buttons) b.setAttribute("aria-expanded", "false");
  };
  for (const btn of buttons) {
    btn.onclick = (event) => {
      event.stopPropagation();
      lastOpener = btn;
      const open = menu.classList.toggle("open");
      for (const b of buttons) b.setAttribute("aria-expanded", String(open && b === btn));
    };
  }
  // Klick auf eine Aktion oder ausserhalb schliesst das Menü wieder.
  menu.addEventListener("click", (event) => {
    if (event.target.closest(".toolbar-button")) close();
  });
  document.addEventListener("click", (event) => {
    if (!menu.contains(event.target) && !buttons.includes(event.target.closest("button"))) close();
  });
  // Escape schliesst das Menü und gibt den Fokus an den Öffner zurück.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.classList.contains("open")) {
      close();
      lastOpener.focus();
    }
  });
})();

// ---------- Untere Navigation (nur Handy sichtbar) ----------
// body[data-view] steuert per CSS (<=860px), welche Ansicht sichtbar ist:
// "trips" (Karten), "timeline" (Zeitachse), "people"/"cars" (Seitenleiste).
// Auf dem Desktop ist die Leiste versteckt und data-view wirkungslos.
function setActiveView(viewKey) {
  document.body.dataset.view = viewKey;
  document.querySelectorAll("#bottomNav .nav-item[data-view]").forEach((item) => {
    const active = item.dataset.view === viewKey;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  // Personen/Autos zeigen die Seitenleiste mit dem passenden Bereich; ein
  // eingeklappter Zustand (Alt-Mechanismus) würde sonst ins Leere führen.
  if (viewKey === "people" || viewKey === "cars") {
    setListsCollapsed(false);
    const paneKey = viewKey === "people" ? "people" : "cars";
    document.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.dataset.pane === paneKey));
    document.querySelectorAll(".pane").forEach((p) => p.classList.remove("active"));
    const pane = byId("#pane-" + paneKey);
    if (pane) pane.classList.add("active");
    window.scrollTo({ top: 0 });
  }
}

(function initBottomNav() {
  const nav = byId("#bottomNav");
  if (!nav) return;
  nav.addEventListener("click", (event) => {
    const item = event.target.closest(".nav-item[data-view]");
    if (item) setActiveView(item.dataset.view);
  });
})();

// ---------- Listen ein-/ausklappen (Knopf in der Tab-Leiste, nur Handy) ----------
function setListsCollapsed(collapsed) {
  document.body.classList.toggle("lists-collapsed", collapsed);
  const btn = byId("#btnToggleLists");
  btn.textContent = collapsed ? "Einblenden" : "Ausblenden";
  btn.setAttribute("aria-expanded", String(!collapsed));
}
byId("#btnToggleLists").onclick = () =>
  setListsCollapsed(!document.body.classList.contains("lists-collapsed"));

// ---------- Probleme (Übersicht) ----------
byId("#btnProblems").onclick      = () => {
  openOverlay(byId("#problemOverlay"));
  renderProblemPanel();
};
byId("#btnCloseProblems").onclick = () => closeOverlay(byId("#problemOverlay"));

// ---------- Meine Fahrten (schreibgeschützt) ----------
byId("#btnMyTrips").onclick      = () => openMyTripsOverlay("");
byId("#btnCloseMyTrips").onclick = () => closeOverlay(byId("#myTripsOverlay"));

// ---------- Personen-Details (Klick auf einen Balken im Gantt) ----------
byId("#btnClosePersonDetail").onclick = () => closeOverlay(byId("#personDetailOverlay"));

// Klick/Tastatur auf einen Balken öffnet die Detailansicht der Person. Der
// Listener hängt am dauerhaften Board-Container; die Balken selbst werden bei
// jedem Rendern neu erzeugt, deshalb Delegation statt Handler pro Balken.
(function initPersonDetailFromBoard() {
  const board = byId("#boardBody");
  if (!board) return;
  const openFromEvent = (event) => {
    const bar = event.target.closest(".passenger-bar");
    const personId = bar && bar.dataset.personId;
    if (!personId) return;
    event.preventDefault();
    openPersonDetailOverlay(personId);
  };
  board.addEventListener("click", openFromEvent);
  board.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") openFromEvent(event);
  });
})();

/** Öffnet die schreibgeschützte Detailansicht einer Person mit Hin- und Rückfahrt. */
function openPersonDetailOverlay(personId) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return;

  byId("#personDetailTitle").textContent = `Details – ${person.name}`;

  // Bearbeiten dürfen Admins und die Person selbst (ownerToken).
  const editable = canModify(person);

  const legHtml = LEGS.map((leg) => {
    const dayIso = leg.key === "rueck" ? person.travelTo : person.travelFrom;
    const dateText = dayIso ? formatSwissDate(dayIso) : "kein Datum";
    const car = state.cars.find((c) => c.id === person[leg.carField]);
    const carText = isOevValue(person[leg.carField]) ? "🚆 mit dem ÖV" : car ? escapeHtml(car.name) : "noch nicht zugeteilt";
    const legDriver = car ? carDriverName(car, leg.key) : "";
    const driver = legDriver ? `<div class="meta">🚗 Fahrer:in: ${escapeHtml(legDriver)}</div>` : "";
    const change = editable
      ? `<div class="actions"><button class="mini-button" onclick="openCarPickerFromDetail('${person.id}', '${leg.key}')">Auto ändern</button></div>`
      : "";
    return `<div class="card">
        <div class="name">${leg.arrow} ${leg.label}</div>
        <div class="meta">Datum: ${escapeHtml(dateText)}</div>
        <div class="meta">Fahrzeug: ${carText}</div>
        ${driver}
        ${change}
      </div>`;
  }).join("");

  byId("#personDetailBody").innerHTML = `
    <div class="card"><div class="name">${escapeHtml(person.name)}</div>
      <div class="meta">${formatDateRange(person.travelFrom, person.travelTo)}</div>
    </div>
    ${legHtml}`;

  openOverlay(byId("#personDetailOverlay"));
}

// ---------- Zuteilungs-Auswahl (Bottom-Sheet aus der Fahrten-Ansicht) ----------
// Merkt sich, worauf sich die offene Auswahl bezieht. Zwei Modi:
// "seat" (freien Platz eines Autos besetzen → Personenliste) und
// "car" (Auto für eine Person wählen → Fahrzeugliste).
let pickerContext = null;

/** Öffnet die Personen-Auswahl für einen freien Platz. */
function openSeatPicker(carId, legKey) {
  const car = state.cars.find((c) => c.id === carId);
  const leg = LEGS.find((l) => l.key === legKey);
  if (!car || !leg) return;
  pickerContext = { mode: "seat", carId, legKey };
  byId("#pickerTitle").textContent = `${leg.arrow} ${leg.label} · ${car.name}`;
  byId("#pickerHint").textContent = "Wer soll hier mitfahren? Nicht wählbare Personen nennen den Grund.";
  byId("#pickerList").innerHTML = buildSeatPickerHtml(car, legKey);
  openPickerOverlay();
}

/** Öffnet die Fahrzeug-Auswahl für eine Person. */
function openCarPicker(personId, legKey) {
  const person = state.people.find((p) => p.id === personId);
  const leg = LEGS.find((l) => l.key === legKey);
  if (!person || !leg) return;
  pickerContext = { mode: "car", personId, legKey };
  byId("#pickerTitle").textContent = `${leg.arrow} ${leg.label} · ${person.name}`;
  byId("#pickerHint").textContent = "Auto wählen – nicht passende Autos nennen den Grund.";
  byId("#pickerList").innerHTML = buildCarPickerHtml(person, legKey);
  openPickerOverlay();
}

/** Blendet die Auswahl ein; ein bereits offenes Overlay schliesst vorher
    (es ist stets höchstens ein Overlay sichtbar – siehe Overlay-Helfer). */
function openPickerOverlay() {
  const open = currentOpenOverlay();
  if (open && open.id !== "pickerOverlay") closeOverlay(open);
  openOverlay(byId("#pickerOverlay"));
}

/** Aus der Personen-Detailansicht: dort schliessen, Auswahl öffnen. */
function openCarPickerFromDetail(personId, legKey) {
  openCarPicker(personId, legKey);
}

byId("#btnClosePicker").onclick = () => closeOverlay(byId("#pickerOverlay"));

// Auswahl getroffen: die bestehende, validierende Aktion übernimmt alles
// (Kapazität, Warn-Toasts, commit/undo/sync) – hier nur Werte durchreichen.
byId("#pickerList").addEventListener("click", (event) => {
  const option = event.target.closest("[data-pick-person], [data-pick-car]");
  if (!option || option.disabled || !pickerContext) return;
  const { mode, legKey } = pickerContext;
  if (mode === "seat" && option.dataset.pickPerson !== undefined) {
    assignPersonToCarLeg(option.dataset.pickPerson, legKey, pickerContext.carId);
  } else if (mode === "car" && option.dataset.pickCar !== undefined) {
    assignPersonToCarLeg(pickerContext.personId, legKey, option.dataset.pickCar);
  } else {
    return;
  }
  pickerContext = null;
  closeOverlay(byId("#pickerOverlay"));
});

// Tippen in der Fahrten-Kartenansicht: freier Platz → Personen-Auswahl,
// offene Person → Fahrzeug-Auswahl, zugeteilte Person → Detailansicht.
// Delegation auf dem dauerhaften Container (Karten werden neu gerendert).
(function initTripsViewInteraction() {
  const container = byId("#tripsBody");
  if (!container) return;
  container.addEventListener("click", (event) => {
    const seat = event.target.closest(".seat.free");
    if (seat) return openSeatPicker(seat.dataset.carId, seat.dataset.legKey);
    const person = event.target.closest(".trip-person");
    if (!person) return;
    if (person.classList.contains("open") && person.dataset.legKey) {
      return openCarPicker(person.dataset.personId, person.dataset.legKey);
    }
    openPersonDetailOverlay(person.dataset.personId);
  });
})();

/** Öffnet die "Meine Fahrten"-Ansicht und wählt optional eine Person vor. */
function openMyTripsOverlay(preselectId) {
  openOverlay(byId("#myTripsOverlay"));
  const select = byId("#myTripsSelect");
  const options = state.people
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`)
    .join("");
  select.innerHTML = `<option value="">– Person wählen –</option>` + options;
  if (preselectId) select.value = preselectId;
  select.onchange = () => renderMyTrips(select.value);
  renderMyTrips(select.value);
}

/** Zeigt die Hin-/Rückfahrt der gewählten Person schreibgeschützt an. */
function renderMyTrips(personId) {
  const detail = byId("#myTripsDetail");
  const person = state.people.find((p) => p.id === personId);
  if (!person) {
    detail.innerHTML = `<div class="hint">Bitte oben eine Person wählen.</div>`;
    return;
  }

  const legHtml = LEGS.map((leg) => {
    const car = state.cars.find((c) => c.id === person[leg.carField]);
    const carText = isOevValue(person[leg.carField]) ? "🚆 mit dem ÖV" : car ? escapeHtml(car.name) : "noch nicht zugeteilt";
    const legDriver = car ? carDriverName(car, leg.key) : "";
    const driver = legDriver ? `<div class="meta">🚗 Fahrer:in: ${escapeHtml(legDriver)}</div>` : "";
    return `<div class="card">
        <div class="name">${leg.arrow} ${leg.label}</div>
        <div class="meta">Fahrzeug: ${carText}</div>
        ${driver}
      </div>`;
  }).join("");

  const link = location.origin + location.pathname + "?person=" + encodeURIComponent(person.id);
  detail.innerHTML = `
    <div class="card"><div class="name">${escapeHtml(person.name)}</div>
      <div class="meta">${formatDateRange(person.travelFrom, person.travelTo)}</div>
    </div>
    ${legHtml}
    <div class="field" style="margin-top:10px">
      <label>Dein persönlicher Link</label>
      <input type="text" readonly value="${escapeHtml(link)}" onclick="this.select()">
    </div>`;
}

// ---------- Wer bist du? (Zuordnung Browser → Person) ----------
// Merkt sich in der Session, dass die Abfrage übersprungen wurde, damit sie
// beim selben Besuch nicht erneut aufpoppt (ein frischer Login fragt wieder).
// Über den Menüeintrag "Wer bin ich?" lässt sie sich jederzeit erneut öffnen.
const IDENTITY_DISMISS_KEY = "fahrtenplaner:identity-dismissed";

/** Die Person, der dieser Browser (per ownerToken) bereits zugeordnet ist. */
function currentIdentityPerson() {
  if (!myOwnerToken) return null;
  return state.people.find((p) => p.ownerToken && p.ownerToken === myOwnerToken) || null;
}

/** Füllt das Auswahlfeld und blendet die "Wer bist du?"-Abfrage ein. */
function openIdentityPrompt() {
  const current = currentIdentityPerson();
  identitySelectedValue = current ? current.id : "";
  byId("#identitySearch").value = current ? current.name : "";
  renderIdentityOptions("");
  closeIdentityList();
  openOverlay(byId("#identityOverlay"));
  byId("#identitySearch").focus();
}

// ---------- Suchbares Auswahlfeld für "Wer bist du?" ----------
// Native <select> lässt sich nicht durchsuchen. Darum eine schlanke Combobox:
// Texteingabe filtert die Namensliste, „neue Person“ steht dauerhaft ganz oben
// und ist damit auch bei vielen Personen sofort erreichbar.
const IDENTITY_ADD_VALUE = "__new__";
const IDENTITY_ADD_LABEL = "➕ neue Person hinterlegen";
let identitySelectedValue = "";
let identityActiveIndex = -1;

/** Die aktuell (gefiltert) angezeigten Optionen als {value,label,isAdd}. */
function identityOptionData(filter) {
  const needle = (filter || "").trim().toLowerCase();
  const people = state.people
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }))
    .filter((p) => !needle || p.name.toLowerCase().includes(needle))
    .map((p) => ({ value: p.id, label: p.name, isAdd: false }));
  // „neue Person“ immer zuoberst, unabhängig vom Filter.
  return [{ value: IDENTITY_ADD_VALUE, label: IDENTITY_ADD_LABEL, isAdd: true }, ...people];
}

/** Zeichnet die Optionsliste (Add-Eintrag oben, dann gefilterte Personen). */
function renderIdentityOptions(filter) {
  const list = byId("#identityOptions");
  const options = identityOptionData(filter);
  identityActiveIndex = -1;
  const rows = options.map((opt, i) =>
    `<button type="button" class="combo-option${opt.isAdd ? " combo-add" : ""}" role="option"
       tabindex="-1" data-value="${escapeHtml(opt.value)}" data-index="${i}"
       onmousedown="event.preventDefault()" onclick="chooseIdentityOption('${escapeHtml(opt.value)}')">
       ${escapeHtml(opt.label)}
     </button>`
  );
  list.innerHTML = rows.join("");
  list.dataset.count = String(options.length);
}

/** Öffnet die Optionsliste. */
function openIdentityList() {
  const list = byId("#identityOptions");
  list.style.display = "block";
  byId("#identitySearch").setAttribute("aria-expanded", "true");
}

/** Schliesst die Optionsliste. */
function closeIdentityList() {
  const list = byId("#identityOptions");
  list.style.display = "none";
  identityActiveIndex = -1;
  byId("#identitySearch").setAttribute("aria-expanded", "false");
  for (const el of list.querySelectorAll(".combo-option.active")) el.classList.remove("active");
}

/** Markiert die per Tastatur aktive Option und scrollt sie in den Blick. */
function setIdentityActive(index) {
  const opts = Array.from(byId("#identityOptions").querySelectorAll(".combo-option"));
  if (!opts.length) return;
  identityActiveIndex = (index + opts.length) % opts.length;
  opts.forEach((el, i) => el.classList.toggle("active", i === identityActiveIndex));
  opts[identityActiveIndex].scrollIntoView({ block: "nearest" });
}

/** Wählt eine Option: übernimmt Wert und Beschriftung, schliesst die Liste. */
function chooseIdentityOption(value) {
  identitySelectedValue = value;
  byId("#identitySearch").value = value === IDENTITY_ADD_VALUE ? IDENTITY_ADD_LABEL : personNameById(value);
  closeIdentityList();
  byId("#identitySearch").focus();
}

/** Name einer Person per id (leer, falls unbekannt). */
function personNameById(id) {
  const p = state.people.find((x) => x.id === id);
  return p ? p.name : "";
}

/**
 * Ermittelt beim Bestätigen den gewählten Wert. Bevorzugt die aktiv gewählte
 * Option; sonst wird der getippte Text eindeutig einer Person zugeordnet.
 */
function resolveIdentityValue() {
  if (identitySelectedValue) return identitySelectedValue;
  const text = byId("#identitySearch").value.trim().toLowerCase();
  if (!text) return "";
  if (text === IDENTITY_ADD_LABEL.toLowerCase()) return IDENTITY_ADD_VALUE;
  const matches = state.people.filter((p) => p.name.trim().toLowerCase() === text);
  return matches.length === 1 ? matches[0].id : "";
}

// Eingabe filtert die Liste; jede Änderung verwirft eine zuvor gewählte Option.
byId("#identitySearch").addEventListener("input", (event) => {
  identitySelectedValue = "";
  renderIdentityOptions(event.target.value);
  openIdentityList();
});
byId("#identitySearch").addEventListener("click", () => {
  renderIdentityOptions(byId("#identitySearch").value);
  openIdentityList();
});
byId("#identitySearch").addEventListener("keydown", (event) => {
  const listOpen = byId("#identityOptions").style.display !== "none";
  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (!listOpen) { renderIdentityOptions(byId("#identitySearch").value); openIdentityList(); }
    setIdentityActive(identityActiveIndex + 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    if (listOpen) setIdentityActive(identityActiveIndex - 1);
  } else if (event.key === "Enter") {
    if (listOpen && identityActiveIndex >= 0) {
      event.preventDefault();
      const active = byId("#identityOptions").querySelectorAll(".combo-option")[identityActiveIndex];
      if (active) chooseIdentityOption(active.dataset.value);
    }
  } else if (event.key === "Escape") {
    // Erst die offene Liste schliessen, ohne das ganze Overlay zu schliessen.
    if (listOpen) { event.stopPropagation(); event.preventDefault(); closeIdentityList(); }
  }
});
// Klick ausserhalb der Combobox schliesst die Liste. Bewusst auf "click" (nicht
// "mousedown"): Die in-flow-Liste verschiebt beim Schliessen die darunter
// liegenden Buttons. Würden wir schon bei mousedown schliessen, sprängen die
// Buttons noch VOR dem Klick nach oben und der Klick (z.B. auf „Später") landete
// ins Leere. Bei "click" ist das Layout zum Zeitpunkt des Klicks stabil.
document.addEventListener("click", (event) => {
  const combo = byId("#identityCombo");
  if (combo && !combo.contains(event.target)) closeIdentityList();
});

/** Blendet die Abfrage aus und merkt sich (für diese Session), dass sie weg soll. */
function closeIdentityPrompt() {
  closeOverlay(byId("#identityOverlay"));
  try { sessionStorage.setItem(IDENTITY_DISMISS_KEY, "1"); } catch { /* ignore */ }
}

/** Zeigt die Abfrage nur, falls Browser noch keiner Person zugeordnet und nicht übersprungen. */
function maybePromptIdentity() {
  if (currentIdentityPerson()) return; // bereits bekannt
  let dismissed = false;
  try { dismissed = sessionStorage.getItem(IDENTITY_DISMISS_KEY) === "1"; } catch { /* ignore */ }
  if (dismissed) return;
  openIdentityPrompt();
}

// Menüeintrag: Abfrage bewusst erneut öffnen (auch wenn schon zugeordnet/übersprungen).
byId("#btnWhoAmI").onclick = () => {
  try { sessionStorage.removeItem(IDENTITY_DISMISS_KEY); } catch { /* ignore */ }
  openIdentityPrompt();
};

byId("#btnIdentitySkip").onclick = closeIdentityPrompt;

// Escape schliesst die Abfrage dokumentweit (siehe Overlay-Helfer oben);
// Klick auf den Hintergrund schliesst sie ebenfalls (wie "Später").
byId("#identityOverlay").addEventListener("mousedown", (event) => {
  if (event.target === byId("#identityOverlay")) closeIdentityPrompt();
});

byId("#btnIdentityConfirm").onclick = () => {
  const value = resolveIdentityValue();
  if (!value) return showToast("Bitte wähle deinen Namen", true);

  if (value === IDENTITY_ADD_VALUE) {
    // Zum Personen-Formular wechseln, damit die Person sich selbst anlegt.
    // Eingeklappte Bereiche vorher öffnen – sonst scrollten wir ins Leere.
    closeIdentityPrompt();
    // Auf dem Handy zeigt erst die Personen-Ansicht die Seitenleiste;
    // das zugeklappte Formular muss ausserdem geöffnet werden.
    setActiveView("people");
    setEntryFormVisible("person", true);
    const input = byId("#personNameInput");
    if (input) {
      if (typeof scrollEditFormIntoView === "function") scrollEditFormIntoView("person");
      input.focus();
    }
    showToast("Trag dich im Personen-Formular als neue Person ein");
    return;
  }

  const person = state.people.find((p) => p.id === value);
  if (!person) return showToast("Person nicht gefunden", true);
  // Diesen Browser als Besitzer eintragen, sofern der Eintrag noch keinem
  // anderen Browser gehört – dann kann die Person ihre Fahrt selbst bearbeiten.
  // "quiet": diese Zuordnung ist keine echte Planänderung, deshalb sollen
  // andere Clients dafür keinen Hinweis-Toast sehen und ihren Rückgängig-
  // Verlauf behalten.
  if (person.ownerToken && person.ownerToken !== myOwnerToken) {
    // Der Eintrag gehört bereits einem anderen Browser – typischerweise dem
    // der Person, die alle erfasst hat. Da das Besitz-Token nur ein weiches
    // Bearbeitungsrecht ist (keine echte Identität), darf man ihn nach
    // ausdrücklicher Rückfrage übernehmen; das alte Gerät verliert dann das
    // Bearbeitungsrecht auf diesen Eintrag.
    const proceed =
      typeof confirm !== "function" ||
      confirm(
        `„${person.name}" ist bereits einem anderen Gerät zugeordnet ` +
        `(z.B. dem, das den Eintrag angelegt hat).\n\n` +
        `Bist du wirklich ${person.name}? Dann übernimmt dieses Gerät die Zuordnung.`
      );
    if (!proceed) return;
  }
  assignCurrentBrowserIdentity(person);
  commit({ quiet: true });
  closeIdentityPrompt();
  showToast(`Willkommen, ${person.name}!`);
};

// ---------- Design (hell/dunkel) ----------
const THEME_KEY = "fahrtenplaner:theme";

function applyTheme(theme) {
  const light = theme === "light";
  document.body.classList.toggle("light", light);
  const btn = byId("#btnTheme");
  if (btn) btn.textContent = light ? "☀️" : "🌙";
}

(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
  applyTheme(saved === "light" ? "light" : "dark");
})();

byId("#btnTheme").onclick = () => {
  const light = !document.body.classList.contains("light");
  applyTheme(light ? "light" : "dark");
  try { localStorage.setItem(THEME_KEY, light ? "light" : "dark"); } catch { /* ignore */ }
};

// Tab-Umschaltung zwischen Fahrzeugen und Personen.
document.querySelectorAll(".tab").forEach((tab) => {
  tab.onclick = () => {
    // Sind die Listen eingeklappt, klappt ein Tab-Klick sie wieder auf –
    // sonst wechselte man einen unsichtbaren Bereich.
    if (document.body.classList.contains("lists-collapsed")) setListsCollapsed(false);
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".pane").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    byId("#pane-" + tab.dataset.pane).classList.add("active");
  };
});

// ---------- Start ----------
// Zustand vom Server laden und Live-Synchronisation starten.
// (initSync stammt aus sync.js und wird nur im Browser geladen.)
updateUndoButton();
initSync().then(() => {
  // Tiefer Link "?person=<id>" öffnet direkt die persönliche Ansicht.
  const match = location.search.match(/[?&]person=([^&]+)/);
  if (match) {
    const personId = decodeURIComponent(match[1]);
    if (state.people.some((p) => p.id === personId)) {
      openMyTripsOverlay(personId);
      return;
    }
  }
  // Sonst: einmalig fragen, wer der Browser ist (Zuordnung zu einer Person).
  maybePromptIdentity();
});
