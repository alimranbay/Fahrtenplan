"use strict";

// =====================================================================
//  Demo-Daten (datumsgenau, Juli 2026)
//  Beispielhafter Datensatz zum Ausprobieren – lädt ein paar Fahrzeuge
//  und Personen und verteilt sie automatisch.
// =====================================================================

function loadDemoData() {
  const day = (/** @type {number} */ d) => `2026-07-${String(d).padStart(2, "0")}`;
  loadState({
    // Autos fahren je Richtung genau EINMAL (am Reisetag der Fahrer:in).
    // Die Demo bildet darum zwei Reisegruppen (Anreise 10. bzw. 11.) plus
    // Miriam, die mit der einen Gruppe hin- und der anderen zurückfährt.
    cars: [
      { name: "Roberto – VW Bus",    totalSeats: 7, availableFrom: day(10), availableTo: day(13), driverHin: "Roberto", driverRueck: "Roberto" },
      { name: "Charlotte – Kombi",   totalSeats: 5, availableFrom: day(11), availableTo: day(14), driverHin: "Charlotte", driverRueck: "Charlotte" },
      { name: "Paolo – Limousine",   totalSeats: 4, availableFrom: day(10), availableTo: day(14), driverHin: "Paolo", driverRueck: "Paolo" },
    ],
    people: [
      { name: "Roberto",   travelFrom: day(10), travelTo: day(13), canDrive: true },
      { name: "Charlotte", travelFrom: day(11), travelTo: day(14), canDrive: true },
      { name: "Paolo",     travelFrom: day(10), travelTo: day(14), canDrive: true },
      { name: "Valentina", travelFrom: day(10), travelTo: day(13), carWish: "am liebsten mit Roberto" },
      { name: "Ingrid",    travelFrom: day(10), travelTo: day(13) },
      { name: "Nadia",     travelFrom: day(10), travelTo: day(14) },
      { name: "Sebastian", travelFrom: day(11), travelTo: day(14) },
      { name: "Oscar",     travelFrom: day(11), travelTo: day(14) },
    ],
  });
  autoAssignPeople();
}
