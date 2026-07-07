"use strict";

// =====================================================================
//  Demo-Daten (datumsgenau, Juli 2026)
//  Beispielhafter Datensatz zum Ausprobieren – lädt ein paar Fahrzeuge
//  und Personen und verteilt sie automatisch.
// =====================================================================

function loadDemoData() {
  const day = (/** @type {number} */ d) => `2026-07-${String(d).padStart(2, "0")}`;
  loadState({
    cars: [
      { name: "Lorenzo – VW Bus",  totalSeats: 7, availableFrom: day(10), availableTo: day(13) },
      { name: "Miriam – Kombi",    totalSeats: 5, availableFrom: day(10), availableTo: day(12) },
      { name: "Paolo – Limousine", totalSeats: 4, availableFrom: day(11), availableTo: day(14) },
    ],
    people: [
      { name: "Valentina", travelFrom: day(10), travelTo: day(12), carWish: "am liebsten mit Roberto" },
      { name: "Roberto",   travelFrom: day(10), travelTo: day(13) },
      { name: "Ingrid",    travelFrom: day(10), travelTo: day(12) },
      { name: "Sebastian", travelFrom: day(10), travelTo: day(11) },
      { name: "Charlotte", travelFrom: day(11), travelTo: day(14) },
      { name: "Nadia",     travelFrom: day(10), travelTo: day(12) },
      { name: "Oscar",     travelFrom: day(11), travelTo: day(13) },
    ],
  });
  autoAssignPeople();
}
