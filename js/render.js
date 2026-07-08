"use strict";

// =====================================================================
//  Rendering
//  Zeichnet den Zustand in die Oberfläche: Seitenleiste (Fahrzeug- und
//  Personenliste) und die Zeitachse (Gantt-Diagramm).
//  Rendering ist rein lesend – es verändert den Zustand nie.
// =====================================================================

// ---------------------------------------------------------------------
//  Seitenleiste
// ---------------------------------------------------------------------

// Freitext-Filter für die beiden Listen (rein Anzeige, kein Zustand).
const listFilter = { cars: "", people: "" };

// Gerade hervorgehobene Person (rein Anzeige, wird nicht gespeichert). Sie wird
// in jeder Ansicht gleich markiert, damit man eine Person überall wiederfindet.
const uiState = { selectedPersonId: null };

/** true, wenn diese Person gerade hervorgehoben ist. */
function isSelectedPerson(personId) {
  return !!personId && uiState.selectedPersonId === personId;
}

/** Setzt die hervorgehobene Person (oder null) und zeichnet die Ansichten neu. */
function setSelectedPerson(personId) {
  uiState.selectedPersonId = personId || null;
  renderPersonList();
  renderTimeline(); // zeichnet auch die "Nicht zugeteilt"-Leiste neu
}

/** Schaltet die Hervorhebung für eine Person an/aus. */
function toggleSelectedPerson(personId) {
  setSelectedPerson(uiState.selectedPersonId === personId ? null : personId);
}

/**
 * Zeigt oben an der Zeitachse einen kleinen "Fokus"-Chip mit dem Namen der
 * hervorgehobenen Person und einem ✕ zum Aufheben. Rein zur Orientierung –
 * verschwindet, sobald keine Person ausgewählt ist.
 */
function renderFocusIndicator() {
  const el = byId("#focusIndicator");
  if (!el) return;
  const person = state.people.find((p) => p.id === uiState.selectedPersonId);
  if (!person) {
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  el.style.display = "";
  el.innerHTML =
    `🔎 <span class="focus-name">${escapeHtml(person.name)}</span>` +
    `<button type="button" class="focus-clear" title="Hervorhebung aufheben" ` +
    `onclick="setSelectedPerson(null)">✕</button>`;
}

/**
 * Liefert eine alphabetisch nach Name sortierte Kopie einer Liste (deutsche
 * Sortierung, Gross-/Kleinschreibung egal). Rein für die Anzeige – der
 * gespeicherte Zustand behält seine ursprüngliche Reihenfolge.
 * @template {{ name?: string }} T
 * @param {T[]} list
 * @returns {T[]}
 */
function sortedByName(list) {
  return list
    .slice()
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "de", { sensitivity: "base" }));
}

/** Setzt den Filtertext der Fahrzeugliste und zeichnet sie neu. */
function setCarFilter(text) {
  listFilter.cars = (text || "").trim().toLowerCase();
  renderCarList();
}

/** Setzt den Filtertext der Personenliste und zeichnet sie neu. */
function setPersonFilter(text) {
  listFilter.people = (text || "").trim().toLowerCase();
  renderPersonList();
}

/**
 * Aktualisiert die beiden Fahrzeug-Auswahlfelder (Hin/Rück) im Personenformular.
 * Nicht passende Autos (falscher Fahrttag, zeitlich ausserhalb, voll) bleiben
 * sichtbar, sind aber deaktiviert und nennen den Grund. Massgeblich sind die
 * aktuell im Formular eingetragenen Reisedaten.
 */
function renderCarDropdowns() {
  const formPerson = {
    id: "",
    travelFrom: (byId("#personFromInput") || {}).value || "",
    travelTo:   (byId("#personToInput")   || {}).value || "",
  };
  const selects = [
    { id: "#personCarHinSelect",   legKey: "hin" },
    { id: "#personCarRueckSelect", legKey: "rueck" },
  ];
  for (const { id, legKey } of selects) {
    const select = byId(id);
    if (!select) continue;
    const previousValue = select.value;
    select.innerHTML =
      '<option value="">– automatisch –</option>' +
      sortedByName(state.cars)
        .map((car) => {
          const reason = carLegDisableReason(car, legKey, formPerson);
          // Die aktuell gewählte Zuteilung bleibt wählbar (sonst liesse sich
          // ein bestehender Eintrag beim Bearbeiten nicht mehr speichern).
          const disabled = reason && car.id !== previousValue;
          return `<option value="${car.id}" ${disabled ? "disabled" : ""}>${escapeHtml(car.name)}${reason ? ` (${reason})` : ""}</option>`;
        })
        .join("");
    select.value = previousValue;
  }
}

function renderCarList() {
  byId("#carCountLabel").textContent = String(state.cars.length);

  if (state.cars.length === 0) {
    byId("#carListContainer").innerHTML = `<div class="hint">Noch keine Fahrzeuge.</div>`;
    return;
  }

  const filter = listFilter.cars;
  const visibleCars = sortedByName(
    filter
      ? state.cars.filter((car) =>
          (car.name + " " + (car.driverHin || "") + " " + (car.driverRueck || "") + " " + (car.comment || "")).toLowerCase().includes(filter))
      : state.cars
  );

  byId("#carCountLabel").textContent =
    filter ? `${visibleCars.length}/${state.cars.length}` : String(state.cars.length);

  if (visibleCars.length === 0) {
    byId("#carListContainer").innerHTML = `<div class="hint">Kein Fahrzeug passt zum Filter.</div>`;
    return;
  }

  const driverConflicts = carsWithDriverConflict();
  const drivers = sortedByName(state.people.filter((p) => p.canDrive));
  const seats = (car) => passengerSeats(car);

  byId("#carListContainer").innerHTML = visibleCars
    .map((car) => {
      const hinCount   = carOccupants(car, "carIdHin").length;
      const rueckCount = carOccupants(car, "carIdRueck").length;
      const isFull     = hinCount >= seats(car) || rueckCount >= seats(car);

      // Je Fahrtrichtung eine eigene Fahrer:in-Auswahl – jemand kann hin-
      // und eine andere Person zurückfahren. Nur fahrberechtigte Personen.
      let anyDriverUnknown = false;
      const driverSelects = LEGS.map((leg) => {
        const legDriver = carDriverName(car, leg.key);
        const options =
          `<option value="">– keine Fahrer:in –</option>` +
          drivers
            .map((p) => {
              const selected = p.name.trim().toLowerCase() === legDriver.toLowerCase();
              return `<option value="${escapeHtml(p.name)}" ${selected ? "selected" : ""}>${escapeHtml(p.name)}</option>`;
            })
            .join("");
        // Fahrer:in ist gesetzt, aber (noch) nicht in der Auswahl (z.B. Import
        // einer Person, die nicht fahrberechtigt markiert ist).
        const unknown = legDriver && !drivers.some(
          (p) => p.name.trim().toLowerCase() === legDriver.toLowerCase()
        );
        anyDriverUnknown = anyDriverUnknown || unknown;
        return `
          <div class="field" style="min-width:0">
            <label style="font-size:12px">🚗 ${leg.arrow} ${leg.short}</label>
            <select onchange="setCarDriver('${car.id}', '${leg.key}', this.value)">
              ${options}
              ${unknown ? `<option value="${escapeHtml(legDriver)}" selected>${escapeHtml(legDriver)} (nicht fahrberechtigt)</option>` : ""}
            </select>
          </div>`;
      });
      const driverSelect = `<div class="two-columns" style="margin:6px 0 0">${driverSelects.join("")}</div>`;

      const driverWarning = anyDriverUnknown
        ? `<div class="meta" style="color:var(--warn)">⚠ Fahrer:in ist nicht als fahrberechtigt markiert</div>`
        : "";

      const conflictWarning = driverConflicts.has(car.id)
        ? `<div class="meta" style="color:var(--bad)">⚠ Eine Fahrer:in dieses Autos fährt dieselbe Richtung bei einem weiteren Fahrzeug</div>`
        : "";

      const commentNote = car.comment
        ? `<div class="meta">📝 ${escapeHtml(car.comment)}</div>`
        : "";

      // Fahrzeuge, die niemandem zugeteilt werden können, deutlich rot markieren.
      const noTimespan = !car.availableFrom || !car.availableTo;
      const noDriver   = !carDriverName(car, "hin") && !carDriverName(car, "rueck");
      const timespanAlert = noTimespan
        ? `<div class="meta alert" title="Ohne Anreise- und Abreisedatum kann das Fahrzeug niemandem zugeteilt werden.">⛔ Kein Zeitfenster gesetzt</div>`
        : "";
      const driverAlert = noDriver
        ? `<div class="meta alert" title="Jedes Fahrzeug braucht eine Fahrer:in – sonst kann niemand mitfahren.">⛔ Keine Fahrer:in festgelegt</div>`
        : "";
      const cardAlert = noTimespan || noDriver ? " alert" : "";

      const editable = canModify(car);
      const actions = editable
        ? `<div class="actions">
             <button class="mini-button" onclick="beginEditCar('${car.id}')">bearbeiten</button>
             <button class="mini-button delete" onclick="deleteCar('${car.id}')">löschen</button>
           </div>`
        : "";

      return `
        <div class="card${cardAlert}">
          <div class="top">
            <div>
              <div class="name">${escapeHtml(car.name)}</div>
              <div class="meta">${formatDateRange(car.availableFrom, car.availableTo)}</div>
              ${commentNote}
              ${timespanAlert}
            </div>
            <span class="chip ${isFull ? "full" : "free"}">→${hinCount}/${seats(car)} · ←${rueckCount}/${seats(car)}</span>
          </div>
          ${driverSelect}
          ${driverAlert}
          ${driverWarning}
          ${conflictWarning}
          ${actions}
        </div>`;
    })
    .join("");
}

function renderPersonList() {
  byId("#personCountLabel").textContent = String(state.people.length);

  if (state.people.length === 0) {
    byId("#personListContainer").innerHTML = `<div class="hint">Noch keine Personen.</div>`;
    return;
  }

  const filter = listFilter.people;
  const visiblePeople = sortedByName(
    filter
      ? state.people.filter((p) =>
          (p.name + " " + (p.carWish || "")).toLowerCase().includes(filter))
      : state.people
  );

  byId("#personCountLabel").textContent =
    filter ? `${visiblePeople.length}/${state.people.length}` : String(state.people.length);

  if (visiblePeople.length === 0) {
    byId("#personListContainer").innerHTML = `<div class="hint">Keine Person passt zum Filter.</div>`;
    return;
  }

  byId("#personListContainer").innerHTML = visiblePeople
    .map((person) => {
      // Je Fahrtrichtung: Chip mit Auto (oder „frei"), Warnung bei schlechtem
      // zeitlichem Fit und ein Lösen-Knopf für fixierte Zuteilungen.
      const legRows = LEGS.map((leg) => {
        const car = state.cars.find((c) => c.id === person[leg.carField]);
        const pinned = Boolean(person[leg.pinField]);
        const chip = car
          ? `<span class="chip car">${escapeHtml(car.name.split("–")[0].trim())}</span>`
          : `<span class="chip">frei</span>`;
        const unpin = pinned
          ? `<button class="mini-button" onclick="unpinPersonLeg('${person.id}', '${leg.key}')">lösen</button>`
          : "";
        const badFit = car && !personLegDateMatch(person, car, leg.key)
          ? ` <span class="fit-warn" title="Der ${leg.label}-Tag von ${escapeHtml(person.name)} passt nicht zum Fahrttag von ${escapeHtml(car.name)} – das Auto fährt je Richtung nur einmal.">⚠ passt zeitlich nicht</span>`
          : "";
        return `<div class="meta" style="display:flex;align-items:center;gap:6px">
            <span title="${leg.label}">${leg.arrow} ${leg.short}</span>${chip}${pinned ? " 📌" : ""}${badFit}${unpin}
          </div>`;
      }).join("");

      const wishNote = person.carWish
        ? `<div class="meta" style="color:var(--route)" title="Unverbindlicher Wunsch aus dem Formular">
             💭 Wunsch: ${escapeHtml(person.carWish)}</div>`
        : "";

      const drivesCar = carDrivenBy(person);
      const canDriveLocked = Boolean(drivesCar);
      const lockNote = canDriveLocked
        ? ` 🔒 (fährt ${escapeHtml(drivesCar.name.split("–")[0].trim())})`
        : "";
      const lockTitle = canDriveLocked
        ? ` title="${escapeHtml(person.name)} fährt ${escapeHtml(drivesCar.name.split("–")[0].trim())} – „kann fahren“ lässt sich erst abwählen, wenn die Person dort als Fahrer:in entfernt wurde."`
        : "";
      const canDriveToggle = `
        <label class="meta can-drive-toggle${canDriveLocked ? " locked" : ""}" style="display:flex;align-items:center;gap:6px;cursor:pointer"${lockTitle}>
          <input type="checkbox" ${person.canDrive ? "checked" : ""}
                 onchange="setPersonCanDrive('${person.id}', this.checked)">
          🚗 kann fahren${lockNote}
        </label>`;

      const editable = canModify(person);
      const actions = editable
        ? `<div class="actions">
             <button class="mini-button" onclick="beginEditPerson('${person.id}')">bearbeiten</button>
             <button class="mini-button delete" onclick="deletePerson('${person.id}')">löschen</button>
           </div>`
        : "";

      return `
        <div class="card person-card${isSelectedPerson(person.id) ? " selected" : ""}" data-person-id="${escapeHtml(person.id)}">
          <div class="top">
            <div>
              <div class="name">${escapeHtml(person.name)}</div>
              <div class="meta">${formatDateRange(person.travelFrom, person.travelTo)}</div>
            </div>
          </div>
          ${legRows}
          ${wishNote}
          ${canDriveToggle}
          ${actions}
        </div>`;
    })
    .join("");
}

// ---------------------------------------------------------------------
//  Zeitachse (Gantt)
// ---------------------------------------------------------------------

/**
 * Gesamter Datumsbereich aller Fahrzeuge und Personen, leicht gepolstert.
 * @returns {{ start: number, end: number, span: number } | null}
 */
function computeTimelineBounds() {
  const allTimestamps = [
    ...state.cars.flatMap((car)      => [dateToMs(car.availableFrom), dateToMs(car.availableTo)]),
    ...state.people.flatMap((person) => [dateToMs(person.travelFrom), dateToMs(person.travelTo)]),
  ].filter((ms) => !Number.isNaN(ms));

  if (allTimestamps.length === 0) return null;

  // Auf ganze Tage ausrichten: Der Achsen-Beginn ist Mitternacht des frühesten
  // Tages, das Ende Mitternacht *nach* dem spätesten Tag. So bekommt jeder Tag
  // eine eigene Spalte, der letzte Tag bleibt vollständig sichtbar und alle
  // Balken/Linien sitzen exakt auf den Tages-Grenzen.
  const minMs    = Math.min(...allTimestamps);
  const maxMs    = Math.max(...allTimestamps);
  const start    = Math.floor(minMs / MILLISECONDS_PER_DAY) * MILLISECONDS_PER_DAY;
  const dayCount = Math.round((maxMs - start) / MILLISECONDS_PER_DAY) + 1;
  const span     = dayCount * MILLISECONDS_PER_DAY;
  return { start, end: start + span, span, dayCount };
}

/**
 * Datums-Markierungen (Ticks) als HTML-String für die Kopfzeile – eine Spalte
 * pro Tag. Bei vielen Tagen wird nur jede n-te Spalte beschriftet, damit die
 * Kopfzeile lesbar bleibt; die Spaltenlinien (und damit die Ausrichtung der
 * Balken) bleiben aber täglich.
 * @param {number} start    Achsen-Beginn in ms (Mitternacht).
 * @param {number} dayCount Anzahl der Tage/Spalten.
 * @returns {string}
 */
function buildTimeTicks(start, dayCount) {
  const labelEvery = Math.max(1, Math.ceil(dayCount / TARGET_TICK_COUNT));
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  let html = "";
  for (let i = 0; i < dayCount; i++) {
    const date  = new Date(start + MILLISECONDS_PER_DAY * i);
    const label = i % labelEvery === 0 ? `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.` : "";
    html += `<div class="tick">${label}</div>`;
  }
  return html;
}

/**
 * Verteilt Balken-Items auf mehrere Zeilen, damit sich keine zwei Balken
 * verdecken. Ein Item belegt entweder genau einen Tag (`item.dateMs` gesetzt –
 * so werden Fahrten je Richtung gezeichnet) oder – als Rückfall – das gesamte
 * Reisefenster der Person.
 * @param {{person: Person, dateMs?: number}[]} items
 * @returns {{ item: object, row: number }[]}
 */
function stackItemsIntoRows(items) {
  const rowEndTimes = []; // rowEndTimes[r] = spätestes Ende in Zeile r

  const withMs = items.map((item) => {
    const hasDay = item.dateMs !== undefined;
    const rawStart = hasDay ? item.dateMs : dateToMs(item.person.travelFrom);
    const rawEnd   = hasDay ? item.dateMs + MILLISECONDS_PER_DAY : dateToMs(item.person.travelTo);
    return {
      item,
      startMs: Number.isNaN(rawStart) ? -Infinity : rawStart,
      endMs:   Number.isNaN(rawEnd)   ?  Infinity : rawEnd,
    };
  });

  withMs.sort((a, b) => a.startMs - b.startMs);

  return withMs.map(({ item, startMs, endMs }) => {
    // Erste Zeile suchen, deren letzter Balken vor diesem beginnt.
    let row = 0;
    while (rowEndTimes[row] !== undefined && rowEndTimes[row] > startMs) {
      row++;
    }
    rowEndTimes[row] = endMs;
    return { item, row };
  });
}

/**
 * Baut eine Fahrzeug-Zeile (Label + Balken) für die Zeitachse. Personen
 * erscheinen je Fahrtrichtung (Hin/Rück), für die sie diesem Auto zugeteilt
 * sind, als eigener Balken (mit Richtungs-Pfeil).
 * @param {Car}                  car
 * @param {number}               colorIndex       Index für die Farbe des Punkts.
 * @param {(ms: number)=>number} msToPercent      Umrechnung ms → %-Position.
 * @param {number}               tickWidthPercent Breite eines Ticks in %.
 * @returns {string} HTML-String.
 */
function buildLane(car, colorIndex, msToPercent, tickWidthPercent) {
  const seats = passengerSeats(car);

  // Balken-Items je Fahrtrichtung; Überbelegung wird pro Richtung geprüft.
  // Gezählt werden die Sitzbeleger:innen (Mitfahrer:innen + Fahrer:in); als
  // Balken gezeichnet werden die Mitfahrer:innen sowie – separat – die Fahrer:in.
  const items = [];
  const legCounts = {};
  const legOver = {};
  const legDriverMissing = {};
  for (const leg of LEGS) {
    // Fahrer:in je Richtung – Hin und Rück können verschiedene Personen fahren.
    const driverOccupant = carDriverOccupant(car, leg.key);
    const driverId = driverOccupant ? driverOccupant.id : null;
    const passengers = carPassengers(car, leg.carField);
    // Anzeige/Warnung nach tatsächlichem Sitzbedarf pro Fahrttag (Fahrer:in zählt mit).
    legCounts[leg.key] = peakSeatsOnLeg(car, leg.key);
    legOver[leg.key]   = legCounts[leg.key] > seats;
    legDriverMissing[leg.key] = Boolean(legDriverGap(car, leg.key));
    for (const person of passengers) {
      // Fahrer:in wird als eigener Balken gezeigt (nicht doppelt als Mitfahrer).
      if (person.id === driverId) continue;
      // Ein Balken je Richtung an genau dem Reisetag dieser Richtung.
      items.push({ person, leg, over: legOver[leg.key], dateMs: legTravelMs(person, leg.key), isDriver: false });
    }
    if (driverOccupant) {
      items.push({
        person: driverOccupant,
        leg,
        over: false,
        dateMs: legTravelMs(driverOccupant, leg.key),
        isDriver: true,
      });
    }
  }

  const placedBars = stackItemsIntoRows(items);

  const BAR_HEIGHT_PX = 24;
  const rowCount      = Math.max(1, new Set(placedBars.map((b) => b.row)).size);
  const laneHeightPx  = Math.max(64, 22 + rowCount * BAR_HEIGHT_PX);
  const laneColor     = `hsl(${(colorIndex * 67) % 360} 45% 55%)`;

  const carStart = dateToMs(car.availableFrom);
  const carEnd   = dateToMs(car.availableTo);
  const availabilityBand =
    !Number.isNaN(carStart) && !Number.isNaN(carEnd)
      ? `<div class="availability-band" style="left:${msToPercent(carStart)}%;
           width:${msToPercent(carEnd + MILLISECONDS_PER_DAY) - msToPercent(carStart)}%"></div>`
      : "";

  const passengerBars = placedBars
    .map(({ item, row }) => {
      const { person, leg, over, isDriver, dateMs } = item;
      const hasDate    = !Number.isNaN(dateMs);
      const leftPct    = hasDate ? msToPercent(dateMs) : 2;
      // Genau ein Tag breit: bis zur Tages-Linie des Folgetags.
      const widthPct   = hasDate ? Math.max(2, msToPercent(dateMs + MILLISECONDS_PER_DAY) - msToPercent(dateMs)) : 12;
      const doesNotFit = !isDriver && !personLegDateMatch(person, car, leg.key);
      const dayIso     = leg.key === "rueck" ? person.travelTo : person.travelFrom;
      const label      = isDriver ? `Fahrer:in ${leg.short}` : leg.label;
      const arrow      = isDriver ? `🚗${leg.arrow}` : leg.arrow;

      return `<div
        class="passenger-bar leg-${leg.key} ${isDriver ? "driver-bar" : ""} ${over ? "over-capacity" : ""} ${doesNotFit ? "bad-fit" : ""} ${isSelectedPerson(person.id) ? "selected" : ""}"
        style="left:${leftPct}%; width:${widthPct}%; top:${8 + row * BAR_HEIGHT_PX}px"
        data-person-id="${escapeHtml(person.id)}" role="button" tabindex="0"
        title="${escapeHtml(person.name)} · ${label} · ${formatShortDate(dayIso)}">
        ${arrow} ${escapeHtml(person.name)}
      </div>`;
    })
    .join("");

  const seatLabel = LEGS
    .map((leg) => {
      const over = legOver[leg.key] ? ' <span style="color:var(--bad)">!</span>' : "";
      const noDrv = legDriverMissing[leg.key]
        ? ' <span style="color:var(--bad)" title="Diese Richtung hat Mitfahrer:innen, aber keine passende Fahrer:in – das Auto kann so nicht fahren.">🚗!</span>'
        : "";
      return `${leg.arrow} ${legCounts[leg.key]}/${seats}${over}${noDrv}`;
    })
    .join(" · ");

  // Fahrer:in-Label: eine Person für beide Richtungen → nur der Name;
  // verschiedene (oder nur eine Richtung besetzt) → mit Richtungspfeilen.
  const hinDriver   = carDriverName(car, "hin");
  const rueckDriver = carDriverName(car, "rueck");
  const firstWord = (n) => n.split("–")[0].trim();
  let driverLabel = "";
  if (hinDriver && hinDriver.toLowerCase() === rueckDriver.toLowerCase()) {
    driverLabel = `<div class="lane-driver">🚗 ${escapeHtml(firstWord(hinDriver))}</div>`;
  } else if (hinDriver || rueckDriver) {
    const parts = [];
    if (hinDriver)   parts.push(`→ ${escapeHtml(firstWord(hinDriver))}`);
    if (rueckDriver) parts.push(`← ${escapeHtml(firstWord(rueckDriver))}`);
    driverLabel = `<div class="lane-driver">🚗 ${parts.join(" · ")}</div>`;
  }

  return `
    <div class="lane" style="min-height:${laneHeightPx}px">
      <div class="lane-label">
        <div class="car-name">
          <span class="dot" style="background:${laneColor}"></span>
          ${escapeHtml(car.name)}
        </div>
        ${driverLabel}
        <div class="seat-count">${seatLabel}</div>
      </div>
      <div class="lane-track" style="--tick-width:${tickWidthPercent}%">
        ${availabilityBand}${passengerBars}
      </div>
    </div>`;
}

function renderTimeline() {
  const board = byId("#boardBody");
  renderFocusIndicator();

  if (state.cars.length === 0) {
    board.innerHTML = `
      <div class="empty">
        <div class="big">Noch keine Fahrzeuge</div>
        Lege links Fahrzeuge und Personen an${adminMode ? " – oder lade das Demo oben rechts" : ""}.
      </div>`;
    byId("#dateRangeLabel").textContent   = "";
    byId("#unassignedWrap").style.display = "none";
    return;
  }

  const bounds = computeTimelineBounds();
  if (!bounds) {
    board.innerHTML = `
      <div class="empty">
        <div class="big">Keine Datumsangaben gesetzt</div>
        Trage Daten bei Fahrzeugen und Personen ein, um die Achse zu sehen.
      </div>`;
    renderUnassignedBar();
    return;
  }

  const { start, end, span, dayCount } = bounds;
  byId("#dateRangeLabel").textContent =
    `${formatSwissDate(new Date(start).toISOString().slice(0, 10))} – ${formatSwissDate(new Date(end - MILLISECONDS_PER_DAY).toISOString().slice(0, 10))}`;

  const msToPercent      = (/** @type {number} */ ms) => ((ms - start) / span) * 100;
  const tickWidthPercent = 100 / dayCount;

  const lanesHtml = sortedByName(state.cars)
    .map((car, index) => buildLane(car, index, msToPercent, tickWidthPercent))
    .join("");

  // --day-count erlaubt dem CSS, auf kleinen Bildschirmen jedem Tag eine
  // Mindestbreite zu geben (seitlich wischbar), damit die Namen in den
  // Balken lesbar bleiben. Auf grossen Bildschirmen bleibt alles unverändert.
  board.innerHTML = `
    <div class="gantt${uiState.selectedPersonId ? " has-selection" : ""}" style="--day-count:${dayCount}">
      <div class="lane-container">
        <div class="time-header">
          <div class="lane-head" title="Jede Zeile ist ein Fahrzeug">🚗 Fahrzeuge</div>
          <div class="ticks-row">${buildTimeTicks(start, dayCount)}</div>
        </div>
        ${lanesHtml}
      </div>
    </div>`;

  renderUnassignedBar();
}

/** Zeigt unten alle noch offenen Zuteilungen je Fahrtrichtung mit Dropdown. */
function renderUnassignedBar() {
  const wrap = byId("#unassignedWrap");

  // Ein Eintrag je Person und Fahrtrichtung, die noch kein Auto hat.
  const openLegs = [];
  for (const person of sortedByName(state.people)) {
    for (const leg of LEGS) {
      if (!person[leg.carField]) openLegs.push({ person, leg });
    }
  }

  if (openLegs.length === 0) {
    wrap.style.display = "none";
    return;
  }

  wrap.style.display = "block";
  byId("#unassignedCountLabel").textContent = String(openLegs.length);
  byId("#unassignedBar").innerHTML = openLegs
    .map(({ person, leg }) => {
      const carOptions = sortedByName(state.cars)
        .map((car) => {
          const reason = carLegDisableReason(car, leg.key, person);
          return `<option value="${car.id}" ${reason ? "disabled" : ""}>
            ${escapeHtml(car.name)}${reason ? ` (${reason})` : ""}
          </option>`;
        })
        .join("");

      return `
        <div class="unassigned-person${isSelectedPerson(person.id) ? " selected" : ""}" data-person-id="${escapeHtml(person.id)}">
          <span>${leg.arrow} ${escapeHtml(person.name)}</span>
          <span class="meta">${leg.label} · ${formatDateRange(person.travelFrom, person.travelTo)}</span>
          <select onchange="assignPersonToCarLeg('${person.id}', '${leg.key}', this.value)">
            <option value="">zuteilen…</option>
            ${carOptions}
          </select>
        </div>`;
    })
    .join("");
}

/** Aktualisiert alle Bereiche der Seite. */
function renderEverything() {
  renderCarDropdowns();
  renderCarList();
  renderPersonList();
  renderTimeline();
  renderCapacityBar();
  renderProblemPanel();
}

/**
 * Kopfzeile: kompakte Kennzahlen (belegte Plätze je Richtung, offene
 * Fahrten). Schreibt in #capacityBar, falls vorhanden.
 */
function renderCapacityBar() {
  const el = byId("#capacityBar");
  if (!el) return;
  const summary = computePlanSummary();
  if (summary.carsCount === 0 && summary.peopleCount === 0) {
    el.textContent = "";
    return;
  }
  const legText = summary.legs
    .map((leg) => `${leg.arrow} ${leg.assigned}/${summary.peopleCount}`)
    .join(" · ");
  const open = summary.openLegs > 0 ? ` · ${summary.openLegs} offen` : " · alle zugeteilt";
  el.textContent = `${summary.peopleCount} Personen · ${summary.totalSeats} Plätze · ${legText}${open}`;
}

/**
 * Aktualisiert den Problem-Zähler in der Kopfzeile und die Liste im
 * Problem-Overlay. Beides ist optional (nur wenn die Elemente existieren).
 */
function renderProblemPanel() {
  const problems = typeof collectPlanProblems === "function" ? collectPlanProblems() : [];

  const btn = byId("#btnProblems");
  if (btn) {
    if (problems.length === 0) {
      btn.style.display = "none";
    } else {
      btn.style.display = "";
      const bad = problems.filter((p) => p.severity === "bad").length;
      btn.textContent = `⚠ Probleme (${problems.length})`;
      btn.className = "toolbar-button" + (bad ? " danger" : "");
    }
  }

  const list = byId("#problemList");
  if (!list) return;
  if (problems.length === 0) {
    list.innerHTML = `<div class="hint">Keine Probleme gefunden – alles im grünen Bereich. ✅</div>`;
    return;
  }
  list.innerHTML = problems
    .map((p) => {
      const color = p.severity === "bad" ? "var(--bad)" : "var(--warn)";
      const icon = p.severity === "bad" ? "⛔" : "⚠";
      return `<div class="problem-item" style="border-left-color:${color}">
          ${icon} ${escapeHtml(p.message)}
        </div>`;
    })
    .join("");
}
