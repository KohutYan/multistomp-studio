# What the knobs do: `tools/help.json`

The line under a slot's faders says what the knob under the pointer does, or, with none chosen, what the effect is.
All of its words are in [`tools/help.json`](../tools/help.json). To correct one, edit that file: there is nothing to
build. The same words are the tooltips of the six-slot view, the effect list and the library cards, and the line in
*Try it*. On a phone a tap on a knob's name opens its text.

## Where a text is looked up

1. `effects` → the effect → `knobs`: this knob of this effect.
2. `kinds` → the effect's category: the usual meaning there (Zoom's effects only; everybody else's sit in the Delay
   group whatever they are).
3. `knobs`: the usual meaning of the name.

With none of the three the line shows the knob's name and default and nothing else. **No text is better than a guess.**

Names are compared without case, spaces and punctuation, so `F.B`, `f.b` and `FB` are one knob. An entry is a text, or
`["Full name", "text"]` where the pedal cuts the name short. `"=Level"` borrows the text of `Level`. `"Dry:2"` is `Dry`
where the knob has two positions: a switch, not a level. An effect has `is`, one sentence about its sound, and `like`,
the real device it was modeled on, only where Zoom or the effect's author names one.

An effect whose knobs change with its mode has `modes` as well: the name of the knob that chooses, and for each of its
positions `is`, what the effect sounds like there, and the knobs that do something else there. The line shows them
while that mode is chosen; the texts under `knobs` serve where no value is known, such as the library's tooltips.

```json
"modes": { "Mode": { "Gate": { "is": "A full reverb that is cut off as your note fades.", "Depth": ["Threshold", "When it is cut."] } } }
```

## How to write one

- What you **hear** when you turn the knob, then what more or less of it does, then positions that are special (0 is
  off, 50 is neutral).
- For a guitarist: *brighter, longer, more repeats, the pick attack*. No jargon.
- At most 110 characters, one or two sentences, a full stop at the end. A test checks the length, and that every effect
  and every knob of the database has a text.
- Numbers are the ones on the screen, not the stored ones.
- Your own words. Zoom's lists of effects may not be copied; the facts in them can be retold.

## Where the facts come from

- **Our effects:** their C code, and most of them also measured by running it on a computer.
- **Matujuice, Marc Fuentes:** their authors' documentation.
- **Zoom's effects:** which device was modeled and what an unusual knob does, from Zoom's effect lists for the
  [MS-70CDR](https://zoomcorp.com/media/documents/E_MS-70CDR_FX-list_v2.pdf),
  [MS-50G](https://zoomcorp.com/documents/106/E_MS-50G_FX-list_v3.pdf) and
  [MS-60B](https://zoomcorp.com/documents/101/E_MS-60B_FX-list_v2.pdf). Which end is brighter, faster or louder, where
  the lists don't say, was measured by playing sounds through the MS-70CDR's effects in an emulator. Names mislead:
  `HiDMP` at the top is the brightest, not the most damped, and `THRSH` on the compressors catches more the higher it
  goes. Checked against the texts of [zoom-mssussudio](https://github.com/rick3rt/zoom-mssussudio) (MIT), which cover the MS-70CDR+.

## The values beside the faders

`build/value_labels.json`, `build/time_labels.json` and `build/display_offsets.json` hold what the pedal's screen shows
at each position: the effect files have a function for it, and for the MS-70CDR's effects, this project's and
Matujuice's it was run in an emulator for every position. The other pedals' effects use the lists of
[zoom-ms-utility](https://github.com/g200kg/zoom-ms-utility) (MIT). After changing one of the three:

```bash
python3 build/extract_effect_db.py --texts
```
