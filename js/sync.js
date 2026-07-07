"use strict";

// =====================================================================
//  Live-Synchronisation mit dem Server
//  Dieses Skript läuft nur im Browser (nicht in den Tests). Es verbindet
//  den lokalen Zustand mit dem Server:
//    - beim Start den aktuellen Plan laden,
//    - über Server-Sent-Events (SSE) auf Änderungen anderer hören,
//    - eigene Änderungen an den Server schicken (leicht entkoppelt/
//      "debounced", damit schnelle Folgeänderungen zusammengefasst werden).
//
//  Fällt der Server aus, arbeitet die App mit dem zuletzt bekannten Stand
//  weiter (und nutzt notfalls den localStorage-Rückfall aus db.js).
// =====================================================================

// Wie lange (ms) mehrere Änderungen gesammelt werden, bevor gesendet wird.
const PUSH_DEBOUNCE_MS = 120;

let pushTimer = null;

// Über den Debounce hinweg gesammelte Sende-Optionen: backup bleibt erhalten,
// sobald EIN zusammengefasster commit() es verlangt hat; quiet gilt nur, wenn
// ALLE zusammengefassten Änderungen leise waren. Sonst würde ein schneller
// Folge-commit die Sicherung vor destruktiven Aktionen still verschlucken.
let pendingOpts = null;

// Zuletzt vom Server bestätigte Versionsnummer des Plans. Wird beim Laden
// (GET), bei Live-Updates (SSE) und nach jedem erfolgreichen eigenen
// Speichern aktualisiert. Dient der optimistischen Nebenläufigkeitsprüfung:
// beim Speichern schicken wir sie als ?base= mit; ist der Server weiter,
// hat jemand anderes zwischenzeitlich gespeichert und wir bekommen 409.
let knownVersion = null;

// Serialisiert eigene Übertragungen, damit aufeinanderfolgende Speicherungen
// erst die neue Version kennen (kein falscher 409 bei schnellen Eigen-Edits).
let pushChain = Promise.resolve();

// Zufällige Kennung dieses Browsers (nur für diese Sitzung). Wird beim
// Speichern mitgeschickt, damit der Server Fremdänderungen von den eigenen
// unterscheidbar an alle zurückmelden kann (Live-Sync-Hinweis).
const myClientId =
  (typeof crypto !== "undefined" && crypto.randomUUID && crypto.randomUUID()) ||
  String(Date.now()) + Math.random().toString(16).slice(2);

/**
 * Schickt den kompletten Zustand an den Server. Aufeinanderfolgende
 * Aufrufe innerhalb von PUSH_DEBOUNCE_MS werden zu einem Request
 * zusammengefasst (z.B. beim automatischen Zuteilen vieler Personen).
 * @param {{ cars: object[], people: object[] }} currentState
 * @param {{ backup?: boolean, quiet?: boolean }} [opts] backup=true → Server
 *        sichert vorher. quiet=true → andere Clients bekommen keinen
 *        Hinweis-Toast und ihr Rückgängig-Verlauf bleibt erhalten.
 */
function pushStateToServer(currentState, opts = {}) {
  const snapshot = JSON.stringify({ cars: currentState.cars, people: currentState.people });
  if (!pendingOpts) {
    pendingOpts = { backup: false, quiet: true };
  }
  pendingOpts.backup = pendingOpts.backup || Boolean(opts && opts.backup);
  pendingOpts.quiet = pendingOpts.quiet && Boolean(opts && opts.quiet);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const { backup, quiet } = pendingOpts;
    pendingOpts = null;
    // An die vorige Übertragung anhängen: die nächste eigene Speicherung
    // startet erst, wenn die vorige durch ist und knownVersion aktuell ist.
    pushChain = pushChain.then(() => sendStateToServer(snapshot, backup, quiet)).catch(() => {});
  }, PUSH_DEBOUNCE_MS);
}

/**
 * Führt die eigentliche Übertragung aus (nach dem Debounce, serialisiert).
 * Baut ?base= erst hier auf, also mit der aktuellsten bekannten Version.
 * @param {string} snapshot JSON-String des Zustands.
 * @param {boolean} backup Ob der Server vorher sichern soll.
 * @param {boolean} [quiet] Ob es eine "leise" Änderung ist.
 * @returns {Promise<void>}
 */
function sendStateToServer(snapshot, backup, quiet) {
  const params = new URLSearchParams();
  if (backup) params.set("backup", "1");
  if (quiet) params.set("quiet", "1");
  params.set("client", myClientId);
  if (typeof knownVersion === "number") params.set("base", String(knownVersion));
  return fetch("/api/state?" + params.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: snapshot,
  })
    .then(async (res) => {
      if (res.status === 401) {
        location.reload();
        return;
      }
      if (res.status === 409) {
        // Jemand anderes hat zwischenzeitlich gespeichert. Um dessen Änderung
        // nicht zu überschreiben, verwerfen wir den eigenen Sende-Versuch,
        // laden den aktuellen Serverstand und weisen darauf hin.
        showToast(
          "Plan wurde zwischenzeitlich von jemand anderem geändert – dein letzter Stand wurde NICHT gespeichert. Bitte prüfen und erneut anwenden.",
          true,
        );
        try {
          const fresh = await fetch("/api/state");
          if (fresh.ok) {
            const payload = await fresh.json();
            if (typeof payload.version === "number") knownVersion = payload.version;
            if (typeof clearUndoHistory === "function") clearUndoHistory();
            applyRemoteState(payload);
          }
        } catch {
          // Konnte nicht neu laden – SSE liefert den neuen Stand ohnehin nach.
        }
        return;
      }
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body && typeof body.version === "number") knownVersion = body.version;
      } else {
        // Anderer nicht-ok-Status (z.B. 500/503/400): Der Server hat die
        // Antwort zwar geliefert (kein Netzwerkfehler → .catch greift nicht),
        // aber der eigene Stand wurde NICHT gespeichert. Nutzer darauf
        // hinweisen, damit knownVersion nicht unbemerkt veraltet.
        showToast("Speichern am Server fehlgeschlagen", true);
      }
    })
    .catch(() => showToast("Speichern am Server fehlgeschlagen", true));
}

/**
 * Bittet den Server, sofort eine Sicherung anzulegen (unabhängig vom
 * stündlichen Zeitplan). Wird von config.js (requestServerBackup) genutzt.
 * @returns {Promise<void>}
 */
async function requestServerBackupNow() {
  try {
    await fetch("/api/backup", { method: "POST" });
  } catch {
    // Fehler still ignorieren – die stündliche Sicherung greift ohnehin.
  }
}

// ---------------------------------------------------------------------
//  Sicherungs-Verlauf (Overlay)
// ---------------------------------------------------------------------

/** Öffnet das Overlay und lädt die Liste der Sicherungen. */
async function openBackupOverlay() {
  byId("#backupOverlay").style.display = "flex";
  await loadBackupList();
}

/** Legt sofort eine Sicherung an und aktualisiert die Liste. */
async function createBackupNow() {
  try {
    const res = await fetch("/api/backup", { method: "POST" });
    if (res.status === 401) return location.reload();
    showToast("Sicherung angelegt");
  } catch {
    showToast("Sicherung fehlgeschlagen", true);
  }
  await loadBackupList();
}

/** Holt die Sicherungsliste vom Server und zeigt sie mit Vorschau an. */
async function loadBackupList() {
  const container = byId("#backupList");
  container.innerHTML = `<div class="hint">Lade…</div>`;
  let backups = [];
  try {
    const res = await fetch("/api/backups");
    if (res.status === 401) return location.reload();
    backups = (await res.json()).backups || [];
  } catch {
    container.innerHTML = `<div class="hint">Sicherungen konnten nicht geladen werden.</div>`;
    return;
  }

  if (backups.length === 0) {
    container.innerHTML = `<div class="hint">Noch keine Sicherungen vorhanden.</div>`;
    return;
  }

  container.innerHTML = backups
    .map((b) => {
      const when = b.datetime ? new Date(b.datetime).toLocaleString("de-CH") : b.file;
      const sample = (b.sample || []).map((n) => escapeHtml(n)).join(", ");
      const kb = Math.max(1, Math.round((b.size || 0) / 1024));
      return `
        <div class="card">
          <div class="top">
            <div>
              <div class="name">${escapeHtml(when)}</div>
              <div class="meta">${b.cars} Fahrzeuge · ${b.people} Personen · ${kb} KB</div>
              ${sample ? `<div class="meta">👥 ${sample}${b.people > (b.sample || []).length ? " …" : ""}</div>` : ""}
            </div>
            <button class="mini-button" onclick="restoreBackup('${escapeHtml(b.file)}')">wiederherstellen</button>
          </div>
        </div>`;
    })
    .join("");
}

/** Stellt eine gewählte Sicherung wieder her (nach Rückfrage). */
async function restoreBackup(file) {
  if (typeof confirm === "function" &&
      !confirm("Diese Sicherung wiederherstellen? Der aktuelle Stand wird zuvor gesichert.")) {
    return;
  }
  try {
    const res = await fetch("/api/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file }),
    });
    if (res.status === 401) return location.reload();
    if (!res.ok) throw new Error("HTTP " + res.status);
    showToast("Sicherung wiederhergestellt");
    byId("#backupOverlay").style.display = "none";
    // Der Server sendet den neuen Stand ohnehin per SSE; hier nichts weiter nötig.
  } catch {
    showToast("Wiederherstellung fehlgeschlagen", true);
  }
}

// ---------------------------------------------------------------------
//  Feedback (Overlay – für alle sichtbar)
// ---------------------------------------------------------------------

/** Öffnet das Feedback-Overlay und lädt die vorhandenen Rückmeldungen. */
async function openFeedbackOverlay() {
  byId("#feedbackOverlay").style.display = "flex";
  await loadFeedbackList();
}

/** Sendet eine neue Rückmeldung an den Server und aktualisiert die Liste. */
async function submitFeedback() {
  const messageEl = byId("#feedbackMessage");
  const authorEl = byId("#feedbackAuthor");
  const message = (messageEl.value || "").trim();
  if (!message) {
    showToast("Bitte zuerst etwas schreiben", true);
    return;
  }
  try {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, author: (authorEl.value || "").trim() }),
    });
    if (res.status === 401) return location.reload();
    if (!res.ok) throw new Error("HTTP " + res.status);
    messageEl.value = "";
    showToast("Danke für dein Feedback!");
  } catch {
    showToast("Feedback konnte nicht gesendet werden", true);
    return;
  }
  await loadFeedbackList();
}

/** Holt alle Rückmeldungen vom Server und zeigt sie (neueste zuerst) an. */
async function loadFeedbackList() {
  const container = byId("#feedbackList");
  container.innerHTML = `<div class="hint">Lade…</div>`;
  let feedback = [];
  try {
    const res = await fetch("/api/feedback");
    if (res.status === 401) return location.reload();
    feedback = (await res.json()).feedback || [];
  } catch {
    container.innerHTML = `<div class="hint">Rückmeldungen konnten nicht geladen werden.</div>`;
    return;
  }

  const countEl = byId("#feedbackCountLabel");
  if (countEl) countEl.textContent = String(feedback.length);

  if (feedback.length === 0) {
    container.innerHTML = `<div class="hint">Noch keine Rückmeldungen. Sei die/der Erste!</div>`;
    return;
  }

  container.innerHTML = feedback
    .map((f) => {
      const when = f.createdAt ? new Date(f.createdAt).toLocaleString("de-CH") : "";
      const who = f.author ? escapeHtml(f.author) : "Anonym";
      // Löschen nur im Admin-Modus (weiches Gate, wie im Rest der App).
      const del = adminMode
        ? `<button class="mini-button delete" onclick="deleteFeedback('${escapeHtml(f.id)}')">löschen</button>`
        : "";
      return `
        <div class="card">
          <div class="top">
            <div>
              <div class="name">${who}</div>
              <div class="meta">${escapeHtml(when)}</div>
            </div>
            ${del}
          </div>
          <div class="feedback-message">${escapeHtml(f.message)}</div>
        </div>`;
    })
    .join("");
}

/** Löscht eine Rückmeldung (nur Admin). Nach Rückfrage. */
async function deleteFeedback(id) {
  if (typeof confirm === "function" && !confirm("Diese Rückmeldung löschen?")) return;
  try {
    const res = await fetch("/api/feedback", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.status === 401) return location.reload();
    if (!res.ok) throw new Error("HTTP " + res.status);
    showToast("Rückmeldung gelöscht");
  } catch {
    showToast("Löschen fehlgeschlagen", true);
    return;
  }
  await loadFeedbackList();
}

/**
 * Öffnet den SSE-Kanal und übernimmt jeden empfangenen Zustand.
 * Bei Verbindungsabbruch versucht der Browser automatisch, neu zu
 * verbinden (EventSource-Standardverhalten).
 */
function openEventStream() {
  const events = new EventSource("/api/events");
  let sawFirstMessage = false;
  // Nur einmal auf einen Verbindungsabbruch hinweisen, damit die
  // automatischen Wiederverbindungsversuche (EventSource-Standard) den
  // Nutzer nicht mit wiederholten Toasts überfluten (z.B. bei abgelaufenem
  // Anmelde-Cookie, das jeden Neuversuch mit 401 beantwortet).
  let sawErrorToast = false;
  events.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      // Nur auf ECHTE Fremdänderungen reagieren: die Version muss höher sein als
      // die zuletzt gesehene. So lösen Wiederverbindungen (die den aktuellen
      // Stand erneut senden) keinen Fehlalarm aus und verwerfen nicht versehentlich
      // den Undo-Verlauf. Auch ein leerer editor (z.B. Server-Wiederherstellung)
      // gilt als fremd – nur die eigene Kennung wird ausgenommen.
      const incomingVersion = typeof payload.version === "number" ? payload.version : null;
      const isNewer =
        incomingVersion === null || knownVersion === null || incomingVersion > knownVersion;
      // "Leise" Änderungen (z.B. jemand ordnet sich beim Login einer Person zu)
      // sollen andere nicht mit einem Hinweis stören oder ihren Verlauf löschen.
      const quiet = payload.quiet === true;
      if (sawFirstMessage && payload.editor !== myClientId && isNewer && !quiet) {
        showToast("Der Plan wurde gerade an anderer Stelle geändert");
        // Verlauf verwerfen, damit man nicht mit veraltetem Stand die
        // Änderung anderer versehentlich zurücknimmt.
        if (typeof clearUndoHistory === "function") clearUndoHistory();
      }
      sawFirstMessage = true;
      if (incomingVersion !== null) knownVersion = incomingVersion;
      applyRemoteState(payload);
    } catch {
      // Unlesbare Nachricht ignorieren.
    }
  };
  events.onerror = () => {
    // EventSource verbindet automatisch neu; hier nur (einmalig) darauf
    // hinweisen, dass die Live-Verbindung gerade unterbrochen ist.
    if (!sawErrorToast) {
      sawErrorToast = true;
      showToast("Live-Verbindung unterbrochen", true);
    }
  };
}

/**
 * Meldet den Browser ab: Cookie serverseitig löschen, dann neu laden
 * (dadurch erscheint wieder die Anmeldeseite).
 */
function logout() {
  fetch("/api/logout", { method: "POST" }).finally(() => location.reload());
}

/**
 * Startet die Synchronisation: erst den aktuellen Stand laden, dann die
 * Server-Anbindung aktivieren und den Live-Kanal öffnen.
 */
async function initSync() {
  try {
    const response = await fetch("/api/state");
    if (response.status === 401) {
      // Sitzung abgelaufen / nicht angemeldet → zur Anmeldeseite.
      location.reload();
      return;
    }
    if (!response.ok) throw new Error("HTTP " + response.status);
    const payload = await response.json();
    if (typeof payload.version === "number") knownVersion = payload.version;
    // Abmelden-Knopf nur zeigen, wenn der Server ein Passwort verlangt.
    if (payload.authEnabled) {
      const btn = byId("#btnLogout");
      if (btn) {
        btn.style.display = "";
        btn.onclick = logout;
      }
    }
    applyRemoteState(payload);
  } catch {
    // Kein Server erreichbar → mit letztem lokalen Stand starten.
    showToast("Server nicht erreichbar – arbeite lokal weiter", true);
    if (!loadFromStorage()) renderEverything();
  }

  // Ab jetzt schreibt commit() an den Server statt in den localStorage.
  setSyncBackend({ push: pushStateToServer });
  setServerBackupFn(requestServerBackupNow);
  openEventStream();
}
