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
