/* Editor shell: the logic that needs no page. Patch files, blocks, the patch diff and file routing live
   here as plain functions, so they run the same in the browser and under node:test. Nothing in this file
   touches the DOM, MIDI or storage; what it needs from the engine is passed in. */
(function (root) {
  "use strict";

  const PATCH_BYTES = 146;
  const PEDAL_THEMES = { 0x61: "ms70cdr", 0x58: "ms50g", 0x5f: "ms60b" };
  const DEFAULT_THEME = "ms70cdr";

  // What a dropped file is, by its extension, and where the editor already imports that kind.
  const DROP_KINDS = [
    { key: "patch", re: /\.(syx|70cdr|50g|60b)$/i, input: "impsyx", tab: "grid", label: "patch" },
    { key: "zdl", re: /\.zdl$/i, input: "fxFile", tab: "effects", label: ".ZDL effect" },
    { key: "nam", re: /\.nam$/i, input: "fxNamFile", tab: "effects", mode: "nam", label: "NAM capture" },
    { key: "cab", re: /\.wav$/i, input: "fxCabFile", tab: "effects", mode: "nam", label: "cabinet" }
  ];

  const isHexByte = c =>
    c === 0x20 ||
    c === 0x09 ||
    c === 0x0a ||
    c === 0x0d ||
    c === 0x2c ||
    (c >= 0x30 && c <= 0x39) ||
    (c >= 0x41 && c <= 0x46) ||
    (c >= 0x61 && c <= 0x66);

  // A .syx holds the bytes themselves; the patch-sharing formats (.70cdr / .50g / .60b) hold the same dump
  // written out as hex digits. A file that is nothing but hex digits and separators is the second kind.
  function isHexText(bytes) {
    if (!bytes || !bytes.length || bytes.length === PATCH_BYTES) return false;
    for (let i = 0; i < bytes.length; i++) if (!isHexByte(bytes[i])) return false;
    return true;
  }
  function hexTextToBytes(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x2c) hex += String.fromCharCode(c);
    }
    const out = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  // Every patch dump in a file: one for a patch file, many for a bank backup. Anything else is skipped.
  // wide: the engine's ms60bWide, for the MS-60B's 105-byte ones.
  function patchesFromBytes(bytes, wide = null) {
    const b = isHexText(bytes) ? hexTextToBytes(bytes) : bytes,
      out = [];
    for (let i = 0; i < b.length;) {
      if (b[i] !== 0xf0) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < b.length && b[j] !== 0xf7) j++;
      if (j < b.length && j - i + 1 === PATCH_BYTES && b[i + 1] === 0x52 && b[i + 4] === 0x28)
        out.push(Array.from(b.slice(i, j + 1)));
      else if (wide && j - i + 1 === 105 && b[i + 1] === 0x52 && b[i + 3] === 0x5f && b[i + 4] === 0x28)
        out.push(wide(Array.from(b.slice(i, j + 1))));
      i = j + 1;
    }
    return out;
  }

  // Sort file names into the kinds the editor imports. Returns [{kind, indexes}] in DROP_KINDS order and
  // the indexes nothing claims.
  function classifyFiles(names) {
    const groups = [],
      unknown = [];
    names.forEach((name, i) => {
      const kind = DROP_KINDS.find(k => k.re.test(name));
      if (!kind) {
        unknown.push(i);
        return;
      }
      let g = groups.find(x => x.kind === kind);
      if (!g) {
        g = { kind, indexes: [] };
        groups.push(g);
      }
      g.indexes.push(i);
    });
    groups.sort((a, b) => DROP_KINDS.indexOf(a.kind) - DROP_KINDS.indexOf(b.kind));
    return { groups, unknown };
  }

  // A block is one slot as dialed in: {id, on, values[9]} plus a name for a favorite.
  const validBlock = b => !!b && Number.isFinite(b.id) && b.id > 0 && Array.isArray(b.values);
  const sameBlock = (a, b) =>
    !!a &&
    !!b &&
    a.id === b.id &&
    (a.on ? 1 : 0) === (b.on ? 1 : 0) &&
    a.values.length === b.values.length &&
    a.values.every((v, k) => v === b.values[k]);

  // A favorite is a named block, or a named piece of a chain: {name, key, blocks: [block, ...]} in slot order.
  const favoriteBlocks = f => (f && Array.isArray(f.blocks) ? f.blocks : validBlock(f) ? [f] : []);
  const favoriteOf = blocks => (blocks.length > 1 ? { blocks } : blocks.length ? { ...blocks[0] } : null);
  const validFavorite = f =>
    !!f &&
    typeof f.name === "string" &&
    (Array.isArray(f.blocks)
      ? f.blocks.length > 1 && f.blocks.length <= 6 && f.blocks.every(validBlock)
      : validBlock(f));
  function sameFavorite(a, b) {
    const x = favoriteBlocks(a),
      y = favoriteBlocks(b);
    return x.length > 0 && x.length === y.length && x.every((v, k) => sameBlock(v, y[k]));
  }

  const clonePatch = p => (p ? { name: p.name || "", tempo: p.tempo, fx: p.fx.map(f => Array.from(f)) } : null);

  // How a knob value reads on the pedal: a choice's label, else the engine's formatter, else the number.
  function valueText(param, value, formatKnobVal) {
    if (param && param.choices && param.choices.length > 1) {
      const c =
        param.choices.find(c => value >= c.from && value <= c.to) ||
        param.choices.find(c => c.was && value >= c.was[0] && value <= c.was[1]);
      if (c) return c.label;
    }
    return param && typeof formatKnobVal === "function"
      ? formatKnobVal(value, param.disp | 0, param.fmt || null, param.minMs || 10)
      : String(value);
  }

  // The knob's own starting position, or null: the CAB knob of Zoom's amps has a number there that is no position
  const defaultOf = p => ((p.default ?? 0) <= (p.max || 100) ? (p.default ?? 0) : null);

  // What someone typed for a knob ("470", "1.2 s", "1/8.", "off") as its stored value, or null when it says
  // nothing about this knob. The pedal's own words come first; a number goes to the nearest position, so one past
  // the end is the end. Without a unit it is in the unit the knob shows at `now`.
  const UNITS = {
    ms: ["ms", 1],
    s: ["ms", 1000],
    sec: ["ms", 1000],
    hz: ["hz", 1],
    khz: ["hz", 1000],
    bpm: ["bpm", 1]
  };
  function readNumber(text) {
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z]*)$/.exec(text);
    if (!m) return null;
    const [unit, times] = m[2] ? UNITS[m[2]] || [m[2], 1] : ["", 1];
    return { unit, value: parseFloat(m[1]) * times };
  }
  function typedValue(param, typed, now, formatKnobVal) {
    const plain = s => s.toLowerCase().replace(/\s+/g, "").replace(/[−–]/g, "-").replace(",", ".");
    const text = plain(String(typed));
    if (!text) return null;
    const max = param.max || 100;
    const all = Array.from({ length: max + 1 }, (_, raw) => ({
      raw,
      text: plain(valueText(param, raw, formatKnobVal))
    }));
    const nearest = (list, far) => {
      let best = null;
      for (const x of list) {
        const d = [far(x), Math.abs(x.raw - now)]; // several positions that read the same: the one next to the knob
        if (!best || d[0] < best.d[0] || (d[0] === best.d[0] && d[1] < best.d[1])) best = { raw: x.raw, d };
      }
      return best && best.raw;
    };
    const same = all.filter(x => x.text === text);
    if (same.length) return nearest(same, () => 0);
    const want = readNumber(text.replace(/%$/, ""));
    if (!want) return null;
    const numbers = all.map(x => ({ raw: x.raw, number: readNumber(x.text) })).filter(x => x.number);
    const units = new Set(numbers.map(x => x.number.unit));
    if (!want.unit && !units.has("")) {
      const here = numbers.find(x => x.raw === now) || nearestTo(numbers, now);
      if (!here) return null;
      want.unit = here.number.unit;
    }
    return nearest(
      numbers.filter(x => x.number.unit === want.unit),
      x => Math.abs(x.number.value - want.value)
    );
  }
  const nearestTo = (list, raw) =>
    list.reduce((a, x) => (!a || Math.abs(x.raw - raw) < Math.abs(a.raw - raw) ? x : a), null);

  /* ---------- What the knobs do (tools/help.json) ---------- */

  // The pedal writes one knob many ways (F.B, Fdbk, "DCY A"): case, spaces and punctuation don't count.
  // "Dry:2" is Dry where it has two positions, a switch and not a level.
  const helpKey = name =>
    String(name)
      .toUpperCase()
      .replace(/[^A-Z0-9:]/g, "");
  // "Spool (old 409)" and "NAMLite — capture 3" are Spool and NAMLite
  const effectHelpKey = name => String(name).split(/ [(—]/)[0].trim().toUpperCase();

  // The file as maps by those keys. An entry is "text" or ["Full name", "text"]; "=Level" is Level's text.
  function readHelp(file) {
    const table = (rows, general) => {
      const map = new Map(
        Object.entries(rows || {}).map(([k, v]) => [
          helpKey(k),
          Array.isArray(v) ? { name: v[0], text: v[1] } : { text: v }
        ])
      );
      for (const entry of map.values())
        if (entry.text.startsWith("=")) {
          const from = map.get(helpKey(entry.text.slice(1))) || (general && general.get(helpKey(entry.text.slice(1))));
          entry.text = from ? from.text : "";
          if (!entry.name && from && from.name) entry.name = from.name;
        }
      return map;
    };
    const knobs = table(file.knobs);
    return {
      knobs,
      kinds: new Map(Object.entries(file.kinds || {}).map(([k, rows]) => [k, table(rows, knobs)])),
      effects: new Map(
        Object.entries(file.effects || {}).map(([k, e]) => [
          effectHelpKey(k),
          { is: e.is || "", like: e.like || "", knobs: table(e.knobs, knobs), modes: readModes(e.modes) }
        ])
      )
    };
    // "modes": { "Mode": { "Gate": { "is": "...", "Depth": "..." } } }: what the effect is, and what its knobs do,
    // while its knob Mode stands at Gate
    function readModes(modes) {
      const by = Object.keys(modes || {})[0];
      if (!by) return null;
      return {
        by: helpKey(by),
        at: new Map(
          Object.entries(modes[by]).map(([label, { is, ...rows }]) => [label, { label, is, knobs: table(rows, knobs) }])
        )
      };
    }
  }

  // The mode an effect stands in, for one whose knobs change with it: { label, is, knobs, by }, else null.
  // `values`: its knobs, in their order.
  function modeHelp(help, effect, values) {
    const own = help.effects.get(effectHelpKey(effect.name)),
      modes = own && own.modes,
      i = modes && values ? effect.params.findIndex(p => helpKey(p.name) === modes.by) : -1;
    const at = i < 0 ? null : modes.at.get(valueText(effect.params[i], values[i] | 0, null));
    return at ? { ...at, by: modes.by } : null;
  }

  // What this knob does: { name, text }, or null where nobody has written it. The effect's own words come first,
  // then the usual meaning in its kind of effect (Zoom's only: the others all sit in the Delay group), then the
  // usual meaning of the name. With `values` the mode it stands in goes before them all.
  function knobHelp(help, effect, param, zoom, values = null) {
    const own = help.effects.get(effectHelpKey(effect.name)),
      mode = modeHelp(help, effect, values),
      key = helpKey(param.name),
      keys = [key + ":" + ((param.max | 0) + 1), key];
    if (mode && mode.by === key) return { name: mode.label, text: mode.is };
    for (const group of [mode && mode.knobs, own && own.knobs, zoom && help.kinds.get(effect.category), help.knobs])
      for (const k of keys) {
        const entry = group && group.get(k);
        if (entry && entry.text) return { name: entry.name || String(param.name).trim(), text: entry.text };
      }
    return null;
  }

  /* ---------- Search by what is inside (search.js) ---------- */

  const squeeze = word => word.replace(/[^a-z0-9]/g, ""); // "DD-20" and "dd20" are one word
  const wordsOf = text =>
    (text || "")
      .toLowerCase()
      .split(/[\s/(),.;:]+/)
      .map(squeeze)
      .filter(Boolean);
  const termsOf = query => query.toLowerCase().split(/\s+/).filter(Boolean);
  const begins = (words, term) => {
    const t = squeeze(term);
    return !!t && words.some(w => w.startsWith(t));
  };
  // An effect for a search: { rank, why }, or null. The name comes first (0 begins with it, 1 holds it, 2 with its
  // group), then the real device (3), then the sentence about its sound (4); `why` is what to show of the last two.
  function effectMatch(query, { name = "", group = "", like = "", is = "" }) {
    const q = query.trim().toLowerCase(),
      own = name.trim().toLowerCase();
    if (!q) return { rank: 0, why: "" };
    if (own.startsWith(q)) return { rank: 0, why: "" };
    if (own.includes(q)) return { rank: 1, why: "" };
    if (`${own} ${group.toLowerCase()}`.includes(q)) return { rank: 2, why: "" };
    const terms = termsOf(q),
      near = [...wordsOf(name), ...wordsOf(group)],
      device = wordsOf(like),
      sound = wordsOf(is.replace(/\b(?:without|no|not)\b[^.,:;]*/gi, " ")); // "without wobble" has none
    const inOwn = t => own.includes(t) || begins(near, t);
    if (like && terms.every(t => inOwn(t) || begins(device, t))) return { rank: 3, why: like };
    if (is && terms.every(t => inOwn(t) || begins(device, t) || begins(sound, t))) return { rank: 4, why: is };
    return null;
  }
  // A patch for a search: { why } (the effects that matched), or null. `effects`: [{name, like}] in it. A number
  // alone means the patch of that number, not "TapeEcho3".
  function patchMatch(query, number, name, effects) {
    const q = query.trim().toLowerCase(),
      label = `${number} ${(name || "").trim()}`.toLowerCase();
    if (!q || label.includes(q)) return { why: [] };
    if (/^\d+$/.test(q)) return null;
    const hit = new Set();
    const inEffects = t => {
      const found = effects.filter(e => e.name.toLowerCase().includes(t) || begins(wordsOf(e.like), t));
      found.forEach(e => hit.add(e.name.trim()));
      return found.length > 0;
    };
    // The whole of it as one effect's name first: "HD Hall" is not a patch with an HD Reverb and a Hall
    const whole = effects.filter(e => e.name.toLowerCase().includes(q));
    if (whole.length) return { why: [...new Set(whole.map(e => e.name.trim()))] };
    return termsOf(q).every(t => inEffects(t) || label.includes(t)) ? { why: [...hit] } : null;
  }

  // "Dark, warm analog delay. Modeled on the MXR Carbon Copy."
  function effectHelp(help, effect) {
    const own = help.effects.get(effectHelpKey(effect.name));
    if (!own || !own.is) return "";
    return own.is + (own.like ? ` Modeled on ${/^(an?|the) /.test(own.like) ? "" : "the "}${own.like}.` : "");
  }

  /* ---------- The compatibility report ---------- */

  // "Chrome 143, macOS": enough to tell browsers apart, and no more of the user agent than that
  function browserName(ua) {
    const app = [
      ["Edge", /Edg\/(\d+)/],
      ["Opera", /OPR\/(\d+)/],
      ["Firefox", /Firefox\/(\d+)/],
      ["Chrome", /Chrome\/(\d+)/],
      ["Safari", /Version\/(\d+).*Safari/]
    ].find(([, re]) => re.test(ua));
    const os = [
      ["Android", /Android/],
      ["iOS", /iPhone|iPad/],
      ["Windows", /Windows/],
      ["macOS", /Mac OS X/],
      ["ChromeOS", /CrOS/],
      ["Linux", /Linux/]
    ].find(([, re]) => re.test(ua));
    return `${app ? app[0] + " " + ua.match(app[1])[1] : "unknown browser"}, ${os ? os[0] : "unknown system"}`;
  }
  // What the user copies. pedal: the engine's PEDAL_ID; checks: from its compatChecks.
  function compatText(pedal, checks, ua) {
    const id = pedal
      ? `${pedal.model}, firmware ${pedal.midistomp ? "MIDISTOMP " + pedal.midistomp : pedal.fw || "unknown"} (device 0x${pedal.id.toString(16)})`
      : "did not say what it is";
    const mark = { ok: "OK  ", no: "NO  ", skip: "-   " };
    return [
      "MultiStomp Studio compatibility report",
      `Pedal: ${id}`,
      `Browser: ${browserName(ua)}`,
      "",
      ...checks.map(c => `${mark[c.state]}${c.name}: ${c.text}`)
    ].join("\n");
  }

  /* ---------- A knob's time as a note ---------- */

  // The notes a time or rate knob can be set to: [{label, raw}]. Most of Zoom's effects have positions for
  // them and follow the tempo by themselves (fmt.from); for the rest (fmt.set) the milliseconds are worked
  // out from the tempo. notes: the engine's KNOB_NOTES.
  function noteChoices({ fmt, disp = 0, max } = {}, bpm, notes) {
    if (!fmt || !notes) return [];
    if (fmt.from != null)
      return notes
        .map(([label], i) => ({ label, raw: fmt.from + i - fmt.note }))
        .filter(n => n.raw >= fmt.from && n.raw <= max);
    if (!fmt.set) return [];
    return notes
      .map(([label, beats]) => ({ label, raw: Math.round((beats * 60000) / bpm) - disp }))
      .filter(n => n.raw >= 0 && n.raw <= max);
  }
  // Where the knob goes when it stops being a note: the same length in milliseconds, else its default
  function noteToFree({ fmt, disp = 0, default: dflt = 0 }, raw, bpm, notes) {
    if (fmt.from == null || raw < fmt.from) return raw;
    const note = notes[raw - fmt.from + fmt.note];
    if (fmt.ms && note) return Math.max(0, Math.min(fmt.from - 1, Math.round((note[1] * 60000) / bpm) - disp));
    return dflt < fmt.from ? dflt : 0;
  }

  const RAW_PARAMS = Array.from({ length: 9 }, (_, i) => ({ name: "p" + (i + 1), max: 2047 }));
  const clamp01 = v => Math.max(0, Math.min(1, v));

  // Two patches, slot by slot. `effectOf(id)` returns the effect ({name, params}) or null for an id the
  // editor does not know; `formatKnobVal` is the engine's formatter. Each row is same / empty / changed /
  // added / removed / replaced; a changed row lists what differs, with both positions as 0..1 for drawing and
  // `k`, the knob it is (-1: the switch).
  function diffPatches(a, b, { effectOf = () => null, formatKnobVal = null } = {}) {
    const nameOf = id => {
      if (!id) return "Empty";
      const e = effectOf(id);
      return e ? e.name : "0x" + (id >>> 0).toString(16);
    };
    const rows = [],
      meta = [];
    let slots = 0,
      knobs = 0;
    if ((a.name || "").trim() !== (b.name || "").trim()) meta.push({ name: "Name", a: a.name || "", b: b.name || "" });
    if (Number.isFinite(a.tempo) && Number.isFinite(b.tempo) && a.tempo !== b.tempo)
      meta.push({ name: "Tempo", a: a.tempo + " BPM", b: b.tempo + " BPM" });
    for (let s = 0; s < 6; s++) {
      const fa = a.fx[s] || [],
        fb = b.fx[s] || [],
        ea = fa[1] >>> 0,
        eb = fb[1] >>> 0;
      const row = { slot: s, a: nameOf(ea), b: nameOf(eb), kind: "same", changes: [] };
      if (!ea && !eb) row.kind = "empty";
      else if (ea !== eb) row.kind = !ea ? "added" : !eb ? "removed" : "replaced";
      else {
        if (!!fa[0] !== !!fb[0])
          row.changes.push({ k: -1, name: "On / Off", a: fa[0] ? "On" : "Off", b: fb[0] ? "On" : "Off" });
        const e = effectOf(ea);
        (e ? e.params : RAW_PARAMS).forEach((pd, k) => {
          const va = fa[k + 2] | 0,
            vb = fb[k + 2] | 0;
          if (va === vb) return;
          const max = pd.max || 100,
            ta = valueText(pd, va, formatKnobVal),
            tb = valueText(pd, vb, formatKnobVal);
          // Two stored numbers may read the same (a list's last word stands for all beyond it): show them then
          row.changes.push({
            k,
            name: pd.name,
            a: ta === tb ? `${ta} (${va})` : ta,
            b: ta === tb ? `${tb} (${vb})` : tb,
            pa: clamp01(va / max),
            pb: clamp01(vb / max)
          });
          knobs++;
        });
        if (row.changes.length) row.kind = "changed";
      }
      if (row.kind !== "same" && row.kind !== "empty") slots++;
      rows.push(row);
    }
    return { rows, meta, slots, knobs };
  }

  function diffSummary(d) {
    if (!d.slots && !d.meta.length) return "Identical: same effects, same settings.";
    return [
      d.slots ? `${d.slots} slot${d.slots > 1 ? "s differ" : " differs"}` : "",
      d.knobs ? `${d.knobs} knob${d.knobs > 1 ? "s" : ""}` : "",
      d.meta.map(m => m.name.toLowerCase()).join(" and ")
    ]
      .filter(Boolean)
      .join(" · ");
  }

  /* One line of Restore: the patch on the pedal (null: not read) against the file's. d is diffPatches(there, mine).
     Gives { was, name, renamed, text, lines }: what comes back in a few words, and each difference in full. */
  function restoreRow(there, mine, d, effectOf = () => null) {
    const title = p => ((p && p.name) || "").trim() || "Untitled",
      fxOf = p =>
        p.fx
          .filter(f => f[1])
          .map(f => (effectOf(f[1] >>> 0) || {}).name || "0x" + (f[1] >>> 0).toString(16))
          .join(", ") || "Empty",
      name = title(mine),
      was = title(there);
    if (!d)
      return { was: "", name, renamed: false, text: "Not read on the pedal. In the file: " + fxOf(mine), lines: [] };
    const lines = d.meta.map(m => `${m.name}: ${m.a || "none"} → ${m.b || "none"}`),
      swapped = d.rows.some(r => r.a !== r.b);
    for (const r of d.rows) {
      if (r.a !== r.b) lines.push(`Slot ${r.slot + 1}: ${r.a} → ${r.b}`);
      for (const c of r.changes) lines.push(`Slot ${r.slot + 1}, ${r.b}, ${c.name}: ${c.a} → ${c.b}`);
    }
    let text = "";
    if (swapped) text = `${fxOf(there)} → ${fxOf(mine)}`;
    else if (lines.length)
      text =
        (d.knobs || d.slots ? "Same effects, other settings: " : "Only the ") +
        diffSummary(d).replace(/^\d+ slots? differs? · /, "");
    else text = "Where the slots sit, or a mute, solo or Output of MIDISTOMP";
    return { was, name, renamed: was !== name, text, lines };
  }

  // The look to wear: the one asked for, else the connected pedal's, else the MS-70CDR's.
  function resolvePedalTheme(pref, pedalId) {
    if (pref === "ms70cdr" || pref === "ms50g" || pref === "ms60b") return pref;
    return PEDAL_THEMES[pedalId] || DEFAULT_THEME;
  }

  // The signal chain. In Parallel and Split every slot sits in one of four zones.
  const ZONE_NAMES = ["Pre", "Bus A", "Bus B", "Post"];

  // The occupied slots of zone `z`, in slot order. `fx` is the patch's slots, `zones` one zone per slot.
  function slotsInZone(fx, zones, nSlots, z) {
    const out = [];
    for (let i = 0; i < nSlots; i++) if (fx[i][1] && (zones[i] & 3) === z) out.push(i);
    return out;
  }
  // The first slot with no effect in it, or -1.
  const firstEmptySlot = (fx, nSlots) => fx.findIndex((f, i) => i < nSlots && !f[1]);

  // What a drag carries, from its text: a slot ("S2"), an effect ("FX:123") or a favorite ("FAV:key").
  function parseDrop(text) {
    const t = String(text || "");
    if (t.startsWith("FX:")) return { kind: "effect", id: +t.slice(3) };
    if (t.startsWith("FAV:")) return { kind: "favorite", key: t.slice(4) };
    if (t.startsWith("S")) return { kind: "slot", slot: +t.slice(1) };
    return null;
  }

  // What must be rebuilt when it changes: the effects in the slots and, in the two-bus view, where they sit
  // and what the ROUTE and MIX nodes read. Everything else (selection, bypass, mute) is patched in place.
  function chainStructure({ nSlots, fx, effectOf, twoBus, zones, sendText, mixText }) {
    return JSON.stringify([
      nSlots,
      fx.slice(0, nSlots).map(f => {
        const e = f[1] ? effectOf(f[1]) : null;
        return [f[1], e ? e.name : "", e ? e.cost : 0];
      }),
      twoBus,
      twoBus ? [zones, sendText, mixText] : 0
    ]);
  }

  const WIRE = 'stroke="var(--line-hover)" stroke-width="2.2" stroke-linecap="round"';
  const n1 = v => v.toFixed(1);
  const straight = (x1, x2, y) => `<line x1="${n1(x1)}" y1="${n1(y)}" x2="${n1(x2)}" y2="${n1(y)}" ${WIRE}/>`;

  // Serial: one wire from the IN node's right edge to the OUT node's left edge.
  const serialWire = ({ y, inRight, outLeft }) => straight(inRight, outLeft, y);

  // Parallel / Split: IN to ROUTE, a curve out to each bus and back in to MIX, MIX to OUT. All in the
  // chain body's own coordinates. A muted bus (or the one not soloed) is drawn thin and dashed.
  function splitWires({ mainY, inRight, outLeft, route, mix, busLeft, busRight, busA, busB }) {
    const routeIn = route.left + 2,
      routeOut = route.right - 2,
      mixIn = mix.left + 2,
      mixOut = mix.right - 2;
    const bendL = Math.max(14, (busLeft - routeOut) * 0.5),
      bendR = Math.max(14, (mixIn - busRight) * 0.5);
    const lane = y =>
      `M ${n1(routeOut)} ${n1(mainY)} C ${n1(routeOut + bendL)} ${n1(mainY)}, ${n1(busLeft - bendL)} ${n1(y)}, ${n1(busLeft)} ${n1(y)}` +
      ` L ${n1(busRight)} ${n1(y)} C ${n1(busRight + bendR)} ${n1(y)}, ${n1(mixIn - bendR)} ${n1(mainY)}, ${n1(mixIn)} ${n1(mainY)}`;
    const bus = (b, color) =>
      `<path d="${lane(b.y)}" fill="none" stroke="${color}" stroke-width="${b.muted ? 1.8 : 2.4}" stroke-opacity="${b.muted ? 0.3 : 0.85}" ${b.muted ? 'stroke-dasharray="5 5"' : ""} stroke-linecap="round"/>`;
    return (
      straight(inRight, routeIn, mainY) +
      bus(busA, "var(--cat-reverb)") +
      bus(busB, "var(--cat-delay)") +
      straight(mixOut, outLeft, mainY)
    );
  }

  /* ---------- Chain Randomizer ---------- */

  // What an effect does in a chain. Zoom's own effects say it with their category. This project's effects all
  // sit in one group on the pedal, so their category says nothing: they are listed here by name.
  const ROLE_BY_CATEGORY = {
    Delay: "delay",
    Reverb: "reverb",
    Modulation: "mod",
    Drive: "drive",
    Dynamics: "dynamics",
    Filter: "filter",
    SFX: "sfx",
    Amp: "amp",
    Pedal: "amp"
  };
  const ROLE_BY_NAME = {
    delay: ["Spiral", "Hydra", "Mangle", "Spool", "Chopdly", "GridDly"],
    reverb: ["Galactic", "Rooms", "Horizon", "HorizonL", "Cloud", "Aurora"],
    texture: ["Microlm", "Gyre", "Stasis", "Droplets"],
    pitch: ["Arrakis", "DualShft", "Choral"],
    glitch: ["Dissolve", "Taffy", "Shatter", "S.GN_L", "Scrub"],
    lofi: ["GenLoss", "Oxide", "Deform", "Rewire", "Tonic"],
    drive: ["Scorch", "Dustbox", "Corrupt", "WaveFold", "DirtBox", "Howl"],
    filter: ["Flower", "Carillon", "Chimera", "SyncEQ"],
    mod: ["Sweep", "Breather", "EuGate", "Klang"],
    // Tools, screens and things played from the footswitch: never rolled into a chain
    utility: ["ADSR", "LFO", "Osc", "Loop", "Scope", "Spectrum", "Ring", "Skull", "DubSiren", "LineSel"]
  };
  const NAME_ROLE = {};
  for (const [role, names] of Object.entries(ROLE_BY_NAME)) for (const n of names) NAME_ROLE[n] = role;

  // "utility" is never picked; "other" (an effect this table does not know) only by Chaos.
  function effectRole(e) {
    if (!e) return "utility";
    if (e.namSlot || e.cabSlot) return "utility"; // a capture or a cabinet is chosen, not rolled
    if (NAME_ROLE[e.name]) return NAME_ROLE[e.name];
    if (e.custom) return "other";
    return ROLE_BY_CATEGORY[e.category] || "other";
  }

  // A vibe is a chain recipe: what each slot, in order, may hold. Gain first, space last.
  const VIBES = {
    shoegaze: { label: "Shoegaze", slots: [["drive"], ["mod", "pitch"], ["delay"], ["reverb"], ["reverb", "texture"]] },
    ambient: {
      label: "Ambient",
      slots: [["pitch", "texture"], ["mod", "filter"], ["delay"], ["reverb"], ["texture", "reverb"]]
    },
    lofi: {
      label: "Lo-Fi",
      slots: [["lofi"], ["filter", "mod"], ["delay"], ["lofi", "glitch"], ["reverb"]]
    },
    // Anything anywhere, three to six of them
    chaos: { label: "Chaos", slots: null }
  };
  const CHAOS_ROLES = [
    "delay",
    "reverb",
    "texture",
    "pitch",
    "glitch",
    "lofi",
    "drive",
    "filter",
    "mod",
    "sfx",
    "dynamics",
    "amp",
    "other"
  ];

  // How often a recipe leaves one of its slots empty, and the fewest effects a rolled chain may have
  const EMPTY_CHANCE = 0.3,
    MIN_EFFECTS = 2;

  // A small seedable generator, so a roll can be repeated in a test: returns 0 <= x < 1
  function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Roll a chain. `effects` is what may be used: [{id, name, cost, role}]. `current` is the slots as they
  // are, [{id, cost} | null], and `locked` marks the ones to keep. The result is an effect id (or 0 for
  // empty) per slot, the same id as now where a slot is locked. The total cost never passes `budget`: a
  // slot that nothing affordable fits is left empty, and no effect appears twice. A recipe also leaves
  // some of its slots empty by chance (`emptyChance`, 0 to fill them all).
  function randomChain({
    vibe,
    effects,
    current,
    locked,
    nSlots,
    budget,
    random = Math.random,
    emptyChance = EMPTY_CHANCE
  }) {
    const recipe = (VIBES[vibe] || VIBES.shoegaze).slots;
    const isLocked = i => !!(locked && locked[i]);
    const out = [],
      used = new Set();
    let left = budget,
      lockedEmpty = 0;
    for (let i = 0; i < nSlots; i++) {
      const cur = current[i];
      if (!isLocked(i)) continue;
      if (cur && cur.id) {
        used.add(cur.id);
        left -= cur.cost || 0;
      } else lockedEmpty++;
    }
    const pick = list => list[Math.floor(random() * list.length)];
    const pool = effects.filter(e => e.role !== "utility" && Number.isFinite(e.cost));
    const cheapest = pool.reduce((m, e) => Math.min(m, e.cost), Infinity);
    const open = [];
    for (let i = 0; i < nSlots; i++) if (!isLocked(i)) open.push(i);
    let wanted;
    if (recipe) {
      // A recipe says what may go where, not that every place is taken: each of its slots stays empty with
      // chance `emptyChance`, so rolls come out as chains of two, three, four or five effects. Never fewer
      // than MIN_EFFECTS in the whole chain, counting what the locked slots hold.
      const places = open.filter(i => i < recipe.length);
      wanted = places.filter(() => random() >= emptyChance);
      const need = Math.min(places.length, Math.max(0, MIN_EFFECTS - (nSlots - open.length - lockedEmpty)));
      while (wanted.length < need) {
        const rest = places.filter(i => !wanted.includes(i));
        wanted.push(rest[Math.floor(random() * rest.length)]);
      }
    } else {
      // Chaos decides how many slots to fill
      wanted = open.slice(0, Math.max(0, 3 + Math.floor(random() * 4) - (nSlots - open.length)));
    }
    let toFill = wanted.length;
    for (let i = 0; i < nSlots; i++) {
      if (isLocked(i)) {
        out.push(current[i] && current[i].id ? current[i].id : 0);
        continue;
      }
      if (!wanted.includes(i)) {
        out.push(0);
        continue;
      }
      toFill--;
      const roles = recipe ? recipe[i] : CHAOS_ROLES;
      // Leave room for the slots still to come: each must be able to afford at least the cheapest effect
      const cap = left - (Number.isFinite(cheapest) ? cheapest * toFill : 0);
      let list = pool.filter(e => roles.includes(e.role) && !used.has(e.id) && e.cost <= cap);
      if (!list.length) list = pool.filter(e => roles.includes(e.role) && !used.has(e.id) && e.cost <= left);
      if (!list.length) {
        out.push(0);
        continue;
      }
      const e = pick(list);
      used.add(e.id);
      left -= e.cost;
      out.push(e.id);
    }
    return { slots: out, cost: budget - left };
  }

  /* ---------- MIDI clock ---------- */

  // MIDI clock is 24 ticks to the quarter note. The pedal's tempo range is 40 to 250 BPM.
  const CLOCK_PPQN = 24;
  const clockBpm = bpm => Math.max(40, Math.min(250, Number(bpm) || 120));
  const clockInterval = bpm => 60000 / (clockBpm(bpm) * CLOCK_PPQN);

  // The ticks to hand to the MIDI output now. `next` is when the next tick is due, `now` the current
  // time and `ahead` how far to queue beyond it (the output plays each at its timestamp, so the queue
  // carries the beat while the page's own timers are held back). Returns their times and the new `next`.
  // Each tick is one interval after the one before it, so a tempo change takes effect from the next
  // tick and the beat never drifts. A page that was held back longer than its queue starts again from
  // now instead of firing the ticks it missed in one burst.
  function clockTicks({ next, now, ahead, bpm }) {
    const step = clockInterval(bpm);
    const times = [];
    let t = next;
    if (t < now - step) t = now;
    for (const until = now + ahead; t <= until; t += step) times.push(t);
    return { times, next: t };
  }

  /* ---------- MIDISTOMP: its own SysEx, and the PERFORM entry ----------

     MIDISTOMP answers SysEx under the non-commercial id 7D with the tag "MST" (docs/PERFORM-EDITOR.md has
     the sources). Data bytes are 7-bit; anything wider is packed the Zoom way: groups of seven bytes, each
     led by a byte that carries their top bits, the first byte's in bit 6. */

  const MST_HEAD = [0xf0, 0x7d, 0x4d, 0x53, 0x54];
  const MST = { HELLO: 0x01, MIXER_READ: 0x02, PERFORM_READ: 0x04, PERFORM_WRITE: 0x05 };
  const MST_REPLY = { VERSION: 0x41, STATUS: 0x42, MIXER: 0x43, PERFORM: 0x45, PERFORM_WRITTEN: 0x46 };
  // Feature bits of the hello's status reply, low bit first
  const MST_FEATURES = [
    "cc",
    "clock",
    "midiSettings",
    "tempoHold",
    "looper",
    "mixer",
    "perform",
    "master",
    "kaleido",
    "diag",
    "dsp300"
  ];

  function pack7(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i += 7) {
      let lead = 0;
      const group = [];
      for (let k = 0; k < 7 && i + k < bytes.length; k++) {
        const b = bytes[i + k] & 0xff;
        if (b & 0x80) lead |= 0x40 >> k;
        group.push(b & 0x7f);
      }
      out.push(lead, ...group);
    }
    return out;
  }
  function unpack7(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i += 8) {
      const lead = bytes[i];
      for (let k = 0; k < 7 && i + 1 + k < bytes.length; k++)
        out.push(bytes[i + 1 + k] | (lead & (0x40 >> k) ? 0x80 : 0));
    }
    return out;
  }

  const mstMessage = (command, nonce, ...data) => [...MST_HEAD, command, nonce & 0x7f, ...data, 0xf7];
  // A reply of MIDISTOMP's: {command, nonce, data}, or null for anything else
  function mstParse(bytes) {
    if (!bytes || bytes.length < 8 || bytes[bytes.length - 1] !== 0xf7) return null;
    for (let i = 0; i < MST_HEAD.length; i++) if (bytes[i] !== MST_HEAD[i]) return null;
    return { command: bytes[5], nonce: bytes[6], data: Array.from(bytes).slice(7, -1) };
  }
  // The hello's two replies, read: the version, then the features it has and what it is doing
  function mstVersion(reply) {
    return reply && reply.command === MST_REPLY.VERSION && reply.data.length >= 3
      ? reply.data.slice(0, 3).join(".")
      : null;
  }
  function mstStatus(reply) {
    if (!reply || reply.command !== MST_REPLY.STATUS || reply.data.length < 4) return null;
    const bits = reply.data[0] | (reply.data[1] << 7) | (reply.data[2] << 14);
    const features = {};
    MST_FEATURES.forEach((name, i) => (features[name] = !!(bits & (1 << i))));
    const state = reply.data[3];
    return {
      features,
      known: state !== 0x7f,
      editorMode: state !== 0x7f && !!(state & 1),
      looperBusy: state !== 0x7f && !!(state & 2)
    };
  }

  // The key MIDISTOMP files a patch's MIXER and PERFORM settings under: FNV-1a over the six effect ids and
  // the name, taken from the 122-byte record a patch dump carries. `dump` is the 146-byte SysEx message.
  function mstPatchKey(dump) {
    const rec = unpack7(Array.from(dump).slice(5, -1));
    let h = 2166136261;
    const mix = b => {
      h = Math.imul(h ^ b, 16777619) >>> 0;
    };
    for (let i = 0; i < 6; i++) {
      const b = 18 * i;
      mix(rec[b] & 0xfe);
      mix(rec[b + 1]);
      mix(rec[b + 2]);
      mix(rec[b + 3] & 0x1f);
    }
    for (let i = 111; i < 122; i++) mix(rec[i]);
    return h >>> 0;
  }
  // A MIXER entry as command 02 returns it (19 bytes packed): its key, and its settings as stored
  function mstMixerEntry(packed) {
    const b = unpack7(packed);
    if (b.length < 16) return null;
    return { key: (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0, settings: b.slice(4, 15) };
  }

  /* The PERFORM entry: 208 bytes per patch. Seven controls, each with one target and six moves; six looper
     events, each with one target and one move. */
  const PERFORM_BYTES = 208,
    PERFORM_CHUNK = 14,
    PERFORM_CHUNKS = 15,
    PERFORM_VALID = 0xa5;
  const PERFORM_CONTROLS = [
    { key: "knob1", label: "Knob 1", knob: true },
    { key: "knob2", label: "Knob 2", knob: true },
    { key: "knob3", label: "Knob 3", knob: true },
    { key: "left", label: "Cursor \u25c4" },
    { key: "down", label: "Cursor \u25bc" },
    { key: "right", label: "Cursor \u25ba" },
    { key: "footswitch", label: "Footswitch" }
  ];
  // The six moves of a control, in storage order. Only a knob has the first.
  const PERFORM_MOVES = [
    { key: "turnFollow", gesture: "Turn", label: "Follow", knobOnly: true },
    { key: "pressAction", gesture: "Press", label: "Action" },
    { key: "pressFollow", gesture: "Press", label: "Follow" },
    { key: "holdAction", gesture: "Hold", label: "Action" },
    { key: "holdRelease", gesture: "Hold", label: "Release" },
    { key: "holdFollow", gesture: "Hold", label: "Follow" }
  ];
  const PERFORM_LOOPER = ["Rec start", "Rec end", "Play", "Stop", "Delete", "Loop start"];
  const PERFORM_NEXT = [
    "Now",
    "1 beat",
    "2 beats",
    "4 beats",
    "8 beats",
    "1 bar",
    "2 bars",
    "4 bars",
    "8 bars",
    "16 bars",
    "32 bars"
  ];
  const PERFORM_LAG = [
    "Off",
    "Micro",
    "50 ms",
    "100 ms",
    "500 ms",
    "1 s",
    "1 beat",
    "2 beats",
    "4 beats",
    "8 beats",
    "1 bar",
    "2 bars",
    "4 bars",
    "8 bars",
    "16 bars",
    "32 bars"
  ];
  const NEXT_UNUSED = 31,
    TARGET_NONE = 0xff,
    TARGET_FOOTSWITCH = 0x80;
  // Routing controls by their CC, as the pedal's CC chart names them
  const MIXER_CC = {
    85: "ROUTE XFade",
    86: "MIX XFade",
    87: "Master Level",
    88: "Input Level",
    89: "ROUTE Bus A",
    90: "ROUTE Bus B",
    91: "MIX Bus A",
    92: "MIX Bus B",
    93: "Mode",
    94: "Curve",
    95: "Phase B",
    96: "Input R",
    97: "Master R",
    98: "Output Mode",
    99: "Mute A",
    100: "Mute B",
    101: "Solo"
  };

  // What a target byte points at. Effects are by slot: CC 14 + 10 per slot is on/off, the nine after it
  // the knobs. `paramName(slot, knob)` may name the knob (knob 0..8); without it the knob is numbered.
  function performTarget(byte, paramName) {
    if (byte === TARGET_NONE || byte == null) return { kind: "none", label: "\u2014" };
    if ((byte & 0xf8) === TARGET_FOOTSWITCH) {
      const slot = byte & 7;
      return slot < 6
        ? { kind: "looper", slot, label: `FX${slot + 1} Ftsw` }
        : { kind: "unknown", label: "0x" + byte.toString(16) };
    }
    if (byte >= 14 && byte <= 73) {
      const slot = Math.floor((byte - 14) / 10),
        k = (byte - 14) % 10;
      if (k === 0) return { kind: "onoff", slot, label: `FX${slot + 1} On/Off` };
      const name = paramName ? paramName(slot, k - 1) : null;
      return { kind: "knob", slot, knob: k - 1, label: `FX${slot + 1} ${name || "Knob " + k}` };
    }
    if (MIXER_CC[byte]) return { kind: "mixer", cc: byte, label: MIXER_CC[byte] };
    if (byte < 128) return { kind: "cc", cc: byte, label: "CC " + byte };
    return { kind: "unknown", label: "0x" + byte.toString(16) };
  }

  // A move word: bits 0-15 the value in the target's own units, 16-20 NEXT, 21-24 LAG, 25 EVEN.
  // A move that is not used reads as null.
  function decodeMove(b, at) {
    const w = (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
    const next = (w >>> 16) & 31;
    if (next === NEXT_UNUSED) return null;
    return { value: w & 0xffff, next, lag: (w >>> 21) & 15, even: !!((w >>> 25) & 1) };
  }
  function encodeMove(move, out, at) {
    const w = move
      ? ((move.value & 0xffff) | ((move.next & 31) << 16) | ((move.lag & 15) << 21) | ((move.even ? 1 : 0) << 25)) >>> 0
      : NEXT_UNUSED << 16;
    out[at] = w & 0xff;
    out[at + 1] = (w >>> 8) & 0xff;
    out[at + 2] = (w >>> 16) & 0xff;
    out[at + 3] = (w >>> 24) & 0xff;
  }

  // The 208 bytes as an entry: {valid, cycle, controls[7], looperOn, looper[6]}. `valid` is the mark the
  // pedal's STORE leaves; an entry without it is one the pedal treats as empty.
  function decodePerform(bytes) {
    const b = Array.from(bytes);
    if (b.length < PERFORM_BYTES) return null;
    return {
      valid: b[15] === PERFORM_VALID,
      cycle: b[0],
      controls: PERFORM_CONTROLS.map((c, i) => ({
        key: c.key,
        target: b[1 + i],
        moves: Object.fromEntries(PERFORM_MOVES.map((m, k) => [m.key, decodeMove(b, 16 + (i * 6 + k) * 4)]))
      })),
      looperOn: b[14] === 1,
      looper: PERFORM_LOOPER.map((_, i) => ({ target: b[8 + i], move: decodeMove(b, 184 + i * 4) }))
    };
  }
  // And back. The result always carries the valid mark: an entry written without it would be ignored.
  function encodePerform(entry) {
    const b = new Array(PERFORM_BYTES).fill(0);
    b[0] = Math.max(0, Math.min(32, entry.cycle | 0));
    PERFORM_CONTROLS.forEach((c, i) => {
      const ctl = entry.controls[i] || { target: TARGET_NONE, moves: {} };
      b[1 + i] = ctl.target == null ? TARGET_NONE : ctl.target & 0xff;
      PERFORM_MOVES.forEach((m, k) =>
        encodeMove(m.knobOnly && !c.knob ? null : (ctl.moves || {})[m.key] || null, b, 16 + (i * 6 + k) * 4)
      );
    });
    PERFORM_LOOPER.forEach((_, i) => {
      const ev = entry.looper[i] || { target: TARGET_NONE, move: null };
      b[8 + i] = ev.target == null ? TARGET_NONE : ev.target & 0xff;
      encodeMove(ev.move || null, b, 184 + i * 4);
    });
    b[14] = entry.looperOn ? 1 : 0;
    b[15] = PERFORM_VALID;
    return b;
  }
  // An entry with nothing assigned, as the pedal gives a new patch
  const emptyPerform = () => decodePerform(encodePerform({ cycle: 0, controls: [], looper: [], looperOn: false }));
  // Does the entry do anything at all? An entry without the valid mark is not one: its bytes are whatever
  // was there, and zeros would read as "target CC 0".
  const performInUse = e =>
    !!e && e.valid && (e.controls.some(c => c.target !== TARGET_NONE) || e.looper.some(l => l.target !== TARGET_NONE));

  /* Ready-made assignments for one control. `slots`: the patch's effects as {name, on, params: [{name, max,
     value}]}, null where empty; `mode` and `out` as MIDISTOMP numbers them. Each template is {key, name, hint}
     with a `target` and `moves`, or with `why` it does not fit this patch. A press sets a fixed value, it
     does not toggle: that is why Bar on / off also says when the effect goes off again.
     A Follow lands its NEXT after the Action, so a swell of one bar up starts back after two. */
  const SWELL_TOP = 100;
  // What a swell may raise, best first. Feedback and gain are left out: raised to the top they run away.
  const SWELL_KNOBS = [
    /^(mix|blend|bal|balance|wet|fxlvl|e\.lvl)$/i,
    /^(echo|reverb|verb|swell)$/i,
    /^(level|out|output|vol|volume)$/i
  ];
  function performTemplates({ slots, mode = 0, out = 0 }, controlKey) {
    const next = name => PERFORM_NEXT.indexOf(name),
      lag = name => PERFORM_LAG.indexOf(name),
      move = (value, when = "Now", ramp = "Off") => ({ value, next: next(when), lag: lag(ramp), even: false });
    const used = slots.map((s, slot) => (s ? { ...s, slot } : null)).filter(Boolean);

    let swell = null;
    for (const names of SWELL_KNOBS) {
      for (const s of used) {
        const knob = s.params.slice(0, 9).findIndex(p => {
          const top = Math.min(p.max, SWELL_TOP);
          return names.test(p.name) && top > 1 && p.value <= top * 0.9;
        });
        if (knob >= 0) swell = { s, knob, p: s.params[knob] };
        if (swell) break;
      }
      if (swell) break;
    }
    // An effect that is off now is the one waiting to be switched on; else the last in the chain
    const burst = used.find(s => !s.on) || used[used.length - 1] || null;
    const onOff = burst && {
      target: 14 + burst.slot * 10,
      note: burst.on
        ? `FX${burst.slot + 1} ${burst.name} is on in this patch. Turn it off and save the patch, so it is heard only when you play it in.`
        : ""
    };
    const list = [
      swell
        ? {
            key: "swell",
            name: "Swell",
            hint: `Press: ${swell.p.name} up, then back`,
            target: 15 + swell.s.slot * 10 + swell.knob,
            moves: {
              pressAction: move(Math.min(swell.p.max, SWELL_TOP), "Now", "1 bar"),
              pressFollow: move(swell.p.value, "2 bars", "1 bar")
            }
          }
        : { key: "swell", name: "Swell", why: "No mix, echo or level with room to rise" },
      onOff
        ? {
            key: "momentary",
            name: "Momentary",
            hint: `${burst.name} on while held`,
            ...onOff,
            // Held, the footswitch flips an effect's on/off by itself
            moves: controlKey === "footswitch" ? {} : { holdAction: move(1), holdRelease: move(0) }
          }
        : { key: "momentary", name: "Momentary", why: "No effect in this patch" },
      onOff
        ? {
            key: "bar",
            name: "Bar on / off",
            hint: `${burst.name} on at the bar, for 2 bars`,
            ...onOff,
            moves: { pressAction: move(1, "1 bar"), pressFollow: move(0, "2 bars") }
          }
        : { key: "bar", name: "Bar on / off", why: "No effect in this patch" },
      (mode === 1 || mode === 2) && out !== 2
        ? {
            key: "crossfade",
            name: "Bus crossfade",
            hint: "Press: to bus B. Hold: to A",
            target: 86,
            moves: { pressAction: move(100, "Now", "1 bar"), holdAction: move(0, "Now", "1 bar") }
          }
        : {
            key: "crossfade",
            name: "Bus crossfade",
            why: out === 2 && mode ? "Not with a Split output" : "Needs Parallel or Split"
          }
    ];
    return list;
  }

  // The entry travels fourteen bytes at a time, in fifteen chunks; the last holds its final twelve bytes
  // and two zeros.
  const performChunk = (bytes, k) => {
    const part = Array.from(bytes).slice(k * PERFORM_CHUNK, (k + 1) * PERFORM_CHUNK);
    while (part.length < PERFORM_CHUNK) part.push(0);
    return part;
  };
  const performReadMessage = (nonce, patch, k) => mstMessage(MST.PERFORM_READ, nonce, patch, k);
  const performWriteMessage = (nonce, patch, k, bytes) =>
    mstMessage(MST.PERFORM_WRITE, nonce, patch, k, ...pack7(performChunk(bytes, k)));
  // A read's reply: {patch, k, exists, bytes[14]}, or null when it is not one
  function performReadReply(reply) {
    if (!reply || reply.command !== MST_REPLY.PERFORM || reply.data.length < 19) return null;
    return {
      patch: reply.data[0],
      k: reply.data[1],
      exists: reply.data[2] === 1,
      bytes: unpack7(reply.data.slice(3, 19))
    };
  }
  // Fifteen chunks, in order, back into the 208 bytes
  const performJoin = chunks => chunks.flat().slice(0, PERFORM_BYTES);

  /* ---------- Effects a patch needs and the pedal lacks ---------- */

  // The effect ID a patch stores for a file's group and effect number (the engine's fsPatchId)
  const zdlPatchId = (gid, fxid) =>
    (((fxid & 63) << 17) | (((fxid >> 6) & 1) << 30) | (((fxid >> 7) & 7) << 8) | (gid << 1)) >>> 0;

  // The slots of one patch whose effect is not among `installed` (a Set of effect IDs, or null when the
  // pedal has not been read: then nothing can be called missing)
  function missingInPatch(fx, installed) {
    if (!installed || !fx) return [];
    const out = [];
    fx.forEach((f, slot) => {
      const id = f && f[1] ? f[1] >>> 0 : 0;
      if (id && !installed.has(id)) out.push({ slot, id });
    });
    return out;
  }

  /* The patch being played. The pedal loads a patch with an empty slot where it lacks the effect, so what is missing
     shows only in the stored patch: `stored` is that one's slots, or null when the two can't be compared (unsaved
     changes, or it is not known which patch plays). `dropped` marks the slots the pedal emptied. */
  function missingPlaying(fx, stored, installed) {
    const here = missingInPatch(fx, installed);
    for (const m of missingInPatch(stored, installed))
      if (fx && fx[m.slot] && !fx[m.slot][1]) here.push({ ...m, dropped: true });
    return here.sort((a, b) => a.slot - b.slot);
  }

  // The same over the whole bank: for each missing effect, the patches (0-based) that use it
  function missingInBank(library, installed) {
    const out = new Map();
    if (!installed || !library) return out;
    library.forEach((patch, n) => {
      for (const { id } of missingInPatch(patch && patch.fx, installed)) {
        if (!out.has(id)) out.set(id, []);
        if (!out.get(id).includes(n)) out.get(id).push(n);
      }
    });
    return out;
  }

  /* Where each missing effect can come from. `index` is dist/index.json's list (this project's builds),
     `stock` Zoom's effects by ID, `updater` the effects by ID of the MS-70CDR updater kept in this browser,
     `given` by ID the .ZDL files the user has added, `others` other makers' effects as effects_db.json has them.
       project    in dist/: installed from here, checksum-checked
       file       a file the user gave
       zoom       one of Zoom's, and the kept updater holds it
       updater    one of Zoom's, but no updater is kept yet
       elsewhere  one of Zoom's for another pedal: not in the MS-70CDR's updater
       unknown    none of these: a NAM or cab slot, another maker's effect (`makers`), or an ID nothing here knows
     The first three have an `entry` for the engine's fsInstallMany. */
  const NOT_70CDR_GROUPS = [3, 4, 5, 11, 12, 13, 20, 22]; // drives, amps and pedal effects of the other pedals
  function installPlan(
    ids,
    { index = [], stock = {}, updater = null, given = new Map(), others = [], nameOf = () => null } = {}
  ) {
    const byId = new Map(index.map(e => [zdlPatchId(e.gid, e.fxid), e]));
    return [...new Set(ids.map(id => id >>> 0))].map(id => {
      const entry = byId.get(id);
      if (entry) return { id, name: entry.name || entry.file, how: "project", entry };
      const name = nameOf(id) || "0x" + id.toString(16);
      if (given.has(id)) return { id, name: given.get(id).name, how: "file", entry: given.get(id) };
      if (stock[id]) {
        if (updater && updater.has(id)) return { id, name, how: "zoom", entry: updater.get(id) };
        return { id, name, how: updater || NOT_70CDR_GROUPS.includes((id >> 1) & 31) ? "elsewhere" : "updater" };
      }
      const makers = others.filter(o => zdlPatchId(o.gid, o.fxid) === id);
      return { id, name: makers.length === 1 && !nameOf(id) ? makers[0].name : name, how: "unknown", makers };
    });
  }

  /* ---------- The effect library's cards (tools/shop.json) ---------- */

  // Whether the pedal holds a card's effect: "on", "off", or "unknown" before its effects were read
  const shopStatus = (card, installed) => (!installed ? "unknown" : installed.has(card.id >>> 0) ? "on" : "off");

  /* The cards to show. query: every word must be in the name, the description, what it is modelled on,
     its group or a knob name. group and pack: exact, or "" for all. only: "off" for those the pedal
     lacks, "sample" for those with a sound sample. */
  function shopFilter(cards, { query = "", group = "", pack = "", only = "", installed = null } = {}) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return cards.filter(c => {
      if (group && c.group !== group) return false;
      if (pack && c.pack !== pack) return false;
      if (only === "off" && shopStatus(c, installed) !== "off") return false;
      if (only === "sample" && !c.sample) return false;
      if (!terms.length) return true;
      const hay = [c.name, c.text, c.inspired, c.group, ...(c.knobs || [])].filter(Boolean).join(" ").toLowerCase();
      return terms.every(t => hay.includes(t));
    });
  }

  /* ---------- Stereo or mono (tools/stereo.json) ---------- */

  /* What the badge says of an effect. info: its entry in stereo.json; knobs: its knob values, for the
     effects that have a mono/stereo switch. Null when nothing reliable is known: no badge, not a guess. */
  function stereoBadge(info, knobs = null) {
    if (!info) return null;
    let out = info.out,
      by = "Zoom's effect list";
    if (info.stereo) {
      const v = knobs ? knobs[info.knob] : null;
      if (!Number.isFinite(v)) return { out: "either", text: `Mono or stereo output, set by its ${info.label} knob` };
      out = v >= info.stereo[0] && v <= info.stereo[1] ? "stereo" : "mono";
      by = `set by its ${info.label} knob`;
    }
    if (info.by === "zoom") return { out, text: `${out === "stereo" ? "Stereo" : "Mono"} output (${by})` };
    if (info.in === "apart") return { out, text: "Stereo: left and right go through separately" };
    if (info.in === "left")
      return { out, text: "Mono: its effect sound is made from the left side only, the same on both sides" };
    if (!info.in) return { out, text: out === "stereo" ? "Stereo output" : "Mono: the same sound on both sides" };
    return {
      out,
      text:
        out === "stereo"
          ? "Stereo output, but its effect sound is made from left and right mixed together"
          : "Mono: its effect sound is made from left and right mixed together, the same on both sides"
    };
  }

  /* Traces stereo width through active slots (Serial, Parallel, or Split) and returns a Map of
     slotIndex -> { kind: "mono" | "left", from, text } for every active slot that collapses an
     upstream stereo signal to mono (or drops the right channel via left-only input).
     Bypassed/empty slots pass signal width through; unmeasured effects clear width so we never guess.
     The routing itself also narrows: Mono Serial sums after PRE, a Mono Output sums at MIX, and a Split
     Output sums each bus onto its own side (MIDISTOMP engine.c). */
  function stereoCollapse(
    fx,
    {
      nSlots = 6,
      known = {},
      mode = 0,
      zones = null,
      muteA = 0,
      muteB = 0,
      solo = 0,
      outMode = 0,
      stereoIn = false,
      nameOf = () => null
    } = {}
  ) {
    const out = new Map();
    if (!fx || !known) return out;
    const NONE = { stereo: false, from: null };
    const step = (s, state) => {
      const f = fx[s],
        on = !!(f && f[0]),
        id = f && f[1] ? f[1] >>> 0 : 0;
      if (!on || !id) return state;
      const info = known[id],
        b = stereoBadge(info, f.slice(2));
      if (!b || b.out === "either") return NONE;
      const leftOnly = !!(info && info.in === "left");
      if (state.stereo && (b.out === "mono" || leftOnly)) {
        const kind = leftOnly ? "left" : "mono";
        const text = leftOnly
          ? `Left-input effect after ${state.from}: drops the right channel and outputs mono`
          : `Mono effect after ${state.from}: collapses stereo width to mono`;
        out.set(s, { kind, from: state.from, text });
      }
      if (b.out === "stereo") {
        const label = nameOf(id) || (info && info.name) || `Slot ${s + 1}`;
        return { stereo: true, from: label };
      }
      return NONE;
    };
    const runLane = (slots, initial) => slots.reduce((st, s) => step(s, st), initial);
    const start = stereoIn ? { stereo: true, from: "Stereo input" } : NONE;

    const z = zones || [0, 0, 0, 0, 0, 0];
    if (mode === 3) {
      runLane(slotsInZone(fx, z, nSlots, 0), start);
      const rest = [1, 2, 3].flatMap(zone => slotsInZone(fx, z, nSlots, zone));
      runLane(rest, NONE);
      return out;
    }
    if (mode !== 1 && mode !== 2) {
      const all = Array.from({ length: Math.min(nSlots, fx.length) }, (_, i) => i);
      runLane(all, start);
      return out;
    }

    const preEnd = runLane(slotsInZone(fx, z, nSlots, 0), start);
    const busStart = mode === 2 ? NONE : preEnd;
    const busA = runLane(slotsInZone(fx, z, nSlots, 1), busStart);
    const busB = runLane(slotsInZone(fx, z, nSlots, 2), busStart);
    const aOn = !muteA && solo !== 2,
      bOn = !muteB && solo !== 1;
    let mixEnd = NONE;
    if (outMode === 2) {
      if (aOn && bOn) mixEnd = { stereo: true, from: "Split buses A / B" };
    } else if (outMode !== 1) {
      const wide = [aOn && busA, bOn && busB].filter(b => b && b.stereo);
      // An empty bus passes on what PRE gave it, so both may name the same effect
      if (wide.length) mixEnd = { stereo: true, from: [...new Set(wide.map(b => b.from))].join(" + ") };
    }
    runLane(slotsInZone(fx, z, nSlots, 3), mixEnd);
    return out;
  }

  /* ---------- A patch at a glance (the Patches page's rows) ---------- */

  // The effects of a patch in slot order, how much DSP they take, and whether it is an empty one.
  // info(id) gives {name, cost, cat} for an effect ID, or null for one nothing here knows.
  function patchGlance(patch, info = () => null) {
    const effects = [];
    let cost = 0;
    for (const f of (patch && patch.fx) || []) {
      const id = f && f[1] ? f[1] >>> 0 : 0;
      if (!id) continue;
      const e = info(id) || {};
      effects.push({ id, name: e.name || "0x" + id.toString(16), cat: e.cat || null, on: !!f[0] });
      if (Number.isFinite(e.cost)) cost += e.cost;
    }
    return { effects, cost, empty: !effects.length };
  }

  /* ---------- Even loudness (level.js) ---------- */

  // MIDISTOMP's histogram of a patch's loudness as { lufs, seconds }, or null: how often each 0.1 LU from -70 was
  // played, one count for 100 ms. The integrated loudness of EBU R 128, as the pedal's own page works it out.
  function loudness(hist) {
    const mean = from => {
      let energy = 0,
        count = 0;
      for (let k = from; k < hist.length; k++) {
        energy += 1.1860418129480241e-7 * 1.023292992280754 ** k * hist[k];
        count += hist[k];
      }
      return count ? { lufs: -0.691 + 10 * Math.log10(energy / count), count } : null;
    };
    const all = mean(0);
    if (!all) return null;
    const gated = mean(Math.max(0, Math.floor((all.lufs - 10 + 69.95) * 10) + 1)); // what is 10 LU under the mean is left out
    return gated && { lufs: gated.lufs, seconds: all.count / 10 };
  }
  // What Master each patch needs. rows: [{ lufs, master, use }], master the one it was measured with (100 = as it is,
  // 150 = the most, +3.5 dB). `like`: the row to follow, else the loudest that all of them can reach.
  // Gives { target, rows: [{ level (at Master 100), want, short }] }; short: dB still missing at 150.
  const MASTER_MAX = 150;
  function levelPlan(rows, like = null) {
    const gain = m => 20 * Math.log10(m / 100);
    const level = rows.map(r => (r.lufs == null || !(r.master > 0) ? null : r.lufs - gain(r.master)));
    const used = level.filter((l, k) => l != null && rows[k].use !== false);
    const target =
      like != null && level[like] != null ? rows[like].lufs : used.length ? Math.min(...used) + gain(MASTER_MAX) : null;
    return {
      target,
      rows: level.map(l => {
        if (l == null || target == null) return { level: l, want: null, short: 0 };
        const exact = 100 * 10 ** ((target - l) / 20);
        return {
          level: l,
          want: Math.max(0, Math.min(MASTER_MAX, Math.round(exact))),
          short: Math.max(0, target - l - gain(MASTER_MAX))
        };
      })
    };
  }

  // What the meter counted since `was`: its histogram starts again only with another patch or on the pedal. null
  // when it did start again meanwhile.
  function histSince(hist, was) {
    if (hist.some((n, k) => n < was[k])) return null;
    return hist.map((n, k) => n - was[k]);
  }
  // Two sides of a comparison, each { lufs, master, right }, at the loudness of the quieter one: the louder plays
  // with a lower Master. reach: the Master nearest to a number that can be set. diff: dB that `edited` is louder.
  function sameLevel(stored, edited, reach = m => m) {
    const diff = edited.lufs - stored.lufs;
    const side = (s, over) => {
      const want = Math.round(s.master * 10 ** (-Math.max(0, over) / 20));
      return { base: s.master, right: s.right, play: want === s.master ? want : reach(want) };
    };
    return { diff, stored: side(stored, -diff), edited: side(edited, diff) };
  }

  /* ---------- Stage mode (stage.js) ---------- */

  // The patch to go to from `at`, one way or the other, round the end of the bank. Patches with no effect in
  // them are passed over; one not read yet, or whose effects are not known, is not. null: nowhere to go.
  function stageStep(library, at, dir) {
    const n = library.length,
      from = at == null ? (dir > 0 ? -1 : n) : at;
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n,
        p = library[i];
      if (i !== at && (!p || p.unmapped || !patchGlance(p).empty)) return i;
    }
    return null;
  }
  // The empty patch nearest to `at` (the later one of two as near), or null. One not read yet is not empty.
  function nearestEmpty(library, at, count = library.length) {
    let best = null;
    const from = at == null ? 0 : at;
    for (let i = 0; i < count; i++) {
      const p = library[i];
      if (i === at || !p || p.unmapped || !patchGlance(p).empty) continue;
      if (best == null || Math.abs(i - from) <= Math.abs(best - from)) best = i;
    }
    return best;
  }
  // One more tap: the taps that still count, and the tempo they make (null until there are two)
  function tapTempo(taps, now) {
    const kept = [...taps.filter(t => now - t < 8000), now].slice(-5);
    if (kept.length > 1 && now - kept[kept.length - 2] > 2200) return { taps: [now], bpm: null }; // a new count
    if (kept.length < 2) return { taps: kept, bpm: null };
    const beat = (now - kept[0]) / (kept.length - 1);
    return { taps: kept, bpm: Math.max(40, Math.min(250, Math.round(60000 / beat))) };
  }

  /* ---------- What uses the effects on the pedal ---------- */

  // For each effect ID, the stored patches (0-based) that hold it. `buffer`, the patch being edited, counts
  // as -1: an effect only it uses is not unused.
  function effectUse(library, buffer) {
    const use = new Map();
    const add = (patch, n) => {
      for (const f of (patch && patch.fx) || []) {
        const id = f && f[1] ? f[1] >>> 0 : 0;
        if (!id) continue;
        if (!use.has(id)) use.set(id, []);
        if (!use.get(id).includes(n)) use.get(id).push(n);
      }
    };
    add(buffer, -1);
    (library || []).forEach(add);
    return use;
  }

  // What the editor does on the way in: "reconnect" (the pedal was connected before a reload), "ask" (pedal
  // or demo), "no-midi" (say why there is only a demo), or "" (go on with what is already there)
  function startPlan({ midi, link, connected, demo }) {
    if (!midi) return link ? "" : "no-midi";
    if (connected) return "reconnect";
    return link || demo ? "" : "ask";
  }

  // Chrome 152 has a Web MIDI bug: the Zoom port opens and sending works, but nothing ever arrives
  // (rxCount === 0). Chrome 153 fixed it, so a silent pedal there is the pedal's or the cable's doing.
  function chromeSilentMidi({ why, rxCount, ua = "", brands = null } = {}) {
    if (why !== "silent" || rxCount !== 0) return false;
    if (Array.isArray(brands) && brands.length) {
      if (brands.some(b => b && /^(Microsoft Edge|Opera|Brave|Vivaldi)$/i.test(b.brand))) return false;
      const chrome = brands.find(b => b && b.brand === "Google Chrome");
      if (chrome) return parseInt(chrome.version, 10) === 152;
      return false;
    }
    if (/\b(Edg|OPR|Brave|Vivaldi)\//i.test(ua)) return false;
    const m = String(ua).match(/\bChrome\/(\d+)/);
    return !!m && parseInt(m[1], 10) === 152;
  }

  /* ---------- Pictures of one bit per pixel (painter.js). A picture is w * h values, 1 = lit ---------- */

  // How much of a file's room a picture of so many bytes takes; 100% is only said when it still fits
  function pictureRoom(bytes, room) {
    const fits = bytes <= room,
      percent = Math.ceil((bytes / room) * 100);
    return { fits, percent: fits ? percent : Math.max(101, percent) };
  }

  // The pixels of a straight line, ends included
  function bitLine(x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0),
      dy = -Math.abs(y1 - y0),
      sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1,
      out = [];
    for (let e = dx + dy; ;) {
      out.push([x0, y0]);
      if (x0 === x1 && y0 === y1) return out;
      const twice = 2 * e;
      if (twice >= dy) {
        e += dy;
        x0 += sx;
      }
      if (twice <= dx) {
        e += dx;
        y0 += sy;
      }
    }
  }
  function bitRect(x0, y0, x1, y1) {
    return [
      ...bitLine(x0, y0, x1, y0),
      ...bitLine(x0, y1, x1, y1),
      ...bitLine(x0, y0, x0, y1),
      ...bitLine(x1, y0, x1, y1)
    ];
  }
  // The oval that fills the box between two corners
  function bitOval(x0, y0, x1, y1) {
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2,
      rx = Math.abs(x1 - x0) / 2,
      ry = Math.abs(y1 - y0) / 2,
      steps = Math.max(8, Math.ceil(8 * (rx + ry))),
      seen = new Map();
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps,
        x = Math.round(cx + rx * Math.cos(a)),
        y = Math.round(cy + ry * Math.sin(a));
      seen.set(x + "," + y, [x, y]);
    }
    return [...seen.values()];
  }
  // The area of one shade around a pixel
  function bitArea(bits, w, h, x, y) {
    if (x < 0 || y < 0 || x >= w || y >= h) return [];
    const shade = bits[y * w + x],
      seen = new Uint8Array(w * h),
      todo = [[x, y]],
      out = [];
    while (todo.length) {
      const [a, b] = todo.pop();
      if (a < 0 || b < 0 || a >= w || b >= h || seen[b * w + a] || bits[b * w + a] !== shade) continue;
      seen[b * w + a] = 1;
      out.push([a, b]);
      todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
    }
    return out;
  }
  /* Brightness values (0..255) to lit and dark. The picture's own darkest and lightest parts are first
     stretched to the full span; `brightness` and `contrast` (0..100) change nothing at 50, and `dots`
     (0..100) is how much of each pixel's error goes to its neighbors: 0 is a plain cut, 100 a full dither. */
  function bitsFromGray(gray, w, h, { brightness = 50, contrast = 50, dots = 70 } = {}) {
    const sorted = Float64Array.from(gray).sort(),
      low = sorted[Math.floor((sorted.length - 1) * 0.02)],
      high = sorted[Math.ceil((sorted.length - 1) * 0.98)],
      span = high - low;
    const gain = Math.pow(2, (contrast - 50) / 25),
      shift = (brightness - 50) * 2.55,
      share = dots / 100;
    const v = Float64Array.from(gray, g => {
      const full = span >= 1 ? ((g - low) / span) * 255 : g;
      return Math.max(0, Math.min(255, (full - 127.5) * gain + 127.5 + shift));
    });
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        out[i] = v[i] > 127.5 ? 1 : 0;
        const err = (v[i] - (out[i] ? 255 : 0)) * share;
        if (x + 1 < w) v[i + 1] += (err * 7) / 16;
        if (y + 1 < h) {
          if (x) v[i + w - 1] += (err * 3) / 16;
          v[i + w] += (err * 5) / 16;
          if (x + 1 < w) v[i + w + 1] += err / 16;
        }
      }
    return out;
  }
  // Drawing over a base: 0 leaves the base, 1 lights the pixel, 2 darkens it
  function bitsOver(base, over) {
    return Uint8Array.from(base, (b, i) => (over[i] ? (over[i] === 1 ? 1 : 0) : b));
  }
  function bitsFlip(bits, w) {
    return Uint8Array.from(bits, (_, i) => bits[i - (i % w) + w - 1 - (i % w)]);
  }

  const api = {
    PATCH_BYTES,
    DROP_KINDS,
    isHexText,
    hexTextToBytes,
    patchesFromBytes,
    classifyFiles,
    validBlock,
    sameBlock,
    favoriteBlocks,
    favoriteOf,
    validFavorite,
    sameFavorite,
    clonePatch,
    defaultOf,
    effectHelpKey,
    effectMatch,
    patchMatch,
    typedValue,
    valueText,
    diffPatches,
    diffSummary,
    restoreRow,
    resolvePedalTheme,
    ZONE_NAMES,
    slotsInZone,
    firstEmptySlot,
    parseDrop,
    chainStructure,
    serialWire,
    splitWires,
    VIBES,
    effectRole,
    seededRandom,
    randomChain,
    CLOCK_PPQN,
    clockBpm,
    noteChoices,
    noteToFree,
    readHelp,
    knobHelp,
    modeHelp,
    effectHelp,
    browserName,
    compatText,
    clockInterval,
    clockTicks,
    MST,
    MST_REPLY,
    pack7,
    unpack7,
    mstMessage,
    mstParse,
    mstVersion,
    mstStatus,
    mstPatchKey,
    mstMixerEntry,
    PERFORM_BYTES,
    PERFORM_CHUNKS,
    PERFORM_CONTROLS,
    PERFORM_MOVES,
    PERFORM_LOOPER,
    PERFORM_NEXT,
    PERFORM_LAG,
    performTarget,
    performTemplates,
    decodePerform,
    encodePerform,
    emptyPerform,
    performInUse,
    performChunk,
    performReadMessage,
    performWriteMessage,
    performReadReply,
    performJoin,
    zdlPatchId,
    missingInPatch,
    missingPlaying,
    missingInBank,
    installPlan,
    shopStatus,
    shopFilter,
    stereoBadge,
    stereoCollapse,
    patchGlance,
    loudness,
    levelPlan,
    histSince,
    sameLevel,
    stageStep,
    nearestEmpty,
    tapTempo,
    startPlan,
    chromeSilentMidi,
    bitLine,
    bitRect,
    bitOval,
    bitArea,
    bitsFromGray,
    bitsOver,
    bitsFlip,
    pictureRoom,
    effectUse
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.EditorCore = api;
})(globalThis);
