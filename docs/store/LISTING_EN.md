# Microsoft Store listing — English

Copy-ready Partner Center copy. Screenshots: [CAPTURES.md](CAPTURES.md) (**produce outside the repo**).

## Product name

Caster

## Short description (≤ 200 characters)

Fully local Windows automation: autoclicker and macros. Hotkeys, safety zones, process filter. No telemetry.

## Long description

Caster automates repetitive Windows tasks — clicks, shortcuts, and sequences — **entirely on your PC**.

**Features**

- **Clicker**: CPS or interval cadence, multi-target points, Stop / Pause / Start zones, overlay, process filter.
- **Macros**: action sequencer, capture, hotkey / schedule / process / window-title triggers.
- **Test mode**: runs a macro without injecting keyboard or mouse input.
- **Lab**: preview of pointer paths and clicks, from the editor.
- **Journal**: local run history, with filters.
- **Import / export**: JSON, ZIP packs (macros + clickers), AutoHotkey `.ahk`.
- **Library**: side panel (favorites, recents, macro ↔ clicker convert).

**Privacy**

No telemetry. Your data stays on your machine. See the privacy policy and terms linked on the product page.

**Requirements**

Windows 10/11 (x64), WebView2 Evergreen.

## Partner Center notes

- Category: **Productivity**
- Capability: **Desktop Bridge / `runFullTrust`** (input hooks, injection, process filter)
- Age rating: standard productivity questionnaire (no UGC / social)
- Pricing: one-shot or free (no IAP in this phase)
- After the Store listing exists: replace `STORE_PAGE_URL` in `src/legal/urls.ts`
