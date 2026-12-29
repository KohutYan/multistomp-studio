const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../editor/core.js");

// A 146-byte patch dump with the header the pedal sends; `tag` makes dumps distinguishable.
function dump(tag = 0, dev = 0x61) {
  const b = new Uint8Array(146);
  b[0] = 0xf0;
  b[1] = 0x52;
  b[2] = 0x00;
  b[3] = dev;
  b[4] = 0x28;
  b[5] = tag & 0x7f;
  b[145] = 0xf7;
  return b;
}
const hexText = (bytes, sep = " ") =>
  new TextEncoder().encode(Array.from(bytes, x => x.toString(16).padStart(2, "0")).join(sep));
const fx = (id = 0, on = 0, ...vals) => [on, id, ...vals, ...Array(9 - vals.length).fill(0)];
const patch = (name, slots, tempo = 120) => ({
  name,
  tempo,
  fx: Array.from({ length: 6 }, (_, i) => slots[i] || fx())
});

test("a .syx patch file is read as its own bytes", () => {
  const list = core.patchesFromBytes(dump(7));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], Array.from(dump(7)));
});

test("a hex-text patch file (.70cdr) decodes to the same dump as its .syx twin", () => {
  const text = hexText(dump(9));
  assert.equal(text.length, 437); // what the sharing tools write: 146 bytes, space separated
  assert.equal(core.isHexText(text), true);
  assert.deepEqual(core.patchesFromBytes(text), [Array.from(dump(9))]);
  assert.deepEqual(core.patchesFromBytes(hexText(dump(9), "\n")), [Array.from(dump(9))]);
});

test("a raw dump is never mistaken for hex text", () => {
  const b = new Uint8Array(146).fill(0x30); // every byte is the digit "0"
  assert.equal(core.isHexText(b), false);
  assert.equal(core.isHexText(new Uint8Array(0)), false);
});

test("a bank backup yields every patch in order and skips what is not a patch", () => {
  const junk = Uint8Array.from([0xf0, 0x52, 0x00, 0x61, 0x33, 0xf7]);
  const bank = new Uint8Array([...dump(1), ...junk, ...dump(2), 0x00, 0x01, ...dump(3)]);
  assert.deepEqual(
    core.patchesFromBytes(bank).map(p => p[5]),
    [1, 2, 3]
  );
});

test("files that hold no patch give an empty list", () => {
  assert.deepEqual(core.patchesFromBytes(new TextEncoder().encode("hello")), []);
  assert.deepEqual(core.patchesFromBytes(dump(1).slice(0, 100)), []); // cut short: no closing F7
  const wrong = dump(1);
  wrong[4] = 0x29;
  assert.deepEqual(core.patchesFromBytes(wrong), []);
  const short = [0xf0, 0x52, 0, 0x5f, 0x28, ...Array(99).fill(1), 0xf7]; // an MS-60B's
  assert.deepEqual(core.patchesFromBytes(new Uint8Array(short)), []);
  assert.deepEqual(
    core.patchesFromBytes(new Uint8Array(short), d => ["wide", d.length]),
    [["wide", 105]]
  );
});

test("dropped files are sorted by kind, case ignored, unknown ones reported", () => {
  const names = ["a.SYX", "x.pdf", "fx.ZDL", "amp.nam", "ir.WAV", "b.70cdr", "c.50g", "d.60b", "two.zdl"];
  const { groups, unknown } = core.classifyFiles(names);
  assert.deepEqual(
    groups.map(g => [g.kind.key, g.indexes]),
    [
      ["patch", [0, 5, 6, 7]],
      ["zdl", [2, 8]],
      ["nam", [3]],
      ["cab", [4]]
    ]
  );
  assert.deepEqual(unknown, [1]);
});

test("each kind names the import it goes to", () => {
  const by = Object.fromEntries(core.DROP_KINDS.map(k => [k.key, [k.input, k.tab, k.mode]]));
  assert.deepEqual(by, {
    patch: ["impsyx", "grid", undefined],
    zdl: ["fxFile", "effects", undefined],
    nam: ["fxNamFile", "effects", "nam"],
    cab: ["fxCabFile", "effects", "nam"]
  });
});

test("blocks: validity and equality", () => {
  const a = { id: 5, on: 1, values: [1, 2, 3] };
  assert.equal(core.validBlock(a), true);
  for (const bad of [null, {}, { id: 0, values: [] }, { id: 5 }, { id: "5", values: [] }])
    assert.equal(core.validBlock(bad), false);
  assert.equal(core.sameBlock(a, { id: 5, on: true, values: [1, 2, 3] }), true);
  assert.equal(core.sameBlock(a, { id: 5, on: 0, values: [1, 2, 3] }), false);
  assert.equal(core.sameBlock(a, { id: 5, on: 1, values: [1, 2, 4] }), false);
  assert.equal(core.sameBlock(a, { id: 6, on: 1, values: [1, 2, 3] }), false);
  assert.equal(core.sameBlock(a, null), false);
});

test("a favorite is one block or a piece of a chain", () => {
  const a = { id: 5, on: 1, values: [1] },
    b = { id: 6, on: 0, values: [2] };
  assert.deepEqual(core.favoriteOf([a]), a);
  assert.deepEqual(core.favoriteOf([a, b]), { blocks: [a, b] });
  assert.equal(core.favoriteOf([]), null);
  assert.deepEqual(core.favoriteBlocks({ ...a, name: "A" }), [{ ...a, name: "A" }]);
  assert.deepEqual(core.favoriteBlocks(null), []);
  assert.equal(core.validFavorite({ ...a, name: "A" }), true);
  assert.equal(core.validFavorite({ name: "AB", blocks: [a, b] }), true);
  for (const bad of [
    null,
    a,
    { name: "x" },
    { name: "x", blocks: [a] },
    { name: "x", blocks: [a, {}] },
    { blocks: [a, b] }
  ])
    assert.equal(core.validFavorite(bad), false, JSON.stringify(bad));
  assert.equal(core.sameFavorite({ name: "1", blocks: [a, b] }, { blocks: [{ ...a }, { ...b }] }), true);
  assert.equal(core.sameFavorite({ blocks: [a, b] }, { blocks: [b, a] }), false);
  assert.equal(core.sameFavorite({ blocks: [a, b] }, a), false);
});

test("clonePatch copies deeply", () => {
  const p = patch("A", [fx(3, 1, 10)]);
  const c = core.clonePatch(p);
  c.fx[0][2] = 99;
  c.name = "B";
  assert.equal(p.fx[0][2], 10);
  assert.equal(p.name, "A");
  assert.equal(core.clonePatch(null), null);
});

const EFFECTS = {
  10: {
    name: "Cho",
    params: [
      { name: "Depth", max: 100 },
      { name: "Rate", max: 50 },
      {
        name: "Mode",
        max: 2,
        choices: [
          { label: "Mono", from: 0, to: 0 },
          { label: "Wide", from: 1, to: 2 }
        ]
      }
    ]
  },
  20: { name: "Dly", params: [{ name: "Time", max: 200, fmt: "ms" }] }
};
const deps = {
  effectOf: id => EFFECTS[id] || null,
  formatKnobVal: (v, disp, fmt) => (fmt === "ms" ? v + " ms" : String(v))
};

test("identical patches differ in nothing", () => {
  const p = patch("A", [fx(10, 1, 80, 30, 0)]);
  const d = core.diffPatches(p, core.clonePatch(p), deps);
  assert.equal(d.slots, 0);
  assert.equal(d.knobs, 0);
  assert.deepEqual(d.meta, []);
  assert.deepEqual(
    d.rows.map(r => r.kind),
    ["same", "empty", "empty", "empty", "empty", "empty"]
  );
  assert.equal(core.diffSummary(d), "Identical: same effects, same settings.");
});

test("every kind of slot change is told apart", () => {
  const a = patch("Before", [fx(10, 1, 80, 30, 0), fx(20, 1, 100), fx(10, 1), fx(20, 1), fx()]);
  const b = patch("After", [fx(10, 1, 20, 30, 2), fx(20, 0, 100), fx(20, 1), fx(), fx(10, 1)], 140);
  const d = core.diffPatches(a, b, deps);
  assert.deepEqual(
    d.rows.map(r => r.kind),
    ["changed", "changed", "replaced", "removed", "added", "empty"]
  );
  assert.deepEqual(d.rows[0].changes, [
    { k: 0, name: "Depth", a: "80", b: "20", pa: 0.8, pb: 0.2 },
    { k: 2, name: "Mode", a: "Mono", b: "Wide", pa: 0, pb: 1 }
  ]);
  assert.deepEqual(d.rows[1].changes, [{ k: -1, name: "On / Off", a: "On", b: "Off" }]);
  assert.deepEqual([d.rows[2].a, d.rows[2].b], ["Cho", "Dly"]);
  assert.deepEqual([d.rows[3].a, d.rows[3].b], ["Dly", "Empty"]);
  assert.deepEqual(d.meta, [
    { name: "Name", a: "Before", b: "After" },
    { name: "Tempo", a: "120 BPM", b: "140 BPM" }
  ]);
  assert.equal(d.slots, 5);
  assert.equal(d.knobs, 2);
  assert.equal(core.diffSummary(d), "5 slots differ · 2 knobs · name and tempo");
});

test("summary wording for one slot and one knob", () => {
  const a = patch("A", [fx(20, 1, 10)]),
    b = patch("A", [fx(20, 1, 15)]);
  const d = core.diffPatches(a, b, deps);
  assert.equal(d.rows[0].changes[0].a, "10 ms");
  assert.equal(core.diffSummary(d), "1 slot differs · 1 knob");
});

test("an effect the editor does not know is compared by raw values and shown by its id", () => {
  const a = patch("A", [fx(0x1234, 1, 5)]),
    b = patch("A", [fx(0x1234, 1, 9)]);
  const d = core.diffPatches(a, b, deps);
  assert.equal(d.rows[0].a, "0x1234");
  assert.deepEqual(
    d.rows[0].changes.map(c => [c.name, c.a, c.b]),
    [["p1", "5", "9"]]
  );
});

test("positions for drawing stay within the track", () => {
  const a = patch("A", [fx(10, 1, 0)]),
    b = patch("A", [fx(10, 1, 250)]); // beyond the effect's maximum
  const c = core.diffPatches(a, b, deps).rows[0].changes[0];
  assert.deepEqual([c.pa, c.pb], [0, 1]);
});

test("names that differ only in padding are the same name", () => {
  const d = core.diffPatches(patch("Filter Pad", []), patch("Filter Pad ", []), deps);
  assert.deepEqual(d.meta, []);
});

test("valueText: choice label, formatter, plain number", () => {
  const mode = EFFECTS[10].params[2];
  assert.equal(core.valueText(mode, 2, null), "Wide");
  assert.equal(core.valueText({ name: "T", fmt: "ms" }, 7, deps.formatKnobVal), "7 ms");
  assert.equal(core.valueText({ name: "T" }, 7, null), "7");
  assert.equal(core.valueText(null, 7, deps.formatKnobVal), "7");
});

test("theme: a chosen one wins, else the pedal decides, else MS-70CDR", () => {
  assert.equal(core.resolvePedalTheme("ms60b", 0x61), "ms60b");
  assert.equal(core.resolvePedalTheme("auto", 0x58), "ms50g");
  assert.equal(core.resolvePedalTheme("auto", 0x5f), "ms60b");
  assert.equal(core.resolvePedalTheme("auto", 0x61), "ms70cdr");
  assert.equal(core.resolvePedalTheme("auto", 0), "ms70cdr");
  assert.equal(core.resolvePedalTheme("dark", 0x58), "ms50g");
});

test("slots are found by zone, in slot order, empty ones left out", () => {
  const slots = [fx(1, 1), fx(), fx(2, 1), fx(3, 0), fx(4, 1), fx()];
  const zones = [1, 1, 0, 1, 3, 2];
  assert.deepEqual(core.slotsInZone(slots, zones, 6, 0), [2]);
  assert.deepEqual(core.slotsInZone(slots, zones, 6, 1), [0, 3]);
  assert.deepEqual(core.slotsInZone(slots, zones, 6, 2), []);
  assert.deepEqual(core.slotsInZone(slots, zones, 4, 3), []); // a five-slot pedal never sees slot 6
  assert.deepEqual(core.slotsInZone(slots, [5, 1, 0, 1, 3, 2], 6, 1), [0, 3]); // only the low two bits name the zone
  assert.deepEqual(core.ZONE_NAMES, ["Pre", "Bus A", "Bus B", "Post"]);
});

test("the first empty slot, within the slots the pedal has", () => {
  assert.equal(core.firstEmptySlot([fx(1), fx(), fx(2), fx()], 4), 1);
  assert.equal(core.firstEmptySlot([fx(1), fx(2), fx()], 2), -1);
  assert.equal(core.firstEmptySlot([fx(1), fx(2)], 2), -1);
});

test("a drag's text says what it carries", () => {
  assert.deepEqual(core.parseDrop("S3"), { kind: "slot", slot: 3 });
  assert.deepEqual(core.parseDrop("FX:4194572"), { kind: "effect", id: 4194572 });
  assert.deepEqual(core.parseDrop("FAV:abc"), { kind: "favorite", key: "abc" });
  assert.equal(core.parseDrop(""), null);
  assert.equal(core.parseDrop("L4"), null); // a bank row dragged out of the patch list
  assert.equal(core.parseDrop(null), null);
});

test("the chain is rebuilt for a new effect, zone or routing readout, and for nothing else", () => {
  const view = {
    nSlots: 6,
    fx: [fx(10, 1, 80), fx(20, 1), fx(), fx(), fx(), fx()],
    effectOf: id => ({ 10: { name: "Cho", cost: 19 }, 20: { name: "Dly", cost: 20 } })[id] || null,
    twoBus: false,
    zones: [0, 1, 2, 3, 3, 3],
    sendText: "AB",
    mixText: "AB"
  };
  const base = core.chainStructure(view);
  const withFx = change => core.chainStructure({ ...view, fx: view.fx.map((f, i) => change(f.slice(), i)) });
  assert.equal(
    withFx(f => f),
    base
  );
  assert.equal(
    withFx((f, i) => (i === 0 ? ((f[0] = 0), f) : f)),
    base,
    "bypass is patched in place"
  );
  assert.equal(
    withFx((f, i) => (i === 0 ? ((f[2] = 5), f) : f)),
    base,
    "a knob move is not structure"
  );
  assert.notEqual(
    withFx((f, i) => (i === 2 ? ((f[1] = 20), f) : f)),
    base,
    "a new effect is"
  );
  assert.equal(core.chainStructure({ ...view, zones: [1, 1, 1, 1, 1, 1] }), base, "zones do not show in serial");
  const split = core.chainStructure({ ...view, twoBus: true });
  assert.notEqual(split, base);
  assert.notEqual(core.chainStructure({ ...view, twoBus: true, zones: [1, 1, 2, 3, 3, 3] }), split);
  assert.notEqual(core.chainStructure({ ...view, twoBus: true, sendText: "A70" }), split);
  assert.notEqual(core.chainStructure({ ...view, nSlots: 5 }), base);
});

test("the serial wire runs from IN to OUT at their height", () => {
  assert.equal(
    core.serialWire({ y: 33.25, inRight: 10, outLeft: 200.04 }),
    '<line x1="10.0" y1="33.3" x2="200.0" y2="33.3" stroke="var(--line-hover)" stroke-width="2.2" stroke-linecap="round"/>'
  );
});

test("the split wires leave ROUTE, pass through each bus at its own height and meet at MIX", () => {
  const geo = {
    mainY: 100,
    inRight: 50,
    outLeft: 700,
    route: { left: 150, right: 190 },
    mix: { left: 510, right: 550 },
    busLeft: 240,
    busRight: 460,
    busA: { y: 60, muted: false },
    busB: { y: 140, muted: true }
  };
  const svg = core.splitWires(geo);
  const lines = svg.match(/<line [^>]*>/g),
    paths = svg.match(/<path [^>]*>/g);
  assert.equal(lines.length, 2);
  assert.equal(paths.length, 2);
  assert.match(lines[0], /x1="50\.0" y1="100\.0" x2="152\.0"/); // IN to just inside ROUTE
  assert.match(lines[1], /x1="548\.0" y1="100\.0" x2="700\.0"/); // just inside MIX to OUT
  // Bus A: out of ROUTE at 188, bends over half the gap (26), flat across the bus at y 60, back to MIX at 512
  assert.match(
    paths[0],
    /d="M 188\.0 100\.0 C 214\.0 100\.0, 214\.0 60\.0, 240\.0 60\.0 L 460\.0 60\.0 C 486\.0 60\.0, 486\.0 100\.0, 512\.0 100\.0"/
  );
  assert.match(paths[0], /stroke="var\(--cat-reverb\)" stroke-width="2\.4" stroke-opacity="0\.85"/);
  assert.doesNotMatch(paths[0], /dasharray/);
  assert.match(paths[1], /140\.0/);
  assert.match(
    paths[1],
    /stroke="var\(--cat-delay\)" stroke-width="1\.8" stroke-opacity="0\.3" stroke-dasharray="5 5"/
  );
  // Nodes packed close together: the bend never gets shorter than 14
  const tight = core.splitWires({ ...geo, busLeft: 196, busRight: 504 });
  assert.match(tight, /M 188\.0 100\.0 C 202\.0 100\.0, 182\.0 60\.0, 196\.0 60\.0/);
});

/* ---------- Chain Randomizer ---------- */

const POOL = [
  ["Fuzz", "drive", 30],
  ["Scorch", "drive", 20],
  ["Chorus", "mod", 20],
  ["Shift", "pitch", 20],
  ["Echo", "delay", 25],
  ["Tape", "delay", 20],
  ["Hall", "reverb", 60],
  ["Room", "reverb", 30],
  ["Fog", "reverb", 45],
  ["Grain", "texture", 20],
  ["Crush", "lofi", 20],
  ["Wow", "lofi", 20],
  ["Step", "filter", 20],
  ["Skip", "glitch", 20],
  ["Tuner", "utility", 5]
].map(([name, role, cost], i) => ({ id: i + 1, name, role, cost }));
const byId = id => POOL.find(e => e.id === id) || null;
const roll = (over = {}) =>
  core.randomChain({
    vibe: "shoegaze",
    effects: POOL,
    current: Array(6).fill(null),
    locked: [],
    nSlots: 6,
    budget: 300,
    random: core.seededRandom(7),
    ...over
  });

test("a recipe puts the right kind of effect in each slot it fills, in order", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = roll({ random: core.seededRandom(seed) });
    r.slots.forEach((id, i) => {
      if (!id) return;
      assert.ok(
        i < 5 && core.VIBES.shoegaze.slots[i].includes(byId(id).role),
        `seed ${seed} slot ${i + 1}: ${byId(id).role}`
      );
    });
  }
  // With no chance of an empty slot the whole recipe is filled
  const full = roll({ emptyChance: 0 });
  assert.deepEqual(
    full.slots.map(id => !!id),
    [true, true, true, true, true, false]
  );
});

test("a recipe leaves some slots empty: chains of two to five effects, all lengths turning up", () => {
  const lengths = {};
  let gaps = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = roll({ random: core.seededRandom(seed) });
    const n = r.slots.filter(Boolean).length;
    assert.ok(n >= 2 && n <= 5, `seed ${seed}: ${n} effects`);
    lengths[n] = (lengths[n] || 0) + 1;
    const first = r.slots.findIndex(Boolean),
      last = r.slots.length - 1 - [...r.slots].reverse().findIndex(Boolean);
    if (r.slots.slice(first, last).some(id => !id)) gaps++;
  }
  assert.deepEqual(Object.keys(lengths).sort(), ["2", "3", "4", "5"]);
  assert.ok(lengths[5] < 150, "a full recipe is not the usual roll: " + JSON.stringify(lengths));
  assert.ok(lengths[3] + lengths[4] > lengths[2], "mostly three or four: " + JSON.stringify(lengths));
  assert.ok(gaps > 30, "an empty slot can fall in the middle of the chain: " + gaps);
});

test("the fewest effects count what the locked slots hold", () => {
  // Two locked effects already make a chain: the rest may all come out empty
  const current = [{ id: 1, cost: 30 }, { id: 5, cost: 25 }, null, null, null, null];
  let none = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = roll({ current, locked: [true, true], emptyChance: 0.9, random: core.seededRandom(seed) });
    if (r.slots.filter(Boolean).length === 2) none++;
  }
  assert.ok(none > 100, "with a high chance most rolls add nothing: " + none);
  // Nothing locked: even a certain "empty" gives two
  for (let seed = 1; seed <= 50; seed++)
    assert.equal(roll({ emptyChance: 1, random: core.seededRandom(seed) }).slots.filter(Boolean).length, 2);
  // A locked empty slot is not an effect
  for (let seed = 1; seed <= 50; seed++) {
    const r = roll({ locked: [true, true, true], emptyChance: 1, random: core.seededRandom(seed) });
    assert.equal(r.slots.filter(Boolean).length, 2);
    assert.deepEqual(r.slots.slice(0, 3), [0, 0, 0]);
  }
});

test("the same seed rolls the same chain; another seed, another", () => {
  assert.deepEqual(roll().slots, roll().slots);
  const seen = new Set();
  for (let seed = 1; seed <= 30; seed++) seen.add(roll({ random: core.seededRandom(seed) }).slots.join());
  assert.ok(seen.size > 5, "only " + seen.size + " different chains in 30 rolls");
});

test("no effect twice, nothing from the tools, and the reported cost is the sum", () => {
  for (const vibe of Object.keys(core.VIBES))
    for (let seed = 1; seed <= 40; seed++) {
      const r = roll({ vibe, random: core.seededRandom(seed) });
      const ids = r.slots.filter(Boolean);
      assert.equal(new Set(ids).size, ids.length, vibe + " " + seed);
      assert.ok(ids.every(id => byId(id).role !== "utility"));
      assert.equal(
        r.cost,
        ids.reduce((t, id) => t + byId(id).cost, 0)
      );
      assert.equal(r.slots.length, 6);
    }
});

test("the chain never costs more than the budget, and a slot nothing fits is left empty", () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const budget of [300, 120, 70, 25, 0]) {
      const r = roll({ budget, random: core.seededRandom(seed) });
      assert.ok(r.cost <= budget, `seed ${seed} budget ${budget}: ${r.cost}`);
    }
  }
  assert.deepEqual(roll({ budget: 0 }).slots, [0, 0, 0, 0, 0, 0]);
  // With little to spend, later slots still get something: an early pick may not take it all
  const tight = roll({ budget: 110, emptyChance: 0 });
  assert.ok(tight.slots.filter(Boolean).length >= 4, tight.slots.join());
});

test("locked slots stay as they are and count against the budget", () => {
  const current = [null, { id: 7, cost: 60 }, null, { id: 5, cost: 25 }, null, null];
  for (let seed = 1; seed <= 40; seed++) {
    const r = roll({
      current,
      locked: [false, true, false, true, false, true],
      budget: 200,
      random: core.seededRandom(seed)
    });
    assert.equal(r.slots[1], 7);
    assert.equal(r.slots[3], 5);
    assert.equal(r.slots[5], 0, "a locked empty slot stays empty");
    assert.ok(r.cost <= 200);
    assert.equal(r.slots.filter(id => id === 7 || id === 5).length, 2, "a locked effect is not rolled again elsewhere");
    assert.equal(
      r.cost,
      r.slots.filter(Boolean).reduce((t, id) => t + byId(id).cost, 0)
    );
  }
});

test("a five-slot pedal gets five slots", () => {
  assert.equal(roll({ nSlots: 5, current: Array(5).fill(null) }).slots.length, 5);
});

test("Chaos fills three to six slots with anything", () => {
  const counts = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const n = roll({ vibe: "chaos", random: core.seededRandom(seed) }).slots.filter(Boolean).length;
    assert.ok(n >= 3 && n <= 6, "seed " + seed + ": " + n);
    counts.add(n);
  }
  assert.ok(counts.size >= 3);
});

test("an unknown vibe falls back to Shoegaze", () => {
  assert.deepEqual(roll({ vibe: "nope" }).slots, roll().slots);
});

test("effectRole: by name for this project's effects, by category for Zoom's, tools never", () => {
  assert.equal(core.effectRole({ name: "Cloud", category: "Delay", custom: true }), "reverb");
  assert.equal(core.effectRole({ name: "Spool", category: "Delay", custom: true }), "delay");
  assert.equal(core.effectRole({ name: "GenLoss", category: "Delay", custom: true }), "lofi");
  assert.equal(core.effectRole({ name: "LFO", category: "Delay", custom: true }), "utility");
  assert.equal(core.effectRole({ name: "Brand new", category: "Delay", custom: true }), "other");
  assert.equal(core.effectRole({ name: "HD Hall", category: "Reverb" }), "reverb");
  assert.equal(core.effectRole({ name: "MS 800", category: "Amp" }), "amp");
  assert.equal(core.effectRole({ name: "X", category: "gid12" }), "other");
  assert.equal(core.effectRole({ name: "NAMLite", category: "Delay", custom: true, namSlot: 3 }), "utility");
  assert.equal(core.effectRole(null), "utility");
});

test("every name in the role table is a real effect of this project", () => {
  const db = JSON.parse(
    require("node:fs").readFileSync(require("node:path").join(__dirname, "../effects_db.json"), "utf8")
  );
  const names = new Set(db.custom.map(e => e.name));
  const roles = {};
  for (const e of db.custom) if (!e.namSlot && !e.cabSlot) roles[e.name] = core.effectRole({ ...e, custom: true });
  const unplaced = Object.entries(roles)
    .filter(([, r]) => r === "other")
    .map(([n]) => n);
  assert.deepEqual(unplaced, [], "effects with no role: add them to ROLE_BY_NAME in core.js");
  assert.ok(names.has("Cloud") && names.has("Spool"));
});

/* ---------- MIDI clock ---------- */

test("the clock is 24 ticks to the beat, within the pedal's tempo range", () => {
  assert.equal(core.CLOCK_PPQN, 24);
  assert.equal(core.clockInterval(120), 60000 / (120 * 24));
  assert.equal(core.clockInterval(60), 2 * core.clockInterval(120));
  assert.equal(core.clockBpm(10), 40);
  assert.equal(core.clockBpm(999), 250);
  assert.equal(core.clockBpm("abc"), 120);
  assert.equal(core.clockBpm(97.5), 97.5);
});

test("a second of queue at 120 BPM is 48 evenly spaced ticks, and the next call carries on", () => {
  const a = core.clockTicks({ next: 1000, now: 1000, ahead: 999, bpm: 120 });
  assert.equal(a.times.length, 48);
  assert.equal(a.times[0], 1000);
  const step = 60000 / (120 * 24);
  a.times.forEach((t, i) => assert.ok(Math.abs(t - (1000 + i * step)) < 1e-6));
  assert.ok(Math.abs(a.next - (1000 + 48 * step)) < 1e-6);
  // A little later: only the ticks not yet queued
  const b = core.clockTicks({ next: a.next, now: 1100, ahead: 999, bpm: 120 });
  assert.ok(Math.abs(b.times[0] - a.next) < 1e-9);
  assert.ok(b.times.at(-1) <= 2099);
  assert.equal(b.times.length, 5);
});

test("over many calls the beat does not drift", () => {
  let next = 0,
    count = 0,
    last = 0;
  for (let now = 0; now < 60000; now += 37) {
    const r = core.clockTicks({ next, now, ahead: 150, bpm: 133 });
    count += r.times.length;
    if (r.times.length) last = r.times.at(-1);
    next = r.next;
  }
  // a minute at 133 BPM is 133 * 24 ticks, the first at 0
  assert.ok(Math.abs(last - (count - 1) * core.clockInterval(133)) < 1e-6);
  assert.ok(Math.abs(count - 133 * 24) <= 8, String(count));
});

test("a tempo change takes effect from the next tick", () => {
  const a = core.clockTicks({ next: 0, now: 0, ahead: 100, bpm: 120 });
  const b = core.clockTicks({ next: a.next, now: 100, ahead: 100, bpm: 60 });
  assert.ok(Math.abs(b.times[0] - a.next) < 1e-9, "the tick already due keeps its time");
  assert.ok(Math.abs(b.times[1] - b.times[0] - core.clockInterval(60)) < 1e-9);
});

test("a page held back past its queue starts again from now, with no burst of missed ticks", () => {
  const r = core.clockTicks({ next: 1000, now: 9000, ahead: 100, bpm: 120 });
  assert.equal(r.times[0], 9000);
  assert.ok(r.times.length <= 6);
  // one tick late is not a hold-up: it is sent as it is
  const late = core.clockTicks({ next: 8990, now: 9000, ahead: 100, bpm: 120 });
  assert.equal(late.times[0], 8990);
});

test("nothing is queued when the next tick lies beyond the horizon", () => {
  const r = core.clockTicks({ next: 5000, now: 1000, ahead: 100, bpm: 120 });
  assert.deepEqual(r.times, []);
  assert.equal(r.next, 5000);
});

/* ---------- MIDISTOMP SysEx and the PERFORM entry ---------- */

test("7-bit packing: seven bytes behind one byte of their top bits, first byte in bit 6", () => {
  assert.deepEqual(core.pack7([0x80, 1, 0xff, 3, 4, 5, 0x81]), [0x51, 0, 1, 0x7f, 3, 4, 5, 1]);
  assert.deepEqual(core.pack7([0x80, 0x7f]), [0x40, 0, 0x7f]);
  for (const n of [0, 1, 6, 7, 8, 14, 16, 208]) {
    const b = Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff);
    const p = core.pack7(b);
    assert.ok(
      p.every(x => x < 0x80),
      "all 7-bit"
    );
    assert.deepEqual(core.unpack7(p), b, "length " + n);
  }
  assert.equal(core.pack7(new Array(14).fill(0xff)).length, 16);
});

test("MIDISTOMP messages: built and recognised", () => {
  assert.deepEqual(core.mstMessage(core.MST.HELLO, 5), [0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x01, 5, 0xf7]);
  assert.deepEqual(core.performReadMessage(9, 4, 14), [0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x04, 9, 4, 14, 0xf7]);
  assert.deepEqual(core.mstParse([0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x41, 5, 2, 0, 5, 0xf7]), {
    command: 0x41,
    nonce: 5,
    data: [2, 0, 5]
  });
  assert.equal(core.mstParse([0xf0, 0x52, 0x00, 0x61, 0x28, 1, 2, 0xf7]), null, "Zoom's own SysEx is not ours");
  assert.equal(core.mstParse([0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x41, 5, 2]), null, "cut short");
  assert.equal(core.mstParse(null), null);
});

test("hello: version, feature bits low bit first, and what the pedal is doing", () => {
  assert.equal(core.mstVersion({ command: 0x41, nonce: 1, data: [2, 0, 5] }), "2.0.5");
  assert.equal(core.mstVersion({ command: 0x42, nonce: 1, data: [2, 0, 5] }), null);
  const st = core.mstStatus({ command: 0x42, nonce: 1, data: [0x41, 0x00, 0, 0x03] }); // bits 0 and 6
  assert.equal(st.features.cc, true);
  assert.equal(st.features.perform, true);
  assert.equal(st.features.mixer, false);
  assert.deepEqual([st.known, st.editorMode, st.looperBusy], [true, true, true]);
  const eighth = core.mstStatus({ command: 0x42, nonce: 1, data: [0, 0x01, 0, 0x7f] }); // bit 7 is the second byte's first
  assert.equal(eighth.features.master, true);
  assert.deepEqual([eighth.known, eighth.editorMode, eighth.looperBusy], [false, false, false]);
  assert.equal(core.mstStatus({ command: 0x42, nonce: 1, data: [0, 0] }), null);
});

test("the patch key is FNV-1a over the six effect ids and the name, as the pedal computes it", () => {
  // A record: 122 bytes. Only the id bits of each 18-byte block and bytes 111..121 may matter.
  const rec = Array.from({ length: 122 }, (_, i) => (i * 7 + 3) & 0xff);
  const dump = r => [0xf0, 0x52, 0x00, 0x61, 0x28, ...core.pack7(r), 0xf7];
  const key = core.mstPatchKey(dump(rec));
  let h = 2166136261;
  const mix = b => (h = Math.imul(h ^ b, 16777619) >>> 0);
  for (let i = 0; i < 6; i++)
    [rec[18 * i] & 0xfe, rec[18 * i + 1], rec[18 * i + 2], rec[18 * i + 3] & 0x1f].forEach(mix);
  for (let i = 111; i < 122; i++) mix(rec[i]);
  assert.equal(key, h >>> 0);
  const change = (at, v) => core.mstPatchKey(dump(rec.map((b, i) => (i === at ? v : b))));
  assert.equal(change(0, rec[0] ^ 1), key, "bit 0 of a block is on/off, not the effect");
  assert.equal(change(3, rec[3] ^ 0x80), key, "the top bits of byte 3 are not the id");
  assert.equal(change(5, rec[5] ^ 0xff), key, "a knob value is not in the key");
  assert.notEqual(change(1, rec[1] ^ 1), key, "the effect id is");
  assert.notEqual(change(115, rec[115] ^ 1), key, "the name is");
  // Checked on an MS-70CDR with MIDISTOMP 2.0.5: these keys are what its MIXER entries hold
  assert.equal((0xbdee7c1e >>> 0).toString(16), "bdee7c1e");
});

test("a MIXER entry: key little-endian, then its settings", () => {
  const raw = [0x1e, 0x7c, 0xee, 0xbd, 0, 50, 100, 100, 100, 50, 100, 1, 100, 100, 0, 0];
  const e = core.mstMixerEntry(core.pack7(raw));
  assert.equal(e.key, 0xbdee7c1e);
  assert.deepEqual(e.settings, [0, 50, 100, 100, 100, 50, 100, 1, 100, 100, 0]);
  assert.equal(core.mstMixerEntry([0, 1, 2]), null);
});

// An empty entry exactly as an MS-70CDR with MIDISTOMP 2.0.5 returned it for a stored patch
const PEDAL_EMPTY = [0, ...Array(13).fill(0xff), 0, 0xa5, ...Array(48).fill([0, 0, 0x1f, 0]).flat()];

test("the pedal's own empty entry decodes as nothing assigned, and encodes back byte for byte", () => {
  assert.equal(PEDAL_EMPTY.length, 208);
  const e = core.decodePerform(PEDAL_EMPTY);
  assert.equal(e.valid, true);
  assert.equal(e.cycle, 0);
  assert.equal(e.controls.length, 7);
  assert.ok(e.controls.every(c => c.target === 0xff && Object.values(c.moves).every(m => m === null)));
  assert.ok(e.looper.every(l => l.target === 0xff && l.move === null));
  assert.equal(core.performInUse(e), false);
  assert.deepEqual(core.encodePerform(e), PEDAL_EMPTY);
  assert.deepEqual(core.encodePerform(core.emptyPerform()), PEDAL_EMPTY);
  assert.equal(core.decodePerform(PEDAL_EMPTY.slice(0, 100)), null);
});

test("an entry never stored is not in use, whatever its bytes say", () => {
  const zeros = new Array(208).fill(0);
  const e = core.decodePerform(zeros);
  assert.equal(e.valid, false);
  assert.equal(core.performInUse(e), false, "zeros read as target CC 0, but the pedal ignores the entry");
});

test("a move word: value in bits 0-15, NEXT 16-20, LAG 21-24, EVEN 25", () => {
  const b = PEDAL_EMPTY.slice();
  // knob 2 (control 1), press action (move 1): value 80, now, no lag
  const at = 16 + (1 * 6 + 1) * 4;
  b.splice(at, 4, 80, 0, 0, 0);
  // its press follow: value 300, 1 bar (5), lag 1 bar (10), even
  const w = (300 | (5 << 16) | (10 << 21) | (1 << 25)) >>> 0;
  b.splice(at + 4, 4, w & 0xff, (w >>> 8) & 0xff, (w >>> 16) & 0xff, (w >>> 24) & 0xff);
  b[2] = 26; // FX2 knob 2
  const e = core.decodePerform(b);
  assert.deepEqual(e.controls[1].moves.pressAction, { value: 80, next: 0, lag: 0, even: false });
  assert.deepEqual(e.controls[1].moves.pressFollow, { value: 300, next: 5, lag: 10, even: true });
  assert.equal(e.controls[1].moves.holdAction, null);
  assert.equal(e.controls[1].target, 26);
  assert.equal(core.performInUse(e), true);
  assert.deepEqual(core.encodePerform(e), b);
  assert.equal(core.PERFORM_NEXT[5], "1 bar");
  assert.equal(core.PERFORM_LAG[10], "1 bar");
  assert.equal(core.PERFORM_NEXT.length, 11);
  assert.equal(core.PERFORM_LAG.length, 16);
});

test("encoding: the valid mark always, cycle held to 0-32, no turn move for a button", () => {
  const e = core.emptyPerform();
  e.valid = false;
  e.cycle = 99;
  e.controls[3].moves.turnFollow = { value: 1, next: 0, lag: 0, even: false }; // cursor: has no turn
  e.controls[0].moves.turnFollow = { value: 7, next: 1, lag: 2, even: false }; // knob: has
  e.looperOn = true;
  e.looper[2] = { target: 0x83, move: { value: 1, next: 5, lag: 0, even: false } };
  const b = core.encodePerform(e);
  assert.equal(b[15], 0xa5);
  assert.equal(b[0], 32);
  assert.equal(b[14], 1);
  const d = core.decodePerform(b);
  assert.equal(d.controls[3].moves.turnFollow, null);
  assert.deepEqual(d.controls[0].moves.turnFollow, { value: 7, next: 1, lag: 2, even: false });
  assert.deepEqual(d.looper[2], { target: 0x83, move: { value: 1, next: 5, lag: 0, even: false } });
});

test("targets read as the pedal's CC chart names them", () => {
  const name = (slot, knob) => (slot === 1 && knob === 1 ? "Rate" : null);
  assert.deepEqual(core.performTarget(0xff), { kind: "none", label: "\u2014" });
  assert.deepEqual(core.performTarget(14), { kind: "onoff", slot: 0, label: "FX1 On/Off" });
  assert.deepEqual(core.performTarget(26, name), { kind: "knob", slot: 1, knob: 1, label: "FX2 Rate" });
  assert.deepEqual(core.performTarget(27, name), { kind: "knob", slot: 1, knob: 2, label: "FX2 Knob 3" });
  assert.deepEqual(core.performTarget(73), { kind: "knob", slot: 5, knob: 8, label: "FX6 Knob 9" });
  assert.deepEqual(core.performTarget(86), { kind: "mixer", cc: 86, label: "MIX XFade" });
  assert.deepEqual(core.performTarget(0x83), { kind: "looper", slot: 3, label: "FX4 Ftsw" });
  assert.equal(core.performTarget(7).kind, "cc");
  assert.equal(core.performTarget(0x86).kind, "unknown");
  assert.equal(core.performTarget(0xf0).kind, "unknown");
});

test("templates: what each fills in, and why one does not fit", () => {
  const fx = (name, on, ...params) => ({
    name,
    on,
    params: params.map(([n, value, max = 100]) => ({ name: n, value, max }))
  });
  const get = (ctx, control = "down") => Object.fromEntries(core.performTemplates(ctx, control).map(t => [t.key, t]));
  const uro = fx("Uroboros", true, ["Mode", 44], ["Repeat", 36], ["Intens", 21], ["Echo", 35], ["Reverb", 6]);
  let t = get({ slots: [uro, null, null, null, null, null] });
  assert.equal(t.swell.target, 18); // FX1's fourth knob, Echo
  assert.deepEqual(t.swell.moves.pressAction, { value: 100, next: 0, lag: 10, even: false }); // now, over a bar
  assert.deepEqual(t.swell.moves.pressFollow, { value: 35, next: 6, lag: 10, even: false }); // back after two
  assert.equal(t.momentary.target, 14);
  assert.deepEqual([t.momentary.moves.holdAction.value, t.momentary.moves.holdRelease.value], [1, 0]);
  assert.match(t.momentary.note, /Uroboros is on/);
  assert.deepEqual(
    [t.bar.moves.pressAction.next, t.bar.moves.pressFollow.next, t.bar.moves.pressFollow.value],
    [5, 6, 0]
  );
  assert.match(t.crossfade.why, /Parallel or Split/);
  // The footswitch does Momentary by itself
  assert.deepEqual(get({ slots: [uro] }, "footswitch").momentary.moves, {});

  // A mix comes before a level, one already at the top is passed over, and never above 100 of 150
  t = get({
    slots: [
      fx("Drive", true, ["Level", 80, 150]),
      fx("Verb", true, ["Mix", 100]),
      fx("Dly", false, ["Time", 1], ["Mix", 30])
    ],
    mode: 1
  });
  assert.equal(t.swell.target, 36);
  assert.equal(t.bar.target, 34, "the effect that is off is the one to play in");
  assert.equal(t.bar.note, "");
  assert.deepEqual(
    [t.crossfade.target, t.crossfade.moves.pressAction.value, t.crossfade.moves.holdAction.value],
    [86, 100, 0]
  );
  t = get({ slots: [fx("Drive", true, ["Level", 80, 150])], mode: 2, out: 2 });
  assert.equal(t.swell.moves.pressAction.value, 100);
  assert.match(t.crossfade.why, /Split output/);
  assert.ok(
    get({ slots: [fx("Fuzz", true, ["Gain", 20], ["F.B", 10])] }).swell.why,
    "gain and feedback are not raised"
  );
  t = get({ slots: [null, null] });
  assert.ok(t.swell.why && t.momentary.why && t.bar.why && t.crossfade.why);

  // What a template fills in survives the pedal's format
  const e = core.emptyPerform();
  const made = get({ slots: [uro] }).swell;
  e.controls[4].target = made.target;
  Object.assign(e.controls[4].moves, made.moves);
  const back = core.decodePerform(core.encodePerform(e)).controls[4];
  assert.equal(back.target, 18);
  assert.deepEqual([back.moves.pressAction, back.moves.pressFollow], [made.moves.pressAction, made.moves.pressFollow]);
});

test("the entry travels in fifteen chunks of fourteen bytes, the last padded with two zeros", () => {
  const bytes = Array.from({ length: 208 }, (_, i) => (i * 5 + 1) & 0xff);
  const chunks = Array.from({ length: core.PERFORM_CHUNKS }, (_, k) => core.performChunk(bytes, k));
  assert.equal(chunks.length, 15);
  assert.ok(chunks.every(c => c.length === 14));
  assert.deepEqual(chunks[14].slice(12), [0, 0]);
  assert.deepEqual(core.performJoin(chunks), bytes);
  // a write message: header, command 05, nonce, patch, chunk, 16 packed bytes, F7 = 26 bytes
  const msg = core.performWriteMessage(3, 4, 14, bytes);
  assert.equal(msg.length, 26);
  assert.deepEqual(msg.slice(0, 9), [0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x05, 3, 4, 14]);
  assert.deepEqual(core.unpack7(msg.slice(9, 25)), chunks[14]);
  assert.ok(msg.slice(1, 25).every(x => x < 0x80));
});

test("a read reply gives the chunk back, and says whether the table exists", () => {
  const chunk = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255];
  const reply = core.mstParse([0xf0, 0x7d, 0x4d, 0x53, 0x54, 0x45, 9, 4, 0, 1, ...core.pack7(chunk), 0xf7]);
  assert.deepEqual(core.performReadReply(reply), { patch: 4, k: 0, exists: true, bytes: chunk });
  assert.equal(core.performReadReply({ command: 0x46, nonce: 9, data: [4, 0, 0] }), null);
  assert.equal(core.performReadReply({ command: 0x45, nonce: 9, data: [4, 0, 1, 0] }), null);
});

const cats = require("../editor/categories.js");

test("effects are filed under a category the sidebar knows", () => {
  assert.equal(cats.catKeyFor(null), null);
  assert.equal(cats.catKeyFor({ category: "Delay" }), "Delay");
  assert.equal(cats.catKeyFor({ category: "Delay", _custom: true }), "Custom");
  assert.equal(cats.catKeyFor({ category: "Delay", namSlot: 3 }), "Amp"); // a capture is an amp whatever else it says
  assert.equal(cats.catKeyFor({ category: "Pedal" }), "Amp");
  assert.equal(cats.catKeyFor({ category: "Something new" }), "SFX");
  for (const [key, meta] of Object.entries(cats.CAT_META)) {
    assert.ok(meta.label && /^var\(--cat-/.test(meta.color) && meta.svg.startsWith("<"), key);
  }
  assert.match(cats.svgIcon('<path d="M0 0"/>'), /^<svg viewBox="0 0 24 24" aria-hidden="true"><path/);
});

test("missing effects: the slots of a patch whose effect the pedal lacks", () => {
  const fx = [[1, 100], [1, 0], [0, 200], [1, 300], null, [1, 100]];
  assert.deepEqual(core.missingInPatch(fx, new Set([100])), [
    { slot: 2, id: 200 },
    { slot: 3, id: 300 }
  ]);
  assert.deepEqual(core.missingInPatch(fx, new Set([100, 200, 300])), []);
  assert.deepEqual(core.missingInPatch(fx, null), [], "an unread pedal lacks nothing that can be named");
  assert.deepEqual(core.missingInPatch(null, new Set()), []);
});

test("missing effects: a slot the pedal emptied is found in the stored patch", () => {
  const on = new Set([100]);
  const stored = [[1, 100], [1, 200], [1, 300], [0, 0]]; // prettier-ignore
  const played = [[1, 100], [1, 0], [1, 300], [0, 0]]; // prettier-ignore
  assert.deepEqual(core.missingPlaying(played, stored, on), [
    { slot: 1, id: 200, dropped: true },
    { slot: 2, id: 300 }
  ]);
  assert.deepEqual(core.missingPlaying(played, null, on), [{ slot: 2, id: 300 }], "nothing to compare with");
  assert.deepEqual(core.missingPlaying([[1, 100], [1, 100]], stored, on), [], "another effect is there now"); // prettier-ignore
  assert.deepEqual(core.missingPlaying(played, stored, null), []);
});

test("missing effects: across the bank, which patches use each", () => {
  const bank = [
    {
      fx: [
        [1, 100],
        [1, 200]
      ]
    },
    null,
    {
      fx: [
        [1, 200],
        [1, 200]
      ]
    },
    { fx: [[1, 300]] }
  ];
  const m = core.missingInBank(bank, new Set([100]));
  assert.deepEqual(
    [...m],
    [
      [200, [0, 2]],
      [300, [3]]
    ]
  );
  assert.equal(core.missingInBank(bank, null).size, 0);
});

test("missing effects: the ID a patch stores for a ZDL's group and number", () => {
  assert.equal(core.zdlPatchId(8, 426), 5505808, "ADSR, as effects_db.json has it");
});

test("missing effects: where each one can be installed from", () => {
  const index = [{ file: "ADSR.ZDL", name: "ADSR", gid: 8, fxid: 426 }];
  const amp = core.zdlPatchId(4, 3);
  const stock = { 77: true, 78: true, [amp]: true };
  const hall = { file: "HALL.ZDL" };
  const nameOf = id => ({ 77: "Chorus", 78: "Hall", [amp]: "TWEED" })[id];
  const before = core.installPlan([77, 78, amp], { stock, nameOf });
  assert.deepEqual(
    before.map(p => p.how),
    ["updater", "updater", "elsewhere"],
    "no updater yet; an amp is not the MS-70CDR's"
  );
  const plan = core.installPlan([5505808, 77, 78, 999, 77], { index, stock, updater: new Map([[78, hall]]), nameOf });
  assert.deepEqual(
    plan.map(p => [p.name, p.how]),
    [
      ["ADSR", "project"],
      ["Chorus", "elsewhere"],
      ["Hall", "zoom"],
      ["0x3e7", "unknown"]
    ],
    "Chorus is Zoom's, but this pedal's updater lacks it"
  );
  assert.equal(plan[0].entry, index[0]);
  assert.equal(plan[2].entry, hall);
  assert.equal(plan[1].entry, undefined);
  assert.equal(plan[3].entry, undefined);
});

test("effect library: which cards show", () => {
  const cards = [
    {
      name: "Spool",
      id: 1,
      group: "Delays",
      pack: "a",
      text: "A tape echo with flutter.",
      knobs: ["Feed", "Wow"],
      sample: {}
    },
    {
      name: "Rooms",
      id: 2,
      group: "Reverbs",
      pack: "a",
      text: "A multi-mode reverb.",
      inspired: "DBA Rooms",
      knobs: ["Freq"]
    },
    { name: "Sweep", id: 3, group: "Matujuice pack", pack: "b", text: "A phaser.", knobs: ["Rate"] }
  ];
  const names = opts => core.shopFilter(cards, opts).map(c => c.name);
  assert.deepEqual(names(), ["Spool", "Rooms", "Sweep"]);
  assert.deepEqual(names({ query: "tape" }), ["Spool"]);
  assert.deepEqual(names({ query: "DBA" }), ["Rooms"], "what it is modelled on counts");
  assert.deepEqual(names({ query: "wow" }), ["Spool"], "so does a knob name");
  assert.deepEqual(names({ query: "a reverb" }), ["Rooms"], "every word must be there");
  assert.deepEqual(names({ group: "Reverbs" }), ["Rooms"]);
  assert.deepEqual(names({ pack: "b" }), ["Sweep"]);
  assert.deepEqual(names({ only: "sample" }), ["Spool"]);
  assert.deepEqual(names({ only: "off", installed: new Set([1, 3]) }), ["Rooms"]);
  assert.deepEqual(names({ only: "off" }), [], "an unread pedal lacks nothing that can be named");
  assert.equal(core.shopStatus(cards[0], null), "unknown");
  assert.equal(core.shopStatus(cards[0], new Set([1])), "on");
  assert.equal(core.shopStatus(cards[0], new Set()), "off");
});

test("effect library: shop.json matches what it is built from", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const ROOT = path.join(__dirname, "..", "..");
  const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
  const shop = read("tools/shop.json"),
    index = read("dist/index.json").effects,
    packs = read("tools/packs.json").packs;
  assert.deepEqual(shop.packs, packs);
  assert.deepEqual(shop.effects.map(c => c.name).sort(), index.map(e => e.name).sort(), "one card per effect in dist/");
  for (const c of shop.effects) {
    const e = index.find(x => x.name === c.name);
    assert.equal(c.file, e.file);
    assert.equal(c.version, e.version, c.name + ": run python3 build/make_shop.py");
    assert.equal(c.id, core.zdlPatchId(e.gid, e.fxid));
    assert.ok(
      packs.some(p => p.id === c.pack),
      c.name + ": unknown pack"
    );
    assert.ok(shop.groups.includes(c.group));
    if (c.picture) assert.ok(fs.existsSync(path.join(ROOT, c.picture)), c.picture);
    assert.ok([true, undefined].includes(c.live), c.name);
    if (c.sample) for (const f of [c.sample.wet, c.sample.dry]) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
    // "Inspired by" may only repeat what the description says
    if (c.inspired)
      for (const w of c.inspired.split(" "))
        assert.ok(c.text.toLowerCase().includes(w.toLowerCase()), c.name + ": " + w);
  }
});

test("the room a picture takes: 100% only while it fits", () => {
  assert.deepEqual(core.pictureRoom(300, 600), { fits: true, percent: 50 });
  assert.deepEqual(core.pictureRoom(600, 600), { fits: true, percent: 100 });
  assert.deepEqual(core.pictureRoom(601, 600), { fits: false, percent: 101 });
  assert.deepEqual(core.pictureRoom(1200, 600), { fits: false, percent: 200 });
});

test("a patch at a glance: its effects in order, their DSP, and whether it is empty", () => {
  const info = id =>
    ({ 10: { name: "Spool", cost: 20, cat: "Delay" }, 20: { name: "Rooms", cost: 30.5, cat: "Reverb" } })[id] || null;
  const g = core.patchGlance({ fx: [[1, 10], [0, 0], [0, 20], [1, 999], null, [1, 0]] }, info);
  assert.deepEqual(g.effects, [
    { id: 10, name: "Spool", cat: "Delay", on: true },
    { id: 20, name: "Rooms", cat: "Reverb", on: false },
    { id: 999, name: "0x3e7", cat: null, on: true }
  ]);
  assert.equal(g.cost, 50.5, "an effect nothing knows adds no cost");
  assert.equal(g.empty, false);
  assert.deepEqual(
    core.patchGlance({
      fx: [
        [1, 0],
        [0, 0]
      ]
    }),
    { effects: [], cost: 0, empty: true }
  );
  assert.deepEqual(core.patchGlance(null), { effects: [], cost: 0, empty: true });
});

test("effect use: which stored patches hold each effect, the edited patch counted apart", () => {
  const use = core.effectUse(
    [
      {
        fx: [
          [1, 10],
          [0, 20],
          [1, 10]
        ]
      },
      null,
      {
        fx: [
          [1, 20],
          [1, 0]
        ]
      }
    ],
    { fx: [[1, 30]] }
  );
  assert.deepEqual(
    [...use].sort((a, b) => a[0] - b[0]),
    [
      [10, [0]],
      [20, [0, 2]],
      [30, [-1]]
    ]
  );
  assert.equal(core.effectUse(null, null).size, 0);
});

test("sizes come from the scale: no new odd type size, space, corner or letter spacing in editor.css", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const css = fs
    .readFileSync(path.join(__dirname, "..", "editor", "editor.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const odd = [];
  for (const [, prop, value] of css.matchAll(
    /(?<![-\w])(font-size|gap|row-gap|column-gap|border-radius|letter-spacing):\s*([^;}]+)/g
  ))
    for (const [, px] of value.matchAll(/(?<![\w-])([\d.]+)px/g)) {
      const n = +px;
      // Under 4px is a hairline or a mark; 999px is a pill; the phone layout's miniature captions are under 9px
      const fine = prop === "font-size" ? n < 9 : prop === "letter-spacing" ? n === 1 : n <= 4 || n === 999;
      if (!fine) odd.push(`${prop}: ${value.trim()}`);
    }
  assert.deepEqual(odd, [], "use the variables at the top of editor.css");
});

test("Stage mode steps over empty patches, round the bank, and never to where it is", () => {
  const full = { fx: [[1, 5]] },
    empty = { fx: [[0, 0]] },
    unknown = { unmapped: true, fx: [] };
  const lib = [full, empty, full, null, unknown, empty];
  assert.equal(core.stageStep(lib, 0, 1), 2);
  assert.equal(core.stageStep(lib, 2, 1), 3); // not read yet: it may hold something
  assert.equal(core.stageStep(lib, 3, 1), 4); // effects not known: the same
  assert.equal(core.stageStep(lib, 4, 1), 0);
  assert.equal(core.stageStep(lib, 0, -1), 4);
  assert.equal(core.stageStep(lib, null, 1), 0);
  assert.equal(core.stageStep(lib, null, -1), 4);
  assert.equal(core.stageStep([full, empty], 0, 1), null);
  assert.equal(core.stageStep([], null, 1), null);
});

test("tap tempo averages the last taps, starts over after a pause and keeps to the pedal's range", () => {
  let taps = [],
    bpm;
  const tap = t => ({ taps, bpm } = core.tapTempo(taps, t));
  tap(0);
  assert.equal(bpm, null);
  tap(500);
  assert.equal(bpm, 120);
  tap(1010);
  tap(1500);
  assert.equal(bpm, 120);
  tap(9000);
  assert.equal(bpm, null);
  tap(10500);
  assert.equal(bpm, 40);
  tap(10510);
  tap(10520);
  tap(10530);
  tap(10540);
  assert.equal(bpm, 250);
});

test("the way in: reconnect after a reload, ask once a tab, never over a link or without MIDI", () => {
  const plan = o => core.startPlan({ midi: true, link: false, connected: false, demo: false, ...o });
  assert.equal(plan({}), "ask");
  assert.equal(plan({ demo: true }), "");
  assert.equal(plan({ connected: true }), "reconnect");
  assert.equal(plan({ connected: true, demo: true }), "reconnect");
  assert.equal(plan({ connected: true, link: true }), "reconnect");
  assert.equal(plan({ link: true }), "");
  assert.equal(plan({ midi: false }), "no-midi");
  assert.equal(plan({ midi: false, link: true }), "");
});

test("one-bit shapes: a line keeps both ends, an oval and a rectangle keep to their box, a fill stops at a wall", () => {
  assert.deepEqual(core.bitLine(3, 3, 3, 3), [[3, 3]]);
  const line = core.bitLine(9, 1, 0, 5);
  assert.deepEqual(
    [line[0], line.at(-1)],
    [
      [9, 1],
      [0, 5]
    ]
  );
  for (let i = 1; i < line.length; i++)
    assert.ok(Math.abs(line[i][0] - line[i - 1][0]) <= 1 && Math.abs(line[i][1] - line[i - 1][1]) <= 1, "no gap");
  for (const shape of [core.bitRect, core.bitOval]) {
    const p = shape(12, 9, 2, 4),
      xs = p.map(a => a[0]),
      ys = p.map(a => a[1]);
    assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [2, 12, 4, 9]);
  }
  const bits = new Uint8Array(10 * 6);
  for (const [x, y] of core.bitRect(2, 1, 6, 4)) bits[y * 10 + x] = 1;
  assert.equal(core.bitArea(bits, 10, 6, 4, 2).length, 3 * 2);
  assert.equal(core.bitArea(bits, 10, 6, 0, 0).length, 60 - 5 * 4);
  assert.deepEqual(core.bitArea(bits, 10, 6, -1, 2), []);
});

test("an image turns to dots: a plain cut without them, the same share of light with them", () => {
  const w = 64,
    h = 32,
    ramp = Float64Array.from({ length: w * h }, (_, i) => 60 + ((i % w) / (w - 1)) * 80);
  const cut = core.bitsFromGray(ramp, w, h, { dots: 0 });
  for (let i = 0; i < cut.length; i++) assert.equal(cut[i], i % w >= w / 2 ? 1 : 0, "its own span, cut in the middle");
  const share = (bits, from, to) => {
    let n = 0;
    for (let i = 0; i < bits.length; i++) if (i % w >= from && i % w < to) n += bits[i];
    return n / ((to - from) * h);
  };
  const dots = core.bitsFromGray(ramp, w, h, { dots: 100 });
  assert.ok(Math.abs(share(dots, 8, 24) - 0.25) < 0.05, String(share(dots, 8, 24)));
  assert.ok(Math.abs(share(dots, 40, 56) - 0.75) < 0.05, String(share(dots, 40, 56)));
  assert.ok(share(core.bitsFromGray(ramp, w, h, { brightness: 80 }), 0, w) > share(dots, 0, w));
  assert.equal(
    share(
      core.bitsFromGray(
        ramp.map(() => 0),
        w,
        h
      ),
      0,
      w
    ),
    0,
    "a black image stays black"
  );
  assert.equal(
    share(
      core.bitsFromGray(
        ramp.map(() => 255),
        w,
        h
      ),
      0,
      w
    ),
    1
  );
});

test("a drawing goes over its base and both flip the same way", () => {
  assert.deepEqual([...core.bitsOver([0, 1, 0, 1], [0, 0, 1, 2])], [0, 1, 1, 0]);
  assert.deepEqual([...core.bitsFlip([1, 0, 0, 0, 2, 0], 3)], [0, 0, 1, 0, 2, 0]);
});

test("stereo badge: says what is known, follows a Mode knob, and never guesses", () => {
  const { stereoBadge } = core;
  assert.equal(stereoBadge(undefined), null, "an effect nobody measured has no badge");
  assert.equal(stereoBadge({ by: "measured", out: "stereo", in: "apart" }).out, "stereo");
  assert.match(stereoBadge({ by: "measured", out: "stereo", in: "summed" }).text, /mixed together/);
  assert.equal(stereoBadge({ by: "measured", out: "mono", in: "summed" }).out, "mono");
  assert.match(stereoBadge({ by: "file", out: "mono", in: "left" }).text, /left side only/);
  assert.equal(stereoBadge({ by: "file", out: "mono" }).text, "Mono: the same sound on both sides");
  const delay = { by: "zoom", knob: 4, label: "P-P", stereo: [1, 1] };
  assert.equal(stereoBadge(delay, [0, 0, 0, 0, 0]).out, "mono");
  assert.equal(stereoBadge(delay, [0, 0, 0, 0, 1]).out, "stereo");
  assert.equal(stereoBadge(delay).out, "either", "in a list there are no knob values");
});

test("stereo.json: every entry is an effect the editor knows, and a switch is one of its knobs", () => {
  const read = f => JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", f), "utf8"));
  const { effects } = read("stereo.json"),
    db = read("effects_db.json");
  const byId = Object.fromEntries([...db.custom, ...db.stock].map(e => [e.id, e]));
  assert.ok(Object.keys(effects).length > 180);
  const named = n => Object.values(effects).find(s => s.name === n);
  assert.deepEqual([named("Hall").out, named("Hall").in], ["stereo", "summed"]);
  assert.equal(named("Comp").out, "mono");
  assert.equal(named("Delay").by, "zoom", "Zoom's own list decides where it speaks");
  for (const [id, s] of Object.entries(effects)) {
    const e = byId[id];
    assert.equal(e && e.name, s.name, id);
    if (s.stereo) {
      assert.equal(e.params[s.knob].name, s.label, s.name);
      assert.ok(s.stereo[1] <= e.params[s.knob].max, s.name);
    } else assert.ok(["stereo", "mono"].includes(s.out), s.name);
    if (s.by === "file") assert.ok(["apart", "summed", "left", undefined].includes(s.in), s.name);
    else if (s.by !== "zoom") assert.ok(["apart", "summed"].includes(s.in), s.name);
  }
});

test("chromeSilentMidi flags silent zero-byte Web MIDI input on Google Chrome 152 only", () => {
  const { chromeSilentMidi } = core;
  const chrome152Ua =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
  const chrome151Ua = chrome152Ua.replace("152.0.0.0", "151.0.0.0");
  const edge152Ua = chrome152Ua + " Edg/152.0.0.0";
  const opera152Ua = chrome152Ua + " OPR/118.0.0.0";

  assert.equal(chromeSilentMidi({ why: "silent", rxCount: 0, ua: chrome152Ua }), true);
  assert.equal(chromeSilentMidi({ why: "silent", rxCount: 0, ua: chrome151Ua }), false, "older Chrome is unaffected");
  assert.equal(
    chromeSilentMidi({ why: "silent", rxCount: 0, ua: chrome152Ua.replace("152.0.0.0", "153.0.0.0") }),
    false,
    "fixed in 153"
  );
  assert.equal(
    chromeSilentMidi({ why: "silent", rxCount: 0, brands: [{ brand: "Google Chrome", version: "159" }] }),
    false
  );
  assert.equal(chromeSilentMidi({ why: "silent", rxCount: 0, ua: edge152Ua }), false, "Edge is unaffected");
  assert.equal(chromeSilentMidi({ why: "silent", rxCount: 0, ua: opera152Ua }), false, "Opera is unaffected");
  assert.equal(
    chromeSilentMidi({ why: "silent", rxCount: 1, ua: chrome152Ua }),
    false,
    "at least one reply byte means MIDI input works"
  );
  assert.equal(chromeSilentMidi({ why: "none", rxCount: 0, ua: chrome152Ua }), false, "no Zoom port at all");

  assert.equal(
    chromeSilentMidi({
      why: "silent",
      rxCount: 0,
      brands: [
        { brand: "Chromium", version: "152" },
        { brand: "Google Chrome", version: "152" }
      ]
    }),
    true
  );
  assert.equal(
    chromeSilentMidi({
      why: "silent",
      rxCount: 0,
      ua: chrome152Ua,
      brands: [
        { brand: "Chromium", version: "152" },
        { brand: "Microsoft Edge", version: "152" }
      ]
    }),
    false
  );
});

test("stereoCollapse detects mono and left-only collapse across Serial, Parallel, and Split chains", () => {
  const { stereoCollapse } = core;
  const known = {
    10: { name: "StereoCho", by: "zoom", out: "stereo" },
    11: { name: "Comp", by: "file", out: "mono", in: "summed" },
    12: { name: "DirtBox", by: "file", out: "mono", in: "left" },
    13: { name: "Aurora", by: "measured", out: "stereo", in: "apart" },
    14: { name: "Delay", by: "zoom", knob: 0, label: "P-P", stereo: [1, 1] }
  };
  const empty = [0, 0];

  // Serial: StereoCho -> bypassed DirtBox -> active Comp -> active DirtBox
  const serial = stereoCollapse([[1, 10], [0, 12], [1, 11], [1, 12], empty, empty], { known });
  assert.deepEqual([...serial.keys()], [2], "bypassed slot passes stereo; only the first mono collapse warns");
  assert.equal(serial.get(2).kind, "mono");
  assert.equal(serial.get(2).from, "StereoCho");

  // Left-only input drops right channel
  const leftHit = stereoCollapse([[1, 14, 1], [1, 12], empty, empty, empty, empty], { known });
  assert.equal(leftHit.get(1).kind, "left");
  assert.match(leftHit.get(1).text, /drops the right channel/);
  assert.equal(stereoCollapse([[1, 14, 0], [1, 12], empty, empty, empty, empty], { known }).size, 0, "mono P-P=0");

  // Unknown effect in between clears width so we never guess
  const withUnknown = stereoCollapse([[1, 10], [1, 999], [1, 11], empty, empty, empty], { known });
  assert.equal(withUnknown.size, 0);

  // Parallel (mode=1): PRE mono -> Bus A Aurora (stereo) / Bus B Comp (mono) -> POST DirtBox collapses Bus A!
  const par = stereoCollapse([[1, 11], [1, 13], [1, 11], [1, 12], empty, empty], {
    known,
    mode: 1,
    zones: [0, 1, 2, 3, 3, 3]
  });
  assert.deepEqual([...par.keys()], [3]);
  assert.equal(par.get(3).from, "Aurora");
  assert.equal(par.get(3).kind, "left");

  // Muting Bus A removes stereo from MIX, so POST DirtBox no longer collapses stereo
  const parMuted = stereoCollapse([[1, 11], [1, 13], [1, 11], [1, 12], empty, empty], {
    known,
    mode: 1,
    zones: [0, 1, 2, 3, 3, 3],
    muteA: 1
  });
  assert.equal(parMuted.size, 0);

  // Split (mode=2): stereo input splits L -> Bus A and R -> Bus B (mono per bus, so mono DirtBox in Bus A is fine!),
  // while Split output (outMode=2) makes MIX stereo, so mono Comp in POST warns
  const split = stereoCollapse([[1, 12], [1, 11], [1, 11], empty, empty, empty], {
    known,
    mode: 2,
    zones: [1, 2, 3, 3, 3, 3],
    stereoIn: true,
    outMode: 2
  });
  assert.deepEqual([...split.keys()], [2], "mono effects inside Split buses do not false-warn, POST mono does");

  // What the routing sums by itself is not the effect's doing
  const keys = (fx, opts) => [...stereoCollapse(fx, { known, ...opts }).keys()];
  const chain = [[1, 10], [1, 11], empty, empty, empty, empty];
  assert.deepEqual(keys(chain, { mode: 3, zones: [0, 1, 3, 3, 3, 3] }), [], "Mono Serial sums after PRE");
  assert.deepEqual(keys(chain, { mode: 3, zones: [0, 0, 3, 3, 3, 3] }), [1], "and not before it");
  assert.deepEqual(keys(chain, { mode: 1, zones: [1, 3, 3, 3, 3, 3], outMode: 1 }), [], "a Mono Output sums at MIX");
  assert.deepEqual(keys(chain, { mode: 1, zones: [1, 3, 3, 3, 3, 3], outMode: 2, muteB: 1 }), []);
  // Empty buses pass PRE on: it is named once
  assert.equal(stereoCollapse(chain, { known, mode: 1, zones: [0, 3, 3, 3, 3, 3] }).get(1).from, "StereoCho");
});

test("a time knob as a note: its own positions, or milliseconds from the tempo", () => {
  const notes = [
    ["1/32", 1 / 8],
    ["1/16", 1 / 4],
    ["1/8", 1 / 2],
    ["1/4", 1],
    ["1/4x2", 2]
  ];
  const own = { fmt: { ms: true, from: 2000, note: 1 }, disp: 1, max: 2002, default: 500 };
  assert.deepEqual(core.noteChoices(own, 120, notes), [
    { label: "1/16", raw: 2000 },
    { label: "1/8", raw: 2001 },
    { label: "1/4", raw: 2002 }
  ]);
  assert.equal(core.noteToFree(own, 2002, 120, notes), 499, "the same 500 ms");
  assert.equal(core.noteToFree(own, 300, 120, notes), 300, "not a note: left alone");
  assert.equal(core.noteToFree({ ...own, fmt: { from: 51, note: 0 }, default: 33 }, 53, 120, notes), 33, "a rate");
  assert.equal(core.noteToFree({ fmt: { from: 1, note: 1 }, default: 0 }, 2, 120, notes), 0, "a Sync knob is off");
  const ms = { fmt: { ms: true, set: true }, disp: 10, max: 990 };
  assert.deepEqual(core.noteChoices(ms, 120, notes), [
    { label: "1/32", raw: 53 },
    { label: "1/16", raw: 115 },
    { label: "1/8", raw: 240 },
    { label: "1/4", raw: 490 },
    { label: "1/4x2", raw: 990 }
  ]);
  assert.equal(core.noteChoices(ms, 60, notes).at(-1).label, "1/4", "2 s does not fit");
  assert.deepEqual(core.noteChoices({ max: 100 }, 120, notes), []);
});

test("the compatibility report: model, firmware, browser and results, nothing else of the user's", () => {
  const ua =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const text = core.compatText(
    { id: 0x58, model: "MS-50G", fw: "3.10", midistomp: null },
    [
      { name: "Current patch", state: "ok", text: "3 of 3 reads" },
      { name: "Stored patches, silently", state: "no", text: "no answer" },
      { name: "Quick effect list", state: "skip", text: "not tried" }
    ],
    ua
  );
  assert.equal(
    text,
    `MultiStomp Studio compatibility report
Pedal: MS-50G, firmware 3.10 (device 0x58)
Browser: Chrome 143, macOS

OK  Current patch: 3 of 3 reads
NO  Stored patches, silently: no answer
-   Quick effect list: not tried`
  );
  assert.match(
    core.compatText({ id: 0x61, model: "MS-70CDR", fw: "M205", midistomp: "2.0.5" }, [], ua),
    /Pedal: MS-70CDR, firmware MIDISTOMP 2\.0\.5 \(device 0x61\)/
  );
  assert.match(core.compatText(null, [], ""), /did not say what it is\nBrowser: unknown browser, unknown system/);
  assert.equal(core.browserName(ua + " Edg/143.0.0.0"), "Edge 143, macOS");
  assert.equal(
    core.browserName("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36"),
    "Chrome 142, Android"
  );
});

test("missing effects: another maker's is named, and a file the user gave fills the gap", () => {
  const others = [
    { name: "Uroboros", gid: 8, fxid: 501, credit: "Marc Fuentes 8FX" },
    { name: "Gooey", gid: 8, fxid: 501, credit: "Matujuice" },
    { name: "SYNX2", gid: 7, fxid: 915, credit: "x/y", url: "https://github.com/x/y" }
  ];
  const two = core.zdlPatchId(8, 501),
    one = core.zdlPatchId(7, 915);
  const plan = core.installPlan([two, one], { others });
  assert.equal(plan[1].name, "SYNX2");
  assert.equal(plan[0].name, "0x" + two.toString(16), "two makers use the number: neither name is claimed");
  assert.deepEqual(
    plan[0].makers.map(o => o.name),
    ["Uroboros", "Gooey"]
  );
  const file = { given: true, name: "Uroboros", id: two };
  const [p] = core.installPlan([two], { others, given: new Map([[two, file]]) });
  assert.deepEqual([p.name, p.how, p.entry], ["Uroboros", "file", file]);
});

test("effect updates: every version told of is real, in order, and the last is the one in dist/", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const text = f => fs.readFileSync(path.join(__dirname, "..", "..", f), "utf8");
  const told = JSON.parse(text("build/effect_changes.json")).effects,
    index = JSON.parse(text("dist/index.json")).effects,
    log = ["CHANGELOG.md", "HANDOFF.md", "docs/STASIS-REVISION.md"].map(text).join(" ").replace(/\s+/g, " ");
  for (const [name, list] of Object.entries(told)) {
    const e = index.find(x => x.name === name);
    assert.ok(e, name + " is in dist/");
    assert.deepEqual(e.changes, list, name + ": run python3 build/dist_index.py");
    assert.equal(list.at(-1).version, e.version, name);
    const versions = list.map(c => +c.version);
    assert.deepEqual(
      versions,
      [...new Set(versions)].sort((a, b) => a - b),
      name
    );
    for (const c of list) {
      assert.ok(c.text && c.text.length <= 160, `${name} ${c.version}: a line, not a story`);
      const inText = log.includes(`${name} ${c.version}`) || log.includes(`Version ${c.version} ${name}`);
      assert.ok(inText || name === "Stasis", `${name} ${c.version} is told in the changelog too`);
    }
  }
  // The effects whose Tempo became Time: the DB agrees that the knob has that name now
  const db = JSON.parse(text("tools/effects_db.json")).custom;
  for (const name of ["Spool", "Spiral", "Hydra"]) {
    assert.ok(told[name].some(c => /^Tempo is now Time/.test(c.knob)));
    assert.ok(db.find(x => x.name === name).params.some(p => p.name === "Time" && p.fmt === "sync_bpm_ms"));
  }
});

/* ---------- What the knobs do ---------- */

const readTools = f =>
  JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", f), "utf8"));

test("a knob's text: the effect's own words, then its kind's, then the usual meaning of the name", () => {
  const help = core.readHelp({
    knobs: {
      "F.B": ["Feedback", "How many repeats."],
      Fdbk: "=F.B",
      Dry: "Level of the dry sound.",
      "Dry:2": ["Dry sound", "ON or OFF."]
    },
    kinds: { Delay: { Tone: "Brightness of the repeats." } },
    effects: {
      CarbonDly: {
        is: "Dark delay.",
        like: "MXR Carbon Copy",
        knobs: { REGEN: ["Regeneration", "=F.B"], "F.B": "Its own words." }
      },
      Neos: { is: "Crunch.", like: "a British combo" }
    }
  });
  const carbon = { name: "CarbonDly", category: "Delay" },
    other = { name: "Somebody's", category: "Delay" };
  const text = (effect, name, max = 100, zoom = true) => (core.knobHelp(help, effect, { name, max }, zoom) || {}).text;
  assert.equal(text(carbon, "F.B"), "Its own words.");
  assert.deepEqual(
    core.knobHelp(help, carbon, { name: "REGEN", max: 100 }, true),
    { name: "Regeneration", text: "Its own words." },
    "borrowed from the effect first"
  );
  assert.deepEqual(core.knobHelp(help, other, { name: "Fdbk", max: 100 }, true), {
    name: "Feedback",
    text: "How many repeats."
  });
  assert.equal(text(other, "TONE"), "Brightness of the repeats.", "case doesn't count");
  assert.equal(
    text(other, "TONE", 100, false),
    undefined,
    "other makers' effects all sit in the Delay group, whatever they are"
  );
  assert.equal(text(other, "Dry", 100), "Level of the dry sound.");
  assert.equal(text(other, "Dry", 1), "ON or OFF.", "two positions are a switch");
  assert.equal(core.knobHelp(help, other, { name: "Slur", max: 10 }, true), null, "nobody has written it");
  assert.equal(core.effectHelp(help, carbon), "Dark delay. Modeled on the MXR Carbon Copy.");
  assert.equal(core.effectHelp(help, { name: "Neos" }), "Crunch. Modeled on a British combo.");
  assert.equal(core.effectHelp(help, { name: "CarbonDly (old 409)" }), "Dark delay. Modeled on the MXR Carbon Copy.");
  assert.equal(core.effectHelp(help, other), "");
});

test("help.json: every effect has a line, every knob a text, and all of them fit the line", () => {
  const file = readTools("help.json"),
    db = readTools("effects_db.json"),
    help = core.readHelp(file);
  // Pitch bends for an expression pedal, which these pedals don't have: what the knobs do isn't known here
  const unknown = /^(Ba)?PDL ?(Pit(ch)?|MnP(it)?)$/;
  const bare = [];
  for (const group of ["stock", "custom", "legacy"])
    for (const e of db[group]) {
      if (!core.effectHelp(help, e)) bare.push(e.name);
      for (const p of e.params)
        if (!core.knobHelp(help, e, p, group === "stock") && !unknown.test(e.name)) bare.push(`${e.name}: ${p.name}`);
    }
  assert.deepEqual(bare, []);
  const said = [];
  const read = rows => {
    for (const v of Object.values(rows || {})) said.push(Array.isArray(v) ? v : ["", v]);
  };
  read(file.knobs);
  Object.values(file.kinds).forEach(read);
  for (const e of Object.values(file.effects)) {
    said.push(["", e.is]);
    read(e.knobs);
    for (const rows of Object.values(e.modes || {})) Object.values(rows).forEach(read);
  }
  assert.ok(said.length > 1000);
  for (const [name, text] of said) {
    assert.ok(name.length <= 22, name);
    if (text.startsWith("=")) continue;
    assert.ok(text.length <= 110, `${text.length} characters: ${text}`);
    assert.match(text, /[.]$/, text);
    assert.doesNotMatch(text, /[–—]| - | {2}/, text);
  }
});

test("Rooms: what it is and what its knobs do follow the mode", () => {
  const help = core.readHelp(readTools("help.json")),
    rooms = readTools("effects_db.json").custom.find(e => e.name === "Rooms"),
    [mode, time, , depth] = rooms.params;
  const names = mode.choices.map(c => {
    const values = [c.value, 55, 45, 45, 50],
      is = core.modeHelp(help, rooms, values);
    assert.equal(is.label, c.label);
    assert.deepEqual(core.knobHelp(help, rooms, mode, false, values), { name: c.label, text: is.is });
    assert.equal(core.knobHelp(help, rooms, time, false, values).text, core.knobHelp(help, rooms, time, false).text);
    return core.knobHelp(help, rooms, depth, false, values).name;
  });
  assert.deepEqual(names, ["Room size", "Crunch", "Resonance", "Cut point", "Wobble", "Ring"]);
  assert.equal(core.modeHelp(help, rooms, [58]).label, "Gate", "a patch from before the six steps");
  assert.match(core.knobHelp(help, rooms, depth, false).text, /Room bigger/, "no values: all the modes at once");
  assert.equal(core.modeHelp(help, { name: "Spool", params: [] }, [0]), null);
  // Every mode that is described is one the effect has
  const db = readTools("effects_db.json");
  for (const [name, e] of Object.entries(readTools("help.json").effects))
    for (const [knob, rows] of Object.entries(e.modes || {}))
      assert.deepEqual(
        Object.keys(rows),
        [...db.custom, ...db.stock]
          .find(x => x.name === name)
          .params.find(p => p.name === knob)
          .choices.map(c => c.label)
      );
});

test("the database shows what the pedal's screen shows (build/value_labels.json)", () => {
  const { labels } = readTools("../build/value_labels.json"),
    db = readTools("effects_db.json");
  const byId = Object.fromEntries([...db.custom, ...db.stock].map(e => [e.id, e]));
  let knobs = 0;
  for (const [key, rows] of Object.entries(labels))
    for (const [i, l] of Object.entries(rows)) {
      const e = byId[key.split("|").pop()],
        p = e.params[i];
      assert.deepEqual([p.name, p.max], [l.name, l.max], key);
      if (l.names) assert.equal(l.names.length, l.max + 1, key);
      if (l.list)
        assert.deepEqual(
          p.choices.map(c => [c.label, c.value]),
          l.names.map((n, v) => [n, v]),
          key
        );
      else if (l.names) assert.deepEqual(p.fmt, { names: l.names }, key);
      if (l.runs) assert.deepEqual(p.fmt, { runs: l.runs }, key);
      if (l.fmt) assert.deepEqual(p.fmt, l.fmt, key);
      if (l.disp) assert.equal(p.disp, l.disp, key);
      knobs++;
    }
  assert.ok(knobs > 280);
  const knob = (effect, name) => db.stock.find(e => e.name === effect).params.find(p => p.name.trim() === name);
  assert.equal(knob("SpaceHole", "Low").disp, -100);
  assert.deepEqual(
    knob("DuoPhase", "Link").choices.map(c => c.label),
    ["Seri", "Para", "STR"]
  );
});

test("a typed value finds the knob's position as the pedal shows it", () => {
  const fs = require("node:fs"),
    path = require("node:path"),
    text = f => fs.readFileSync(path.join(__dirname, "..", "..", f), "utf8");
  const db = JSON.parse(text("tools/effects_db.json")),
    knob = (effect, name) =>
      [...db.stock, ...db.custom].find(e => e.name === effect).params.find(p => p.name.trim() === name),
    engine = require("node:vm").createContext({}),
    page = text("tools/patch_editor.html"),
    cut = page.slice(page.indexOf("function syncBpmMsToMs("), page.indexOf("function makeKnob("));
  require("node:vm").runInContext(cut, engine);
  const reads = (p, raw) => core.valueText(p, raw, engine.formatKnobVal);
  const type = (p, t, now = p.default) => {
    const raw = core.typedValue(p, t, now, engine.formatKnobVal);
    return raw == null ? null : reads(p, raw);
  };
  const time = knob("Delay", "Time");
  assert.equal(type(time, "470"), "470 ms");
  assert.equal(type(time, " 1.2 S "), "1200 ms");
  assert.equal(type(time, "1,2s"), "1200 ms", "a comma is a decimal point too");
  assert.equal(type(time, "1/8."), "1/8.");
  assert.equal(type(time, "99999"), "4000 ms", "past the end is the end");
  assert.equal(type(knob("SpaceHole", "Low"), "-37"), "-37");
  assert.equal(type(knob("SpaceHole", "Low"), "−37"), "-37", "a typographic minus");
  const mix = knob("Delay", "Mix");
  assert.equal(type(mix, "33.4"), "33");
  assert.equal(type(mix, "80%"), "80");
  for (const junk of ["", "  ", "loud", "1/8", "-", "12 parsecs"]) assert.equal(type(mix, junk), null, junk);
  const spool = knob("Spool", "Time");
  assert.equal(type(spool, "sync"), "SYNC");
  assert.equal(type(spool, "120", 0), "120 BPM", "from SYNC, the nearest unit");
  assert.equal(type(spool, "350 ms", 0), "350 ms");
  assert.match(type(spool, "120", 230), / ms$/, "in the unit the knob shows now");
  // whatever a knob shows can be typed back, at every position of every knob
  for (const e of [...db.stock, ...db.custom])
    for (const p of e.params)
      for (const raw of [0, 1, Math.floor((p.max || 100) / 2), p.max || 100]) {
        const got = core.typedValue(p, reads(p, raw), raw, engine.formatKnobVal);
        assert.equal(got == null ? null : reads(p, got), reads(p, raw), `${e.name} ${p.name} ${raw}`);
      }
});

test("Save as offers the nearest empty place, and calls nothing empty that has not been read", () => {
  const full = { fx: [[1, 5]] },
    empty = { fx: [[0, 0]] },
    lib = [empty, full, full, full, null, empty, { unmapped: true, fx: [] }, empty];
  assert.equal(core.nearestEmpty(lib, 3), 5);
  assert.equal(core.nearestEmpty(lib, 1), 0);
  assert.equal(core.nearestEmpty(lib, 6), 7, "of two as near, the later one");
  assert.equal(core.nearestEmpty(lib, 5), 7, "not the one being edited");
  assert.equal(core.nearestEmpty(lib, null), 0, "the pedal has not said where it is");
  assert.equal(core.nearestEmpty(lib, 3, 5), 0, "within the places the pedal has");
  assert.equal(core.nearestEmpty([full, null], 0), null);
});

test("an effect is found by its name, then by the real device, then by its sound", () => {
  const db = JSON.parse(
      require("node:fs").readFileSync(require("node:path").join(__dirname, "../effects_db.json"), "utf8")
    ),
    help = core.readHelp(
      JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "../help.json"), "utf8"))
    );
  const find = q =>
    [...db.stock, ...db.custom]
      .map(e => {
        const own = help.effects.get(core.effectHelpKey(e.name)) || {};
        return { name: e.name.trim(), hit: core.effectMatch(q, { name: e.name, group: e.category, ...own }) };
      })
      .filter(x => x.hit)
      .sort((a, b) => a.hit.rank - b.hit.rank);
  assert.equal(find("carbon copy")[0].name, "CarbonDly");
  assert.equal(find("carbon copy")[0].hit.why, "MXR Carbon Copy");
  assert.ok(
    find("dd20").some(x => x.name === "SmoothDly"),
    "DD-20 without its dash"
  );
  assert.ok(find("strymon timeline").length > 2);
  assert.equal(find("plate")[0].name, "Plate");
  assert.equal(find("plate")[0].hit.why, "", "a name needs no reason");
  assert.equal(find("delay")[0].name, "Delay");
  assert.ok(
    find("wobble").length > 0 && find("wobble").every(x => x.hit.rank < 4 || x.hit.why),
    "by its sound, with the sentence"
  );
  assert.ok(!find("wobble").some(x => x.name === "Detune"), "without wobble is not wobble");
  assert.deepEqual(find("ділей"), []);
  assert.deepEqual(
    find("-"),
    find("-").filter(x => x.name.includes("-"))
  );
});

test("a patch is found by the effects in it, and says which", () => {
  const fx = [{ name: "Detune" }, { name: "CarbonDly", like: "MXR Carbon Copy" }, { name: "TapeEcho3" }],
    find = q => core.patchMatch(q, 7, "Shoegaze", fx);
  assert.deepEqual(find("shoe"), { why: [] });
  assert.deepEqual(find("7"), { why: [] });
  assert.equal(find("3"), null, "a number is the patch's number");
  assert.deepEqual(find("detune"), { why: ["Detune"] });
  assert.deepEqual(find("carbon copy"), { why: ["CarbonDly"] });
  assert.deepEqual(find("detune mxr"), { why: ["Detune", "CarbonDly"] });
  assert.equal(find("detune plate"), null);
  assert.equal(core.patchMatch("hall", 1, "x", []), null);
});

test("loudness is worked out from the pedal's histogram as its own page does", () => {
  const hist = o => {
    const h = new Array(704).fill(0);
    for (const [l, n] of Object.entries(o)) h[Math.floor((+l + 70) * 10 + 1e-6)] = n;
    return h;
  };
  const steady = core.loudness(hist({ "-20": 100 }));
  assert.ok(Math.abs(steady.lufs + 20) <= 0.1);
  assert.equal(steady.seconds, 10);
  assert.ok(Math.abs(core.loudness(hist({ "-20": 100, "-55": 300 })).lufs + 20) <= 0.1, "a fading tail is gated out");
  assert.equal(core.loudness(hist({})), null);
});

test("two sides of a comparison come to the loudness of the quieter one", () => {
  const side = (lufs, master = 100) => ({ lufs, master, right: master });
  let l = core.sameLevel(side(-24), side(-21.6));
  assert.ok(Math.abs(l.diff - 2.4) < 1e-9);
  assert.deepEqual([l.stored.play, l.edited.play, l.edited.base], [100, 76, 100]);
  l = core.sameLevel(side(-20, 80), side(-26, 120));
  assert.deepEqual([l.stored.play, l.edited.play], [40, 120], "from the Master each was measured with");
  l = core.sameLevel(side(-20, 73), side(-20, 73), () => 72);
  assert.deepEqual([l.stored.play, l.edited.play], [73, 73], "one that stays is not rounded to what can be set");
  assert.deepEqual(core.histSince([3, 5, 2], [1, 5, 0]), [2, 0, 2]);
  assert.equal(core.histSince([0, 1], [4, 1]), null, "the pedal began to count anew");
});

test("Master brings the patches to the loudest level all of them reach, or to one of them", () => {
  const row = (lufs, master = 100, use = true) => ({ lufs, master, use });
  let p = core.levelPlan([row(-20), row(-26), row(-14)]);
  assert.ok(Math.abs(p.target - (-26 + 3.52)) < 0.01);
  assert.deepEqual(
    p.rows.map(r => r.want),
    [75, 150, 38]
  );
  // Measured with another Master: the patch itself is louder than it sounded
  p = core.levelPlan([row(-20), row(-26, 50)]);
  assert.ok(Math.abs(p.rows[1].level + 19.98) < 0.01);
  // Left out, a very quiet patch does not hold the others down
  p = core.levelPlan([row(-20), row(-45, 100, false), row(-21)]);
  assert.ok(p.target > -18);
  p = core.levelPlan([row(-20), row(-30)], 0);
  assert.equal(p.rows[0].want, 100);
  assert.equal(p.rows[1].want, 150);
  assert.ok(Math.abs(p.rows[1].short - 6.48) < 0.01, "what 150 does not reach is said");
  assert.equal(core.levelPlan([row(null), row(-20)]).rows[0].want, null);
  assert.equal(
    core.levelPlan([row(-20, 0), row(-20)]).rows[0].want,
    null,
    "a silenced patch says nothing of its level"
  );
});

test("a line of Restore says what would come back", () => {
  const fxs = {
      5: {
        name: "Delay",
        params: [
          { name: "Time", max: 100 },
          { name: "Mix", max: 100 }
        ]
      },
      6: { name: "Hall", params: [{ name: "Mix", max: 100 }] }
    },
    effectOf = id => fxs[id] || null,
    slot = (id, ...v) => [1, id, ...v, ...Array(9 - v.length).fill(0)],
    make = (name, ...fx) => ({ name, tempo: 120, fx: [...fx, ...Array(6 - fx.length).fill(slot(0))] }),
    row = (there, mine) => core.restoreRow(there, mine, there && core.diffPatches(there, mine, { effectOf }), effectOf);
  const mine = make("Night", slot(5, 40, 30), slot(6, 20));
  let r = row(make("Night", slot(5, 60, 30), slot(6, 20)), mine);
  assert.equal(r.renamed, false);
  assert.equal(r.text, "Same effects, other settings: 1 knob");
  assert.deepEqual(r.lines, ["Slot 1, Delay, Time: 60 → 40"]);
  r = row(make("Junk", slot(6, 20)), mine);
  assert.deepEqual([r.renamed, r.was, r.name, r.text], [true, "Junk", "Night", "Hall → Delay, Hall"]);
  assert.deepEqual(r.lines, ["Name: Junk → Night", "Slot 1: Hall → Delay", "Slot 2: Empty → Hall"]);
  assert.equal(row(make("Day", slot(5, 40, 30), slot(6, 20)), mine).text, "Only the name");
  assert.match(row(mine, mine).text, /MIDISTOMP/, "alike in effects and knobs: what differs is where the slots sit");
  const alike = core.diffPatches(make("Night", slot(6, 2)), make("Night", slot(6, 4)), {
    effectOf,
    formatKnobVal: () => "2 R"
  });
  assert.deepEqual([alike.rows[0].changes[0].a, alike.rows[0].changes[0].b], ["2 R (2)", "2 R (4)"]);
  assert.equal(row(null, mine).text, "Not read on the pedal. In the file: Delay, Hall");
});
