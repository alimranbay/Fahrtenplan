"use strict";

// =====================================================================
//  Planungslogik
//  Die fachlichen Kernregeln: Wie viele Plätze hat ein Auto? Passt eine
//  Person zeitlich? Ist ein Auto überbelegt? Und die automatische
//  Zuteilung, die darauf aufbaut.
// =====================================================================

/**
 * Gesamtzahl der Sitzplätze eines Fahrzeugs. Die Fahrer:in wird hier NICHT
 * abgezogen – sie fährt am Ende selbst mit und belegt einen der Plätze
 * (siehe `carOccupants`). Kapazität = alle Sitze.
 * @param {Car} car
 * @returns {number}
 */
function passengerSeats(car) {
  return Math.max(0, car.totalSeats);
}

/**
 * Name der Fahrer:in eines Fahrzeugs für EINE Richtung. Hin- und Rückfahrt
 * können verschiedene Fahrer:innen haben (jemand fährt hin, jemand anderes
 * zurück).
 * @param {Car}    car
 * @param {string} legKey "hin" oder "rueck"
 * @returns {string}
 */
function carDriverName(car, legKey) {
  return ((legKey === "rueck" ? car.driverRueck : car.driverHin) || "").trim();
}

/**
 * Liefert die Fahrer:in einer Fahrtrichtung als Sitzbeleger:in – ein
 * Personenobjekt mit Reisefenster. Fehlen der Fahrer:in eigene Reisedaten,
 * nehmen wir das Fahrzeugfenster an, damit sie trotzdem als Belegung zählt.
 * @param {Car}    car
 * @param {string} legKey "hin" oder "rueck"
 * @returns {Person | null}
 */
function carDriverOccupant(car, legKey) {
  const driverName = carDriverName(car, legKey);
  if (!driverName) return null;
  const driverPerson = findPersonByName(driverName);
  if (!driverPerson) return null;
  return driverPerson.travelFrom && driverPerson.travelTo
    ? driverPerson
    : { ...driverPerson, travelFrom: car.availableFrom, travelTo: car.availableTo };
}

/**
 * Ergänzt eine Personenliste um die Fahrer:in der Richtung, falls diese eine
 * bekannte Person ist und noch nicht in der Liste steht. So belegt die
 * Fahrer:in in der Kapazitätsrechnung genau einen Sitz.
 * @param {Car}      car
 * @param {Person[]} people
 * @param {string}   legKey "hin" oder "rueck"
 * @returns {Person[]}
 */
function includeDriverOccupant(car, people, legKey) {
  const driver = carDriverOccupant(car, legKey);
  if (!driver) return people;
  if (people.some((p) => p.id === driver.id)) return people;
  return [...people, driver];
}

/**
 * Alle Sitzbeleger:innen eines Fahrzeugs für eine Fahrtrichtung: die
 * zugeteilten Mitfahrer:innen plus die Fahrer:in (einmalig, ohne Doppelzählung).
 * @param {Car}    car
 * @param {string} legField Feldname der Richtung ("carIdHin" / "carIdRueck").
 * @returns {Person[]}
 */
function carOccupants(car, legField) {
  const legKey = legField === "carIdRueck" ? "rueck" : "hin";
  return includeDriverOccupant(car, carPassengers(car, legField), legKey);
}

/**
 * Passt das Reisefenster der Person vollständig in das Fahrzeugfenster?
 * Fehlt eine Angabe, blockieren wir nicht (gibt true zurück).
 * @param {Person} person
 * @param {Car}    car
 * @returns {boolean}
 */
function personFitsCarWindow(person, car) {
  const personStart = dateToMs(person.travelFrom);
  const personEnd   = dateToMs(person.travelTo);
  const carStart    = dateToMs(car.availableFrom);
  const carEnd      = dateToMs(car.availableTo);
  const anyDateMissing = [personStart, personEnd, carStart, carEnd].some(Number.isNaN);
  if (anyDateMissing) return true;
  return carStart <= personStart && carEnd >= personEnd;
}

/**
 * Das Reisedatum einer Fahrtrichtung: Die Hinfahrt findet am Anreisetag
 * (travelFrom) statt, die Rückfahrt am Abreisetag (travelTo).
 * @param {Person} person
 * @param {string} legKey  "hin" oder "rueck"
 * @returns {number} ms (oder NaN, wenn kein Datum gesetzt ist)
 */
function legTravelMs(person, legKey) {
  return dateToMs(legKey === "rueck" ? person.travelTo : person.travelFrom);
}

/**
 * Passt eine einzelne Fahrtrichtung zeitlich zum Fahrzeug? Geprüft wird nur
 * der konkrete Reisetag dieser Richtung (Hin = Anreise, Rück = Abreise),
 * nicht das gesamte Reisefenster. So darf jemand mit einem früh abfahrenden
 * Auto anreisen und mit einem später verfügbaren Auto zurückfahren, ohne dass
 * fälschlich „passt zeitlich nicht" erscheint. Fehlt eine Angabe, blockieren
 * wir nicht (true).
 * @param {Person} person
 * @param {Car}    car
 * @param {string} legKey  "hin" oder "rueck"
 * @returns {boolean}
 */
function personLegFitsCar(person, car, legKey) {
  const dateMs   = legTravelMs(person, legKey);
  const carStart = dateToMs(car.availableFrom);
  const carEnd   = dateToMs(car.availableTo);
  if ([dateMs, carStart, carEnd].some(Number.isNaN)) return true;
  return carStart <= dateMs && dateMs <= carEnd;
}

/**
 * Das effektive Reisedatum eines Fahrzeugs für eine Richtung. Autos fahren je
 * Richtung genau EINMAL: massgeblich ist der Reisetag der Fahrer:in (Hin =
 * ihre Anreise, Rück = ihre Abreise). Ohne Fahrer:in gilt der häufigste
 * Reisetag der bereits zugeteilten Mitfahrer:innen (Gleichstand → frühester
 * Tag). Gibt es weder Fahrer:in noch datierte Mitfahrer:innen, ist der
 * Fahrttag noch offen (null).
 * @param {Car}    car
 * @param {string} legKey  "hin" oder "rueck"
 * @param {string} [excludePersonId]  Diese Person nicht mitzählen – wichtig,
 *   wenn geprüft wird, ob GENAU SIE zum Auto passt (sonst stimmt sie über
 *   ihren eigenen Fahrttag mit ab).
 * @returns {string | null}  ISO-Datum oder null
 */
function effectiveTravelDate(car, legKey, excludePersonId) {
  const dateField = legKey === "rueck" ? "travelTo" : "travelFrom";
  const legField  = legKey === "rueck" ? "carIdRueck" : "carIdHin";

  const driverName = carDriverName(car, legKey);
  const driver = driverName ? findPersonByName(driverName) : null;
  if (driver && driver[dateField]) return driver[dateField];

  /** @type {Map<string, number>} */
  const votes = new Map(); // ISO-Datum → Anzahl Mitfahrer:innen mit diesem Fahrttag
  for (const person of carPassengers(car, legField)) {
    if (driver && person.id === driver.id) continue;
    if (excludePersonId && person.id === excludePersonId) continue;
    const iso = person[dateField];
    if (!iso) continue;
    votes.set(iso, (votes.get(iso) || 0) + 1);
  }

  let best = null;
  let bestCount = 0;
  for (const [iso, count] of votes) {
    if (count > bestCount || (count === bestCount && best !== null && iso < best)) {
      best = iso;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Passt der Fahrttag der Person exakt zum effektiven Fahrttag des Autos?
 * Steht der Fahrttag des Autos noch nicht fest, greift die weichere
 * Fensterprüfung (`personLegFitsCar`). Fehlt der Person das eigene Datum,
 * blockieren wir nicht (true) – bestehende Konvention.
 * @param {Person} person
 * @param {Car}    car
 * @param {string} legKey  "hin" oder "rueck"
 * @returns {boolean}
 */
function personLegDateMatch(person, car, legKey) {
  const effective = effectiveTravelDate(car, legKey, person.id);
  if (!effective) return personLegFitsCar(person, car, legKey);
  const personMs = legTravelMs(person, legKey);
  if (Number.isNaN(personMs)) return true;
  return personMs === dateToMs(effective);
}

/**
 * Grund, warum ein Fahrzeug für diese Person/Richtung NICHT wählbar sein
 * sollte (für deaktivierte Dropdown-Einträge) – oder null, wenn es passt.
 * Priorität: falscher Fahrttag > zeitlich ausserhalb des Fensters > voll.
 * @param {Car}    car
 * @param {string} legKey  "hin" oder "rueck"
 * @param {Person} person  Echte Person oder Formular-Platzhalter mit
 *   travelFrom/travelTo (und optional id).
 * @returns {string | null}  Kurzer deutscher Grund, z.B. "fährt am 16.07."
 */
function carLegDisableReason(car, legKey, person) {
  const effective = effectiveTravelDate(car, legKey, person.id);
  const personMs  = legTravelMs(person, legKey);
  if (effective && !Number.isNaN(personMs) && personMs !== dateToMs(effective)) {
    return `fährt am ${formatShortDate(effective)}`;
  }
  if (!effective && !personLegFitsCar(person, car, legKey)) {
    return "passt zeitlich nicht";
  }
  const legField = legKey === "rueck" ? "carIdRueck" : "carIdHin";
  const assigned = carPassengers(car, legField).filter((p) => p.id !== person.id);
  if (wouldExceedCapacity(car, legKey, assigned, person)) return "voll";
  return null;
}

/**
 * Maximale Zahl gleichzeitig ANWESENDER Personen über den gesamten Aufenthalt
 * (Sweep-Line über Start-/End-Ereignisse). Hinweis: Für die Sitzkapazität wird
 * das NICHT mehr verwendet – dort zählt `peakSeatsOnLeg` pro Fahrttag. Diese
 * Funktion bleibt als allgemeines Belegungsmaß (und für Tests) erhalten.
 * @param {Person[]} people
 * @returns {number}
 */
function maxConcurrentPassengers(people) {
  /** @type {[number, number][]} */
  const events = []; // [zeitpunkt, +1 bei Anreise / -1 bei Abreise]

  for (const person of people) {
    const start = dateToMs(person.travelFrom);
    const end   = dateToMs(person.travelTo);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    events.push([start, +1], [end, -1]);
  }

  // Bei Gleichstand zuerst Abreisen (-1), damit ein Wechsel am selben
  // Tag nicht als Überlappung gewertet wird.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let current = 0;
  let peak    = 0;
  for (const [, delta] of events) {
    current += delta;
    peak = Math.max(peak, current);
  }
  return peak;
}

/**
 * Sitzbedarf einer Fahrtrichtung. Ein Sitz wird nur an der tatsächlichen Fahrt
 * belegt: An jedem Reisetag dieser Richtung sitzen die Mitfahrer:innen DIESES
 * Tages plus die Fahrer:in (die jede Fahrt selbst fährt) im Auto. Zwei Personen,
 * die an unterschiedlichen Tagen fahren, belegen denselben Sitz also NACH­einander
 * und zählen nicht gegeneinander. Rückgabe: das Maximum über alle Fahrttage.
 *
 * Das ist die maßgebliche Kapazitätsrechnung (im Gegensatz zu
 * `maxConcurrentPassengers`, das den gesamten Aufenthalt betrachtet).
 * @param {Car}      car
 * @param {string}   legKey        "hin" oder "rueck"
 * @param {Person[]} [passengers]  Mitfahrer:innen (ohne Fahrer:in). Ohne Angabe
 *   werden die dieser Richtung zugeteilten Personen genommen.
 * @returns {number}
 */
function peakSeatsOnLeg(car, legKey, passengers) {
  const leg  = LEGS.find((l) => l.key === legKey);
  const list = passengers || (leg ? carPassengers(car, leg.carField) : []);

  const driver   = carDriverOccupant(car, legKey);
  const driverId = driver ? driver.id : null;

  const perDay = new Map(); // Reisetag (ms) → Anzahl datierter Mitfahrer:innen
  let everyDay = 0;         // ohne eigenes Datum: konservativ auf jeder Fahrt dabei
  for (const person of list) {
    if (driverId && person.id === driverId) continue; // Fahrer:in unten separat
    const dayMs = legTravelMs(person, legKey);
    if (Number.isNaN(dayMs)) { everyDay++; continue; }
    perDay.set(dayMs, (perDay.get(dayMs) || 0) + 1);
  }

  const driverSeat = driver ? 1 : 0; // Fahrer:in fährt jede Fahrt selbst mit
  if (perDay.size === 0) return everyDay + driverSeat;

  let peak = 0;
  for (const count of perDay.values()) {
    peak = Math.max(peak, count + everyDay + driverSeat);
  }
  return peak;
}

/**
 * Wären in `car` auf der Richtung `legKey` zu viele Personen gleichzeitig
 * im Auto, wenn `candidate` dazukäme? Gezählt wird pro Fahrttag (siehe
 * `peakSeatsOnLeg`); die Fahrer:in belegt dabei ebenfalls einen Sitz.
 * @param {Car}      car
 * @param {string}   legKey    "hin" oder "rueck"
 * @param {Person[]} assigned  Bereits zugeteilte Mitfahrer:innen.
 * @param {Person}   [candidate] Potenzielle neue Person.
 * @returns {boolean}
 */
function wouldExceedCapacity(car, legKey, assigned, candidate) {
  const list = candidate ? [...assigned, candidate] : assigned.slice();
  return peakSeatsOnLeg(car, legKey, list) > passengerSeats(car);
}

/**
 * Länge des Fahrzeugfensters in Millisekunden.
 * Kürzere Fenster = weniger flexibel → werden zuerst befüllt.
 * @param {Car} car
 * @returns {number}
 */
function carWindowLength(car) {
  return dateToMs(car.availableTo) - dateToMs(car.availableFrom);
}

/**
 * Alle Personen, die diesem Fahrzeug für eine Fahrtrichtung zugeteilt sind.
 * @param {Car}    car
 * @param {string} legField Feldname der Richtung ("carIdHin" / "carIdRueck").
 * @returns {Person[]}
 */
function carPassengers(car, legField) {
  return state.people.filter((p) => p[legField] === car.id);
}

// ---------------------------------------------------------------------
//  Fahrer:innen (fahrberechtigte Personen)
// ---------------------------------------------------------------------

/**
 * Sucht eine Person anhand ihres Namens (Gross-/Kleinschreibung egal).
 * @param {string} name
 * @returns {Person | undefined}
 */
function findPersonByName(name) {
  const key = (name || "").trim().toLowerCase();
  if (!key) return undefined;
  return state.people.find((p) => p.name.trim().toLowerCase() === key);
}

/**
 * Das Fahrzeug, das diese Person als Fahrer:in fährt (oder undefined).
 * Mit `legKey` wird nur die eine Richtung geprüft – wer nur die Hinfahrt
 * fährt, darf auf der Rückfahrt woanders mitfahren. Ohne `legKey` zählt
 * jede Richtung (z.B. für die "kann fahren"-Sperre).
 * @param {Person} person
 * @param {string} [legKey] "hin" oder "rueck"; weggelassen = beide.
 * @returns {Car | undefined}
 */
function carDrivenBy(person, legKey) {
  const key = (person && person.name ? person.name : "").trim().toLowerCase();
  if (!key) return undefined;
  const keys = legKey ? [legKey] : ["hin", "rueck"];
  return state.cars.find((c) =>
    keys.some((k) => carDriverName(c, k).toLowerCase() === key)
  );
}

/**
 * Überschneiden sich zwei Datumsfenster (teilen sie mindestens einen Tag)?
 * Fehlt eine Datumsangabe, wird vorsichtshalber Überschneidung angenommen
 * (wir können ein Doppel nicht ausschliessen).
 * @param {string} aFrom @param {string} aTo @param {string} bFrom @param {string} bTo
 * @returns {boolean}
 */
function windowsOverlap(aFrom, aTo, bFrom, bTo) {
  const aStart = dateToMs(aFrom);
  const aEnd   = dateToMs(aTo);
  const bStart = dateToMs(bFrom);
  const bEnd   = dateToMs(bTo);
  if ([aStart, aEnd, bStart, bEnd].some(Number.isNaN)) return true;
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Ist die für eine Richtung eingetragene Fahrer:in auch fahrberechtigt
 * (canDrive)? Ohne Fahrer:in gilt es als in Ordnung.
 * @param {Car}    car
 * @param {string} legKey "hin" oder "rueck"
 * @returns {boolean}
 */
function driverIsAllowed(car, legKey) {
  const name = carDriverName(car, legKey);
  if (!name) return true;
  const person = findPersonByName(name);
  return Boolean(person && person.canDrive);
}

/**
 * Liefert die IDs aller Fahrzeuge, deren Fahrer:in DIESELBE Richtung eines
 * anderen Fahrzeugs fährt (Doppelbuchung: jede Richtung wird genau einmal
 * gefahren – zwei Hinfahrten kann eine Person nicht gleichzeitig fahren).
 * Hin bei Auto A und Rück bei Auto B ist dagegen erlaubt.
 * @returns {Set<string>}
 */
function carsWithDriverConflict() {
  const conflicting = new Set();
  for (const legKey of ["hin", "rueck"]) {
    for (let i = 0; i < state.cars.length; i++) {
      const a = state.cars[i];
      const aName = carDriverName(a, legKey).toLowerCase();
      if (!aName) continue;
      for (let j = i + 1; j < state.cars.length; j++) {
        const b = state.cars[j];
        if (carDriverName(b, legKey).toLowerCase() !== aName) continue;
        if (windowsOverlap(a.availableFrom, a.availableTo, b.availableFrom, b.availableTo)) {
          conflicting.add(a.id);
          conflicting.add(b.id);
        }
      }
    }
  }
  return conflicting;
}

/**
 * Prüft, ob `driverName` als Fahrer:in der Richtung `legKey` von `car` zu
 * einer Doppelbuchung führen würde (fährt dieselbe Richtung bereits bei einem
 * anderen, zeitlich überlappenden Fahrzeug).
 * @param {Car} car @param {string} driverName @param {string} legKey
 * @returns {Car | null} Das kollidierende Fahrzeug oder null.
 */
function findDriverClash(car, driverName, legKey) {
  const key = (driverName || "").trim().toLowerCase();
  if (!key) return null;
  for (const other of state.cars) {
    if (other.id === car.id) continue;
    if (carDriverName(other, legKey).toLowerCase() !== key) continue;
    if (windowsOverlap(car.availableFrom, car.availableTo, other.availableFrom, other.availableTo)) {
      return other;
    }
  }
  return null;
}

/**
 * Prüft je Fahrtrichtung, ob ein Fahrzeug Mitfahrer:innen bedient, dafür aber
 * keine passende Fahrer:in hat. Ein Auto kann eine Richtung nur fahren, wenn
 * eine Fahrer:in eingetragen ist, deren eigene Reisedaten den Reisetag dieser
 * Richtung abdecken (sonst „fährt" das Auto ohne Fahrer:in).
 * @param {Car}    car
 * @param {string} legKey  "hin" oder "rueck"
 * @returns {null | "missing" | "uncovered"}
 *   null        – in Ordnung (oder Richtung wird nicht genutzt),
 *   "missing"   – Mitfahrer:innen vorhanden, aber keine Fahrer:in eingetragen,
 *   "uncovered" – Fahrer:in eingetragen, ihre Reisedaten decken die Fahrt aber nicht ab.
 */
function legDriverGap(car, legKey) {
  const legField = legKey === "rueck" ? "carIdRueck" : "carIdHin";
  const driverName = carDriverName(car, legKey);
  const driverPerson = driverName ? findPersonByName(driverName) : null;
  const passengers = carPassengers(car, legField).filter(
    (p) => !driverPerson || p.id !== driverPerson.id,
  );
  if (passengers.length === 0) return null; // Richtung wird nicht genutzt
  if (!driverPerson) return "missing"; // niemand fährt das Auto auf dieser Fahrt

  // Deckt das eigene Reisefenster der Fahrer:in den Reisetag der Fahrt ab?
  // Ohne eigene Datumsangaben lässt sich das nicht prüfen (dann kein Alarm).
  const from = dateToMs(driverPerson.travelFrom);
  const to   = dateToMs(driverPerson.travelTo);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  const uncovered = passengers.some((p) => {
    const day = legTravelMs(p, legKey);
    return !Number.isNaN(day) && (day < from || day > to);
  });
  return uncovered ? "uncovered" : null;
}

/**
 * Prüft nach dem Bearbeiten eines Fahrzeugs, ob bestehende Zuteilungen dadurch
 * unpassend geworden sind (z.B. weniger Sitze oder ein engeres Zeitfenster).
 * Gibt eine kurze, menschenlesbare Warnung zurück oder null, wenn alles passt.
 * @param {Car} car
 * @returns {string | null}
 */
function carEditWarnings(car) {
  const seats = passengerSeats(car);
  const issues = [];
  for (const leg of LEGS) {
    if (peakSeatsOnLeg(car, leg.key) > seats) issues.push(`${leg.label} jetzt überbelegt`);
  }
  let badFit = 0;
  for (const leg of LEGS) {
    for (const person of carPassengers(car, leg.carField)) {
      if (!personLegDateMatch(person, car, leg.key)) badFit++;
    }
  }
  if (badFit) issues.push(`${badFit} Zuteilung(en) passen zeitlich nicht mehr`);
  for (const leg of LEGS) {
    const driverPerson = carDriverName(car, leg.key) ? findPersonByName(carDriverName(car, leg.key)) : null;
    // Je Richtung zählt nur der Fahrttag der Fahrer:in (Hin = Anreise,
    // Rück = Abreise) – der muss im Fahrzeugfenster liegen.
    if (driverPerson && !personLegFitsCar(driverPerson, car, leg.key)) {
      issues.push(`${leg.label}-Tag der Fahrer:in liegt ausserhalb des Verfügbarkeitsfensters`);
    }
  }
  return issues.length ? issues.join("; ") : null;
}

/**
 * Teilt alle nicht fixierten Personen automatisch zu – getrennt für
 * Hin- und Rückfahrt. Vorgehen je Richtung: nach Anreise sortieren, dann
 * jede Person ins am engsten passende Fahrzeug legen, das zeitlich passt
 * und durch sie nicht überbelegt wird.
 */
function autoAssignPeople() {
  if (!adminMode) return showToast("Auto-Vorschlag ist nur im Admin-Modus möglich", true);

  let placedCount = 0;
  let failedCount = 0;

  for (const leg of LEGS) {
    // Nicht fixierte Zuteilungen dieser Richtung zurücksetzen. Eine ÖV-Wahl
    // bleibt bestehen (sie ist eine bewusste Entscheidung, kein Auto-Platz).
    for (const person of state.people) {
      if (!person[leg.pinField] && !isOevValue(person[leg.carField])) person[leg.carField] = null;
    }

    /** @type {Record<string, Person[]>} */
    const assignedByCar = {};
    for (const car of state.cars) {
      assignedByCar[car.id] = carPassengers(car, leg.carField);
    }

    const peopleToPlace = state.people
      .filter((person) => !person[leg.carField])
      .sort((a, b) => (dateToMs(a.travelFrom) || 0) - (dateToMs(b.travelFrom) || 0));

    for (const person of peopleToPlace) {
      // Wer DIESE Richtung eines Autos fährt, sitzt dort – auf der anderen
      // Richtung darf die Person aber woanders mitfahren.
      const drivenCar = carDrivenBy(person, leg.key);
      const suitableCars = state.cars
        .filter((car) => !drivenCar || drivenCar.id === car.id)
        .filter((car) => personLegFitsCar(person, car, leg.key))
        // Autos fahren je Richtung genau einmal: der Fahrttag muss exakt passen.
        .filter((car) => personLegDateMatch(person, car, leg.key))
        .filter((car) => !wouldExceedCapacity(car, leg.key, assignedByCar[car.id], person))
        .sort((a, b) => carWindowLength(a) - carWindowLength(b));

      const chosenCar = suitableCars[0];
      if (chosenCar) {
        person[leg.carField] = chosenCar.id;
        assignedByCar[chosenCar.id].push(person);
        placedCount++;
      } else {
        failedCount++;
      }
    }
  }

  commit();
  showToast(
    failedCount
      ? `${placedCount} Fahrten zugeteilt, ${failedCount} ohne Platz`
      : `Alle Fahrten zugeteilt (${placedCount})`,
    failedCount > 0
  );
}

// ---------------------------------------------------------------------
//  Auswertung: Probleme & Zusammenfassung
// ---------------------------------------------------------------------

/**
 * Sammelt alle Planungsprobleme in einer Liste – ein einziger Ort, an dem
 * man sieht, was noch nicht stimmt. Rein lesend (verändert den Zustand nie).
 * @returns {{ type: string, severity: "bad"|"warn", message: string,
 *   personId?: string, carId?: string, legKey?: string }[]}
 */
function collectPlanProblems() {
  const problems = [];

  // 1) Überbelegung je Fahrzeug und Fahrtrichtung (pro Fahrttag; Fahrer:in zählt mit).
  for (const car of state.cars) {
    const seats = passengerSeats(car);
    for (const leg of LEGS) {
      const peak = peakSeatsOnLeg(car, leg.key);
      if (peak > seats) {
        problems.push({
          type: "over-capacity",
          severity: "bad",
          carId: car.id,
          legKey: leg.key,
          message: `${car.name}: ${leg.label} überbelegt (${peak}/${seats} gleichzeitig)`,
        });
      }
    }
  }

  // 2) Fahrer:in-Doppelbuchung (jede Fahrer:in nur einmal melden).
  const driverConflicts = carsWithDriverConflict();
  const reportedDrivers = new Set();
  for (const car of state.cars) {
    if (!driverConflicts.has(car.id)) continue;
    for (const leg of LEGS) {
      const key = carDriverName(car, leg.key).toLowerCase();
      if (!key || reportedDrivers.has(key)) continue;
      reportedDrivers.add(key);
      problems.push({
        type: "driver-conflict",
        severity: "bad",
        carId: car.id,
        message: `${carDriverName(car, leg.key)} fährt dieselbe Richtung bei mehreren Fahrzeugen`,
      });
    }
  }

  // 3) Fahrer:in nicht fahrberechtigt (je Richtung; dieselbe Person nur einmal).
  for (const car of state.cars) {
    const reported = new Set();
    for (const leg of LEGS) {
      const name = carDriverName(car, leg.key);
      if (!name || reported.has(name.toLowerCase())) continue;
      if (!driverIsAllowed(car, leg.key)) {
        reported.add(name.toLowerCase());
        problems.push({
          type: "driver-not-allowed",
          severity: "warn",
          carId: car.id,
          message: `${name} ist als Fahrer:in von ${car.name} eingetragen, aber nicht fahrberechtigt`,
        });
      }
    }
  }

  // 3b) Fahrer:in ist zugleich Mitfahrer:in in einem anderen Auto – unmöglich,
  //     denn wer fährt, sitzt auf DIESER Fahrt im eigenen Fahrzeug. Geprüft
  //     wird je Richtung: Wer nur die Hinfahrt fährt, darf auf der Rückfahrt
  //     woanders mitfahren.
  for (const person of state.people) {
    for (const leg of LEGS) {
      const drivenCar = carDrivenBy(person, leg.key);
      if (!drivenCar) continue;
      const carId = person[leg.carField];
      if (carId && !isOevValue(carId) && carId !== drivenCar.id) {
        const other = state.cars.find((c) => c.id === carId);
        problems.push({
          type: "driver-as-passenger",
          severity: "bad",
          personId: person.id,
          carId: drivenCar.id,
          legKey: leg.key,
          message: `${person.name} fährt die ${leg.label} von ${drivenCar.name}, ist aber zugleich als Mitfahrer:in in ${other ? other.name : "einem anderen Auto"} eingetragen`,
        });
      }
    }
  }

  // 3c) Fahrzeug bedient eine Richtung mit Mitfahrer:innen, hat dafür aber
  //     keine (passende) Fahrer:in – ohne Fahrer:in kann das Auto nicht fahren.
  for (const car of state.cars) {
    for (const leg of LEGS) {
      const gap = legDriverGap(car, leg.key);
      if (!gap) continue;
      problems.push({
        type: gap === "missing" ? "leg-no-driver" : "driver-leg-uncovered",
        severity: "bad",
        carId: car.id,
        legKey: leg.key,
        message:
          gap === "missing"
            ? `${car.name}: ${leg.label} hat Mitfahrer:innen, aber keine:n Fahrer:in`
            : `${car.name}: ${carDriverName(car, leg.key)} fährt die ${leg.label} nicht mit – Reisedaten der Fahrer:in decken die Fahrt nicht ab`,
      });
    }
  }

  // 4) Zeitlich unpassende Zuteilungen und 5) offene (fehlende) Zuteilungen.
  for (const person of state.people) {
    for (const leg of LEGS) {
      const carId = person[leg.carField];
      if (!carId) {
        problems.push({
          type: "unassigned",
          severity: "warn",
          personId: person.id,
          legKey: leg.key,
          message: `${person.name}: ${leg.label} noch nicht zugeteilt`,
        });
        continue;
      }
      const car = state.cars.find((c) => c.id === carId);
      if (car && !personLegDateMatch(person, car, leg.key)) {
        const effective = effectiveTravelDate(car, leg.key, person.id);
        const personDay = leg.key === "rueck" ? person.travelTo : person.travelFrom;
        problems.push(
          effective
            ? {
                type: "date-mismatch",
                severity: "bad",
                personId: person.id,
                carId: car.id,
                legKey: leg.key,
                message: `${person.name}: ${leg.label} am ${formatShortDate(personDay)} – ${car.name} fährt am ${formatShortDate(effective)}`,
              }
            : {
                type: "bad-fit",
                severity: "bad",
                personId: person.id,
                carId: car.id,
                legKey: leg.key,
                message: `${person.name}: passt zeitlich nicht zu ${car.name} (${leg.label})`,
              }
        );
      }
    }
  }

  // 6) Der effektive Fahrttag eines Autos liegt ausserhalb seines eigenen
  //    Verfügbarkeitsfensters (z.B. Fahrer:in reist früher an als das Auto kann).
  for (const car of state.cars) {
    for (const leg of LEGS) {
      const effective = effectiveTravelDate(car, leg.key);
      if (!effective) continue;
      const ms       = dateToMs(effective);
      const carStart = dateToMs(car.availableFrom);
      const carEnd   = dateToMs(car.availableTo);
      if ([ms, carStart, carEnd].some(Number.isNaN)) continue;
      if (ms < carStart || ms > carEnd) {
        problems.push({
          type: "car-window-violated",
          severity: "warn",
          carId: car.id,
          legKey: leg.key,
          message: `${car.name}: ${leg.label} am ${formatShortDate(effective)} liegt ausserhalb des Verfügbarkeitsfensters (${formatDateRange(car.availableFrom, car.availableTo)})`,
        });
      }
    }
  }

  return problems;
}

/**
 * Alles, was eine Fahrten-Karte (Kartenansicht) über ein Fahrzeug auf einer
 * Richtung wissen muss. Rein lesend; setzt bestehende Regeln zusammen
 * (Fahrttag, Sitzbedarf, Fahrer:in), statt sie zu duplizieren.
 * @param {Car}    car
 * @param {string} legKey "hin" oder "rueck"
 * @returns {{ car: Car, legKey: string, travelDate: string | null,
 *   driverName: string, driverPerson: Person | null, passengers: Person[],
 *   seats: number, usedSeats: number, freeSeats: number, over: boolean,
 *   driverGap: null | "missing" | "uncovered" }}
 */
function tripCardData(car, legKey) {
  const legField     = legKey === "rueck" ? "carIdRueck" : "carIdHin";
  const driverName   = carDriverName(car, legKey);
  const driverPerson = driverName ? findPersonByName(driverName) : null;
  const passengers   = carPassengers(car, legField).filter(
    (p) => !driverPerson || p.id !== driverPerson.id
  );
  const seats     = passengerSeats(car);
  const usedSeats = peakSeatsOnLeg(car, legKey);
  return {
    car,
    legKey,
    travelDate: effectiveTravelDate(car, legKey),
    driverName,
    driverPerson: driverPerson || null,
    passengers,
    seats,
    usedSeats,
    freeSeats: Math.max(0, seats - usedSeats),
    over: usedSeats > seats,
    driverGap: legDriverGap(car, legKey),
  };
}

/**
 * Datengrundlage der Fahrten-Kartenansicht: je Richtung alle Fahrzeug-Karten
 * plus die Personen, die mit dem ÖV reisen oder noch offen sind. Unsortiert –
 * die Anzeige-Sortierung übernimmt render.js.
 * @returns {{ legs: { leg: typeof LEGS[0], cards: ReturnType<typeof tripCardData>[],
 *   oevPeople: Person[], unassignedPeople: Person[] }[] }}
 */
function buildTripsOverview() {
  return {
    legs: LEGS.map((leg) => ({
      leg,
      cards: state.cars.map((car) => tripCardData(car, leg.key)),
      oevPeople: state.people.filter((p) => isOevValue(p[leg.carField])),
      unassignedPeople: state.people.filter((p) => !p[leg.carField]),
    })),
  };
}

/**
 * Kennzahlen für die Kopfzeile: belegte Plätze je Richtung, Gesamtzahl der
 * Mitfahrer-Plätze und Anzahl noch offener Fahrten. Rein lesend.
 * @returns {{ carsCount: number, peopleCount: number, totalSeats: number,
 *   legs: { key: string, label: string, arrow: string, assigned: number }[],
 *   openLegs: number }}
 */
function computePlanSummary() {
  const totalSeats = state.cars.reduce((sum, car) => sum + passengerSeats(car), 0);
  let openLegs = 0;
  const legs = LEGS.map((leg) => {
    const assigned = state.people.filter((p) => p[leg.carField]).length;
    openLegs += state.people.length - assigned;
    return { key: leg.key, label: leg.label, arrow: leg.arrow, assigned };
  });
  return {
    carsCount: state.cars.length,
    peopleCount: state.people.length,
    totalSeats,
    legs,
    openLegs,
  };
}
