import {
  auditDecision,
  generateClosingReview,
  generatePolaroidBlob,
  generateShiftDocket,
} from "./api.js";
import {
  isMuted,
  playBellBad,
  playBellGood,
  playClick,
  playReceiptPrint,
  playShutter,
  playStampThunk,
  playTick,
  setMuted,
} from "./audio.js";
import {
  DEFAULT_TEXT_MODEL,
  FLAG_CLASSES,
  PERSONAS,
  PREVIEW_REACTIONS,
  SHIFT_LENGTH,
  TIMED_SECONDS,
} from "./config.js";
import { renderReceiptPng } from "./receipt.js";

const HISTORY_KEY = "press_zero_history_v1";

const state = {
  apiKey: null,
  model: DEFAULT_TEXT_MODEL,
  personaId: "sre",
  timerMode: "timed",
  sessionCalls: 0,
  sessionCost: 0,
  shiftCostStart: 0,
  shiftSerial: "0000",
  tickets: [],
  ticketIndex: 0,
  selectedStamp: null,
  results: [],
  pay: 0,
  humanity: 100,
  patience: 100,
  timerId: null,
  remainingSec: TIMED_SECONDS,
  ticketStartMs: 0,
  busy: false,
  polaroids: new Map(), // slot -> { status: 'loading'|'ready'|'failed', url?, model?, error? }
  closing: null,
};

// Elements
const $ = (id) => document.getElementById(id);

const els = {
  connect: $("polli-connect"),
  modelSelect: $("model-select"),
  costText: $("cost-text"),
  muteBtn: $("mute-btn"),
  muteIcon: $("mute-icon"),
  alertBar: $("alert-bar"),
  alertText: $("alert-text"),
  alertClose: $("alert-close"),

  lobbyView: $("lobby-view"),
  lobbyAuthNote: $("lobby-auth-note"),
  startShiftBtn: $("start-shift-btn"),
  previewStamp: $("preview-stamp"),
  previewHint: $("preview-hint"),
  lobbyHistory: $("lobby-history"),
  lobbyHistoryList: $("lobby-history-list"),

  deskView: $("desk-view"),
  crtBossName: $("crt-boss-name"),
  crtTicketProgress: $("crt-ticket-progress"),
  crtDialogue: $("crt-dialogue"),
  metricPay: $("metric-pay"),
  metricHumanity: $("metric-humanity"),
  metricPatience: $("metric-patience"),
  timerBox: $("timer-box"),
  metricTimer: $("metric-timer"),

  ticketLoading: $("ticket-loading"),
  loaderTitle: $("loader-title"),
  loaderSub: $("loader-sub"),
  activeTicket: $("active-ticket"),
  ticketId: $("ticket-id"),
  ticketPreparedBadge: $("ticket-prepared-badge"),
  ticketBadge: $("ticket-badge"),
  ticketTitle: $("ticket-title"),
  ticketContext: $("ticket-context"),
  ticketPayload: $("ticket-payload"),
  polaroidSlot: $("polaroid-slot"),
  polaroidDeveloping: $("polaroid-developing"),
  polaroidDevText: $("polaroid-dev-text"),
  polaroidImg: $("polaroid-img"),
  polaroidFallback: $("polaroid-fallback"),
  polaroidFallbackText: $("polaroid-fallback-text"),
  polaroidCaption: $("polaroid-caption"),
  ticketAsk: $("ticket-ask"),
  activeStampOverlay: $("active-stamp-overlay"),

  controlPanel: $("control-panel"),
  selectedStampHint: $("selected-stamp-hint"),
  descApprove: $("desc-approve"),
  descBlock: $("desc-block"),
  descEscalate: $("desc-escalate"),
  noteInput: $("note-input"),
  charCount: $("char-count"),
  confidenceSlider: $("confidence-slider"),
  confReadout: $("conf-readout"),
  submitTicketBtn: $("submit-ticket-btn"),
  submitBtnLabel: $("submit-btn-label"),

  auditCard: $("audit-card"),
  auditEyebrow: $("audit-eyebrow"),
  auditHeadline: $("audit-headline"),
  auditScoreBadge: $("audit-score-badge"),
  auditComment: $("audit-comment"),
  auditTags: $("audit-tags"),
  auditPay: $("audit-pay"),
  auditCalibration: $("audit-calibration"),
  auditLatency: $("audit-latency"),
  auditExpected: $("audit-expected"),
  auditTwist: $("audit-twist"),
  nextTicketBtn: $("next-ticket-btn"),
  nextTicketLabel: $("next-ticket-label"),
  shiftRail: $("shift-rail"),

  receiptView: $("receipt-view"),
  receiptSerial: $("receipt-serial"),
  receiptGrade: $("receipt-grade"),
  receiptArchetype: $("receipt-archetype"),
  receiptBossTag: $("receipt-boss-tag"),
  receiptQuote: $("receipt-quote"),
  receiptItems: $("receipt-items"),
  totPay: $("tot-pay"),
  totHumanity: $("tot-humanity"),
  totCalib: $("tot-calib"),
  totLatency: $("tot-latency"),
  totCost: $("tot-cost"),
  receiptHr: $("receipt-hr"),
  downloadReceiptBtn: $("download-receipt-btn"),
  copyShareBtn: $("copy-share-btn"),
  newShiftBtn: $("new-shift-btn"),
  copiedToast: $("copied-toast"),
};

function showAlert(msg) {
  els.alertText.textContent = msg;
  els.alertBar.hidden = false;
}

function hideAlert() {
  els.alertBar.hidden = true;
}

function recordUsage({ calls = 0, cost = 0 }) {
  state.sessionCalls += calls;
  state.sessionCost += cost;
  els.costText.textContent = `${state.sessionCalls} calls · $${state.sessionCost.toFixed(4)}`;
}

function showView(viewName) {
  els.lobbyView.hidden = viewName !== "lobby";
  els.deskView.hidden = viewName !== "desk";
  els.receiptView.hidden = viewName !== "receipt";
}

function clampPct(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function updateMetrics() {
  els.metricPay.textContent = `₵${state.pay}`;
  els.metricHumanity.textContent = `${state.humanity}%`;
  els.metricPatience.textContent = `${state.patience}%`;
}

function stopTimer() {
  if (state.timerId !== null) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  els.timerBox.classList.remove("urgent");
}

function startTimer() {
  stopTimer();
  state.ticketStartMs = Date.now();
  if (state.timerMode === "relaxed") {
    els.metricTimer.textContent = "FREE";
    return;
  }
  state.remainingSec = TIMED_SECONDS;
  els.metricTimer.textContent = `${state.remainingSec}s`;
  state.timerId = setInterval(() => {
    state.remainingSec = Math.max(0, state.remainingSec - 1);
    els.metricTimer.textContent = `${state.remainingSec}s`;
    if (state.remainingSec <= 10 && state.remainingSec > 0) {
      els.timerBox.classList.add("urgent");
      playTick();
    }
    if (state.remainingSec === 0) {
      stopTimer();
      handleTimeout();
    }
  }, 1000);
}

function handleTimeout() {
  if (state.busy || !els.auditCard.hidden) return;
  if (!state.selectedStamp) {
    state.selectedStamp = "ESCALATE";
    applyStampVisual(state.selectedStamp);
  }
  if (!els.noteInput.value.trim()) {
    els.noteInput.value = "SLA expired before I finished typing — panic escalation.";
    els.charCount.textContent = `${els.noteInput.value.length} / 240`;
  }
  submitCurrentTicket(true);
}

function revokePolaroids() {
  for (const entry of state.polaroids.values()) {
    if (entry.url) {
      URL.revokeObjectURL(entry.url);
    }
  }
  state.polaroids.clear();
}

function updateSubmitEnabled() {
  const hasNote = els.noteInput.value.trim().length >= 3;
  els.submitTicketBtn.disabled = state.busy || !state.selectedStamp || !hasNote;
}

function applyStampVisual(stamp) {
  document.querySelectorAll(".stamp-rack .stamp-btn").forEach((btn) => {
    const active = btn.dataset.stamp === stamp;
    btn.classList.toggle("selected", active);
    btn.setAttribute("aria-checked", String(active));
  });
  els.selectedStampHint.textContent = stamp ? `stamped: ${stamp}` : "required";

  if (stamp) {
    els.activeStampOverlay.textContent = stamp;
    els.activeStampOverlay.className = `stamp-overlay is-${stamp}`;
    els.activeStampOverlay.hidden = false;
    void els.activeStampOverlay.offsetWidth;
    els.activeStampOverlay.classList.add("stamp-slam");
  } else {
    els.activeStampOverlay.hidden = true;
  }
  updateSubmitEnabled();
}

function updateConfidenceReadout() {
  const val = Number(els.confidenceSlider.value);
  let vibe = "balanced";
  if (val <= 30) vibe = "hedging";
  else if (val >= 85) vibe = "bet the shift";
  else if (val >= 65) vibe = "confident";
  els.confReadout.textContent = `${val}% · ${vibe}`;
}

function renderRail() {
  els.shiftRail.textContent = "";
  for (let i = 0; i < SHIFT_LENGTH; i += 1) {
    const dot = document.createElement("span");
    dot.className = "rail-dot";
    const t = state.tickets[i];
    const kind = t ? t.kind : `TKT ${i + 1}`;
    dot.textContent = `#${i + 1} ${kind}`;
    if (i < state.results.length) {
      dot.classList.add("done");
    } else if (i === state.ticketIndex) {
      dot.classList.add("current");
    }
    els.shiftRail.appendChild(dot);
  }
}

function syncPolaroidUI(ticket) {
  if (!ticket.needsImage) {
    els.polaroidSlot.hidden = true;
    return;
  }
  els.polaroidSlot.hidden = false;
  els.polaroidCaption.textContent = ticket.imageCaption || "Visual Exhibit";

  const entry = state.polaroids.get(ticket.slot);
  if (!entry || entry.status === "loading") {
    els.polaroidDeveloping.hidden = false;
    els.polaroidDevText.textContent = "DEVELOPING EVIDENCE FILM…";
    els.polaroidImg.hidden = true;
    els.polaroidFallback.hidden = true;
    return;
  }
  if (entry.status === "ready" && entry.url) {
    els.polaroidDeveloping.hidden = true;
    els.polaroidFallback.hidden = true;
    els.polaroidImg.src = entry.url;
    els.polaroidImg.hidden = false;
    return;
  }
  els.polaroidDeveloping.hidden = true;
  els.polaroidImg.hidden = true;
  els.polaroidFallbackText.textContent = ticket.imagePrompt;
  els.polaroidFallback.hidden = false;
}

function ensurePolaroidFetch(ticket) {
  if (!ticket || !ticket.needsImage) return;
  if (state.polaroids.has(ticket.slot)) return;

  state.polaroids.set(ticket.slot, { status: "loading" });
  const seed = Math.floor(10000 + Math.random() * 89999);

  generatePolaroidBlob({
    apiKey: state.apiKey,
    prompt: ticket.imagePrompt,
    seed,
    onUsage: recordUsage,
  })
    .then(({ blob, model }) => {
      const url = URL.createObjectURL(blob);
      state.polaroids.set(ticket.slot, { status: "ready", url, model });
      const active = state.tickets[state.ticketIndex];
      if (active && active.slot === ticket.slot) {
        playShutter();
        syncPolaroidUI(active);
      }
    })
    .catch((err) => {
      state.polaroids.set(ticket.slot, { status: "failed", error: err?.message || "Image failed" });
      if (err?.fatal) {
        showAlert(err.message);
      }
      const active = state.tickets[state.ticketIndex];
      if (active && active.slot === ticket.slot) {
        syncPolaroidUI(active);
      }
    });
}

function renderCurrentTicket() {
  const ticket = state.tickets[state.ticketIndex];
  if (!ticket) return;

  state.selectedStamp = null;
  els.noteInput.value = "";
  els.charCount.textContent = "0 / 240";
  els.confidenceSlider.value = "70";
  updateConfidenceReadout();

  els.crtTicketProgress.textContent = `TICKET ${ticket.slot} / ${SHIFT_LENGTH}`;
  els.ticketLoading.hidden = true;
  els.activeTicket.hidden = false;
  els.controlPanel.hidden = false;
  els.auditCard.hidden = true;

  els.ticketId.textContent = `${ticket.id} // ${ticket.kind}`;
  if (els.ticketPreparedBadge) {
    els.ticketPreparedBadge.hidden = !ticket.isPrepared;
  }
  els.ticketBadge.textContent = ticket.badge;
  els.ticketBadge.className = `ticket-flag ${FLAG_CLASSES[ticket.kind] || "flag-amber"}`;
  els.ticketTitle.textContent = ticket.title;
  els.ticketContext.textContent = ticket.context;
  els.ticketPayload.textContent = ticket.payload;
  els.ticketAsk.textContent = ticket.ask;

  els.descApprove.textContent = ticket.stampLabels.APPROVE;
  els.descBlock.textContent = ticket.stampLabels.BLOCK;
  els.descEscalate.textContent = ticket.stampLabels.ESCALATE;

  applyStampVisual(null);
  syncPolaroidUI(ticket);
  renderRail();
  startTimer();

  // Start fetching current Polaroid if not already kicked off, plus prefetch the next image ticket.
  if (ticket.needsImage) {
    ensurePolaroidFetch(ticket);
  }
  const upcoming = state.tickets[state.ticketIndex + 1];
  if (upcoming && upcoming.needsImage) {
    ensurePolaroidFetch(upcoming);
  }

  els.noteInput.focus({ preventScroll: true });
}

async function startShift() {
  hideAlert();
  if (!state.apiKey) {
    showAlert("Connect your Pollinations account at the top right to clock in.");
    els.connect?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (state.busy) return;

  playClick();
  revokePolaroids();
  state.busy = true;
  state.tickets = [];
  state.ticketIndex = 0;
  state.results = [];
  state.pay = 0;
  state.humanity = 100;
  state.patience = 100;
  state.shiftCostStart = state.sessionCost;
  state.shiftSerial = String(Math.floor(1000 + Math.random() * 8999));
  state.closing = null;

  const persona = PERSONAS[state.personaId] || PERSONAS.sre;
  els.crtBossName.textContent = persona.name;
  els.crtTicketProgress.textContent = `SHIFT #${state.shiftSerial}`;
  els.crtDialogue.textContent = "Generating tonight's escalated edge cases...";
  updateMetrics();
  showView("desk");

  els.ticketLoading.hidden = false;
  els.activeTicket.hidden = true;
  els.controlPanel.hidden = true;
  els.auditCard.hidden = true;
  els.loaderTitle.textContent = "Printing night-shift docket…";
  els.loaderSub.textContent = `${persona.name} is pulling 5 fresh anomalies (including 2 Polaroid exhibits).`;

  try {
    const docket = await generateShiftDocket({
      apiKey: state.apiKey,
      model: state.model,
      personaId: state.personaId,
      onUsage: recordUsage,
    });
    state.tickets = docket.tickets;
    els.crtDialogue.textContent = docket.openingQuip;
    if (docket.preparedCount > 0) {
      const prefix =
        docket.preparedCount === docket.tickets.length
          ? "Showing prepared backup tickets"
          : `Showing ${docket.preparedCount} prepared ticket${docket.preparedCount === 1 ? "" : "s"}`;
      showAlert(`${prefix} (${docket.fallbackReason || "live generator unavailable"}).`);
    }
    // Prefetch first Polaroid right away so ticket #2 feels instant!
    const firstPhoto = state.tickets.find((t) => t.needsImage);
    if (firstPhoto) ensurePolaroidFetch(firstPhoto);
    renderCurrentTicket();
  } catch (err) {
    showAlert(err?.message || "Could not start shift.");
    showView("lobby");
    if (err?.fatal) {
      els.connect?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  } finally {
    state.busy = false;
    updateSubmitEnabled();
  }
}

async function submitCurrentTicket(timedOut = false) {
  if (state.busy) return;
  const ticket = state.tickets[state.ticketIndex];
  const note = els.noteInput.value.trim();
  const stamp = state.selectedStamp;
  if (!ticket || !stamp || note.length < 3) return;

  stopTimer();
  hideAlert();
  state.busy = true;
  els.submitTicketBtn.disabled = true;
  els.submitBtnLabel.textContent = "AUDITING YOUR CALL…";
  els.crtDialogue.textContent = "Inspecting stamp, note, and confidence calibration...";

  const latencySec = Math.max(0.4, (Date.now() - state.ticketStartMs) / 1000);
  const confidence = Number(els.confidenceSlider.value);

  try {
    const audit = await auditDecision({
      apiKey: state.apiKey,
      model: state.model,
      personaId: state.personaId,
      ticket,
      stamp,
      note,
      confidence,
      latencySec,
      timedOut,
      onUsage: recordUsage,
    });

    state.pay += audit.payDelta;
    state.humanity = clampPct(state.humanity + audit.humanityDelta);
    state.patience = clampPct(state.patience + audit.patienceDelta);
    updateMetrics();

    state.results.push({ ticket, stamp, note, confidence, latencySec, audit });
    els.crtDialogue.textContent = audit.comment;

    if (audit.score >= 68) playBellGood();
    else playBellBad();

    // Populate Audit Card
    els.controlPanel.hidden = true;
    els.auditCard.hidden = false;
    els.auditEyebrow.textContent = timedOut
      ? "SLA TIMEOUT — AUTO-ESCALATED & AUDITED"
      : "SUPERVISOR AUDIT COMPLETE";
    els.auditHeadline.textContent = audit.headline;
    els.auditScoreBadge.textContent = String(audit.score);
    els.auditScoreBadge.className = `audit-score-badge ${
      audit.score >= 78 ? "high" : audit.score < 55 ? "low" : ""
    }`;
    els.auditComment.textContent = audit.comment;

    els.auditTags.textContent = "";
    for (const tagText of audit.tags) {
      const span = document.createElement("span");
      span.className = "audit-tag";
      span.textContent = tagText;
      els.auditTags.appendChild(span);
    }

    const prefix = audit.payDelta >= 0 ? "+" : "";
    els.auditPay.textContent = `${prefix}₵${audit.payDelta}`;
    els.auditCalibration.textContent = audit.calibrationLabel;
    els.auditLatency.textContent = `${latencySec.toFixed(1)}s`;
    els.auditExpected.textContent = ticket.recommendedStamp;

    if (audit.twist) {
      els.auditTwist.textContent = `UPDATE: ${audit.twist}`;
      els.auditTwist.hidden = false;
    } else {
      els.auditTwist.hidden = true;
    }

    const isLast = state.ticketIndex >= state.tickets.length - 1;
    els.nextTicketLabel.textContent = isLast ? "PRINT SHIFT RECEIPT" : "NEXT TICKET";
    renderRail();
  } catch (err) {
    els.crtDialogue.textContent = "Audit interrupted — check the alert banner above and retry.";
    showAlert(err?.message || "Audit failed. Please retry.");
    startTimer();
  } finally {
    state.busy = false;
    els.submitBtnLabel.textContent = "DISPATCH TO SUPERVISOR";
    updateSubmitEnabled();
  }
}

async function advanceShift() {
  playClick();
  if (state.ticketIndex < state.tickets.length - 1) {
    state.ticketIndex += 1;
    renderCurrentTicket();
    return;
  }

  // Finalize shift receipt
  stopTimer();
  const persona = PERSONAS[state.personaId] || PERSONAS.sre;
  const avgLatency =
    state.results.reduce((acc, r) => acc + r.latencySec, 0) / Math.max(1, state.results.length);
  const shiftCost = Math.max(0, state.sessionCost - state.shiftCostStart);

  els.nextTicketBtn.disabled = true;
  els.nextTicketLabel.textContent = "PRINTING LEDGER…";
  els.crtDialogue.textContent = "Compiling final performance review & thermal receipt...";

  try {
    const closing = await generateClosingReview({
      apiKey: state.apiKey,
      model: state.model,
      personaId: state.personaId,
      results: state.results,
      totalPay: state.pay,
      humanity: state.humanity,
      avgLatency,
      onUsage: recordUsage,
    });

    const snipers = state.results.filter(
      (r) => r.audit.calibrationLabel === "SNIPER" || r.audit.calibrationLabel === "SHARP",
    ).length;
    const calibSummary =
      snipers >= 4 ? "RAZOR SHARP" : snipers >= 2 ? "CALIBRATED" : "WILDCARD";
    const dateStr = new Date().toISOString().slice(0, 10);

    const summary = {
      serial: state.shiftSerial,
      dateStr,
      personaId: persona.id,
      personaName: persona.name,
      sealColor: persona.sealColor,
      grade: closing.grade,
      avgScore: closing.avgScore,
      archetype: closing.archetype,
      quote: closing.quote,
      hrNote: closing.hrNote,
      totalPay: state.pay,
      humanity: state.humanity,
      calibSummary,
      avgLatency,
      cost: shiftCost,
      results: state.results,
    };

    state.closing = summary;
    saveHistory(summary);
    renderReceiptView(summary);
    playReceiptPrint();
    showView("receipt");
  } finally {
    els.nextTicketBtn.disabled = false;
    els.nextTicketLabel.textContent = "PRINT SHIFT RECEIPT";
  }
}

function renderReceiptView(summary) {
  els.receiptSerial.textContent = `SHIFT #${summary.serial} · ${summary.dateStr}`;
  els.receiptGrade.textContent = summary.grade;
  els.receiptGrade.style.borderColor = summary.sealColor;
  els.receiptGrade.style.color = summary.sealColor;
  els.receiptArchetype.textContent = summary.archetype;
  els.receiptBossTag.textContent = `Reviewed by ${summary.personaName}`;
  els.receiptQuote.textContent = `“${summary.quote}”`;

  els.receiptItems.textContent = "";
  for (const row of summary.results) {
    const wrap = document.createElement("div");
    wrap.className = "receipt-line";

    const left = document.createElement("div");
    const title = document.createElement("div");
    title.textContent = `${row.ticket.slot}. ${row.ticket.title}`;
    const sub = document.createElement("div");
    sub.className = "receipt-line-sub";
    sub.textContent = `${row.ticket.kind} · ${row.stamp} (${row.confidence}%) · ${row.audit.calibrationLabel}`;
    left.appendChild(title);
    left.appendChild(sub);

    const right = document.createElement("strong");
    right.textContent = `${row.audit.score}`;
    wrap.appendChild(left);
    wrap.appendChild(right);
    els.receiptItems.appendChild(wrap);
  }

  els.totPay.textContent = `₵${summary.totalPay}`;
  els.totHumanity.textContent = `${summary.humanity}%`;
  els.totCalib.textContent = summary.calibSummary;
  els.totLatency.textContent = `${summary.avgLatency.toFixed(1)}s`;
  els.totCost.textContent = `$${summary.cost.toFixed(4)}`;
  els.receiptHr.textContent = summary.hrNote;
  els.copiedToast.hidden = true;
}

function saveHistory(summary) {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    list.unshift({
      serial: summary.serial,
      dateStr: summary.dateStr,
      personaName: summary.personaName,
      grade: summary.grade,
      archetype: summary.archetype,
      totalPay: summary.totalPay,
      humanity: summary.humanity,
    });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // Ignore storage quota errors
  }
}

function renderLobbyHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list) || list.length === 0) {
      els.lobbyHistory.hidden = true;
      return;
    }
    els.lobbyHistoryList.textContent = "";
    for (const item of list.slice(0, 4)) {
      const card = document.createElement("div");
      card.className = "history-item";

      const top = document.createElement("div");
      top.className = "history-item-top";
      const left = document.createElement("span");
      left.textContent = `#${item.serial} · Grade ${item.grade}`;
      const right = document.createElement("span");
      right.textContent = `₵${item.totalPay}`;
      top.appendChild(left);
      top.appendChild(right);

      const sub = document.createElement("div");
      sub.className = "history-item-sub";
      sub.textContent = `${item.archetype} · ${item.personaName}`;

      card.appendChild(top);
      card.appendChild(sub);
      els.lobbyHistoryList.appendChild(card);
    }
    els.lobbyHistory.hidden = false;
  } catch {
    els.lobbyHistory.hidden = true;
  }
}

function buildShareText(summary) {
  const squares = summary.results
    .map((r) => (r.audit.score >= 78 ? "🟩" : r.audit.score >= 55 ? "🟨" : "🟥"))
    .join("");
  return [
    `PRESS 0 // Shift #${summary.serial} ${squares}`,
    `Grade ${summary.grade} — ${summary.archetype}`,
    `Supervisor: ${summary.personaName} | Pay: ₵${summary.totalPay} | Humanity: ${summary.humanity}%`,
    `Play: https://armin-git.github.io/press-zero/`,
  ].join("\n");
}

function syncConnectState() {
  state.apiKey = els.connect?.apiKey || null;
  if (state.apiKey) {
    els.lobbyAuthNote.textContent =
      "Pollinations connected! Click CLOCK IN to receive 5 fresh tickets (2 live Polaroid exhibits, ~$0.005 quest credit).";
  } else {
    els.lobbyAuthNote.textContent =
      "Connect Pollinations above to clock in (requests image,text with a $1 safety cap). One 5-ticket shift with 2 live AI Polaroids costs roughly $0.005 on quest credit.";
  }
}

// Wire Events
function init() {
  els.modelSelect.addEventListener("change", () => {
    state.model = els.modelSelect.value;
    playClick();
  });

  els.muteBtn.addEventListener("click", () => {
    setMuted(!isMuted());
    els.muteIcon.textContent = isMuted() ? "🔇" : "🔊";
    if (!isMuted()) playClick();
  });

  els.alertClose.addEventListener("click", hideAlert);

  if (els.connect) {
    els.connect.addEventListener("change", syncConnectState);
    // Sync once after custom element hydration
    setTimeout(syncConnectState, 150);
    setTimeout(syncConnectState, 600);
  }

  // Persona selector
  document.querySelectorAll("#persona-grid .persona-card").forEach((card) => {
    card.addEventListener("click", () => {
      playClick();
      state.personaId = card.dataset.persona;
      document.querySelectorAll("#persona-grid .persona-card").forEach((c) => {
        const active = c === card;
        c.classList.toggle("active", active);
        c.setAttribute("aria-checked", String(active));
      });
    });
  });

  // Timer mode toggle
  document.querySelectorAll(".mode-toggle .mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      playClick();
      state.timerMode = btn.dataset.timer;
      document.querySelectorAll(".mode-toggle .mode-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
    });
  });

  // Lobby interactive preview stamp
  document.querySelectorAll(".preview-stamps .stamp-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const stamp = btn.dataset.preview;
      playStampThunk();
      els.previewStamp.textContent = stamp;
      els.previewStamp.className = `stamp-overlay is-${stamp}`;
      els.previewStamp.hidden = false;
      void els.previewStamp.offsetWidth;
      els.previewStamp.classList.add("stamp-slam");
      els.previewHint.textContent = PREVIEW_REACTIONS[stamp] || "";
    });
  });

  els.startShiftBtn.addEventListener("click", startShift);

  // Desk stamp buttons
  document.querySelectorAll(".stamp-rack .stamp-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      playStampThunk();
      state.selectedStamp = btn.dataset.stamp;
      applyStampVisual(state.selectedStamp);
    });
  });

  els.noteInput.addEventListener("input", () => {
    els.charCount.textContent = `${els.noteInput.value.length} / 240`;
    updateSubmitEnabled();
  });

  els.confidenceSlider.addEventListener("input", () => {
    updateConfidenceReadout();
  });

  els.submitTicketBtn.addEventListener("click", () => submitCurrentTicket(false));
  els.nextTicketBtn.addEventListener("click", advanceShift);

  // Keyboard shortcuts during desk shift
  window.addEventListener("keydown", (event) => {
    if (els.deskView.hidden || !els.auditCard.hidden) return;
    if (event.ctrlKey && event.key === "Enter" && !els.submitTicketBtn.disabled) {
      event.preventDefault();
      submitCurrentTicket(false);
      return;
    }
    if (document.activeElement === els.noteInput) return;
    if (event.key === "1") {
      playStampThunk();
      state.selectedStamp = "APPROVE";
      applyStampVisual("APPROVE");
    } else if (event.key === "2") {
      playStampThunk();
      state.selectedStamp = "BLOCK";
      applyStampVisual("BLOCK");
    } else if (event.key === "3") {
      playStampThunk();
      state.selectedStamp = "ESCALATE";
      applyStampVisual("ESCALATE");
    }
  });

  // Receipt actions
  els.downloadReceiptBtn.addEventListener("click", () => {
    if (!state.closing) return;
    playClick();
    const canvas = renderReceiptPng(state.closing);
    const link = document.createElement("a");
    link.download = `press-zero-shift-${state.closing.serial}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  });

  els.copyShareBtn.addEventListener("click", async () => {
    if (!state.closing) return;
    playClick();
    const text = buildShareText(state.closing);
    try {
      await navigator.clipboard.writeText(text);
      els.copiedToast.textContent = "Copied shift summary to clipboard!";
      els.copiedToast.hidden = false;
    } catch {
      els.copiedToast.textContent = "Copy blocked — please copy manually from receipt.";
      els.copiedToast.hidden = false;
    }
  });

  els.newShiftBtn.addEventListener("click", () => {
    playClick();
    revokePolaroids();
    renderLobbyHistory();
    showView("lobby");
  });

  updateConfidenceReadout();
  renderLobbyHistory();
  showView("lobby");
}

init();
