# Press 0

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

A browser-only role-reversal game where an AI supervisor calls **0** whenever it gets stuck on sarcasm, bizarre photos, prompt-injection attacks, or messy human calls — and you work the night shift.

**Live demo:** https://armin-git.github.io/press-zero/

![Press 0 — night shift fallback desk (1280×720)](assets/catalog-1280x720.png)

Built for [Pollinations Quest #23938](https://github.com/pollinations/pollinations/issues/23938).

## Features

- **5-Ticket Night Shift** — Each run generates a fresh docket blending:
  1. **Sarcasm / Social Edge Case**
  2. **Live Polaroid Visual Evidence #1** (freshly generated image)
  3. **Prompt-Injection / Jailbreak Trap**
  4. **Live Polaroid Visual Evidence #2**
  5. **Secret Reverse-Turing Audit** (proving you are not secretly outsourcing your shift to another model)
- **3 AI Supervisor Personas** — **SWITCHBOARD-9** (Cold SRE), **SYNERGY-4** (Passive-Aggressive PM), and **ORACLE-0** (Overdramatic Mainframe).
- **Tactile Desk Controls & Sound Foley** — Slam `APPROVE`, `BLOCK`, or `ESCALATE` rubber stamps onto manila tickets, add a 1-line human override note, stake your **confidence (`10%–100%`)** for calibrated payouts, play `Timed (65s)` or `Relaxed`, and toggle synthesized Web Audio desk sounds (stamp thunk, developing shutter, alarm chirp, receipt print).
- **Downloadable Thermal Receipt PNG** — Export a perforated shift ledger badge with your grade seal, archetype title, itemized tickets, Humanity Index, Calibration rating, boss quote, and cost vs GPU, plus a copyable summary and local shift history (`localStorage`).

## Pollinations Pay & Models

- Uses `<polli-connect>` (OAuth PKCE via `@pollinations/ui`) — players sign in with their own Pollinations account and never paste or expose an API key.
- Requests `image,text` access with a `$1` default safety budget (`sessionStorage` only). Image requests use `Authorization: Bearer` headers and blob object URLs so the token never appears in URLs.
- **Default text model:** `openai/gpt-6-luna` (quest-credit compatible, `$0.075` input / `$0.375` output per 1M tokens).
- **Alternate text models:** `openai/gpt-5.4-nano`, `z-ai/glm-5.3-flash` (both quest-credit compatible).
- **Image model:** `black-forest-labs/flux.1-schnell` (`$0.002` per image, quest-credit compatible) with automatic fallback to `openmoss/moss-image` (`$0.002` per image).
- Typical cost for a complete 5-ticket shift with 2 live Polaroid photos: roughly **`$0.005`**.

## Run Locally

No build step required:

```bash
npx serve .
```

Or deploy directly to GitHub Pages from `main`.
