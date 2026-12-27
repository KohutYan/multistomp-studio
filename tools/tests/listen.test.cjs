/* The effects compiled for the browser (tools/listen/, build/make_listen.py), run here as the player runs them. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const TOOLS = path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(TOOLS, f), 'utf8'));
const { effects } = read('listen/index.json');
const db = read('effects_db.json').custom, cards = read('shop.json').effects;
const N = 128, SECONDS = 2;

// A plucked note every half second
const tone = i => Math.sin((2 * Math.PI * 220 * i) / 44100) * 0.4 * Math.exp(-(i % 22050) / 6000);

function play(name, knobs, on = () => 1) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(TOOLS, 'listen', effects[name].file)))).exports;
  x.listen_start();
  const params = new Float32Array(x.memory.buffer, x.listen_params(), 64), at = x.listen_memory();
  const sides = [0, 4096].map(o => new Float32Array(x.memory.buffer, at + o, N));
  params.set(knobs.map(v => v * 0.01), 5);
  let changed = 0, peak = 0, finite = true;
  for (let i = 0; i < SECONDS * 44100; i += N) {
    params[0] = on(i / 44100);
    for (let k = 0; k < N; k++) sides[0][k] = sides[1][k] = tone(i + k);
    x.listen_run(N);
    for (const s of sides) for (let k = 0; k < N; k++) {
      finite &&= Number.isFinite(s[k]);
      peak = Math.max(peak, Math.abs(s[k]));
      changed = Math.max(changed, Math.abs(s[k] - Math.fround(tone(i + k))));
    }
  }
  return { changed, peak, finite };
}

test('every listed effect has its file, a library card and its knobs', () => {
  const files = fs.readdirSync(path.join(TOOLS, 'listen')).filter(f => f.endsWith('.wasm')).sort();
  assert.deepEqual(Object.values(effects).map(e => e.file).sort(), files);
  for (const name of Object.keys(effects)) {
    assert.ok(cards.some(c => c.name === name), name);
    assert.ok(db.find(e => e.name === name).params.length, name);
  }
});

for (const name of Object.keys(effects)) test(name + ' plays, and passes the sound through when off', () => {
  const params = db.find(e => e.name === name).params, defaults = params.map(p => p.default ?? 0);
  // Stasis holds the sound at the moment its switch is pressed
  const r = play(name, defaults, name === 'Stasis' ? t => (t < 0.7 ? 0 : 1) : undefined);
  assert.ok(r.finite && r.peak < 2, JSON.stringify(r));
  assert.ok(r.changed > 0.01, 'the effect does nothing: ' + JSON.stringify(r));
  const top = play(name, params.map(p => p.max));
  assert.ok(top.finite, 'every knob at its top');
  const off = play(name, defaults, () => 0);
  assert.ok(off.changed < 1e-6, 'off, the sound passes unchanged: ' + JSON.stringify(off));
});

// Rooms 2.00: Freq at 100 with Depth at 0 sent a filter into NaN, and the sound was gone until the memory was cleared
test('no two knobs at their ends break an effect', () => {
  const block = 1024, blocks = 6, broken = [];
  for (const name of Object.keys(effects)) {
    const params = db.find(e => e.name === name).params, defaults = params.map(p => p.default ?? 0);
    const module = new WebAssembly.Module(fs.readFileSync(path.join(TOOLS, 'listen', effects[name].file)));
    for (let a = 0; a < params.length; a++) for (let b = a + 1; b < params.length; b++)
      for (const va of [0, params[a].max]) for (const vb of [0, params[b].max]) {
        const x = new WebAssembly.Instance(module).exports, knobs = [...defaults];
        knobs[a] = va; knobs[b] = vb;
        x.listen_start();
        new Float32Array(x.memory.buffer, x.listen_params(), 64).set(knobs.map(v => v * 0.01), 5);
        const at = x.listen_memory(), sides = [0, 4096].map(o => new Float32Array(x.memory.buffer, at + o, block));
        for (let i = 0; i < blocks; i++) {
          for (let k = 0; k < block; k++) sides[0][k] = sides[1][k] = tone(i * block + k);
          x.listen_run(block);
        }
        if (sides.some(s => !s.every(Number.isFinite))) broken.push(`${name}: ${params[a].name} ${va}, ${params[b].name} ${vb}`);
      }
  }
  assert.deepEqual(broken, []);
});

// Rooms up to 2.01 measured Gate and Digit against full scale: at a guitar's real level both were silence and crackle
function rooms(at, level, seconds, turn = () => {}) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(TOOLS, 'listen', effects.Rooms.file)))).exports;
  x.listen_start();
  const params = new Float32Array(x.memory.buffer, x.listen_params(), 64), out = [];
  const sides = [0, 4096].map(o => new Float32Array(x.memory.buffer, x.listen_memory() + o, N));
  params.set(at.map(v => v * 0.01), 5);
  for (let i = -40 * N; i < seconds * 44100; i += N) {            // the first blocks clear its memory
    turn(params, i / 44100);
    for (let k = 0; k < N; k++) sides[0][k] = sides[1][k] = i < 0 ? 0 : level(i + k);
    x.listen_run(N);
    if (i >= 0) out.push(...sides[0]);
  }
  return out;
}
const loud = (a, from = 0, to = a.length) => Math.sqrt(a.slice(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

test('Rooms sounds the same in Gate and Digit however softly one plays', () => {
  for (const mode of [1, 3]) for (const depth of [0, 45, 100]) {
    const knobs = [mode, 55, 45, depth, 100], [soft, hard] = [0.05, 1.5].map(g => rooms(knobs, i => g * tone(i), 1.5).map(v => v / g));
    const plain = loud(rooms([0, 55, 33, 100, 100], tone, 1.5));
    assert.ok(loud(soft) > plain * 0.35, `mode ${mode}, Depth ${depth}: ${loud(soft)} of ${plain}`);
    assert.ok(Math.abs(loud(soft) / loud(hard) - 1) < 0.1, `mode ${mode}, Depth ${depth}: soft ${loud(soft)}, hard ${loud(hard)}`);
  }
  // Gate does cut: 0.6 s after the playing stops nothing is left of a reverb that rings for seconds
  const stops = i => (i < 44100 ? tone(i) : 0);
  assert.ok(loud(rooms([3, 90, 60, 45, 100], stops, 2), 70560) < 1e-4);
  assert.ok(loud(rooms([4, 90, 60, 45, 100], stops, 2), 70560) > 1e-3);
});

test('Thresh sets how hard one must play to open Gate, and 0 leaves it as it was', () => {
  const pluck = g => i => (i < 8820 ? 0 : g * Math.sin((2 * Math.PI * 196 * i) / 44100) * Math.exp(-(i - 8820) / 12000));
  // The quietest note, in dB, that is heard at all in Gate
  const opens = thresh => {
    for (let db = -72; db < 0; db += 3) {
      const play = mode => loud(rooms([mode, 55, 45, 45, 100, thresh], pluck(10 ** (db / 20)), 0.7), 17000, 25000);
      if (play(3) > 0.3 * play(4)) return db;
    }
    return 0;
  };
  const at = [0, 20, 40, 60, 80, 100].map(opens);
  assert.ok(at[0] < -60, 'off: any touch');
  assert.ok(at[2] > -45 && at[2] < -30, 'where it starts: ' + at[2]);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] >= at[i - 1] + 4, at.join());
  // Nothing else listens to it
  for (const mode of [0, 1, 2, 4, 5]) assert.deepEqual(rooms([mode, 55, 45, 45, 100, 0], tone, 0.3), rooms([mode, 55, 45, 45, 100, 100], tone, 0.3));
});

test('Rooms takes a Mode saved over 0-100 for the mode it was', () => {
  for (const [old, step] of [[8, 0], [25, 1], [42, 2], [58, 3], [75, 4], [92, 5]])
    assert.deepEqual(rooms([old, 55, 45, 45, 100], tone, 0.3), rooms([step, 55, 45, 45, 100], tone, 0.3));
});

test('Rooms changes mode without a click, skips the ones the knob only passes, and leaves no old sound behind', () => {
  const jump = (a, from, to) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i + 1] - 2 * a[i] + a[i - 1])); return m; };
  const steady = i => Math.sin((2 * Math.PI * 220 * i) / 44100) * 0.1;
  for (const [from, to] of [[0, 3], [3, 0], [2, 5], [5, 4], [4, 0]]) {
    const y = rooms([from, 55, 45, 20, 100], steady, 1.6, (p, t) => { p[5] = (t < 1 ? from : to) * 0.01; });
    const usual = Math.max(jump(y, 35000, 43000), jump(y, 60000, 70000));
    assert.ok(jump(y, 43000, 60000) < usual * 1.5, `${from} to ${to}`);
  }
  const turn = (p, t) => { p[5] = (t < 1 ? 0 : t < 1.18 ? Math.floor((t - 1) / 0.06) : 3) * 0.01; };
  const [turned, plain] = [turn, () => {}].map(f => rooms([0, 55, 45, 20, 100], steady, 1.3, f));
  assert.ok(turned.slice(0, 52000).every((v, i) => v === plain[i]), 'still Room while the knob is turning');
  const quiet = rooms([4, 30, 45, 0, 100], i => (i < 44100 ? steady(i) : 0), 6, (p, t) => { p[5] = t >= 1 && t < 5 ? 0 : 0.04; });
  assert.ok(loud(quiet, 5 * 44100) < 1e-6);
});

// ---- knobs with modes, in every effect that has them ----
const LIST = Object.keys(effects).flatMap(name => {
  const e = db.find(x => x.name === name);
  return e.params.flatMap((p, i) => (p.choices ? [{ name, e, p, i }] : []));
});
function through(name, knobs, sound, seconds, turn) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(TOOLS, 'listen', effects[name].file)))).exports;
  x.listen_start();
  const params = new Float32Array(x.memory.buffer, x.listen_params(), 64), B = 64, out = [];
  const sides = [0, 4096].map(o => new Float32Array(x.memory.buffer, x.listen_memory() + o, B));
  params.set(knobs.map(v => v * 0.01), 5);
  for (let i = -90 * B; i < seconds * 44100; i += B) {            // the first blocks clear its memory
    if (turn) turn(params, i / 44100);
    for (let k = 0; k < B; k++) sides[0][k] = sides[1][k] = i < 0 ? 0 : sound(i + k);
    x.listen_run(B);
    if (i >= 0) out.push(...sides[0]);
  }
  return out;
}
const usual = e => e.params.map(p => (/^mix$/i.test(p.name) ? Math.max(60, p.default) : p.default ?? 0));

test('no knob spreads its modes over 0-100: one click, one mode', () => {
  assert.ok(LIST.length > 20);
  for (const { name, p } of LIST) assert.equal(p.max, p.choices.length - 1, `${name}: ${p.name}`);
});

test('a value from before the steps plays the mode it was', () => {
  const stepped = LIST.filter(x => x.p.since);
  assert.deepEqual([...new Set(stepped.map(x => x.name))].sort(), ['Hydra', 'Rewire', 'Rooms', 'Spiral', 'Spool', 'Tonic']);
  for (const { name, e, p, i } of stepped) for (const c of p.choices) for (const old of c.was) {
    if (old <= p.max) continue;                                   // now a step of its own
    const play = v => through(name, usual(e).map((d, k) => (k === i ? v : d)), tone, 0.25);
    assert.deepEqual(play(old), play(c.value), `${name}, ${p.name} ${old}`);
  }
});

test('no mode change clicks', () => {
  const sound = i => [110, 164.8, 220, 330].reduce((s, f) => s + Math.sin((2 * Math.PI * f * i) / 44100 + f), 0) * 0.025;
  const sharp = y => { for (let k = 0; k < 3; k++) { let l = 0; y = y.map(v => ((l += 0.35 * (v - l)), v - l)); } return y; };
  const peak = (y, a, b) => y.slice(a, b).reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9), bad = [];
  for (const { name, e, p, i } of LIST) {
    // Neighbours, and the farthest jump both ways
    const n = p.choices.length, pairs = [[0, n - 1], [n - 1, 0]];
    for (let k = 0; k + 1 < n && k < 8; k++) pairs.push([k, k + 1]);
    for (const [a, b] of pairs) {
      const [va, vb] = [p.choices[a].value, p.choices[b].value];
      const y = through(name, usual(e).map((d, k) => (k === i ? va : d)), sound, 2, (q, t) => { q[5 + i] = (t < 1.2 ? va : vb) * 0.01; });
      const h = sharp(y), at = Math.round(1.2 * 44100), music = peak(y, at - 9000, at - 100);
      const click = peak(h, at - 100, at + 4000), else_ = Math.max(peak(h, at - 20000, at - 300), peak(h, at + 12000, h.length));
      if (click > music * 0.0056 && click > else_ * 2.8) bad.push(`${name} ${p.name}: ${p.choices[a].label} to ${p.choices[b].label}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a bit crusher never rounds a guitar away', () => {
  const guitar = g => i => g * tone(i);
  for (const [name, knob, mode] of [['Tonic', 'Amount', 1], ['Rewire', 'Bits'], ['Mangle', 'Crush']]) {
    const e = db.find(x => x.name === name), i = e.params.findIndex(p => p.name === knob);
    const level = (v, g) => { const k = usual(e); k[i] = v; k[e.params.findIndex(p => p.name === 'Mix')] = 100; if (mode) k[0] = mode; return loud(through(name, k, guitar(g), 1.6), 44100) / g; };
    const low = level(20, 0.1);
    for (let v = 40; v <= 100; v += 10) {
      const now = level(v, 0.1);
      assert.ok(now > low * 0.4 && now < low * 3, `${name} ${knob} ${v}: ${now} against ${low}`);
    }
  }
});

// 2.00 ran them forward at triple speed. A rising ramp goes in, so the slope of the echo is the speed of the read head.
test("Dissolve's reversed chunks play backwards", () => {
  const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(TOOLS, 'listen', effects.Dissolve.file)))).exports;
  x.listen_start();
  new Float32Array(x.memory.buffer, x.listen_params(), 64).set([0, 0, 1, 1], 5);          // Glitch and Mix at 100
  const side = new Float32Array(x.memory.buffer, x.listen_memory(), 8), other = new Float32Array(x.memory.buffer, x.listen_memory() + 4096, 8);
  const speeds = {};
  let last = 0;
  for (let i = 0; i < 34000; i += 8) {
    for (let k = 0; k < 8; k++) side[k] = other[k] = (i + k) * 1e-6;
    x.listen_run(8);
    for (let k = 0; k < 8; k++) {
      const s = Math.round((side[k] - last) / 1e-7) / 10;
      if (i > 21000) speeds[s] = (speeds[s] || 0) + 1;
      last = side[k];
    }
  }
  assert.ok(speeds[-1] > 1000 && speeds[0.5] > 1000 && !(speeds[3] > 50), JSON.stringify(speeds).slice(0, 300));
});
