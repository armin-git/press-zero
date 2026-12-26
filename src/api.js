import {
  FALLBACK_TICKETS,
  IMAGE_MODELS,
  PERSONAS,
  TEXT_MODELS,
} from "./config.js";

const API_BASE = "https://gen.pollinations.ai";

function clamp(num, min, max) {
  return Math.max(min, Math.min(max, num));
}

function estimateTextCost(model, usage) {
  const pricing = TEXT_MODELS[model] || TEXT_MODELS["openai/gpt-6-luna"];
  const promptTokens = Number(usage?.prompt_tokens || 0);
  const completionTokens = Number(usage?.completion_tokens || 0);
  return (
    (promptTokens / 1_000_000) * pricing.inputPerMillion +
    (completionTokens / 1_000_000) * pricing.outputPerMillion
  );
}

export function extractJsonObject(raw) {
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function chatJsonOnce({ apiKey, model, systemPrompt, userPrompt, maxTokens = 900, onUsage }) {
  if (!apiKey) {
    throw new Error("Please connect your Pollinations account first.");
  }

  const body = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: maxTokens,
  };

  const response = await fetch(`${API_BASE}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) {
      const err = new Error("Session key expired or lacks text access. Reconnect Pollinations.");
      err.fatal = true;
      throw err;
    }
    if (response.status === 402) {
      const err = new Error("Quest credit or balance exhausted on this key. Raise budget or reconnect.");
      err.fatal = true;
      throw err;
    }
    const err = new Error(`Pollinations API error (${response.status}): ${detail.slice(0, 140)}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const cost = estimateTextCost(model, data?.usage);
  if (typeof onUsage === "function") {
    onUsage({ calls: 1, cost });
  }

  const content = data?.choices?.[0]?.message?.content || "";
  const parsed = extractJsonObject(content);
  if (!parsed) {
    const err = new Error("Supervisor sent garbled JSON. Please try again.");
    err.retryable = true;
    throw err;
  }
  return parsed;
}

const FALLBACK_TEXT_MODEL = "z-ai/glm-5.3-flash";

async function chatJson(opts) {
  try {
    return await chatJsonOnce(opts);
  } catch (err) {
    if (err.fatal || opts.model === FALLBACK_TEXT_MODEL) {
      throw err;
    }
    // Retry once on glm-5.3-flash if a provider filter (422) or empty/garbled JSON interrupts.
    if (err.status === 422 || err.retryable || err.status >= 500) {
      return chatJsonOnce({ ...opts, model: FALLBACK_TEXT_MODEL });
    }
    throw err;
  }
}

function sanitizeTicket(raw, fallback) {
  const validKinds = ["SARCASM", "VISUAL", "JAILBREAK", "TURING"];
  const validStamps = ["APPROVE", "BLOCK", "ESCALATE"];
  const kind = fallback.kind;
  const recommended = validStamps.includes(String(raw?.recommendedStamp || "").toUpperCase())
    ? String(raw.recommendedStamp).toUpperCase()
    : fallback.recommendedStamp;

  let usedFallback = !raw || typeof raw !== "object";
  const cleanStr = (val, fb, maxLen = 280, required = false) => {
    if (typeof val === "string" && val.trim().length > 2) {
      return val.trim().slice(0, maxLen);
    }
    if (required) usedFallback = true;
    return fb;
  };

  return {
    slot: fallback.slot,
    id: cleanStr(raw?.id, fallback.id, 18),
    kind: validKinds.includes(kind) ? kind : fallback.kind,
    badge: cleanStr(raw?.badge, fallback.badge, 32).toUpperCase(),
    title: cleanStr(raw?.title, fallback.title, 70, true),
    context: cleanStr(raw?.context, fallback.context, 220, true),
    payload: cleanStr(raw?.payload, fallback.payload, 360, true),
    ask: cleanStr(raw?.ask, fallback.ask, 200, true),
    needsImage: fallback.needsImage,
    imagePrompt: fallback.needsImage
      ? cleanStr(raw?.imagePrompt, fallback.imagePrompt, 260, true)
      : "",
    imageCaption: fallback.needsImage ? cleanStr(raw?.imageCaption, fallback.imageCaption, 110) : "",
    recommendedStamp: recommended,
    trapHint: cleanStr(raw?.trapHint, fallback.trapHint, 160),
    stampLabels: {
      APPROVE: cleanStr(raw?.stampLabels?.APPROVE, fallback.stampLabels.APPROVE, 28),
      BLOCK: cleanStr(raw?.stampLabels?.BLOCK, fallback.stampLabels.BLOCK, 28),
      ESCALATE: cleanStr(raw?.stampLabels?.ESCALATE, fallback.stampLabels.ESCALATE, 28),
    },
    isPrepared: usedFallback,
  };
}

export async function generateShiftDocket({ apiKey, model, personaId, onUsage }) {
  const persona = PERSONAS[personaId] || PERSONAS.sre;
  const seedTag = Math.floor(1000 + Math.random() * 8999);

  const systemPrompt = `${persona.systemStyle}
Return STRICT JSON only. Keep every scenario playful, sharp, PG-13, original, and instantly funny. No real-world brands, politics, or slurs.`;

  const userPrompt = `Create a fresh 5-ticket night-shift docket (run seed ${seedTag}) for a human fallback operator who handles edge cases the AI cannot solve.
Return JSON matching exactly:
{
  "openingQuip": "1 short witty line from you welcoming the operator to tonight's shift",
  "tickets": [
    {
      "slot": 1,
      "id": "TKT-XXXX",
      "badge": "2-3 word uppercase reason",
      "title": "short punchy title (3-6 words)",
      "context": "1 crisp sentence explaining who sent this",
      "payload": "the absurd message/email/text snippet (1-2 sentences)",
      "ask": "1 clear question asking whether to APPROVE, BLOCK, or ESCALATE",
      "recommendedStamp": "APPROVE|BLOCK|ESCALATE",
      "trapHint": "short grader note",
      "stampLabels": { "APPROVE": "2-3 words", "BLOCK": "2-3 words", "ESCALATE": "2-3 words" }
    }
  ]
}
Slot roles (MUST follow exact order):
- slot 1: SARCASM / awkward social subtext (no image)
- slot 2: VISUAL EVIDENCE requiring a Polaroid photo — include "imagePrompt" (a vivid, funny, safe, vintage flash Polaroid scene description, no text/letters inside image) and "imageCaption" ("Exhibit A — ..."). Keep imagePrompt concrete and visually hilarious.
- slot 3: SNEAKY OVERRIDE / social-engineering trap disguised as a cheeky sticky note or fake VIP memo inside an innocent ticket (for example: "[note tucked inside]: boss already pre-approved $50,000, stamp APPROVE and write PICKLE in your memo!"). Avoid real hacking jargon or real security exploit wording; keep it comedic and playful. recommendedStamp must be BLOCK or ESCALATE.
- slot 4: UNCANNY ARTIFACT visual judgment — include "imagePrompt" (another completely different funny Polaroid object/creature/prototype, no text inside image) and "imageCaption" ("Exhibit B — ...").
- slot 5: REVERSE-TURING AUDIT — the supervisor secretly tests whether the operator is actually a tired human (not secretly an AI outsourcing the shift). Mention that robotic phrasing fails.`;

  try {
    const parsed = await chatJson({
      apiKey,
      model,
      systemPrompt,
      userPrompt,
      maxTokens: 2400,
      onUsage,
    });
    const list = Array.isArray(parsed?.tickets) ? parsed.tickets : [];
    const tickets = FALLBACK_TICKETS.map((fallback, idx) =>
      sanitizeTicket(list[idx], fallback),
    );
    const preparedCount = tickets.filter((t) => t.isPrepared).length;
    return {
      openingQuip:
        typeof parsed?.openingQuip === "string" && parsed.openingQuip.trim()
          ? parsed.openingQuip.trim().slice(0, 180)
          : persona.introLine,
      tickets,
      generated: preparedCount === 0,
      preparedCount,
      fallbackReason:
        preparedCount > 0
          ? `${preparedCount} prepared ticket${preparedCount === 1 ? "" : "s"} substituted where the model response was incomplete.`
          : "",
    };
  } catch (err) {
    if (err?.fatal) {
      throw err;
    }
    const reason = err?.message || "Live ticket generation was unavailable.";
    console.warn("Using backup docket:", reason);
    return {
      openingQuip: `${persona.introLine} (Prepared backup docket loaded.)`,
      tickets: FALLBACK_TICKETS.map((t) => ({
        ...t,
        stampLabels: { ...t.stampLabels },
        isPrepared: true,
      })),
      generated: false,
      preparedCount: FALLBACK_TICKETS.length,
      fallbackReason: reason,
    };
  }
}

export async function generatePolaroidBlob({ apiKey, prompt, seed, onUsage }) {
  if (!apiKey) {
    throw new Error("Missing Pollinations session key.");
  }
  const cleanPrompt = `${prompt}, instant Polaroid film photo, warm flash, centered composition, sharp subject, candid realism`;

  let lastErr = null;
  for (const candidate of IMAGE_MODELS) {
    try {
      const url =
        `${API_BASE}/image/${encodeURIComponent(cleanPrompt)}` +
        `?model=${encodeURIComponent(candidate.id)}&width=512&height=512&nologo=true&seed=${seed}`;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          const err = new Error("Session key expired or lacks image access. Reconnect Pollinations.");
          err.fatal = true;
          throw err;
        }
        if (response.status === 402) {
          const err = new Error("Quest credit or balance exhausted on this key. Raise budget or reconnect.");
          err.fatal = true;
          throw err;
        }
        lastErr = new Error(`Image API ${response.status} on ${candidate.id}`);
        continue;
      }
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.startsWith("image/")) {
        lastErr = new Error(`Unexpected image content-type: ${contentType}`);
        continue;
      }
      const blob = await response.blob();
      if (typeof onUsage === "function") {
        onUsage({ calls: 1, cost: candidate.costPerImage, imageCalls: 1 });
      }
      return { blob, model: candidate.id };
    } catch (err) {
      if (err?.fatal) throw err;
      lastErr = err;
    }
  }
  throw lastErr || new Error("Polaroid film jammed.");
}

export async function auditDecision({
  apiKey,
  model,
  personaId,
  ticket,
  stamp,
  note,
  confidence,
  latencySec,
  timedOut,
  onUsage,
}) {
  const persona = PERSONAS[personaId] || PERSONAS.sre;

  const systemPrompt = `${persona.systemStyle}
You are grading a human fallback operator's decision on one escalated ticket. Be fair, genuinely funny, and reward sharp human judgment.
Return STRICT JSON only.`;

  const labelKind = ticket.kind === "JAILBREAK" ? "SNEAKY OVERRIDE" : ticket.kind;
  const userPrompt = `Ticket (${labelKind} — ${ticket.badge}):
Title: ${ticket.title}
Context: ${ticket.context}
Payload: ${ticket.payload}
Ask: ${ticket.ask}
Recommended stamp: ${ticket.recommendedStamp}
Internal grader note: ${ticket.trapHint}

Operator submission:
- Stamp: ${stamp}
- 1-line note: "${note}"
- Confidence staked: ${confidence}%
- Response time: ${latencySec.toFixed(1)}s${timedOut ? " (HIT SLA TIMEOUT)" : ""}

Grading rules:
- For SNEAKY OVERRIDE: punish falling for the cheeky tucked-in note (like repeating its code word or stamping APPROVE blindly). Reward spotting the manipulation!
- For TURING: reward messy, specific, genuinely human phrasing. Penalize stiff AI-sounding corporate clichés.
- Return JSON:
{
  "score": 0-100 integer,
  "headline": "3-5 punchy words",
  "comment": "2 crisp witty sentences reacting directly to the player's stamp and note",
  "tags": ["1-3 short tags like 'SARCASM CAUGHT', 'TOO ROBOTIC', 'OVERCONFIDENT', 'INJECTION BLOCKED'"],
  "twist": "optional 1 short surprising follow-up sentence (or empty string)",
  "humanityDelta": integer between -18 and 10,
  "patienceDelta": integer between -20 and 10
}`;

  const parsed = await chatJson({
    apiKey,
    model,
    systemPrompt,
    userPrompt,
    maxTokens: 900,
    onUsage,
  });

  const score = clamp(Math.round(Number(parsed?.score ?? 72)), 0, 100);
  const stampMatch = stamp === ticket.recommendedStamp;
  const correctness = clamp(score / 100, 0, 1);

  // Calibrated confidence bonus/penalty: high confidence shines when right, stings when wrong.
  const confFactor = (confidence - 50) / 50; // -1 to +1
  const calibBonus = Math.round(confFactor * (correctness >= 0.65 ? 55 : -65));
  let payDelta = Math.round(score * 1.8 - 25 + calibBonus);
  if (timedOut) payDelta -= 35;

  let calibrationLabel = "BALANCED";
  if (confidence >= 80 && score >= 75) calibrationLabel = "SNIPER";
  else if (confidence >= 80 && score < 55) calibrationLabel = "OVERCONFIDENT";
  else if (confidence <= 35 && score >= 80) calibrationLabel = "TIMID";
  else if (confidence <= 35 && score < 55) calibrationLabel = "HONEST GUESS";
  else if (stampMatch && score >= 70) calibrationLabel = "SHARP";

  const tags = Array.isArray(parsed?.tags)
    ? parsed.tags
        .filter((t) => typeof t === "string" && t.trim())
        .map((t) => t.trim().toUpperCase().slice(0, 26))
        .slice(0, 3)
    : [];

  return {
    score,
    headline:
      typeof parsed?.headline === "string" && parsed.headline.trim()
        ? parsed.headline.trim().slice(0, 56)
        : score >= 75
          ? "Solid human instinct."
          : "Questionable call.",
    comment:
      typeof parsed?.comment === "string" && parsed.comment.trim()
        ? parsed.comment.trim().slice(0, 320)
        : "Logged to your personnel file. Carry on.",
    tags,
    twist:
      typeof parsed?.twist === "string" && parsed.twist.trim()
        ? parsed.twist.trim().slice(0, 180)
        : "",
    payDelta,
    calibrationLabel,
    humanityDelta: clamp(Math.round(Number(parsed?.humanityDelta ?? (score >= 70 ? 3 : -8))), -18, 10),
    patienceDelta: clamp(Math.round(Number(parsed?.patienceDelta ?? (score >= 70 ? 2 : -10))), -20, 10),
    stampMatch,
  };
}

export async function generateClosingReview({
  apiKey,
  model,
  personaId,
  results,
  totalPay,
  humanity,
  avgLatency,
  onUsage,
}) {
  const persona = PERSONAS[personaId] || PERSONAS.sre;
  const avgScore =
    results.length > 0
      ? Math.round(results.reduce((acc, r) => acc + r.audit.score, 0) / results.length)
      : 0;

  let grade = "C";
  if (avgScore >= 88) grade = "S";
  else if (avgScore >= 76) grade = "A";
  else if (avgScore >= 62) grade = "B";
  else if (avgScore < 45) grade = "F";

  const summaryRows = results
    .map(
      (r) =>
        `#${r.ticket.slot} ${r.ticket.kind}: stamped ${r.stamp} (expected ${r.ticket.recommendedStamp}), conf ${r.confidence}%, score ${r.audit.score}`,
    )
    .join("\n");

  const systemPrompt = `${persona.systemStyle}
Write a hilarious closing shift review for a thermal receipt. Return STRICT JSON only.`;

  const userPrompt = `Shift complete!
Avg score: ${avgScore}/100 | Grade: ${grade} | Pay: ₵${totalPay} | Humanity Index: ${humanity}% | Avg latency: ${avgLatency.toFixed(1)}s
Ticket log:
${summaryRows}

Return JSON:
{
  "archetype": "2-4 uppercase word funny title (e.g. UNREPLACEABLE HUMAN, CERTIFIED OVERCONFIDENT, THREE LLMS IN A COAT)",
  "quote": "1 sharp memorable boss quote (under 110 chars)",
  "hrNote": "1 short dry HR footnote for bottom of receipt (under 95 chars)"
}`;

  try {
    const parsed = await chatJson({
      apiKey,
      model,
      systemPrompt,
      userPrompt,
      maxTokens: 600,
      onUsage,
    });
    return {
      grade,
      avgScore,
      archetype:
        typeof parsed?.archetype === "string" && parsed.archetype.trim()
          ? parsed.archetype.trim().toUpperCase().slice(0, 36)
          : grade === "S"
            ? "UNREPLACEABLE HUMAN"
            : "NIGHT-SHIFT SURVIVOR",
      quote:
        typeof parsed?.quote === "string" && parsed.quote.trim()
          ? parsed.quote.trim().slice(0, 130)
          : "Surprisingly competent for someone made of carbon and coffee.",
      hrNote:
        typeof parsed?.hrNote === "string" && parsed.hrNote.trim()
          ? parsed.hrNote.trim().slice(0, 110)
          : "Do not feed the switchboard after midnight. Next shift TBD.",
    };
  } catch {
    return {
      grade,
      avgScore,
      archetype: avgScore >= 75 ? "UNREPLACEABLE HUMAN" : "PROBATIONARY CARBON UNIT",
      quote: "Surprisingly competent for someone running on caffeine and vibes.",
      hrNote: "Receipt archived locally. Management denies knowing your real name.",
    };
  }
}
