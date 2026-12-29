# MultiStomp Studio

**A browser editor for the Zoom MultiStomp pedals (MS-70CDR, MS-50G, MS-60B).** Plug the pedal in over
USB, build a chain, turn the knobs, install new effects, and share what you made as a picture with a QR code.
It is one web page: nothing to install, no account, and your patches stay in your own browser.

**[▶ Open MultiStomp Studio](https://kohutyan.github.io/multistomp-studio/tools/editor.html)** ·
[See the 52 effects](EFFECTS.md) ·
[Roadmap](ROADMAP.md) ·
[Changelog](CHANGELOG.md) ·
[Report a problem](https://github.com/KohutYan/multistomp-studio/issues/new/choose)

<p align="center"><img src="graphics/studio/grid.webp" width="900" alt="MultiStomp Studio in the blue of the MS-70CDR: the effects list on the left, the signal chain on an LCD at the top, and the selected effect's sliders and moving picture below"></p>

You can look around without a pedal: it opens on a demo patch.

## Get started

1. Close Zoom Effect Manager if it is running; it holds the pedal's MIDI port.
2. Plug the pedal in over USB and open
   **[MultiStomp Studio](https://kohutyan.github.io/multistomp-studio/tools/editor.html)** in **Opera or
   Edge**. Safari and Firefox have no Web MIDI, and Chrome 152 can send to the pedal but not hear it back (update to 153 or later).
3. Click **Connect** in the window that opens and allow MIDI. **Try the demo** shows the editor without a pedal.
4. **Before you change anything, make two backups:** the patches (**Patches > Back up**) and the
   pedal's files (**Effects > On the pedal > Back up all files**).

Most of this was built and tried on one **MS-70CDR, firmware 2.10**. See [Compatibility](#compatibility) for
the other pedals and [What has been tested](#what-has-been-tested) for the limits.

## What it does

### Grid: build a patch

- **Signal chain** on an LCD like the pedal's own. Click a slot to edit it, drag to reorder, drag an effect
  in from the list.
- **What each knob does**, in one plain sentence under the sliders: point at a knob, or tap its name on a phone. With
  none chosen the line says what the effect is and which real pedal it was modeled on.
- **Sliders** for every knob, with the pedal's own names and values, beside a moving picture of what the
  effect does. Slots 1–3 follow your moves live. Zoom's firmware does not take live edits in slots 4–6, so
  the editor applies those for you ([why](docs/MIDI-PARAM-EDIT.md)).
- **Search by what is inside**: `carbon copy` or `strymon` finds the effects modeled on them, `detune` the patches that
  use it, on the pedal and in the library.
- **Exact values**: click a number and type it, `470`, `1.2 s` or `1/8.`. A double-click on a knob's name brings its
  default back, and a mark on the slider shows where the patch stored on the pedal has it.
- **Delay times as notes**: "♪" beside a time or rate knob sets it to 1/4, dotted 1/8, a triplet and so on.
  Most of Zoom's delays then follow the tempo by themselves; for the rest the editor works out the milliseconds.
- **DSP meter** that adds up the chain as the pedal does and warns before it would answer `DSP full`.
- **Undo and redo**, up to 40 steps, and a warning before unsaved changes are lost.
- **Compatibility report** for your pedal, in Settings: what works with it and how fast, as a text to share.
- **Solo**: hear one slot alone (S), and once more brings the others back as they were.
- **Stored | Edited**: hear the patch as it is stored and with your changes, back and forth with the B key.
  **Same level** makes both equally loud meanwhile, so that louder does not pass for better (MIDISTOMP 2.0.5).
- **Start…** makes the knobs as they are now the ones an effect starts with, here and, for this project's effects, on
  the pedal itself.
- **Save as…** keeps a variation without touching the original: the nearest empty place is offered, and a full one shows
  what it would replace.
- **Compare** the patch with the stored one, another patch or a file, knob by knob, and **Take** what you want from
  it: one knob back to where it was stored, or a whole slot out of an old backup.
- **Unplugged?** The patch stays on screen and the editor picks up again when the pedal is back.
- **Stage mode**: the whole screen for playing live, with the patch name, six large switches, tap tempo and the
  next patch. Works with keyboards and Bluetooth page turners.
- **Dice**: rolls a random chain in a style (Shoegaze, Ambient, Lo-Fi, Chaos).
- **Favorites**: a slot with its settings, or several as one piece of a chain that goes into any patch and moves
  what is there instead of replacing it. Copy and paste of a slot.

### Patches: the pedal and your library

The pedal's 50 patches on one side, your own library on the other, with dragging between them. Rename,
reorder, erase and back up the bank. **Restore** compares a backup with the pedal, lists the patches that differ and
writes back only the ones you tick. Drop a `.syx`, `.70cdr`, `.50g` or `.60b` file anywhere on the
window to open it.

### Share: a patch as a picture

<p align="center"><img src="graphics/studio/patch-card.webp" width="640" alt="A patch card: a drawing of the pedal, the patch's name, each effect with three of its settings, and a QR code"></p>

**Share** draws the patch as a card to post anywhere. The QR code opens the patch in the editor, and the
saved picture has the patch inside it: drop it on the window and it loads. An app that re-saves the picture
removes that part, but the QR code still works. A plain link and a file are there too.

### Effects: the library and the pedal's storage

<p align="center"><img src="graphics/studio/effects.webp" width="760" alt="The effect library: cards with a moving picture, a description, the DSP cost and the knobs of each effect"></p>

- **Library**: 52 effects that Zoom never made, each with a moving picture, its DSP cost and its knobs, and
  some with a sound sample. 33 of them can be tried in the browser: play a sample or your own recording
  through the effect and turn its knobs, with no pedal. Install over USB in one click; every write is read back.
  An update says what changed, and which of your patches it touches when a knob means something else.
- **On the pedal**: what takes up the memory, which patches use each effect, and which effects none does.
  Back up and restore the pedal's files.
- **Missing effects**: if a patch uses effects the pedal lacks, the editor says which, and one button installs
  them: this project's, Zoom's own (choose Zoom's updater once; your browser keeps its effects) and other makers'
  from a file you add.

### NAM / Cab: your own amps and cabinets (beta)

Turns an amp capture ([NAM](https://www.neuralampmodeler.com/), A2 Lite size) or a cabinet impulse response
into an effect, from a file or from [TONE3000](https://www.tone3000.com/). The conversion happens in your
browser and nothing is uploaded. A full-rate capture takes most of the pedal's DSP; **Eco** versions leave
more room. Read [the NAM guide](docs/NAM-LOADER.md) first, above all
[If the pedal freezes](docs/NAM-LOADER.md#if-the-pedal-freezes).

The pedal's screen can show one of the ready icons, or a picture of your own: drawn by hand, made from an
image, or both.

### More with MIDISTOMP

[MIDISTOMP](https://github.com/matujuice/zoom-ms-midistomp) is Luca Matturro's custom firmware for these
pedals. It is optional: everything above works on Zoom's own firmware. With it, the editor adds:

- **Even loudness**: play the same phrase on every patch while the pedal measures it, and the editor brings them to one
  level with each patch's Master (MIDISTOMP 2.0.5)
- **Parallel and split chains**
- **Perform**: what each knob and switch of the pedal does while you play, with four ready-made templates
  ([guide](docs/PERFORM-EDITOR.md))
- **Live edits in all six slots** (MIDISTOMP 2.0.4 and later)
- **MIDI clock** from the browser at the patch's tempo
- **A larger DSP limit**: 300 instead of 228, set by itself when MIDISTOMP is found

### Dressed as your pedal, also on a phone

The editor takes the colours of the pedal you connect, or the ones you pick. On a small screen it becomes one
column, and it also opens offline after the first visit.

<table>
<tr>
<td width="41%"><img src="graphics/studio/look-ms50g.webp" alt="The editor in the silver of the MS-50G"></td>
<td width="41%"><img src="graphics/studio/look-ms60b.webp" alt="The editor in the red of the MS-60B"></td>
<td width="18%"><img src="graphics/studio/phone.webp" alt="The editor on a phone"></td>
</tr>
</table>

## The effects

40 effects from [themanro](https://github.com/themanro/ZoomMultistompZDL) and 12 from
[Luca Matturro's Matujuice pack](EFFECTS.md#matujuice-pack). **[EFFECTS.md](EFFECTS.md)** shows them all
with their screens and knobs.

| | |
|---|---|
| **Delays and loopers** | Spiral, Hydra, Mangle, Spool, Dissolve, Chopdly, Droplets, Gyre, Stasis, Loop |
| **Reverbs** | Galactic, Rooms, Horizon, HorizonL, Cloud, Aurora |
| **Pitch, modulation and texture** | Microloom, Arrakis, Taffy, GenLoss, Shatter |
| **Drive and lo-fi** | Scorch, Dustbox, Corrupt, Oxide, Deform, Rewire, Tonic |
| **Filters, resonators and voices** | Flower, Klang, Howl, Carillon, Chimera |
| **Live screens** (draw your signal on the pedal) | Scope, Spectrum, Ring, Skull |
| **Modulators and synth** | LFO and ADSR move another effect's knob; Osc is a tone to play with them |
| **Matujuice pack** | Breather, Choral, DirtBox, DualShft, DubSiren, EuGate, GridDly, SGNL, Scrub, Sweep, SyncEQ, WaveFold |

The pedal cannot hold or run them all at once. Install the ones you use, and keep the heavy ones (Microloom,
Galactic, Spool, Horizon) to one per patch. On the pedal, themanro's effects are all in the **Delay** category.

You can also install them with [Zoom Effect Manager](docs/INSTALLING-ZDLS.md). That is the only way on a
pedal the editor cannot install to yet.

## If the pedal freezes

A bad effect in a patch can stop the pedal at its boot screen. Power off, hold the **leftmost knob pressed
in**, power on, choose `All INITIALIZE` and press the footswitch. This resets the patches to factory, so
restore them from your backup. The installed effects stay: remove the bad one next.

## Compatibility

| Pedal | Status |
|---|---|
| **MS-70CDR**, firmware 2.10 | The pedal all of this is built and tested on, with Zoom's firmware and with MIDISTOMP 2.0.5. |
| **MS-50G**, firmware 3.10 | Experimental. NAM and cabinets confirmed by a user ([upstream #5](https://github.com/themanro/ZoomMultistompZDL/issues/5)); installing effects from the editor is not tried yet. |
| **MS-60B**, firmware 2.10 | Read-only: the editor reads its four-slot patches, worked out from [one user's report](https://github.com/themanro/ZoomMultistompZDL/issues/24) and not tried on the pedal since. Saving to it and installing effects are not supported yet. |
| **G1on, G1Xon, B1on, B1Xon** | The live screens work on a B1Xon ([upstream #12](https://github.com/themanro/ZoomMultistompZDL/issues/12)). The editor reads G1on patches, with experimental editing ([#13](https://github.com/themanro/ZoomMultistompZDL/issues/13)), and B1on patches ([#15](https://github.com/themanro/ZoomMultistompZDL/issues/15)). |
| **MS-100BT** | Effects work, installed over Bluetooth with [other tools](docs/RELATED-PROJECTS.md). It has no USB MIDI, so no editor. |
| **Plus models** (MS-50G+, MS-60B+, MS-70CDR+), **Four series** | Not supported: they use Zoom's newer ZD2 format. |
| **G3, G3X, G5, B3, A3** | Not supported or tested. |

On any pedal but the MS-70CDR the editor connects read-only; on an MS-50G, G1on or B1on a write test can unlock editing. More in the
[pedal research notes](docs/pedal-research/README.md).

## What has been tested

On an MS-70CDR: reading and saving patches, live edits, routing, removing and reinstalling an effect,
reading and writing a Perform entry, the four Perform templates, delay times as notes (StereoDly), and putting back a missing Zoom effect (TapeEcho). The
[roadmap](ROADMAP.md) says for each feature how it was checked.

Not yet checked on a real pedal:

- how a tempo-synced delay sounds while the browser's MIDI clock runs
- the page that removes several effects at once
- the choice of a free slot for a new NAM capture or cabinet
- how close *Try it* in the library comes to the pedal's sound

## Found a problem?

[Open an issue](https://github.com/KohutYan/multistomp-studio/issues/new/choose). If a pedal was
connected, add what **Settings > Diagnostics > Copy diag** gives you.

**Have an MS-50G, an MS-60B or an MS-70CDR on Zoom's own firmware?** Run **Settings > Diagnostics >
Compatibility report** and post the text, also when everything works. The checks only read from the pedal.

## Development

The editor has no build step. Serve the folder and open the page:

```bash
python3 -m http.server 8766
```

Then open <http://localhost:8766/tools/editor.html>.

`tools/patch_editor.html` is the engine: MIDI, the patch format and file transfers. `tools/editor/` is the
Studio around it, in plain scripts and one stylesheet. [docs/EDITOR-SHELL.md](docs/EDITOR-SHELL.md) explains
how they fit and how to run the checks.

| To | Read |
|---|---|
| See how the whole repository fits together | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Work on the editor | [EDITOR-SHELL.md](docs/EDITOR-SHELL.md) |
| Write or build an effect | [BUILDING-EFFECTS.md](docs/BUILDING-EFFECTS.md): the toolchain, what freezes a pedal, effect IDs, and every technical document |
| Understand installing over USB | [EFFECT-INSTALL-PROTOCOL.md](docs/EFFECT-INSTALL-PROTOCOL.md) |
| Try a pedal nobody has tried | [PROBING-A-NEW-PEDAL.md](docs/PROBING-A-NEW-PEDAL.md) |
| Find other tools for these pedals | [RELATED-PROJECTS.md](docs/RELATED-PROJECTS.md) |

## Credits

MultiStomp Studio is a fork, and stands on other people's work:

- **[Roman Rusinov (themanro)](https://github.com/themanro/ZoomMultistompZDL)**: the 40 effects, the editor
  engine, the NAM and cabinet loaders and installing over USB. If you use the effects, you can
  [sponsor the author](https://github.com/sponsors/themanro) or [buy them a coffee](https://buymeacoffee.com/sz0kfixkct).
- **[Jannik Assfalg (repeat98)](https://github.com/repeat98/ZoomMultistompZDL)**: the toolchain that builds
  Zoom effects without Zoom's SDK.
- **[Luca Matturro (matujuice)](https://github.com/matujuice)**: MIDISTOMP and the Matujuice effects.
- **[Alexander Lim (Leemuzhko)](https://github.com/Leemuzhko)**: the research behind the live screens, the
  pedal's limits and the cabinet method.
- **[Chris Johnson (Airwindows)](https://www.airwindows.com/)**: the DSP of the Airwindows ports.
- **[g200kg](https://github.com/g200kg/zoom-ms-utility)**: what the knobs of the MS-50G's and MS-60B's effects show at each position (MIT).

## License

MIT; see [LICENSE](LICENSE) for whose work is whose. The Matujuice effects are MIT under
[their own licence](dist/matujuice/LICENSE).

Zoom's firmware and effects belong to Zoom Corporation and are not in this repository
([details](docs/STOCK-FILES.md)). One exception is being worked on: the built effects still carry knob-handler
code derived from a stock Zoom effect.

Not affiliated with or endorsed by Zoom Corporation. Installing custom effects is at your own risk.
