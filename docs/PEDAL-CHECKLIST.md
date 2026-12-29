# Pedal checklist

What has been checked in the browser and in tests, but not yet by eye or ear on a real pedal. For an
MS-70CDR with MIDISTOMP 2.0.5. Parts 1 to 3 change only the patch being edited; parts 4 and 5 write to the
pedal and are marked **WRITES**. Stop at any point: each part stands on its own.

First run: 2026-12-24, MS-70CDR, MIDISTOMP 2.0.5. Everything passed except what was not tried: how a synced delay
sounds while the clock runs, and putting the original picture back.

Note for each line: OK, or what you saw or heard instead, with the patch and effect name.

## Before you start

- [ ] Guitar or a loop into the pedal, and **both outputs** to headphones or two speakers. Mono and stereo can't be told apart on one amp
- [ ] Close Zoom Effect Manager and any other tab with the editor, then connect
- [ ] Patches page: **Back up**. Keep the file
- [ ] Effects page, On the pedal: **Back up all files**. Keep the zip
- [ ] Turn **AUTO SAVE off** on the pedal. With it on, the pedal stores edits by itself, so parts 1 to 3 would write too
- [ ] Go to a patch you **don't need**, called "the test patch" below: part 4 overwrites it. Restoring the backup is not a way to get one patch back, because it replaces all fifty

## 1. Faders and Undo

Put a delay or reverb in the test patch.

- [ ] Drag its Mix fader slowly from bottom to top: the sound follows all the way, with no jumps. Note whether the pedal's own screen follows too
- [ ] The same with a time or tone fader
- [ ] Change a fader a lot, then Undo: the **sound** goes back, not only the number. Redo: it returns
- [ ] Turn the slot off and Undo: the effect is heard again
- [ ] Load another effect into the slot and Undo: the old effect is back and sounds as before

## 2. Mono and stereo badges

One effect at a time, everything else in the chain off, effect level or mix high.

| Effect | Badge | Expect | Result |
|---|---|---|---|
| HD Hall | two circles | wide, different left and right | |
| StereoCho | two circles | wide | |
| Detune | one circle | the same in both ears | |
| Vibrato | one circle | the same in both ears | |
| SlwAtkDly, Mode 0 | one circle | repeats in the middle | |
| SlwAtkDly, Mode 1 | two circles | repeats spread over both sides | |

- [ ] The badge on SlwAtkDly changes with Mode

If the pedal lacks one of these, any effect whose badge follows a knob will do.

## 3. MIDI clock

- [ ] Put a tempo-synced delay in the test patch, press **Clock** in the status bar: the repeats stay in time with the patch's tempo for a minute
- [ ] Press Clock again: it stops, and the pedal goes on working

## 4. Perform templates (WRITES)

**Save to pedal** stores the test patch, and **Write to pedal** in the Perform row stores its Perform
settings. The pedal steps to the next patch for a moment while it writes; that is expected.

Set up the test patch first: a reverb or delay with its mix at about 30, and one more effect turned
**off**. Press Save to pedal, open Perform under the inspector, and start the **Clock**: without one, the pedal's
bars only start counting at the first footswitch press, and until then a move that waits for a bar happens at
once.

- [ ] Knob 1: **Swell**. Knob 2: **Momentary**. Knob 3: **Bar on / off**. Press Write to pedal: the row says it is on the pedal
- [ ] In Perform mode, press knob 1: the mix rises over a bar, then comes back
- [ ] Hold knob 2: the second effect is on only while held
- [ ] Press knob 3: the effect comes on at the next bar and goes off two bars later
- [ ] Set the routing to Parallel with a clearly different effect on each bus, press Save to pedal, put **Bus crossfade** on a cursor key and write again. Press: the sound moves to bus B over a bar. Hold: back to A
- [ ] Save keeps the routing: set a patch to Parallel (the editor says **Unsaved changes**), press Save to pedal, pick another patch on the pedal and come back. The pedal's MIXER screen still says Parallel
- [ ] To finish: **Clear**, then Write to pedal

## 5. A picture of your own (WRITES, do this last)

This replaces an effect's file on the pedal, so it is the step with the most at stake. Do it only with the
zip from the start in hand. Klang is a good first choice: it has three knobs and a plain screen. Check in On the pedal that no patch you play uses it. If the
pedal doesn't have it, Install puts it there with your picture.

- [ ] Effects page, Library, Klang: **Picture**. Draw something plain that is clearly not the original, then **Put on the pedal** (or **Save picture**, then Install)
- [ ] Read the question it asks, confirm, and don't touch the pedal or cable until it says it is done
- [ ] Power-cycle: the pedal starts normally
- [ ] Klang's screen shows your picture, the right way up, with nothing broken around it
- [ ] Its three knobs (Freq, Sweep, Mix) are drawn, turn and change the sound
- [ ] **Edit picture**, **Original picture**, put it on the pedal and power-cycle: the old picture is back

If the write fails, don't switch the pedal off yet: copy the message first. If effects are missing later,
use **Restore a backup** in On the pedal with the zip.

NAM and cab pictures can be checked the same way the next time you install a capture or a cab.

## Afterwards

- [ ] Set AUTO SAVE back as it was
- [ ] Bring the notes back: whatever passed is ticked off in [ROADMAP.md](../ROADMAP.md), the rest becomes cards

## 6. Since the first run (2026-12-26)

- [ ] **WRITES** Patches, **Even loudness**, with MENU > MASTER open on the pedal: play one phrase on every patch, Store, open MASTER again, **Measure again**. The patches agree within about 1 dB. The meter's reading and one stored Master were checked, the whole run was not
- [ ] **WRITES** Then **Put the old Masters back**: Master is what it was in each patch
- [ ] **Same level** beside Stored | Edited, with MENU > MASTER open: change a knob that makes the patch louder, measure, compare with B. Both are equally loud and the switch does not jump
- [ ] Rooms 2.01 with Freq 100 and Depth 0: the sound stays normal, also after turning Freq back
- [ ] Dissolve 2.01 with Glitch and Mix at 100, Chance and Smear at 0: about half of the short chunks play backwards, without clicks
- [ ] Type `470` into a delay's Time: heard at once, and the mark and the color go after Save to pedal
- [ ] **WRITES** **Start…** on one of this project's effects, **Write to the pedal**, power-cycle: added on the pedal itself, the effect starts with those knobs; a patch saved before is as it was
- [ ] **WRITES** Patches, ⋯, **Restore a backup…**: change a knob in one patch and save it, then restore only that one from a backup made before. It is as it was, the others stay
- [ ] **WRITES** **Save as…** over a patch that is not empty: it is replaced, the others stay
- [ ] **Compare** after turning a knob in slot 2 and one in slot 5: **Take** on each brings the stored sound back, slot 5 within a second. **Take slot** from another patch plays at once, **Undo** in the window gives the old effect back
