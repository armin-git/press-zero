// Renders a shareable thermal-receipt / Operator Badge PNG on HTML5 Canvas.

function drawZigZagEdge(ctx, x, y, width, height, up) {
  const step = 18;
  ctx.beginPath();
  ctx.moveTo(x, up ? y + height : y);
  for (let cx = x; cx < x + width; cx += step) {
    const mid = Math.min(cx + step / 2, x + width);
    const end = Math.min(cx + step, x + width);
    ctx.lineTo(mid, up ? y : y + height);
    ctx.lineTo(end, up ? y + height : y);
  }
  ctx.lineTo(x + width, up ? y + height : y);
  ctx.lineTo(x, up ? y + height : y);
  ctx.closePath();
  ctx.fill();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function renderReceiptPng(summary) {
  const width = 900;
  const height = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // Warm espresso desk backdrop
  const bg = ctx.createRadialGradient(width / 2, 180, 60, width / 2, height / 2, 860);
  bg.addColorStop(0, "#2f251b");
  bg.addColorStop(1, "#14100d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Paper geometry
  const px = 110;
  const py = 72;
  const pw = width - 220;
  const ph = height - 144;

  // Drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.58)";
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = "#f9f3e6";
  ctx.fillRect(px, py + 12, pw, ph - 24);
  ctx.restore();

  // Jagged thermal edges
  ctx.fillStyle = "#f9f3e6";
  drawZigZagEdge(ctx, px, py, pw, 14, true);
  drawZigZagEdge(ctx, px, py + ph - 14, pw, 14, false);

  // Subtle coffee-ring stain
  ctx.save();
  ctx.strokeStyle = "rgba(130, 88, 42, 0.08)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(px + pw - 95, py + 225, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px + pw - 92, py + 228, 63, 0.2, 2.8);
  ctx.stroke();
  ctx.restore();

  const ink = "#1c1611";
  const muted = "#6a5c4b";
  let y = py + 76;

  // Header
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.font = "700 32px 'IBM Plex Mono', monospace";
  ctx.fillText("PRESS 0 // SHIFT LEDGER", width / 2, y);
  y += 32;
  ctx.fillStyle = muted;
  ctx.font = "500 18px 'IBM Plex Mono', monospace";
  ctx.fillText(`SHIFT #${summary.serial}  ·  ${summary.dateStr}`, width / 2, y);

  // Dashed divider
  const dash = (yy) => {
    ctx.save();
    ctx.strokeStyle = "rgba(28, 22, 17, 0.3)";
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.moveTo(px + 44, yy);
    ctx.lineTo(px + pw - 44, yy);
    ctx.stroke();
    ctx.restore();
  };

  y += 34;
  dash(y);
  y += 58;

  // Grade seal
  const sealCx = px + 102;
  const sealCy = y + 26;
  ctx.save();
  ctx.translate(sealCx, sealCy);
  ctx.rotate(-0.14);
  ctx.strokeStyle = summary.sealColor || "#b63226";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, 54, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = summary.sealColor || "#b63226";
  ctx.font = "700 58px 'IBM Plex Mono', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(summary.grade, 0, 3);
  ctx.restore();

  // Classification
  ctx.textAlign = "left";
  ctx.fillStyle = muted;
  ctx.font = "600 15px 'IBM Plex Mono', monospace";
  ctx.fillText("ASSIGNED CLASSIFICATION", px + 186, y);
  ctx.fillStyle = ink;
  ctx.font = "700 28px 'IBM Plex Mono', monospace";
  const archLines = wrapText(ctx, summary.archetype, pw - 230);
  archLines.slice(0, 2).forEach((line, idx) => {
    ctx.fillText(line, px + 186, y + 36 + idx * 32);
  });
  ctx.fillStyle = muted;
  ctx.font = "500 17px 'IBM Plex Mono', monospace";
  ctx.fillText(`Supervisor: ${summary.personaName}`, px + 186, y + 36 + archLines.slice(0, 2).length * 32);

  y += 126;

  // Boss pull quote
  ctx.fillStyle = "rgba(28, 22, 17, 0.055)";
  const quoteText = `“${summary.quote}”`;
  ctx.font = "italic 31px 'Instrument Serif', Georgia, serif";
  const quoteLines = wrapText(ctx, quoteText, pw - 130).slice(0, 3);
  const qBoxH = 26 + quoteLines.length * 38;
  ctx.fillRect(px + 44, y, pw - 88, qBoxH);
  ctx.fillStyle = ink;
  ctx.fillRect(px + 44, y, 5, qBoxH);
  quoteLines.forEach((line, idx) => {
    ctx.fillText(line, px + 68, y + 40 + idx * 38);
  });

  y += qBoxH + 34;
  dash(y);
  y += 42;

  // Itemized tickets
  for (const row of summary.results) {
    ctx.textAlign = "left";
    ctx.fillStyle = ink;
    ctx.font = "700 19px 'IBM Plex Mono', monospace";
    const titleShort =
      row.ticket.title.length > 34 ? `${row.ticket.title.slice(0, 33)}…` : row.ticket.title;
    ctx.fillText(`${row.ticket.slot}. ${titleShort}`, px + 44, y);

    ctx.textAlign = "right";
    ctx.fillStyle = row.audit.score >= 70 ? "#1d6f46" : "#b63226";
    ctx.fillText(`${row.audit.score}/100`, px + pw - 44, y);

    y += 24;
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = "500 15px 'IBM Plex Mono', monospace";
    const payPrefix = row.audit.payDelta >= 0 ? "+" : "";
    ctx.fillText(
      `${row.ticket.kind}  ·  ${row.stamp} (${row.confidence}%)  ·  ${row.audit.calibrationLabel}  ·  ${payPrefix}₵${row.audit.payDelta}`,
      px + 66,
      y,
    );
    y += 42;
  }

  y += 6;
  dash(y);
  y += 42;

  // Totals
  const totals = [
    ["TOTAL PAYOUT", `₵${summary.totalPay}`],
    ["HUMANITY INDEX", `${summary.humanity}%`],
    ["AVG CALIBRATION", summary.calibSummary],
    ["AVG LATENCY", `${summary.avgLatency.toFixed(1)}s`],
    ["API COST VS GPU", `$${summary.cost.toFixed(4)}`],
  ];

  for (const [k, v] of totals) {
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = "600 19px 'IBM Plex Mono', monospace";
    ctx.fillText(k, px + 44, y);
    ctx.textAlign = "right";
    ctx.fillStyle = ink;
    ctx.font = "700 21px 'IBM Plex Mono', monospace";
    ctx.fillText(v, px + pw - 44, y);
    y += 38;
  }

  y += 12;
  dash(y);
  y += 38;

  // HR Footnote
  ctx.textAlign = "center";
  ctx.fillStyle = muted;
  ctx.font = "500 16px 'IBM Plex Mono', monospace";
  wrapText(ctx, summary.hrNote, pw - 110)
    .slice(0, 2)
    .forEach((line, idx) => ctx.fillText(line, width / 2, y + idx * 24));

  y += 68;
  ctx.fillStyle = "rgba(28, 22, 17, 0.55)";
  ctx.font = "700 14px 'IBM Plex Mono', monospace";
  ctx.fillText("press-zero · powered by pollinations.ai", width / 2, py + ph - 36);

  return canvas;
}
