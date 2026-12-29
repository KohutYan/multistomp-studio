# Architecture & Project Map

This document maps the entire **MultiStomp Studio** repository (`KohutYan/multistomp-studio`, forked from `themanro/ZoomMultistompZDL` and `repeat98/ZoomMultistompZDL`): how the zero-build web editor, the Web MIDI engine, the in-browser NAM/Cabinet compilers, and the TI C674x `.ZDL` DSP toolchain fit together.

Use this as the primary orientation reference for ongoing feature work, refactoring, and AI-assisted development.

---

## 1. High-Level Overview & Design Principles

MultiStomp Studio combines **two major domains** in one repository:

1. **Zero-Build Browser Studio & MIDI/Filesystem Engine (`tools/`)** — A static PWA served directly over HTTP/HTTPS (GitHub Pages or `python3 -m http.server`). Talks to Zoom MultiStomp pedals (`MS-70CDR`, `MS-50G`, `MS-60B`, plus experimental `G1on`/`B1on` patch support) over Web MIDI SysEx, edits patches live, manages flash storage (`FLST_SEQ.ZDT` + `.ZDL` files), integrates **MIDISTOMP v2.0.5** custom firmware features (`Parallel`/`Split` routing, `PERFORM` mode, browser MIDI clock, `300` DSP budget), and compiles `.nam` amp captures and `.wav` cabinet IRs into pedal-ready `.ZDL` binaries locally in the browser.
2. **SDK-Free TI C674x `.ZDL` DSP Toolchain (`src/`, `build/`, `dist/`, `build_all.py`)** — Compiles C DSP effects with Texas Instruments C6000 CGT (`cl6x`) and links them via a custom Python static linker (`build/linker.py`) into loadable Zoom `.ZDL` plugins without Zoom's proprietary SDK, shipping 52 prebuilt custom effects in `dist/` (40 project effects + 12 Matujuice effects).

### Core Architectural Rules

- **No bundler or build step for the web app:** `tools/editor.html` loads plain ES scripts (`tools/editor/*.js`) and one stylesheet (`tools/editor/editor.css`). Never introduce a mandatory JS build step that breaks serving the folder directly.
- **Engine vs. Shell separation:** `tools/patch_editor.html` is the upstream-derived **Engine** (Web MIDI lock, SysEx protocol, patch codec, flash filesystem transfers, inline effect DB). `tools/editor.html` + `tools/editor/*` is the **Studio Shell**. Keep `patch_editor.html` changes minimal and additive; put UI/UX logic in `tools/editor/*` and read engine state exclusively through `EditorEngine` (`tools/editor/engine.js`).
- **Keep `SHELL_MODULES`, `tools/editor/*.js`, and `tools/sw.js` in sync:** `tools/tests/editor_features.test.cjs` enforces that every file in `tools/editor/*.js` is listed in `SHELL_MODULES` (`tools/editor.html`) and cached for offline PWA support in `tools/sw.js`.
- **Hardware safety comes first:** A malformed `.ZDL` (> ~32 KB, static data relocations, unresolved C6000 RTS helpers, or colliding `<= 8`-char filenames / 10-bit `fxid`s) freezes the pedal at boot. Every flash write must read back and verify checksums, and diagnostic probes (`src/hardware_probes/`) must never enter `dist/`.

---

## 2. Top-Level Directory Map

```text
multistomp-studio/
├── README.md                  User-facing overview, compatibility matrix, quickstart
├── ROADMAP.md                 Feature status, verification notes, and phase history
├── EFFECTS.md                 Catalog of all 52 custom effects (screens, descriptions, knobs)
├── CHANGELOG.md               Chronological release & feature log
├── HANDOFF.md                 Historical C674x _init materialization investigation & field notes
├── package.json               Dev-only Node scripts: node:test suite, ESLint, Prettier
├── build_all.py               Master Python build entrypoint for custom .ZDL effects + DB sync
│
├── tools/                     Web app, MIDI engine, browser DSP compilers, test suites
│   ├── editor.html            MultiStomp Studio entrypoint (loads SHELL_MODULES + patch_editor.html)
│   ├── editor/                Modular Studio Shell (40 JS modules + editor.css)
│   ├── patch_editor.html      Core Engine: Web MIDI, SysEx, 146B/134B/105B patch codec, USB ZDL installer
│   ├── fx_visuals.js          Real-time HTML5 Canvas animations for effects (inspector & shop)
│   ├── nam_loader.js          In-browser NAM (A2 Lite) -> .ZDL binary compiler
│   ├── nam_response.js        FFT, pink-noise transfer analysis, Eco+ 3-biquad EQ fitter
│   ├── nam_template*/         Pre-linked C674x binary templates for NAM slots (Full/Eco/Eco+/Split)
│   ├── cab_loader.js          In-browser WAV IR -> .ZDL IIR cabinet compiler (+ cab_worker.js)
│   ├── cab_template/          Pre-linked C674x binary templates for CabIR slots
│   ├── slot_identity.js       10-bit FXID & <=8-char filename allocator across 216 generated slots
│   ├── cover_art.js           128×64 1-bpp RLE pedal LCD cover encoder/decoder & icon stamps
│   ├── zdl_strip.js           Browser ELF stripper (matches TI strip6x) + 3rd-party .ZDL parser
│   ├── effects_db.json        Extracted metadata for stock + custom effects
│   ├── shop.json              Generated Effects Library catalog (52 cards, descriptions, audio links)
│   ├── packs.json             Custom effect pack definitions (themanro + Matujuice)
│   ├── listen/                The C effects as WebAssembly, for "Try it" (build/make_listen.py)
│   ├── stereo.json            Measured stereo/mono routing facts per effect (build/measure_stereo.py)
│   ├── help.json              What every effect is and every knob does, written by hand (docs/HELP-TEXTS.md)
│   ├── manifest.json / sw.js  PWA manifest and offline network-first Service Worker
│   ├── emulator/              Rust headless C674x emulator test rig (Ziddle wrapper)
│   ├── audio_preview/         Desktop Python audio preview renderer for custom effects
│   └── tests/                 Node unit & VM integration tests (*.test.cjs) + browser smoke suite
│
├── src/                       C source code for TI C674x DSP effects
│   ├── custom/                Original C effects (Hydra, Spool, Aurora, Cloud, Rooms, GenLoss, LFO...)
│   ├── airwindows/            Airwindows C ports (Galactic, Oxide/ToTape9, Spiral, Taffy...) + common/
│   └── hardware_probes/       Diagnostic ABI probes (built to build/probes/, NEVER shipped in dist/)
│
├── build/                     Python ZDL static linker, disassembler, verification & asset generators
│   ├── linker.py              Static linker: TI C6000 .obj -> complete Zoom .ZDL binary
│   ├── init_materialize.asm   PC-relative _init stub that materializes saved knob values on patch load
│   ├── zdl.py                 ZDL binary container / header / checksum reader & writer
│   ├── zdl_size_guard.py      Enforces the ~32 KB hardware ZDL file/image size ceiling
│   ├── extract_effect_db.py   Rebuilds effects_db.json and inlines DB into patch_editor.html
│   ├── make_shop.py           Generates tools/shop.json from dist/, effects_db.json, and packs.json
│   ├── measure_stereo.py      Compiles & tests C effects on host to generate tools/stereo.json
│   ├── make_listen.py         Compiles the C effects to WebAssembly (tools/listen/) for "Try it"
│   ├── decode_picture.py      Decodes 128×64 1-bpp RLE cover art from any .ZDL
│   ├── disassemble_zdl.py     Extracts inner ELF and disassembles via TI dis6x
│   ├── ABI.md / AGENT_CONTEXT.md  Low-level C674x register, relocation, and descriptor ABI rules
│   └── tests/                 Python tests for linker, init materialization, and parameter safety
│
├── dist/                      Prebuilt release .ZDL binaries, 128×64 .png covers, index.json, matujuice/
├── previews/audio/            Dry/wet .wav samples streamed on demand in the Effects Library
├── graphics/                  Pedal screen renders, WebP effect previews (fx/), Studio screenshots
├── firmware/                  Firmware disassembly wrapper (wrap_for_dis6x.py); raw dumps git-ignored
└── docs/                      Deep-dive technical specifications and hardware research notes
```

> **Local-only (git-ignored) directories:** `stock_zdls/` (~830 stock Zoom `.ZDL` files used as ground truth), `build/*.bin` (stock edit-handler blobs used when re-linking C effects from source), `build/probes/` (diagnostic probe outputs), and `node_modules/`. See [STOCK-FILES.md](STOCK-FILES.md).

---

## 3. Subsystem 1: MultiStomp Studio Shell (`tools/editor.html` + `tools/editor/`)

### Boot Lifecycle (`tools/editor.html`)

1. Fetches `patch_editor.html` as text and parses it via `DOMParser`.
2. Sequentially loads all 31 scripts listed in `SHELL_MODULES` (`tools/editor/*.js`). Each module registers a setup function on `EditorShell.parts.<name>` (or exports pure utilities on `EditorCore` / `EditorCategories` / `EditorEngine`).
3. Mounts `patch_editor.html`'s body DOM inside `<div id="pe" hidden>`, loads its external helper scripts (`cover_art.js`, `zdl_strip.js`, `slot_identity.js`, `nam_response.js`, `nam_loader.js`, `cab_loader.js`, `fx_visuals.js`), sets `window.MW_SHELL = true`, and executes `patch_editor.html`'s inline engine script.
4. Calls `EditorShell.arrange()` (`tools/editor/main.js`), which creates the shared shell state object `S`, invokes every part in deterministic order, and binds engine `CustomEvent`s (`pe:render`, `pe:mst`, `pe:FSLIST`, `pe:connect`, `pe:disconnect`).

### Module Map (`tools/editor/`)

| Module | Role & Responsibilities |
|---|---|
| `editor.css` | All Studio styles: design tokens, physical pedal themes (`ms70cdr` blue, `ms50g` silver, `ms60b` crimson), LCD bezel & chain nodes, fader inspector, responsive tablet/phone layouts, Stage mode, and dialogs. |
| **Foundation** | |
| `core.js` | Pure DOM-free logic (tested directly in Node via `editor_core.test.cjs`): patch file parsing, drop classification, slot block validation, visual patch diffing, randomizer recipes/roles, PERFORM `PRF3` codec, stereo badge lookup, start-screen rules, storage usage math. |
| `categories.js` | Effect category definitions (`Custom`, `Delay`, `Reverb`, `Modulation`, `Drive`, `Dynamics`, `Filter`, `Amp`, `SFX`), CSS color tokens, SVG icons, and `catKeyFor(effect)`. |
| `engine.js` | `EditorEngine` — the **single read/call gateway** to `patch_editor.html`'s top-level globals. Unresolved names safely return `undefined` without throwing. |
| `main.js` | `EditorShell.arrange()` — initializes shared context `S`, executes all registered `Shell.parts.*` in order, and wires DOM/engine event listeners. |
| **Workspace & Navigation** | |
| `layout.js` | 3-row workspace shell: top bar (brand, Connect, view tabs `Grid / Patches / Effects / NAM·Cab`, Undo/Redo, pedal theme picker, Settings), preset strip (`◀ Patch ▼ ▶`), 50-patch bank dialog, and bottom utility bar (`Tuner`, `Resume`, `BPM / Tap`, `DSP %`, notices). |
| `start.js` | Entry & disconnect flow inside `#connectDialog`: offers **Connect** vs **Try the demo**, handles unexpected USB unplugging while keeping the patch on screen, and auto-resumes when reconnected. |
| `theme.js` | Applies pedal hardware themes (`MS-70CDR`, `MS-50G`, `MS-60B`, or `Auto` from `PEDAL_ID`), updates `<meta name="theme-color">`, and redraws canvases. |
| `mobile.js` | Phone adaptation (`<= 640px`): moves secondary controls into a bottom `"…"` action sheet and switches primary navigation to a bottom bar without duplicating DOM controls. |
| `dev.js` | `localhost` / `127.0.0.1` only: hot-reloads `editor.css` without dropping an active Web MIDI connection and warns if the local HTTP server stops while `sw.js` serves stale cache. |
| **Signal Chain, Inspector & Routing** | |
| `chain.js` | LCD Signal Chain renderer (`renderLcdChain()`): incremental DOM patching (no hover flicker), `Serial` wire or 2-bus `Parallel`/`Split` layout (`IN → PRE → ◇ROUTE → BUS A / BUS B → ◇MIX → POST → OUT`), live SVG Bezier wire geometry, keyboard navigation, and drag-and-drop. |
| `routing.js` | Bridges MIDISTOMP live routing parameters (`mode`, `send`, `xf`, bus levels, mutes, solo) with an offline stand-in (`demoMst`) so `Parallel` and `Split` work in demo mode. |
| `inspector.js` | Bottom Selected-Slot Inspector (fader rows, status strip with category / on-pedal status / DSP share, animated `fxview` / 1-bit `cover` toggle, `6-Grid` view switch, "♪" note list on time and rate knobs from `build/time_labels.json`) and unified Routing Node Inspector (`IN / ROUTE / MIX / OUT`). |
| `fxbrowser.js` | Left sidebar Effects Browser: `Favorites` group + unified collapsible category tree with live search, installed-on-pedal indicators, click-to-load, and drag-to-chain. |
| `saveas.js` | Save as…: the patch being edited into any place on the pedal, the nearest empty one offered first. The engine's `storePatchAs` reads what the place holds before it writes. |
| `restore.js` | Restore a backup: the patches of a bank file that differ from the pedal's, with what differs, and a tick for each to write back. The engine's `restoreBank` reads both sides and says `pe:restore`; `restorePatches` writes the ticked ones, reads each back and keeps MIDISTOMP's mixer where the effects are the same. |
| `keep.js` | Keep in Favorites: the dialog behind the star, one slot or several as a piece of a chain. The engine's `blockRoom` plans where everything goes when a piece is put in, `insertBlocks` does it. |
| `ownstart.js` | How an effect starts: the knobs as they are now instead of the factory's, for every slot it is put into. The engine keeps them (`fxStart`), `fsFetchIndexed` puts them into the file of this project's effects at every install and update, `fsStartWrite` writes that file on request. |
| `search.js` | Search by what is inside: effects by the real device and by their sound (`help.json`, `shop.json`), patches by the effects in them. The sidebar, the slot's picker, the Patches page and the patch pop-over ask it. |
| `level.js` | Even loudness: reads MIDISTOMP's loudness meter patch by patch while you play, then stores each patch's Master. The engine's `levelRead`, `levelLive` and `levelStore` do the reading and the careful store. |
| `samelevel.js` | Same level: measures Stored and Edited with MIDISTOMP's loudness meter and has the louder one play with a lower Master while they are compared. The engine's `abLevels` holds both Masters, sends that one right behind every write of the patch and gives the patch's own back before anything is stored. |
| `ab.js` | Stored \| Edited: which of the two the pedal plays, and the B key. The engine's `abSwitch` keeps the edits while the stored patch plays. |
| `values.js` | Exact values in the inspector: typing a number (or `1.2 s`, `1/8.`, `off`), a double-click on the name for the default, and the mark where the patch stored on the pedal has the knob. |
| `help.js` | What a knob does, from `tools/help.json`: the line under the slot's faders and in *Try it*, tooltips in the 6-Grid view, the effect list and the library, and a tap on the knob's name on a phone. |
| `stereo.js` | Renders measured stereo (`⚬⚬`) and mono (`⚬`) badges from `tools/stereo.json` across chain blocks, picker rows, and shop cards. |
| `blocks.js` | Slot `Copy` / `Paste` (`Cmd/Ctrl+C`, `Cmd/Ctrl+V`) and persistent `Favorites` stored in `localStorage`; Solo (`S`), one slot alone. The engine's `soloSlot` keeps the other slots' switches, and what saves, compares, shares or undoes uses those (`soloReal`). |
| `randomizer.js` | Chain Randomizer (`🎲` dice): rolls chains in 4 vibes (`Shoegaze`, `Ambient`, `Lo-Fi`, `Chaos`), respects per-slot `🔒` locks, installed effects, and `< 90%` of `dspBudget()`, as a single Undo step. |
| `modulation.js` | Styles the engine's editor-only LFO/Random modulation panel and renders live modulation excursion ranges on inspector faders. |
| **Live & MIDISTOMP Integration** | |
| `clock.js` | Browser Web MIDI Clock (`0xFA` Start, `0xF8` 24 PPQN ticks scheduled ahead via a Web Worker timer so background tabs hold tempo, `0xFC` Stop) for MIDISTOMP pedals. |
| `perform.js` | Native MIDISTOMP **PERFORM Mode Editor**: reads/writes 208-byte `PRF3` records (`SysEx 04` / `05`), renders the 3-knob + softkey Perform screen, edits targets/curves/lags, and offers 1-click templates (*Swell*, *Momentary*, *Bar on/off*, *Bus crossfade*). |
| `stage.js` | Full-screen **Stage Mode** for live gigs: huge patch title, next patch preview, 6 footswitch toggles, tap tempo, tuner, queued patch switching while MIDI is busy, and Bluetooth page-turner / keyboard shortcuts (`1–6`, `T`, arrows, `PageUp/Down`). |
| **Patches, Effects Shop, Storage & Sharing** | |
| `patches.js` | Full-page **Patches** view: 50 pedal slots on the left, browser Local Library on the right, category color dots + DSP share per row, drag-and-drop between pedal and browser, bank backup/restore. |
| `diff.js` | **Visual Patch Diff** dialog (`#diffDialog`): side-by-side slot & knob track comparison across edit buffer, stored pedal slot, bank patches, local library, or imported `.syx`/`.70cdr` files. **Take** copies one difference or a whole slot into the patch being edited (the engine's `takeSlot`). |
| `drop.js` | Window-wide **Drop Anything** handler: immediately loads dropped patch files (`.syx`, `.70cdr`, `.50g`, `.60b`, embedded PNG patch cards) or stages `.zdl`, `.nam`, and `.wav` files on their install views. |
| `health.js` | **Missing ZDL Detector**: flags slots referencing `fxid`s absent from the connected pedal (and scans the 50-patch bank), one button installs them from `dist/`, from Zoom's updater (`fsStockTake`, kept in IndexedDB) or from a `.ZDL` the user adds. |
| `listen.js` | **Try it** on a library card: plays this project's own effects in the browser with a sample or the user's recording, knobs live. `tools/listen/worklet.js` runs the effect (`tools/listen/*.wasm`) on the audio thread. |
| `report.js` | **Compatibility report** (Settings > Diagnostics): runs the engine's read-only `compatChecks()` on the connected pedal and shows a short text to copy. |
| `shop.js` | **Effects Library** (`tools/shop.json`): 52 cards with live canvas animations, *"Inspired by"* notes, DSP cost, stereo/mono badges, search/filters, Dry/Wet audio preview player (`previews/audio/`), and 1-click USB install/update/remove. |
| `storage.js` | **On the Pedal** flash manager: 700-block flash usage bar, full effect list with byte sizes and cross-bank patch usage counts, `Unused / Custom / Zoom` filters, batch removal, and full `.zip` file backup/restore. |
| `cardart.js` | Pure canvas/SVG renderer & self-contained ISO/IEC 18004 QR encoder (`v1–v20`, ECC M) for shareable patch cards, plus PNG chunk embedding/extraction so the PNG itself carries the 146-byte patch. |
| `patchcard.js` | **Share > Make a picture** UI wiring around `cardart.js` (PNG download, `#patch=` URL copy, `.syx` export). |
| `painter.js` | Integrated **1-bit Cover Art Painter** for NAM captures and CabIRs: hand pixel drawing, icon stamps, and dithered image import layered non-destructively over `CoverArt.PANEL`. |

---

## 4. Subsystem 2: Core MIDI & Filesystem Engine (`tools/patch_editor.html`)

`tools/patch_editor.html` (~7,260 lines) can run standalone ("classic editor") or headless inside `tools/editor.html` (`window.MW_SHELL = true`). Its internal sections are organized top-to-bottom as follows:

| Approximate Lines | Subsystem | Key Details |
|---|---|---|
| `1–874` | Classic CSS & Markup | Classic AmberConsole styles and the base DOM elements (`#slots`, drawers, `#connectDialog`, `#fxPickerDialog`) reused or hidden by the Studio Shell. |
| `875–984` | Patch Binary Codec | `decodePatch()` / `encodePatch()` for 146-byte MS-series patches (up to 6 slots, bit-packed parameters, tempo bitfield `40–250 BPM`, MIDISTOMP lane bits) and 134-byte `G1on`/`B1on` patches (5 slots). |
| `985–1059` | Inline Effect DB | `DB` (`stock` + `custom`), `BYID` lookup map, and `dspBudget()` (`228` stock, `300` MIDISTOMP, `384` 408 MHz OC). Re-generated automatically by `build/extract_effect_db.py`. |
| `1060–2047` | Web MIDI & Connect Lifecycle | Exclusive async MIDI transaction lock, Zoom SysEx framing (`F0 52 00 <modelId> ... F7`), identity & MIDISTOMP firmware tag detection, `connectPedal()`, snapshot-based 0.5 s quick reconnect, and hot-unplug/replug recovery. |
| `2048–2421` | Live Edits & `Apply` Bounce | Real-time `0x31` parameter SysEx for slots 1–3 (or all 6 on MIDISTOMP 2.0.4+); automatic store/off-on bounce (`applyToPedal()`) for stock firmware slots 4–6; read-only safety lock + byte-identical write test on non-70CDR sibling pedals. |
| `2422–3192` | Bank & Local Patch Library | Reading/writing all 50 hardware slots, `.syx`/`.70cdr` import & export, cross-model MS conversion, and `localStorage` patch folders (`LLIB`). |
| `3193–4249` | Classic Slot UI, Presets, Diagnostics, Undo & `#patch=` | Per-effect knob presets, `Copy diag` support bundle, 40-step per-patch `undoStack`/`redoStack` (replaying live MIDI changes on undo), `#patch=<base64url>` URL codec, and `loadDemoPatch()`. |
| `4250–4780` | MIDISTOMP Routing | CCs and patch-byte decoding for MIDISTOMP `Serial / Parallel / Split` mixer, `Pre / Bus A / Bus B / Post` slot zones, input stereo/mono scaling, and tap tempo. |
| `4781–5399` | Modulation Engine | 3 editor-hosted modulators (`LFO 1`, `LFO 2`, `RANDOM`) driving knobs over live MIDI, plus visual cable binding for on-pedal `LFO` (`fxid 425`) and `ADSR` (`fxid 426`) effects. |
| `5400–7259` | USB Flash Filesystem (`fs*`) | Zoom file-transfer SysEx protocol: reads/writes `FLST_SEQ.ZDT` and `.ZDL` flash blocks with per-block checksum retries, parses unknown third-party `.ZDL` headers on the pedal (`zdl_strip.js`), manages NAM/Cab slot installation (`fsNewSlots`), orphan cleanup, and full `.zip` flash backup/restore. |

---

## 5. Subsystem 3: In-Browser DSP Compilers & Shared Helpers (`tools/*.js`)

Everything needed to turn user amp captures or cabinet IRs into loadable TI C674x `.ZDL` plugins runs client-side with zero server backend:

- **`tools/nam_loader.js` + `tools/nam_response.js` + `tools/nam_template*/`**
  Validates Neural Amp Modeler `.nam` files (WaveNet **A2 Lite** architecture), computes frequency response and fits a 3-biquad correction EQ for reduced-rate **Eco+** models (`nam_response.js`), patches weights, level trims, custom name, 1-bit cover art, and unique slot identity into pre-compiled C674x binary templates (`nam_template`, `nam_template_eco`, `nam_template_ecoplus`, `nam_template_split`), plus optional TONE3000 OAuth/download flow (`t3k_callback.html`).
- **`tools/cab_loader.js` + `tools/cab_worker.js` + `tools/cab_template/`**
  Decodes 16/24/32-bit PCM or float `.wav` cabinet impulse responses, mixes stereo to mono, resamples to `44.1 kHz`, fits a stable float32 IIR filter cascade in a background Web Worker (`cab_worker.js`) within ~0.6 dB of the target IR, and writes coefficients into a pre-linked `cab_template` slot binary.
- **`tools/slot_identity.js`**
  Manages 216 collision-free generated slot identities (`NAM` `fxid` `500–699` / `900–907` / `950–957`; `CabIR` `fxid` `700–899` / `930–945`) with unique `<= 8`-character uppercase ZDL filenames and `<= 9`-character NUL-terminated pedal LCD names.
- **`tools/cover_art.js`**
  Encodes and decodes Zoom's `128×64` 1-bpp column-major RLE `effectTypeImageInfo` cover bitmaps, stamps 20+ vector-derived pixel icons with automatic LCD `1.3×` aspect pre-compression, and packs custom drawings from `painter.js`.
- **`tools/zdl_strip.js`**
  Strips non-loadable ELF sections in the browser (producing byte-identical output to TI's `strip6x`) before USB upload to save pedal flash blocks, and parses descriptor metadata (knobs, ranges, defaults, DSP cost, cover bitmap) directly from third-party `.ZDL` files installed on a user's pedal.
- **`tools/fx_visuals.js`**
  3,200-line procedural Canvas 2D visualizer library drawing interactive, parameter-responsive animations for every custom effect and category archetype, adapting contrast automatically to dark or grey pedal LCD themes.

---

## 6. Subsystem 4: Custom C674x Effects & ZDL Build Toolchain (`src/`, `build/`, `dist/`)

### Build Pipeline

```text
src/{custom,airwindows}/<fx>/*.c
   │  (TI C6000 cl6x v8.5.0, --mem_model:data=far)
   ▼
 <fx>.obj  +  manifest_pedal.json  +  cover art
   │  (build/linker.py + build/init_materialize.asm + build/zdl_size_guard.py)
   ▼
 dist/<Name>.ZDL  +  dist/<Name>.png  +  dist/index.json
   │
   ├─► build/extract_effect_db.py  ──► tools/effects_db.json & tools/patch_editor.html
   ├─► build/make_shop.py          ──► tools/shop.json
   ├─► build/measure_stereo.py     ──► tools/stereo.json
   └─► build/make_listen.py        ──► tools/listen/
```

Run builds from the repo root (requires Python 3.10+, TI CGT at `/Applications/ti/ti-cgt-c6000_8.5.0.LTS`, and local stock handler blobs per [STOCK-FILES.md](STOCK-FILES.md)):

```bash
python3 -B build_all.py            # Build all release .ZDLs -> dist/ and sync editor DB
python3 -B build_all.py hydra      # Build a single effect and sync editor DB
python3 -B build_all.py --all      # Also build diagnostic probes -> build/probes/
```

### Non-Negotiable Hardware Safe-DSP Constraints

Every rule below corresponds to a confirmed hardware boot/load freeze (details in [SAFE-DSP-RULES.md](SAFE-DSP-RULES.md) and [build/ABI.md](../build/ABI.md)):

1. **Zero `.fardata` & zero code→data `.obj` relocations:** Never use `static` arrays (even `static const float[]`) or `switch` jump tables inside audio code. Use `#define` literals, unrolled macros, or `if/else` ladders. A clean build must log `.fardata: 0 bytes` and `Applied 0 .obj relocations`.
2. **No unresolved C6000 RTS helpers:** Do not use `/`, `%`, `sinf`, `cosf`, `powf`, `expf`, or `float -> unsigned` casts (`__c6xabi_divf` is the only bundled RTS helper). Use polynomial approximations, Newton-Raphson reciprocals, and power-of-two bitmasks.
3. **Force-inline DSP helpers:** Mark helper functions `FUNC_ALWAYS_INLINE`; `static inline` alone can silently outline into `.text` once knob count grows, freezing on call.
4. **Preserve runtime context invariants:** `ctx[5]` holds 8 left samples followed by 8 right samples; `ctx[11]`/`ctx[12]` ("magic shuttle") must be preserved every audio callback; large delay/reverb arenas live in `ctx[3]` (≥ 705 KB, clear lazily in chunks); file size must stay `< ~32 KB` (`zdl_size_guard.py`).
5. **Collision-free IDs & 8-char filenames:** Basenames in `dist/` must be `<= 8` characters and unique case-insensitively. Project Delay-group (`gid = 8`) effects use `fxid` `403–499`, `914`, `947` (avoid retired `409`, `492`, `497` and local-only `958–1023`).

---

## 7. Verification, Testing & Code Quality Workflow

Before committing changes to the editor, shell, or build scripts, run the corresponding checks:

### Web Editor & Shell (`tools/`)

```bash
npm test                 # Runs all 12 Node test suites in tools/tests/*.test.cjs
npm run lint             # ESLint check across tools/editor/ and shell tests
npm run format:check     # Prettier formatting check across tools/editor/**/*.{js,css}
```

Key Node test suites in `tools/tests/`:
- `editor_core.test.cjs` — Unit tests for pure functions in `tools/editor/core.js` and `categories.js`.
- `editor_features.test.cjs` — Boots `patch_editor.html` inside a Node `vm`, verifies `SHELL_MODULES` ↔ `tools/editor/*.js` ↔ `tools/sw.js` parity, themes, tempo bitfields, Undo/Redo live MIDI replay, `#patch=` URL round-trips, and patch identity rules.
- `editor_card.test.cjs` — QR code encoder, PNG patch embedding/extraction, and SVG card rendering.
- `patch_editor.test.cjs` — 50+ protocol & MIDI lock tests: transactions, `Apply` slot bounce, `G1on`/`B1on` codecs, sibling write-unlock safety, MIDISTOMP routing CCs & lane order, `.zip` backup/restore, third-party `.ZDL` parsing.
- `nam_loader.test.cjs`, `nam_response.test.cjs`, `cab_loader.test.cjs`, `slot_identity.test.cjs`, `cover_art.test.cjs`, `zdl_strip.test.cjs`, `fx_visuals.test.cjs`, `loader_ui.test.cjs` — Browser compiler & binary byte-identity tests.

### Live Browser Smoke & Visual Regression (`tools/tests/editor_shell.smoke.mjs`)

With a local server running (`python3 -m http.server 8765`), open `http://127.0.0.1:8765/tools/editor.html` and run in DevTools Console:

```js
(await import("./tests/editor_shell.smoke.mjs?" + Date.now())).default()
```

Exports `styleSnapshot()` / `styleDiff()` and `chainSnapshot()` / `chainDiff()` to verify zero unintended DOM/wire/computed-style regressions across `Serial`, `Parallel`, and `Split` modes.

### Python Linker & Headless C674x Emulator (`build/tests/`, `tools/emulator/`)

```bash
python3 -m unittest discover -s build/tests   # Linker, _init materialization, selector & DSP safety tests
```

For custom `.ZDL` binaries, inspect emitted instructions with `python3 build/disassemble_zdl.py <file.ZDL>` and run `tools/emulator/` (`cargo run`) to verify instruction semantics and `_init` completion before testing on hardware (see [EMULATOR-TESTING.md](EMULATOR-TESTING.md)).

---

## 8. Quick Routing Guide: "Where Do I Change X?"

| Task | Files to Touch |
|---|---|
| Add or tweak a UI panel / interaction in MultiStomp Studio | `tools/editor/<feature>.js`, `tools/editor/editor.css` (and if adding a new module file: `SHELL_MODULES` in `tools/editor.html`, `ASSETS` in `tools/sw.js`, `tools/editor/main.js`) |
| Expose a new variable or function from `patch_editor.html` to the Studio Shell | Add a getter in `tools/editor/engine.js` (`EditorEngine`) rather than reading globals directly |
| Change Web MIDI SysEx transport, 146B/134B patch bit packing, or USB `.ZDL` flash writes | `tools/patch_editor.html` + add regression test in `tools/tests/patch_editor.test.cjs` |
| Add or edit an effect's animated visualizer | `tools/fx_visuals.js` + test in `tools/fx_gallery.html` and `tools/tests/fx_visuals.test.cjs` |
| Update Effects Library descriptions, *"Inspired by"* tags, or pack metadata | `build/make_effects_page.py`, `tools/packs.json`, then run `python3 -B build/make_shop.py` -> `tools/shop.json` |
| Rebuild the effects the browser plays after changing an effect's C code or knobs (CI fails without it) | `python3 -B build/make_listen.py --compare` -> `tools/listen/` |
| Correct what the editor says about a knob or an effect | `tools/help.json` ([HELP-TEXTS.md](HELP-TEXTS.md)) |
| Change what a knob's value reads as (`OFF`, `250 Hz`, `-100`) | `build/value_labels.json` or `build/time_labels.json`, then `python3 build/extract_effect_db.py --texts` |
| Re-measure stereo vs. mono behavior of effects | `python3 -B build/measure_stereo.py` -> `tools/stereo.json` |
| Modify NAM capture or Cabinet IR conversion / slot allocation | `tools/nam_loader.js`, `tools/nam_response.js`, `tools/cab_loader.js`, `tools/slot_identity.js` |
| Write or modify a C DSP effect for the pedal | `src/custom/<name>/` or `src/airwindows/<name>/`, register in `build_all.py`, run `python3 -B build_all.py <name>` |
