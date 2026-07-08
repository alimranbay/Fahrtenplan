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

// ---------- Klappmenü (Werkzeugleiste auf kleinen Bildschirmen) ----------
(function initMenuToggle() {
  const btn  = byId("#btnMenu");
  const menu = byId("#toolbarActions");
  if (!btn || !menu) return;
  const close = () => { menu.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); };
  btn.onclick = (event) => {
    event.stopPropagation();
    const open = menu.classList.toggle("open");
    btn.setAttribute("aria-expanded", String(open));
  };
  // Klick auf eine Aktion oder ausserhalb schliesst das Menü wieder.
  menu.addEventListener("click", (event) => {
    if (event.target.closest(".toolbar-button")) close();
  });
  document.addEventListener("click", (event) => {
    if (!menu.contains(event.target) && event.target !== btn) close();
  });
  // Escape schliesst das Menü und gibt den Fokus an den Knopf zurück.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.classList.contains("open")) {
      close();
      btn.focus();
    }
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

// Klick auf eine Personen-Karte (Seitenliste) oder eine Zeile in "Nicht
// zugeteilt" hebt die Person überall hervor bzw. hebt die Hervorhebung wieder
// auf. Klicks auf Bedienelemente (Knöpfe, Auswahlfelder …) bleiben unberührt.
(function initPersonSelectFromLists() {
  const toggleFromEvent = (event) => {
    if (event.target.closest("button, select, input, label, a, textarea")) return;
    const card = event.target.closest("[data-person-id]");
    if (!card || !card.dataset.personId) return;
    toggleSelectedPerson(card.dataset.personId);
  };
  for (const id of ["#personListContainer", "#unassignedBar"]) {
    const container = byId(id);
    if (container) container.addEventListener("click", toggleFromEvent);
  }
})();

// Escape hebt die Hervorhebung auf, wenn gerade kein Overlay offen ist (offene
// Overlays fangen Escape zuvor selbst ab, siehe Overlay-Helfer oben).
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (currentOpenOverlay()) return;
  if (uiState.selectedPersonId) setSelectedPerson(null);
});

/** Öffnet die schreibgeschützte Detailansicht einer Person mit Hin- und Rückfahrt. */
function openPersonDetailOverlay(personId) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return;

  setSelectedPerson(personId);

  byId("#personDetailTitle").textContent = `Details – ${person.name}`;

  const legHtml = LEGS.map((leg) => {
    const dayIso = leg.key === "rueck" ? person.travelTo : person.travelFrom;
    const dateText = dayIso ? formatSwissDate(dayIso) : "kein Datum";
    const car = state.cars.find((c) => c.id === person[leg.carField]);
    const carText = car ? escapeHtml(car.name) : "noch nicht zugeteilt";
    const legDriver = car ? carDriverName(car, leg.key) : "";
    const driver = legDriver ? `<div class="meta">🚗 Fahrer:in: ${escapeHtml(legDriver)}</div>` : "";
    return `<div class="card">
        <div class="name">${leg.arrow} ${leg.label}</div>
        <div class="meta">Datum: ${escapeHtml(dateText)}</div>
        <div class="meta">Fahrzeug: ${carText}</div>
        ${driver}
      </div>`;
  }).join("");

  byId("#personDetailBody").innerHTML = `
    <div class="card"><div class="name">${escapeHtml(person.name)}</div>
      <div class="meta">${formatDateRange(person.travelFrom, person.travelTo)}</div>
    </div>
    ${legHtml}`;

  openOverlay(byId("#personDetailOverlay"));
}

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
    const carText = car ? escapeHtml(car.name) : "noch nicht zugeteilt";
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
byId("#identitySearch").addEventListener("focus", () => {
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
// Klick ausserhalb der Combobox schliesst die Liste.
document.addEventListener("mousedown", (event) => {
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
    setListsCollapsed(false);
    const tab = document.querySelector('.tab[data-pane="people"]');
    if (tab) tab.click();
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
  person.ownerToken = myOwnerToken;
  // Fahrzeuge, die diese Person fährt, wandern mit: so kann sie ihr (z.B. vom
  // Admin für sie erfasstes) Auto auch bearbeiten. Für Fahrzeuge gibt es
  // keinen eigenen "Wer bist du?"-Dialog – die Fahrer:in IST die Zuordnung.
  const nameKey = person.name.trim().toLowerCase();
  for (const car of state.cars) {
    const drivesLeg =
      (car.driverHin || "").trim().toLowerCase() === nameKey ||
      (car.driverRueck || "").trim().toLowerCase() === nameKey;
    if (drivesLeg) {
      car.ownerToken = myOwnerToken;
    }
  }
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
