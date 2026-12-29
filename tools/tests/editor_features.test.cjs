const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const TOOLS = path.resolve(__dirname, "..");
const PE_HTML = fs.readFileSync(path.join(TOOLS, "patch_editor.html"), "utf8");

function bootEditorVm() {
  const scripts = [...PE_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const mainSrc = scripts[scripts.length - 1][1];
  const els = new Map();
  const makeEl = (id = "", tag = "div") => {
    const attrs = {};
    const listeners = {};
    const el = {
      id, tagName: tag.toUpperCase(), style: { setProperty(){}, removeProperty(){} }, dataset: {}, children: [],
      options: [], value: "", textContent: "", innerHTML: "", hidden: false, disabled: false,
      classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);}, toggle(c,v){if(v===undefined)v=!this._s.has(c);v?this._s.add(c):this._s.delete(c);}, contains(c){return this._s.has(c);} },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      removeAttribute(k) { delete attrs[k]; },
      hasAttribute(k) { return k in attrs; },
      contains() { return false; },
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { this.children.push(...cs); },
      before() {},
      remove() {},
      closest() { return makeEl(); },
      querySelector(sel) {
        if (sel === "i") return el._i || (el._i = makeEl("", "i"));
        if (sel === ".txt") return el._txt || (el._txt = makeEl("", "span"));
        return makeEl();
      },
      querySelectorAll() { return []; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      dispatchEvent() {},
      getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 }; },
      getContext() { return { clearRect(){}, fillRect(){}, scale(){}, save(){}, restore(){}, translate(){}, rotate(){}, drawImage(){}, createImageData: (w,h)=>({data:new Uint8ClampedArray(w*h*4)}), putImageData(){}, beginPath(){}, arc(){}, stroke(){}, moveTo(){}, lineTo(){}, fill(){}, fillText(){} }; },
      showModal() {}, close() {}, focus() {}, click() {}
    };
    return el;
  };
  const store = new Map();
  const ctx = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    Uint8Array, Int8Array, Uint16Array, Uint32Array, Float32Array, DataView, ArrayBuffer,
    Map, Set, Promise, Math, Date, JSON, RegExp, Error, Number, String, Boolean, Array, Object,
    btoa: s => Buffer.from(s, "binary").toString("base64"),
    atob: s => Buffer.from(s, "base64").toString("binary"),
    fetch: async () => ({ ok: false, json: async () => null, text: async () => "" }),
    URL, TextDecoder, TextEncoder,
    performance: { now: () => 1000 },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    navigator: { userAgent: "NodeTest", clipboard: { writeText: async () => {} }, requestMIDIAccess: async () => ({ inputs: new Map(), outputs: new Map() }) },
    location: { protocol: "http:", hostname: "127.0.0.1", origin: "http://127.0.0.1:8765", pathname: "/tools/editor.html", hash: "" },
    Event: class Event { constructor(t){ this.type = t; } },
    MutationObserver: class MutationObserver { observe(){} disconnect(){} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener(){} }),
    getComputedStyle: () => ({ getPropertyValue: () => "#a5adff" }),
    addEventListener() {},
    removeEventListener() {},
    document: {
      body: makeEl("body", "body"),
      documentElement: makeEl("html", "html"),
      getElementById(id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
      createElement: tag => makeEl("", tag),
      createElementNS: (_ns, tag) => makeEl("", tag),
      querySelector: () => makeEl(),
      querySelectorAll: () => [],
      addEventListener() {}
    },
    window: null
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const dep of ["cover_art.js", "zdl_strip.js", "slot_identity.js", "nam_loader.js", "cab_loader.js"]) {
    vm.runInContext(fs.readFileSync(path.join(TOOLS, dep), "utf8"), ctx, { filename: dep });
  }
  vm.runInContext(mainSrc, ctx, { filename: "patch_editor.html" });
  return { ctx, els, store };
}

test("patch_editor.html boots cleanly and wires connect.onclick", () => {
  const { els } = bootEditorVm();
  assert.equal(typeof els.get("connect").onclick, "function");
  assert.equal(typeof els.get("shareurl").onclick, "function");
  assert.equal(typeof els.get("undoBtn").onclick, "function");
  assert.equal(typeof els.get("redoBtn").onclick, "function");
});

test("dspBudget() adapts to stock (228), MIDISTOMP (300), and manual 408MHz OC (384)", () => {
  const { ctx, store } = bootEditorVm();
  assert.equal(vm.runInContext("dspBudget()", ctx), 228);
  vm.runInContext('PEDAL_ID = { id: 0x61, model: "MS-70CDR", fw: "M205", midistomp: "2.0.5" };', ctx);
  assert.equal(vm.runInContext("dspBudget()", ctx), 300);
  store.set("pe-dsp-budget-v1", "384");
  assert.equal(vm.runInContext("dspBudget()", ctx), 384);
  store.set("pe-dsp-budget-v1", "228");
  assert.equal(vm.runInContext("dspBudget()", ctx), 228);
});

test("patchToUrlHash and patchFromUrlHash round-trip a 146-byte Zoom patch", () => {
  const { ctx } = bootEditorVm();
  const sample = new Uint8Array(146);
  sample[0] = 0xf0; sample[1] = 0x52; sample[2] = 0x00; sample[3] = 0x61; sample[4] = 0x28;
  for (let i = 5; i < 145; i++) sample[i] = (i * 7) & 0x7f;
  sample[145] = 0xf7;
  ctx._sample = sample;
  const hash = vm.runInContext("patchToUrlHash(_sample)", ctx);
  assert.ok(hash.startsWith("#patch="));
  const decoded = vm.runInContext(`patchFromUrlHash(${JSON.stringify(hash)})`, ctx);
  assert.equal(decoded.err, undefined);
  assert.equal(decoded.dev, 0x61);
  assert.deepEqual(Array.from(decoded.bytes), Array.from(sample));
  const bad = vm.runInContext('patchFromUrlHash("#patch=AAAA")', ctx);
  assert.ok(bad.err);
});

test("PWA manifest.json and sw.js are valid and reference existing files", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(TOOLS, "manifest.json"), "utf8"));
  assert.equal(manifest.start_url, "./editor.html");
  assert.equal(manifest.display, "standalone");
  assert.ok(fs.existsSync(path.join(TOOLS, "icon.svg")));
  const sw = fs.readFileSync(path.join(TOOLS, "sw.js"), "utf8");
  assert.ok(sw.includes("editor.html") && sw.includes("patch_editor.html"));
});

// The shell is editor.html plus its own files in editor/ (scripts and styles).
function shellSource() {
  const dir = path.join(TOOLS, "editor");
  const parts = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.(js|css)$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), "utf8")) : [];
  return [fs.readFileSync(path.join(TOOLS, "editor.html"), "utf8"), ...parts].join("\n");
}

test("the page loads every shell module, and the offline cache holds each file it needs", () => {
  const html = fs.readFileSync(path.join(TOOLS, "editor.html"), "utf8");
  const sw = fs.readFileSync(path.join(TOOLS, "sw.js"), "utf8");
  const listed = JSON.parse(html.match(/const SHELL_MODULES=(\[[^\]]*\])/)[1]);
  const onDisk = fs.readdirSync(path.join(TOOLS, "editor")).filter(f => f.endsWith(".js")).map(f => f.slice(0, -3)).sort();
  assert.deepEqual([...listed].sort(), onDisk, "SHELL_MODULES and tools/editor/*.js differ");
  assert.equal(listed[0], "core");
  assert.equal(listed.indexOf("main") > listed.indexOf("theme"), true, "main runs the parts, so it loads after them");
  for (const name of listed.filter(n => n !== "dev")) assert.ok(sw.includes(`"./editor/${name}.js"`), `sw.js does not cache editor/${name}.js`);
  assert.ok(html.includes('href="editor/editor.css"') && sw.includes('"./editor/editor.css"'));
});

test("the editor shell defines all pedal color themes and Auto pedal mapping", () => {
  const html = shellSource();
  for (const t of ["ms70cdr", "ms50g", "ms60b"]) {
    assert.ok(html.includes(`data-pedal-theme="${t}"`), `missing CSS theme ${t}`);
  }
  assert.ok(html.includes("pedalThemeSel") && html.includes("pe-pedal-theme-v1"));
  assert.ok(html.includes("0x61") && html.includes("0x58") && html.includes("0x5f"));
});

test("decodePatch/encodePatch round-trip patch tempo (40..250 BPM) without clobbering maxfx/curfx", () => {
  const { ctx } = bootEditorVm();
  for (const bpm of [40, 90, 118, 120, 179, 250]) {
    const out = vm.runInContext(`(() => {
      const p = emptyPatch();
      p.name = "TempoTest";
      p.tempo = ${bpm};
      p.curfx = 3;
      p.fx[2][0] = 1; p.fx[2][1] = DB.custom[0].id;
      const b = encodePatch(p, EMPTY146);
      const d = decodePatch(b);
      return { tempo: d.tempo, curfx: d.curfx, maxfx: d.maxfx };
    })()`, ctx);
    assert.equal(out.tempo, bpm, `tempo mismatch for ${bpm}`);
    assert.equal(out.curfx, 3);
    assert.equal(out.maxfx, 3);
  }
});

test("loadDemoPatch() and setPatchTempo() work offline and editor.html has Cortex/LCD shell", () => {
  const { ctx } = bootEditorVm();
  const info = vm.runInContext(`(() => {
    window.loadDemoPatch();
    window.setPatchTempo(132);
    return { name: patch.name, tempo: patch.tempo, activeSlots: patch.fx.filter(f => f[1]).length };
  })()`, ctx);
  assert.equal(info.name, "Shoegaze");
  assert.equal(info.tempo, 132);
  assert.ok(info.activeSlots >= 3);
  const html = shellSource();
  for (const id of ["presetBar", "bpmPill", "lcdChain", "fxBrowserBody", "bankDialog", "toggleSideBtn"]) {
    assert.ok(html.includes(id), `missing Cortex/LCD element ${id}`);
  }
});

/* ---------- Undo / Redo ---------- */

// A pedal that takes everything and says nothing: enough for the editor to send to.
function fakePedal(ctx) {
  const sent = [];
  ctx.__sent = sent;
  vm.runInContext('midiOut={state:"connected",send(d){__sent.push(Array.from(d));}};READ_ONLY=false;', ctx);
  return sent;
}
const run = (ctx, code) => vm.runInContext(code, ctx);
// One edit as a knob drag makes it: remember, then change
const edit = (ctx, slot, k, v) => run(ctx, `pushUndo();patch.fx[${slot}][${k}]=${v};`);

test("undo history is one patch's: a program change either way empties it", () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  fakePedal(ctx);
  edit(ctx, 0, 2, 5);
  assert.equal(run(ctx, "undoStack.length"), 1);
  run(ctx, "send([0xc0,3])"); // the editor picks patch 4
  assert.equal(run(ctx, "undoStack.length"), 0);

  edit(ctx, 0, 2, 9);
  run(ctx, "doUndo"); // exists
  run(ctx, "redoStack.push(snapBytes())");
  run(ctx, "curProg=3;onMidi({data:new Uint8Array([0xc0,7])})"); // the pedal's own footswitch
  assert.equal(run(ctx, "undoStack.length+redoStack.length"), 0);
  assert.equal(run(ctx, "curProg"), 7);

  edit(ctx, 0, 2, 11);
  run(ctx, "onMidi({data:new Uint8Array([0xc0,7])})"); // the same patch reported again: nothing changed hands
  assert.equal(run(ctx, "undoStack.length"), 1);
});

test("connecting empties the history: what was edited offline is not the pedal's patch", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  edit(ctx, 0, 2, 5);
  assert.equal(run(ctx, "undoStack.length"), 1);
  await run(ctx, "connect()"); // no MIDI here
  assert.equal(run(ctx, "undoStack.length"), 1, "no pedal: the edits and their history stay");
  const dump = JSON.parse(run(ctx, "JSON.stringify(Array.from(encodePatch(patch,rawPatch)))"));
  dump[3] = 0x61;
  fakePorts(ctx, "ZOOM MS Series", d => (d[1] === 0x7e ? IDENTITY : d[4] === 0x29 ? dump : null));
  run(ctx, "fsReadInstalled=async()=>{};readAll=async()=>{};");
  await run(ctx, "connect()");
  assert.equal(run(ctx, "PEDAL_ID.model"), "MS-70CDR");
  assert.equal(run(ctx, "undoStack.length"), 0);
});

test("a second Connect lets go of the first one's port, so no reply is heard twice", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const dump = JSON.parse(run(ctx, "JSON.stringify(Array.from(encodePatch(patch,rawPatch)))"));
  dump[3] = 0x61;
  run(ctx, "fsReadInstalled=async()=>{};readAll=async()=>{};");
  const answer = d => (d[1] === 0x7e ? IDENTITY : d[4] === 0x29 ? dump : null);
  fakePorts(ctx, "ZOOM MS Series", answer);
  await run(ctx, "connect()");
  run(ctx, "globalThis._first=midiIn");
  assert.equal(run(ctx, "typeof _first.onmidimessage"), "function");
  fakePorts(ctx, "ZOOM MS Series", answer); // the browser hands out new port objects each time
  await run(ctx, "connect()");
  assert.equal(run(ctx, "_first.onmidimessage"), null);
  assert.equal(run(ctx, "typeof midiIn.onmidimessage"), "function");
});

test("loading a patch over the buffer is an edit: Undo brings the old one back", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const before = run(ctx, "JSON.stringify(patch.fx)");
  run(
    ctx,
    `(()=>{const p=emptyPatch();p.name="Other";const b=encodePatch(p,EMPTY146);b[3]=DEVID;
       LLIB.folders=[{name:"t",patches:[{name:"Other",raw:b64FromBytes(b)}]}];})()`
  );
  await run(ctx, "llLoadToEditor(0,0)");
  assert.equal(run(ctx, "patch.name.trim()"), "Other");
  assert.equal(run(ctx, "undoStack.length"), 1);
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "patch.name.trim()"), "Shoegaze");
  assert.equal(run(ctx, "JSON.stringify(patch.fx)"), before);
  await run(ctx, "doRedo()");
  assert.equal(run(ctx, "patch.name.trim()"), "Other");
});

test("undo and redo send the values to the running effects, for the slots that changed", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const sent = fakePedal(ctx);
  const was = run(ctx, "patch.fx[0][2]"),
    params = run(ctx, "BYID[patch.fx[0][1]].params.length");
  edit(ctx, 0, 2, was === 5 ? 6 : 5);
  sent.length = 0;
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "patch.fx[0][2]"), was);
  const writes = sent.filter(m => m[4] === 0x28),
    live = sent.filter(m => m[4] === 0x31);
  assert.ok(writes.length >= 1, "the patch itself is written");
  assert.equal(live.length, params, "one live value per knob of the slot that changed");
  assert.ok(live.every(m => m[5] === 0), "and only for that slot");
  assert.deepEqual(live[0].slice(5, 9), [0, 2, was & 0x7f, (was >> 7) & 0x7f]);
  assert.ok(sent.indexOf(live[0]) > sent.indexOf(writes[writes.length - 1]), "after the patch write, not before");

  sent.length = 0;
  await run(ctx, "doRedo()");
  assert.equal(sent.filter(m => m[4] === 0x31).length, params);
});

test("offline, undo changes the patch and sends nothing", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const was = run(ctx, "patch.fx[1][2]");
  edit(ctx, 1, 2, was + 1);
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "patch.fx[1][2]"), was);
  assert.equal(run(ctx, "undoStack.length"), 0);
  assert.equal(run(ctx, "redoStack.length"), 1);
});

test("undoBatch: many changes, one step back", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const before = run(ctx, "JSON.stringify(patch.fx[0])");
  run(ctx, "undoBatch(()=>{for(let k=2;k<6;k++){pushUndo();patch.fx[0][k]=1;}})");
  assert.equal(run(ctx, "undoStack.length"), 1);
  edit(ctx, 0, 2, 2); // and pushing works again afterwards
  assert.equal(run(ctx, "undoStack.length"), 2);
  await run(ctx, "doUndo()");
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "JSON.stringify(patch.fx[0])"), before);
  // a batch that throws still lets go
  assert.throws(() => run(ctx, 'undoBatch(()=>{throw new Error("x")})'));
  edit(ctx, 0, 2, 3);
  assert.equal(run(ctx, "undoStack.length"), 1);
});

test("slotsChanged names the slots whose effect, on/off or values differ", () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const diff = change => JSON.parse(run(ctx, `(()=>{const a=decodePatch(snapBytes()),b=decodePatch(snapBytes());${change};return JSON.stringify(slotsChanged(a,b));})()`));
  assert.deepEqual(diff(""), []);
  assert.deepEqual(diff("b.fx[2][0]=0"), [2]);
  assert.deepEqual(diff("b.fx[0][5]++;b.fx[3][1]=0"), [0, 3]);
  assert.deepEqual(diff("b.name='x';b.tempo=99"), []);
});

// A MIDISTOMP pedal on patch 5, its buffer as stored, two effects in Pre
function midistompOn5(ctx) {
  run(ctx, "loadDemoPatch();mstBuild=mstDraw=mstInspector=mstInspectorValues=()=>{};"); // the drawing needs a real page
  const sent = fakePedal(ctx);
  run(ctx, `PEDAL_ID={id:0x61,model:"MS-70CDR",midistomp:"2.0.5",fw:"M205"};curProg=4;
    rawFromPedal=Array.from(snapBytes());libraryRaw[4]=rawFromPedal.slice();library[4]=decodePatch(libraryRaw[4]);updateActionState();`);
  return sent;
}

test("Unsaved changes covers the MIDISTOMP routing", () => {
  const { ctx, els } = bootEditorVm();
  midistompOn5(ctx);
  const label = () => els.get("editStatus").textContent;
  assert.equal(label(), "");
  run(ctx, 'mstSet("mode",1)'); // no other call: setting it updates the label
  assert.equal(label(), "Unsaved changes");
  assert.equal(run(ctx, "bufferDiffersFromStored()"), true);

  // Known before: setting it back is no change
  run(ctx, 'mstEdits.clear();mstSet("mode",0)');
  assert.equal(label(), "Unsaved changes");
  run(ctx, 'mstSet("mode",1)');
  assert.equal(label(), "");

  // Carried by the dump: compared with the stored patch
  run(ctx, 'mstSet("muteA",1)');
  assert.equal(label(), "Unsaved changes");
  run(ctx, 'mstSet("muteA",0)');
  assert.equal(label(), "");
  const lane = s => run(ctx, `rawFromPedal=mstToDump(libraryRaw[4],mstMoveZones([0,0,0,0,0,0],${s},3),mstVal);updateActionState();updateEditorHeading();`);
  const used = JSON.parse(run(ctx, "JSON.stringify(patch.fx.map(f=>!!f[1]))"));
  lane(used.lastIndexOf(true));
  assert.equal(label(), "Unsaved changes", "an effect in another lane");
  if (!used[5]) {
    lane(5);
    assert.equal(label(), "", "an empty slot's lane means nothing");
  }
});

test("loading a stored patch drops routing that was not stored", () => {
  for (const change of ["send([0xc0,4])", "onMidi({data:new Uint8Array([0xc0,4])})"]) {
    const { ctx, els } = bootEditorVm();
    midistompOn5(ctx);
    run(ctx, 'mstSet("xf",20);mstEdits.clear();mstSet("xf",80);mstSet("mode",1)');
    run(ctx, change);
    assert.equal(run(ctx, "mstVal.xf"), 20, change);
    assert.equal(run(ctx, "mstVal.mode+','+!!mstKnown.mode"), "0,false", change);
    run(ctx, "updateEditorHeading()");
    assert.equal(els.get("editStatus").textContent, "", change);
  }
});

test("Save as writes the chosen place, under the new name, and only when it holds what the list showed", async () => {
  const { ctx } = bootEditorVm();
  const sent = midistompOn5(ctx);
  ctx.setTimeout = fn => setTimeout(fn, 0);
  const said = [];
  ctx.__said = said;
  run(ctx, `banner=m=>__said.push(m);library[9]=emptyPatch();libraryRaw[9]=Array.from(encodePatch(emptyPatch()));
    readStored=async i=>libraryRaw[i].slice();
    readCurrent=async()=>{const p=decodePatch(__last);const d=Array.from(encodePatch(p));return d;}`);
  const was = run(ctx, "JSON.stringify([library[4],Array.from(libraryRaw[4])])"), old = run(ctx, "patch.name");
  // The place was filled on the pedal itself since the list was read: nothing is written, the list learns it
  run(ctx, `const other=decodePatch(libraryRaw[4]);other.name="On pedal";const theirs=Array.from(encodePatch(other));const readBefore=readStored;readStored=async()=>theirs.slice();`);
  let from = sent.length;
  assert.equal(await run(ctx, 'storePatchAs(9,"Copy")'), false);
  assert.ok(!sent.slice(from).some(m => m[4] === 0x28 || m[4] === 0x32 || m[0] === 0xc0), "nothing went to the pedal");
  assert.equal(run(ctx, "library[9].name.trim()"), "On pedal");
  assert.match(said.at(-1), /Nothing saved.*On pedal/);
  // A pedal that does not answer is not written to
  run(ctx, "readStored=async()=>null");
  assert.equal(await run(ctx, 'storePatchAs(9,"Copy")'), false);
  assert.match(said.at(-1), /Nothing saved/);
  assert.equal(run(ctx, "patch.name"), old);
  // Shown and unchanged: replaced
  run(ctx, "readStored=readBefore;const snd=send;send=m=>{if(m[4]===0x28)globalThis.__last=Array.from(m);return snd(m);}");
  from = sent.length;
  assert.equal(await run(ctx, 'storePatchAs(9,"Copy")'), true);
  const wrote = sent.slice(from);
  ctx.__d = wrote.find(m => m[4] === 0x28);
  assert.equal(run(ctx, "decodePatch(__d).name.trim()"), "Copy");
  assert.deepEqual(wrote.filter(m => m[4] === 0x32).map(m => m[8]), [9], "one store, in that place");
  assert.ok(wrote.some(m => m[0] === 0xc0), "and the pedal goes there");
  assert.equal(run(ctx, "curProg"), 9);
  assert.equal(run(ctx, "library[9].name.trim()"), "Copy");
  assert.equal(run(ctx, "JSON.stringify([library[4],Array.from(libraryRaw[4])])"), was, "the original is as it was");
});

// A pedal whose memory can be read: the mixer of the patch that plays, and the table of the stored ones
function levelPedal(ctx) {
  const sent = midistompOn5(ctx);
  ctx.setTimeout = fn => setTimeout(fn, 0);
  run(ctx, `globalThis.ram={live:[0,50,100,100,100,50,100,1,100,100,0,77,0,0,0,0,0,0,100,100,0,0,0,0],master:100,open:1,flash:libraryRaw[4].slice()};
    readMemory=async(a,n)=>{const m=MST_RAM["2.0.5"];
      if(a===m.live)return ram.live.slice(0,n);
      if(a===m.open)return [ram.open,0,0,0];
      if(a===m.table+24+16*4){const e=Array(16).fill(0);e[10]=ram.master;return e;}
      if(a>=m.hist&&a<m.hist+1408)return Array.from({length:n},(_,k)=>a+k===m.hist+1000?120:0);
      return null;};
    readStored=async i=>ram.flash&&ram.flash.slice();
    loadStoredPatch=async i=>{curProg=i;patch=decodePatch(libraryRaw[i]);};
    const snd=send;send=m=>{
      if(m[4]===0x28&&ram.forget){ram.live[0]=0;ram.live[5]=50;}       // other effects, or in another order: the mixer starts anew
      const k=(m[0]&0xf0)===0xb0&&Object.keys(MST_LIVE).find(k=>MST[k].cc===m[1]);
      if(k)ram.live[MST_LIVE[k]]=mstSetting(m[2],mstMax(k));
      if(k==="master")ram.live[19]=ram.live[6];
      if(k==="in")ram.live[18]=ram.live[2];if(m[4]===0x32)ram.master=ram.live[6];return snd(m);};`);
  return sent;
}

test("the pedal's loudness meter is read only while its page is open, and only on the firmware it was tried on", async () => {
  const { ctx } = bootEditorVm();
  levelPedal(ctx);
  const got = await run(ctx, "levelRead()");
  assert.equal(got.open, true);
  assert.equal(got.hist.length, 704);
  assert.equal(got.hist[500], 120);
  run(ctx, "ram.open=0");
  assert.equal((await run(ctx, "levelRead()")).hist, null);
  run(ctx, 'PEDAL_ID.midistomp="2.0.4"');
  assert.equal(await run(ctx, "levelRead()"), null);
  assert.equal((await run(ctx, "levelStore(4,60)")).ok, false);
});

test("a new Master is stored in one patch, and nothing is stored when anything looks wrong", async () => {
  const stores = (sent, from) => sent.slice(from).filter(m => m[4] === 0x32).map(m => m[8]);
  {
    const { ctx } = bootEditorVm(), sent = levelPedal(ctx), from = sent.length;
    const r = JSON.parse(JSON.stringify(await run(ctx, "levelStore(4,60)")));
    assert.deepEqual(r, { ok: true, master: 60 });
    assert.deepEqual(stores(sent, from), [4]);
    assert.ok(!sent.slice(from).some(m => m[4] === 0x28), "the patch itself is not written");
  }
  {
    // Old numbers in an empty slot, which the pedal clears, are no reason to leave the patch
    const { ctx } = bootEditorVm();
    levelPedal(ctx);
    const empty = run(ctx, "patch.fx.findIndex(f=>!f[1])");
    if (empty >= 0) run(ctx, `loadStoredPatch=async i=>{patch=decodePatch(libraryRaw[i]);patch.fx[${empty}]=[1,0,23,25,20,100,0,0,0,0,0];}`);
    assert.equal((await run(ctx, "levelStore(4,60)")).ok, true);
  }
  for (const [why, change] of [
    [/did not answer/, "ram.flash=null"],
    [/slot 1 is not on the pedal/, "loadStoredPatch=async i=>{patch=decodePatch(libraryRaw[i]);patch.fx[0]=Array(11).fill(0);}"],
    [/plays slot 1 otherwise/, "loadStoredPatch=async i=>{patch=decodePatch(libraryRaw[i]);patch.fx[0][2]+=1;}"],
    [/could not be read/, "ram.live[11]=0"],
    [/Split/, "ram.live[20]=2"],
    [/did not take/, "send=()=>{}"]
  ]) {
    const { ctx } = bootEditorVm(), sent = levelPedal(ctx);
    run(ctx, change);
    const from = sent.length, r = await run(ctx, "levelStore(4,60)");
    assert.equal(r.ok, false);
    assert.match(r.why, why);
    assert.deepEqual(stores(sent, from), [], change);
  }
});

test("a bank backup that lacks patches says which it has, and they come back to their own places", () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch();globalThis.raws=Array.from({length:50},(_,i)=>{const p=decodePatch(snapBytes());p.name='P'+(i+1);return Array.from(encodePatch(p));});");
  const read = raws => JSON.parse(run(ctx, `JSON.stringify((f=>({sure:f.sure,at:f.items.map(x=>x.at),names:f.items.map(x=>decodePatch(x.raw).name.trim())}))(bankFromFile(new Uint8Array(${raws}))))`));
  const full = read("bankFileBytes(raws)");
  assert.equal(run(ctx, "bankFileBytes(raws).length"), 50 * 146, "a whole bank is the dumps alone, as before");
  assert.ok(full.sure && full.at.length === 50 && full.names[49] === "P50");
  run(ctx, "raws[16]=null;raws[49]=undefined");
  const gaps = read("bankFileBytes(raws)");
  assert.equal(gaps.sure, true);
  assert.deepEqual([gaps.at.length, gaps.at[15], gaps.at[16], gaps.names[16]], [48, 15, 17, "P18"]);
  // Every byte of the note may go to a pedal: seven bits, a private ID, and not the length of a patch
  assert.ok(run(ctx, "(b=>b.slice(0,b.indexOf(0xf7)).slice(1).every(x=>x<0x80))(bankFileBytes(raws))"));
  // An older file has no such note: the order is all there is, and it is not called sure
  const old = read("raws.filter(Boolean).flat()");
  assert.deepEqual([old.sure, old.at[16], old.names[16]], [false, 16, "P18"]);
  // A note that does not fit what follows is not believed
  assert.equal(read("[...BANK_MARK,0,1,2,0xf7,...raws[0],...raws[1]]").sure, false);
});

test("Restore writes only the chosen patches, reads each back, and keeps the mixer where the effects are the same", async () => {
  const { ctx } = bootEditorVm();
  const sent = levelPedal(ctx);
  run(ctx, `ram.forget=1;ram.at={};globalThis.flash=[];globalThis.lose=0;globalThis.buffer=null;globalThis.said=[];banner=m=>said.push(m);
    for(let i=0;i<50;i++){const p=decodePatch(libraryRaw[4]);p.name="P"+i;flash[i]=Array.from(encodePatch(p));ram.at[i]=[1,30];libraryRaw[i]=flash[i].slice();library[i]=decodePatch(flash[i]);}
    canReadSilently=async()=>true;readAllSilently=async()=>{};refreshCurrent=async()=>{};renderLibrary=()=>{};
    readStored=async i=>flash[i].slice();
    readOnce=async i=>{[ram.live[0],ram.live[5]]=ram.at[i];buffer=flash[i].slice();return buffer.slice();};
    const was=send;send=m=>{if(m[4]===0x28)buffer=Array.from(m);const r=was(m);
      if(m[4]===0x32){if(lose>0)lose--;else{flash[m[8]]=buffer.slice();ram.at[m[8]]=[ram.live[0],ram.live[5]];}}return r;};
    globalThis.file=flash.map((d,i)=>{const p=decodePatch(d);if(i===7)p.fx[0][2]+=3;if(i===8)[p.fx[0],p.fx[1]]=[p.fx[1],p.fx[0]];if(i===9)p.name="Old";return Array.from(encodePatch(p,d));});`);
  const differ = () => JSON.parse(run(ctx, "JSON.stringify(file.map((raw,at)=>at).filter(at=>!restoresSame(file[at],libraryRaw[at])))"));
  assert.deepEqual(differ(), [7, 8, 9]);
  // The slot on the pedal's screen, saved with the patch, is no difference
  assert.equal(run(ctx, "(p=>{p.curfx=(p.curfx+1)%6;return restoresSame(encodePatch(p,file[3]),libraryRaw[3]);})(decodePatch(file[3]))"), true);
  // A bus is one, on MIDISTOMP
  assert.equal(run(ctx, "restoresSame(mstToDump(file[3],[2,2,2,2,2,2],{...mstFromDump(file[3])}),libraryRaw[3])"), false);
  const before = JSON.parse(run(ctx, "JSON.stringify(flash)"));
  const stores = from => sent.slice(from).filter(m => m[4] === 0x32).map(m => m[8]);
  const restore = at => run(ctx, `restorePatches(${JSON.stringify(at)}.map(at=>({at,raw:file[at]})),(k,n)=>steps.push(k+"/"+n))`);
  run(ctx, "globalThis.steps=[]");
  let from = sent.length;
  assert.deepEqual(JSON.parse(JSON.stringify(await restore([7, 8]))), { ok: [7, 8], bad: [] });
  assert.deepEqual(stores(from), [7, 8]);
  assert.equal(run(ctx, "steps.join()"), "0/2,1/2");
  assert.deepEqual(differ(), [9], "the list knows what the pedal holds now");
  const after = JSON.parse(run(ctx, "JSON.stringify(flash)"));
  assert.deepEqual(after.filter((d, i) => d.join() !== before[i].join()).length, 2, "the other 48 are untouched");
  assert.equal(run(ctx, "ram.at[7].join()"), "1,30", "the same effects: still Parallel");
  assert.equal(run(ctx, "ram.at[8].join()"), "0,50", "swapped effects: MIDISTOMP's own start");
  // A store the pedal lost is written again, and one it never takes is not called restored
  run(ctx, "lose=1");
  from = sent.length;
  assert.deepEqual(JSON.parse(JSON.stringify(await restore([9]))), { ok: [9], bad: [] });
  assert.deepEqual(stores(from), [9, 9]);
  run(ctx, "file[10]=(p=>{p.name='Lost';return Array.from(encodePatch(p,file[10]));})(decodePatch(file[10]));lose=9");
  assert.deepEqual(JSON.parse(JSON.stringify(await restore([10]))), { ok: [], bad: [10] });
  assert.match(run(ctx, "said.at(-1)"), /Not confirmed.*11/);
  // The mixer could not be read: the patch is left alone rather than written without it
  run(ctx, "lose=0;readOnce=async()=>null");
  from = sent.length;
  assert.deepEqual(JSON.parse(JSON.stringify(await restore([10]))), { ok: [], bad: [10] });
  assert.deepEqual(stores(from), []);
  // A pedal that is only read
  run(ctx, "READ_ONLY=true");
  assert.deepEqual(JSON.parse(JSON.stringify(await restore([10]))), { ok: [], bad: [10] });
  assert.equal(sent.length, from);
});

test("a backup from before Rooms' Mode had steps is restored as the mode it was, and then counts as the same", () => {
  const { ctx } = bootEditorVm();
  midistompOn5(ctx);
  run(ctx, `const rooms=DB.custom.find(e=>e.name==="Rooms");
    globalThis.withMode=m=>{const p=emptyPatch();p.name="Gated";p.fx[0]=[1,rooms.id,m,55,45,45,50,0,0,0,0];return Array.from(encodePatch(p));};
    `);
  const sent = fakePedal(ctx);
  run(ctx, "send(withMode(58))");
  ctx.__d = sent.find(m => m[4] === 0x28);
  assert.equal(run(ctx, "decodePatch(__d).fx[0][2]"), 3, "Gate, by its new number");
  assert.equal(run(ctx, "restoresSame(withMode(58),withMode(3))"), true);
  assert.equal(run(ctx, "restoresSame(withMode(58),withMode(0))"), false, "the pedal opened it in Room");
});

test("a start of one's own: used for a new slot, followed when an effect's knobs change, and gone on request", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch();render=()=>{};globalThis.spool=DB.custom.find(e=>e.name==='Spool');globalThis.delay=DB.stock.find(e=>e.name==='Delay');");
  const added = (slot, name) => (run(ctx, `setSlotEffect(${slot},${name})`), JSON.parse(run(ctx, `JSON.stringify(patch.fx[${slot}].slice(2,2+${name}.params.length))`)));
  const factory = added(4, "spool");
  assert.deepEqual(factory, JSON.parse(run(ctx, "JSON.stringify(spool.params.map(p=>p.default))")));
  run(ctx, "fxStartSave(spool,[272,2,45,35,25,55,35,0,50])");
  assert.deepEqual(added(5, "spool"), [272, 2, 45, 35, 25, 55, 35, 0, 50]);
  // Zoom's effects too, here in the editor
  run(ctx, "fxStartSave(delay,delay.params.map(p=>p.max))");
  assert.deepEqual(added(3, "delay"), JSON.parse(run(ctx, "JSON.stringify(delay.params.map(p=>p.max))")));
  // Saved when Div was 0-100, and with a knob that is gone since: Div at its step, the rest as it was
  run(ctx, `localStorage.setItem(FX_START,JSON.stringify({[spool.id]:{knobs:[["Time",425],["Div",100],["Old",100],["Feed",100]],values:[300,40,7,60]}}))`);
  const now = JSON.parse(run(ctx, "JSON.stringify(fxStart(spool))"));
  assert.deepEqual(now, [300, 2, 60, ...factory.slice(3)]);
  run(ctx, "fxStartSave(spool,null)");
  assert.equal(run(ctx, "fxStart(spool)"), null);
  assert.equal(run(ctx, "localStorage.getItem(FX_START)"), "{}");
  assert.deepEqual(added(4, "spool"), factory);
  // Damaged storage is no start
  for (const bad of ["[]", "nonsense", `{"${run(ctx, "spool.id")}":{"values":5}}`]) {
    ctx.__bad = bad;
    run(ctx, "localStorage.setItem(FX_START,__bad)");
    assert.equal(run(ctx, "fxStart(spool)"), null, bad);
  }
});

test("a start of one's own in an effect's file: only the knobs' own words change, in every effect of dist/", () => {
  const { ctx } = bootEditorVm();
  const fs = require("node:fs"), path = require("node:path"), dist = path.join(__dirname, "../../dist");
  const index = JSON.parse(fs.readFileSync(path.join(dist, "index.json"), "utf8")).effects;
  for (const e of index) {
    ctx.__e = e;
    ctx.__file = Array.from(fs.readFileSync(path.join(dist, e.file)));
    run(ctx, "globalThis.fx=DB.custom.find(d=>d.id>>>0===fsPatchId(__e));globalThis.mine=fx.params.map((p,k)=>(p.default+1+k)%(p.max+1));globalThis.out=zdlWithStart(__file,fx.params,mine);");
    const [out, mine, read, was] = JSON.parse(run(ctx, "JSON.stringify([out,mine,zdlParseEffect(out).params.map(p=>p.default),fx.params.map(p=>p.default)])"));
    assert.deepEqual(read, mine, e.name);
    assert.equal(out.length, ctx.__file.length);
    assert.ok(out.filter((b, i) => b !== ctx.__file[i]).length <= 2 * mine.length, e.name + ": nothing else");
    ctx.__was = was;
    assert.deepEqual(JSON.parse(run(ctx, "JSON.stringify(zdlWithStart(out,fx.params,__was))")), ctx.__file, e.name + ": and back, byte for byte");
  }
  assert.throws(() => run(ctx, "zdlWithStart(__file,fx.params.slice(1),mine.slice(1))"), /other knobs/);
  assert.throws(() => run(ctx, "zdlWithStart(__file,fx.params,mine.map(()=>99999))"), /out of range/);
});

test("without the page around it Restore asks once, about what differs", async () => {
  const { ctx } = bootEditorVm();
  midistompOn5(ctx);
  const asked = [];
  ctx.confirm = m => (asked.push(m), false);
  run(ctx, `globalThis.wrote=[];canReadSilently=async()=>true;readAllSilently=async()=>{};restorePatches=async l=>{wrote.push(...l.map(x=>x.at));};
    for(let i=0;i<50;i++){libraryRaw[i]=Array.from(snapBytes());library[i]=decodePatch(libraryRaw[i]);}
    const p=decodePatch(libraryRaw[20]);p.name="Then";globalThis.bank=libraryRaw.map((d,i)=>i===20?Array.from(encodePatch(p,d)):d);
    globalThis.fileOf=raws=>({name:"bank.syx",arrayBuffer:async()=>new Uint8Array(bankFileBytes(raws)).buffer});`);
  await run(ctx, "restoreBank(fileOf(bank))");
  assert.equal(asked.length, 1);
  assert.match(asked[0], /1 of the 50 patches.*: 21\./);
  assert.equal(run(ctx, "wrote.length"), 0);
  ctx.confirm = () => true;
  await run(ctx, "restoreBank(fileOf(bank))");
  assert.equal(run(ctx, "wrote.join()"), "20");
});

test("a patch renamed or moved in the list keeps its mixer on the pedal", async () => {
  const { ctx } = bootEditorVm();
  levelPedal(ctx);
  // Each place has its Mode and Crossfade; a write of a patch starts them anew, a store keeps what plays
  run(ctx, `ram.forget=1;ram.at={5:[1,30],6:[0,50]};globalThis.flash={};
    for(const i of [5,6]){const p=decodePatch(libraryRaw[4]);p.name="P"+i;flash[i]=Array.from(encodePatch(p));libraryRaw[i]=flash[i].slice();library[i]=decodePatch(flash[i]);}
    globalThis.buffer=null;
    readOnce=async i=>{[ram.live[0],ram.live[5]]=ram.at[i];buffer=flash[i].slice();return buffer.slice();};
    refreshCurrent=async()=>{};renderLibrary=()=>{};confirm=()=>true;mayLeavePatch=()=>true;
    const was=send;send=m=>{if(m[4]===0x28)buffer=Array.from(m);const r=was(m);if(m[4]===0x32){flash[m[8]]=buffer.slice();ram.at[m[8]]=[ram.live[0],ram.live[5]];}return r;};`);
  const at = i => run(ctx, `decodePatch(flash[${i}]).name.trim()+":"+ram.at[${i}].join()`);
  await run(ctx, "libSwap(5,6)");
  assert.deepEqual([at(5), at(6)], ["P6:0,50", "P5:1,30"]);
  run(ctx, 'prompt=()=>"New"');
  await run(ctx, "libRename(6)");
  assert.equal(at(6), "New:1,30");
  // The open patch: with what plays now
  run(ctx, "curProg=6;patch=decodePatch(flash[6]);rawFromPedal=flash[6].slice();ram.live[0]=1;ram.live[5]=70;prompt=()=>'Open'");
  await run(ctx, "libRename(6)");
  assert.equal(at(6), "Open:1,70");
});

test("the stored patch and the edits play in turn, and no way out of it loses the edits", async () => {
  const start = () => {
    const { ctx, els } = bootEditorVm();
    const sent = midistompOn5(ctx);
    ctx.setTimeout = fn => setTimeout(fn, 0);
    run(ctx, "globalThis.v0=patch.fx[0][2];");
    return { ctx, els, sent, knob: () => run(ctx, "patch.fx[0][2]-v0"), side: () => run(ctx, "abSide()"), dumps: from => sent.slice(from).filter(m => m[4] === 0x28) };
  };
  {
    const { ctx, els, sent, knob, side, dumps } = start();
    assert.equal(side(), "", "nothing changed, nothing to compare");
    run(ctx, "pushUndo();patch.fx[0][2]+=7;mstSet('mode',1);updateActionState()");
    assert.equal(side(), "edited");
    let from = sent.length;
    await run(ctx, "abSwitch()");
    assert.equal(side(), "stored");
    assert.equal(knob(), 0, "the stored value is shown, since it plays");
    assert.equal(els.get("editStatus").textContent, "The stored patch plays");
    assert.equal(run(ctx, "unsavedEdits()"), true, "leaving the patch still asks");
    ctx.__d = dumps(from).at(-1);
    assert.equal(run(ctx, "decodePatch(__d).fx[0][2]-v0"), 0, "and sent");
    assert.ok(!sent.slice(from).some(m => m[4] === 0x32), "nothing is stored");
    from = sent.length;
    await run(ctx, "abSwitch()");
    assert.equal(side(), "edited");
    assert.equal(knob(), 7);
    ctx.__d = dumps(from).at(-1);
    assert.equal(run(ctx, "decodePatch(__d).fx[0][2]-v0"), 7);
    assert.equal(run(ctx, "mstVal.mode"), 1);
    const last = sent.map((m, i) => (m[4] === 0x28 ? i : -1)).filter(i => i >= 0).at(-1);
    assert.ok(sent.slice(last).some(m => m[0] === 0xb0 && m[1] === 93), "the routing set here is sent after the patch");
    assert.equal(run(ctx, "undoStack.length"), 1, "listening is no step in the history");
  }
  {
    // Undo while the stored one plays only goes back to the edits
    const { ctx, knob, side } = start();
    run(ctx, "pushUndo();patch.fx[0][2]+=7");
    await run(ctx, "abSwitch()");
    await run(ctx, "doUndo()");
    assert.deepEqual([side(), knob()], ["edited", 7]);
    // A change made on the stored one starts from it; the edits are two steps back
    await run(ctx, "abSwitch()");
    run(ctx, "pushUndo();patch.fx[0][2]+=2");
    assert.deepEqual([side(), knob()], ["edited", 2]);
    await run(ctx, "doUndo()");
    assert.equal(knob(), 0);
    await run(ctx, "doUndo()");
    assert.equal(knob(), 7);
  }
  {
    // Save to pedal saves the edits, not what plays
    const { ctx, sent } = start();
    run(ctx, "pushUndo();patch.fx[0][2]+=7;confirm=()=>true");
    await run(ctx, "abSwitch()");
    const from = sent.length;
    await run(ctx, '$("storebtn").onclick()');
    const store = sent.findIndex((m, i) => i >= from && m[4] === 0x32);
    assert.ok(store > 0);
    ctx.__d = sent.slice(from, store).filter(m => m[4] === 0x28).at(-1);
    assert.equal(run(ctx, "decodePatch(__d).fx[0][2]-v0"), 7);
  }
  {
    // The cable comes out: the edits are on the screen again
    const { ctx, knob } = start();
    run(ctx, "pushUndo();patch.fx[0][2]+=7");
    await run(ctx, "abSwitch()");
    assert.equal(knob(), 0);
    run(ctx, 'midiOut.state="disconnected";updateActionState()');
    assert.equal(knob(), 7);
    assert.equal(run(ctx, "unsavedEdits()"), true);
  }
});

test("Same level plays the louder of Stored and Edited quieter, and that Master is never stored", async () => {
  const start = () => {
    const { ctx } = bootEditorVm();
    levelPedal(ctx);
    // A write of the patch gives it the Master it is stored with, as MIDISTOMP does
    run(ctx, `const w=send;send=(m,b)=>{if(m[4]===0x28){ram.live[6]=ram.live[19]=ram.master;(globalThis.after=[]).length=0;}else after.push(b?"behind":m[4]===0x32?"store":m[1]);return w(m,b);};globalThis.after=[];
      Object.assign(mstVal,{master:100});mstKnown.master=true;pushUndo();patch.fx[0][2]+=7;updateActionState();`);
    const levels = (stored, edited) => `({stored:{base:100,right:100,play:${stored}},edited:{base:100,right:100,play:${edited}}})`;
    return { ctx, on: (s, e) => run(ctx, `abLevelOn(${levels(s, e)})`), master: () => run(ctx, "ram.live[6]"), its: async () => (await run(ctx, "levelLive()"))[6] };
  };
  {
    const { ctx, on, master, its } = start();
    assert.equal(on(100, 76), true);
    assert.equal(master(), 76);
    assert.equal(await its(), 100, "to the rest of the editor the patch has its own Master");
    await run(ctx, "abSwitch()");
    assert.equal(master(), 100, "the stored one plays as it is");
    await run(ctx, "abSwitch()");
    assert.equal(master(), 76);
    assert.equal(run(ctx, "after[0]"), "behind", "the Master follows the write with no gap");
    assert.equal(run(ctx, "mstVal.master"), 100);
    assert.equal(run(ctx, "mstEdits.size"), 0, "it is no change to the patch");
    await run(ctx, "materialize()");
    assert.equal(master(), 76, "and it stays through any other write");
    await run(ctx, "abLevelOff()");
    assert.deepEqual([master(), run(ctx, "abLevels")], [100, null]);
  }
  {
    // The stored side may be the louder one
    const { ctx, on, master } = start();
    on(60, 100);
    assert.equal(master(), 100);
    await run(ctx, "abSwitch()");
    assert.equal(master(), 60);
    // A change made on it starts from the stored patch: nothing is measured any more
    run(ctx, "pushUndo();patch.fx[0][2]+=2");
    assert.deepEqual([master(), run(ctx, "abLevels")], [100, null]);
  }
  for (const from of ["edited", "stored"]) {
    const { ctx, on, master } = start();
    on(60, 76);
    if (from === "stored") await run(ctx, "abSwitch()");
    run(ctx, "globalThis.kept=null;const z=send;send=(m,b)=>{if(m[4]===0x32)kept=ram.live[6];return z(m,b);};confirm=()=>true");
    await run(ctx, '$("storebtn").onclick()');
    assert.equal(run(ctx, "kept"), 100, `saved while ${from} plays: with its own Master`);
    assert.equal(master(), 100);
  }
  {
    // A store by any other way gives the Master back first
    const { ctx, on, master } = start();
    on(100, 76);
    run(ctx, "storeTo(9)");
    assert.equal(master(), 100);
    assert.equal(run(ctx, "ram.master"), 100);
  }
  {
    // Master set in the editor, or turned on the pedal, is the user's own again
    const { ctx, on, master } = start();
    on(100, 76);
    run(ctx, 'mstSet("master",40)');
    assert.deepEqual([master(), run(ctx, "mstVal.master"), run(ctx, "abLevels")], [40, 40, null]);
    run(ctx, 'mstSet("master",100)');
    on(100, 76);
    run(ctx, "ram.live[6]=ram.live[19]=30");
    await run(ctx, "mstReadLive()");
    assert.deepEqual([master(), run(ctx, "mstVal.master"), run(ctx, "abLevels")], [30, 30, null]);
  }
  {
    // Another patch, no difference left, or no pedal: it ends by itself
    const { ctx, on } = start();
    on(100, 76);
    run(ctx, "send([0xc0,7])");
    assert.equal(run(ctx, "abLevels"), null);
  }
  {
    const { ctx, on, master } = start();
    on(100, 76);
    run(ctx, "patch.fx[0][2]-=7;updateActionState()");
    assert.deepEqual([master(), run(ctx, "abLevels")], [100, null]);
    assert.equal(on(100, 76), false, "nothing to compare, nothing to level");
  }
  {
    const { ctx, on } = start();
    on(100, 76);
    run(ctx, 'midiOut.state="disconnected";updateActionState()');
    assert.equal(run(ctx, "abLevels"), null);
  }
});

test("Solo plays one slot alone, and the others come back as they were by every way out", async () => {
  const start = () => {
    const { ctx, els } = bootEditorVm();
    const sent = midistompOn5(ctx);
    ctx.setTimeout = fn => setTimeout(fn, 0);
    // Three effects, the second one off, stored like that
    run(ctx, `const e=patch.fx.find(f=>f[1]);for(let s=0;s<3;s++)patch.fx[s]=[s===1?0:1,...e.slice(1)];
      rawFromPedal=Array.from(snapBytes());libraryRaw[4]=rawFromPedal.slice();library[4]=decodePatch(libraryRaw[4]);patch=decodePatch(rawFromPedal);updateActionState();`);
    const flags = (p = "patch") => run(ctx, `${p}.fx.slice(0,3).map(f=>f[0]).join("")`);
    const last = from => { ctx.__d = sent.slice(from).filter(m => m[4] === 0x28).at(-1); return ctx.__d && flags("decodePatch(__d)"); };
    return { ctx, els, sent, flags, last };
  };
  {
    const { ctx, els, sent, flags, last } = start();
    assert.equal(flags(), "101");
    let from = sent.length;
    await run(ctx, "soloSlot(1)"); // also a slot that was off
    assert.equal(flags(), "010");
    assert.equal(last(from), "010", "the pedal gets it");
    assert.equal(els.get("editStatus").textContent, "Only slot 2 plays");
    assert.equal(run(ctx, "unsavedEdits()"), false, "listening is no change to the patch");
    await run(ctx, "soloSlot(2)");
    assert.equal(flags(), "001", "another slot takes over");
    from = sent.length;
    await run(ctx, "soloSlot(2)");
    assert.equal(flags(), "101", "and the first switches come back");
    assert.equal(last(from), "101");
    assert.equal(run(ctx, "undoStack.length"), 0);
    assert.ok(!sent.some(m => m[4] === 0x32), "nothing is stored");
  }
  {
    // A knob turned meanwhile stays; Undo takes it back and Solo goes on
    const { ctx, flags } = start();
    await run(ctx, "soloSlot(0)");
    run(ctx, "globalThis.v=patch.fx[0][2];pushUndo();patch.fx[0][2]=v+3");
    assert.equal(run(ctx, "decodePatch(undoStack[0]).fx.slice(0,3).map(f=>f[0]).join('')"), "101", "the history holds the real switches");
    await run(ctx, "doUndo()");
    assert.equal(run(ctx, "patch.fx[0][2]-v"), 0);
    assert.equal(flags(), "100");
    await run(ctx, "doRedo()");
    await run(ctx, "soloSlot(0)");
    assert.deepEqual([run(ctx, "patch.fx[0][2]-v"), flags()], [3, "101"]);
  }
  {
    const { ctx, sent, flags } = start();
    run(ctx, "confirm=()=>true");
    await run(ctx, "soloSlot(0)");
    const from = sent.length;
    await run(ctx, '$("storebtn").onclick()');
    const store = sent.findIndex((m, i) => i >= from && m[4] === 0x32);
    ctx.__d = sent.slice(from, store).filter(m => m[4] === 0x28).at(-1);
    assert.equal(flags("decodePatch(__d)"), "101", "Save to pedal saves the real switches");
  }
  for (const [way, code] of [
    ["the cable comes out", 'midiOut.state="disconnected";updateActionState()'],
    ["the slots are reordered", "slotSwap(0,2)"],
    ["another effect elsewhere", "setSlotEffect(2,BYID[patch.fx[2][1]>>>0])"]
  ]) {
    const { ctx, flags } = start();
    await run(ctx, "soloSlot(0)");
    await run(ctx, code);
    assert.equal(flags(), "101", way);
    assert.equal(run(ctx, "soloKept"), null, way);
  }
  {
    const { ctx, flags } = start();
    await run(ctx, "soloSlot(0)");
    await run(ctx, "setSlotEffect(0,BYID[patch.fx[1][1]>>>0])");
    assert.equal(flags(), "100", "trying effects in the slot that plays alone goes on alone");
    await run(ctx, "soloSlot(0)");
    assert.equal(flags(), "101");
  }
});

test("the mixer is read from the pedal's memory, and tells what was set where", async () => {
  const { ctx, els } = bootEditorVm();
  levelPedal(ctx);
  const known = () => run(ctx, "MST_R50.filter(k=>mstKnown[k]).length");
  run(ctx, "ram.live[0]=1;ram.live[5]=30;ram.live[6]=80;updateActionState()");
  assert.equal(known(), 0);
  await run(ctx, "mstReadLive()");
  assert.equal(known(), 11);
  assert.equal(run(ctx, "[mstVal.mode,mstVal.xf,mstVal.master].join()"), "1,30,80");
  assert.equal(run(ctx, "unsavedEdits()"), false, "what is stored is no change");
  // Turned on the pedal meanwhile
  run(ctx, "ram.live[5]=70");
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstVal.xf"), 70);
  assert.equal(els.get("editStatus").textContent, "Unsaved changes");
  run(ctx, "ram.live[5]=60"); // and once more
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstVal.xf"), 60);
  run(ctx, "ram.live[5]=30");
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "unsavedEdits()"), false, "turned back to what is stored");
  // Set here: an answer of the time before does not undo it
  run(ctx, "mstSet('send',10);ram.live[1]=50");
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstVal.send"), 10);
  // Another patch: all of it is asked again
  run(ctx, "send([0xc0,4])");
  assert.equal(known(), 0);
  // Not the settings, or another firmware: nothing is believed
  run(ctx, "ram.live[11]=0");
  await run(ctx, "mstReadLive()");
  assert.equal(known(), 0);
  run(ctx, 'ram.live[11]=77;PEDAL_ID.midistomp="2.0.4"');
  await run(ctx, "mstReadLive()");
  assert.equal(known(), 0);
});

test("a write of the patch is followed by the mixer settings that are not stored yet", async () => {
  const { ctx } = bootEditorVm(), sent = levelPedal(ctx);
  const crossfade = from => sent.slice(from).filter(m => m[0] === 0xb0 && m[1] === 86).length;
  let from = sent.length;
  await run(ctx, "materialize()");
  assert.equal(crossfade(from), 0, "nothing is known yet");
  run(ctx, "mstSet('xf',30);ram.forget=1");
  from = sent.length;
  await run(ctx, "materialize()");
  const wrote = sent.findIndex((m, i) => i >= from && m[4] === 0x28), again = sent.findIndex((m, i) => i >= from && m[0] === 0xb0 && m[1] === 86);
  assert.ok(wrote >= 0 && again > wrote, "sent after the patch");
  // What was read goes back too: the pedal turns a Parallel patch Serial when its effects change places
  run(ctx, "mstEdits.clear();ram.live[0]=1;ram.live[5]=30");
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstVal.mode"), 1);
  from = sent.length;
  await run(ctx, "slotSwap(0,1)");
  assert.equal(run(ctx, "ram.live[0]"), 1, "still Parallel");
  const mode = sent.slice(from).findIndex(m => m[0] === 0xb0 && m[1] === 93);
  assert.ok(mode > sent.slice(from).findIndex(m => m[4] === 0x28), "Mode follows the swap");
  assert.equal(sent.slice(from)[mode][2], run(ctx, "mstValue(1,mstMax('mode'))"));
  // Only what differs goes, and Master takes Master R along, so that follows it
  run(ctx, "ram.forget=0;ram.live[0]=1;ram.live[6]=94;ram.live[19]=70");
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstVal.mR"), 70);
  const ccs = f => sent.slice(f).filter(m => m[0] === 0xb0).map(m => m[1]).join();
  from = sent.length;
  await run(ctx, "materialize()");
  assert.equal(ccs(from), "", "the pedal has it all");
  run(ctx, "ram.live[6]=100");
  from = sent.length;
  await run(ctx, "materialize()");
  assert.equal(ccs(from), "87,97");
  run(ctx, "mstSet('master',50)");
  assert.equal(run(ctx, "mstVal.mR===mstVal.master"), true);
  // Another patch is on by now: its mixer is left alone
  run(ctx, "patch.name='Else'");
  from = sent.length;
  await run(ctx, "materialize()");
  assert.equal(crossfade(from), 0);
});

test("Save to pedal stores the routing that plays", async () => {
  const { ctx, els } = bootEditorVm();
  const sent = midistompOn5(ctx);
  run(ctx, 'mstSet("mode",1);mstSet("muteB",1);confirm=()=>true;');
  ctx.setTimeout = fn => setTimeout(fn, 0); // no real waits; the pedal never answers the read afterwards
  // As the firmware does it: a patch write loads the stored Mode, a store keeps the one that plays
  let playing = 1, stored = 0, muteB = 0;
  const from = sent.length;
  await run(ctx, '$("storebtn").onclick()');
  for (const m of sent.slice(from)) {
    if (m[4] === 0x28) { playing = stored; ctx.__d = m; muteB = run(ctx, "mstFromDump(__d).muteB"); }
    else if (m[0] === 0xb0 && m[1] === 93) playing = m[2] > 63 ? 1 : 0;
    else if (m[4] === 0x32) stored = playing;
  }
  assert.equal(stored, 1);
  assert.equal(muteB, 1);
  assert.equal(run(ctx, "mstVal.mode"), 1);
  run(ctx, "libraryRaw[4]=__d;updateEditorHeading()");
  assert.equal(els.get("editStatus").textContent, "");
});

test("the notice naming the active slot follows its effect", () => {
  const { ctx, els } = bootEditorVm();
  run(ctx, "loadDemoPatch();setActiveSlot(0,false)");
  const notice = () => els.get("noticeText").textContent;
  assert.equal(notice(), "slot 1 — " + run(ctx, "slotName(patch.fx[0])"));
  run(ctx, "patch.fx[0][1]=patch.fx[1][1];render()");
  assert.equal(notice(), "slot 1 — " + run(ctx, "slotName(patch.fx[1])"));
  run(ctx, 'banner("Something else");patch.fx[0][1]=0;render()');
  assert.equal(notice(), "Something else"); // any other notice is left alone
});

test("Unsaved changes compares the buffer with the stored patch when that patch is known", () => {
  const { ctx, els } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const label = () => (run(ctx, "updateEditorHeading()"), els.get("editStatus").textContent);
  assert.equal(run(ctx, "bufferDiffersFromStored()"), null); // number unknown
  fakePedal(ctx);
  run(ctx, "curProg=4;libraryRaw[4]=Array.from(snapBytes());library[4]=decodePatch(libraryRaw[4]);");
  assert.equal(run(ctx, "bufferDiffersFromStored()"), false);

  // The flag alone used to decide: set by any edit, never cleared by undoing it
  run(ctx, "hasLocalEdits=true;editPatchGeneration=patchGeneration;");
  assert.equal(label(), "");

  const was = run(ctx, "patch.fx[0][2]");
  run(ctx, `patch.fx[0][2]=${was + 1}`);
  assert.equal(label(), "Unsaved changes");
  run(ctx, `patch.fx[0][2]=${was}`);
  assert.equal(label(), "");
  run(ctx, "patch.fx[1][0]=0");
  assert.equal(label(), "Unsaved changes");
  run(ctx, 'patch.fx[1][0]=1;patch.name="Renamed"');
  assert.equal(label(), "Unsaved changes");
  run(ctx, 'patch.name="Shoegaze";patch.tempo=97');
  assert.equal(label(), "Unsaved changes");

  // Number unknown (an edited buffer matches no stored patch): the one stored patch with this name stands in
  run(ctx, "patch.tempo=118;curProg=null;hasLocalEdits=false;");
  assert.equal(label(), "");
  run(ctx, `patch.fx[0][2]=${was + 1}`);
  assert.equal(label(), "Unsaved changes");
  run(ctx, `patch.fx[0][2]=${was}`);
  assert.equal(label(), "");

  // Two stored patches with this name, or none: it cannot be told, so the flag decides
  run(ctx, "libraryRaw[9]=libraryRaw[4].slice();library[9]=decodePatch(libraryRaw[9]);");
  assert.equal(run(ctx, "bufferDiffersFromStored()"), null);
  assert.equal(label(), "");
  run(ctx, "hasLocalEdits=true;editPatchGeneration=patchGeneration;");
  assert.equal(label(), "Unsaved changes");
  run(ctx, "libraryRaw[4]=null;library[4]=null;libraryRaw[9]=null;library[9]=null;hasLocalEdits=false;");
  assert.equal(run(ctx, "bufferDiffersFromStored()"), null);
  assert.equal(label(), "");
});

test("setSlotBlocks changes several slots as one edit, and a null block empties a slot", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const sent = fakePedal(ctx);
  const before = run(ctx, "JSON.stringify(patch.fx)");
  const id = run(ctx, "patch.fx[1][1]"),
    params = run(ctx, "BYID[patch.fx[1][1]].params.length");
  assert.equal(await run(ctx, `setSlotBlocks([[0,{id:${id},on:1,values:[3,99999]}],[3,null],[2,{id:${id},on:0,values:[]}]])`), true);
  const fx = JSON.parse(run(ctx, "JSON.stringify(patch.fx)"));
  assert.equal(fx[0][1], id);
  assert.equal(fx[0][2], 3);
  assert.equal(fx[0][3], run(ctx, `BYID[${id}].params[1].max||100`), "values are held to the effect's range");
  assert.deepEqual(fx[3], Array(11).fill(0));
  assert.deepEqual(fx[2].slice(0, 2), [0, id]);
  assert.equal(fx[2][2], run(ctx, `BYID[${id}].params[0].default||0`), "a missing value is the effect's default");
  assert.equal(run(ctx, "undoStack.length"), 1, "one undo step for all three");
  assert.equal(sent.filter(m => m[4] === 0x31).length, params * 2, "live values for the two slots that hold an effect");
  assert.ok(sent.filter(m => m[4] === 0x31).every(m => m[5] === 0 || m[5] === 2));
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "JSON.stringify(patch.fx)"), before);
  assert.equal(await run(ctx, "setSlotBlocks([])"), false);
  assert.equal(await run(ctx, "setSlotBlock(0,null)"), false, "one block still needs to be a block");
});

test("tempoToPedal writes the patch with its new tempo, after what is under way", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  run(ctx, "setPatchTempo(133)");
  await run(ctx, "tempoToPedal()"); // nothing connected: nothing to do, and no error
  const sent = fakePedal(ctx),
    wrote = () => sent.filter(m => m[4] === 0x28).map(m => run(ctx, `decodePatch(${JSON.stringify(Array.from(m))}).tempo`));
  await run(ctx, "tempoToPedal()");
  assert.deepEqual(wrote(), [133]);
  run(ctx, "midiAction(()=>sleep(60))();setPatchTempo(90)");
  await run(ctx, "tempoToPedal()");
  assert.deepEqual(wrote(), [133, 90], "it waited for the action before it");
  run(ctx, "READ_ONLY=true;setPatchTempo(100)");
  await run(ctx, "tempoToPedal()");
  assert.equal(wrote().length, 2, "never to a pedal that is only read");
});

test("takeSlot takes a slot, its switch or one knob from another patch, one undo step each", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  const sent = fakePedal(ctx);
  const fx = () => JSON.parse(run(ctx, "JSON.stringify(patch.fx)")),
    steps = () => run(ctx, "undoStack.length"),
    before = fx(),
    other = before.map(f => f.slice());
  other[0][2] = before[0][2] - 7;
  other[0][3] = before[0][3] + 5;
  other[1][0] = 0;
  other[2] = other[0].slice();
  other[3] = Array(11).fill(0);
  ctx.other = other;

  assert.equal(await run(ctx, "takeSlot(0,other[0],0)"), true);
  assert.equal(fx()[0][2], other[0][2]);
  assert.equal(fx()[0][3], before[0][3], "the other knob that differs stays");
  assert.equal(steps(), 1);
  assert.ok(sent.some(m => m[4] === 0x31 && m[5] === 0 && m[6] === 2 && m[7] === other[0][2]), "heard at once");

  assert.equal(await run(ctx, "takeSlot(1,other[1],-1)"), true);
  assert.deepEqual(fx()[1], [0, ...before[1].slice(1)], "only the switch");
  assert.equal(await run(ctx, "takeSlot(2,other[2])"), true);
  assert.deepEqual(fx()[2], other[2], "the effect with all its knobs");
  assert.equal(await run(ctx, "takeSlot(3,other[3])"), true);
  assert.deepEqual(fx()[3], Array(11).fill(0), "an empty slot too");
  assert.equal(steps(), 4);

  assert.equal(await run(ctx, "takeSlot(1,other[0],0)"), false, "a knob of another effect fits nowhere");
  assert.equal(steps(), 4);
  for (let i = 0; i < 4; i++) await run(ctx, "doUndo()");
  assert.deepEqual(fx(), before);
});

test("a knob that became steps: a favorite, a preset and Take from before it give the mode they meant", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  run(ctx, 'var rooms=DB.custom.find(e=>e.name==="Rooms"),mode=rooms.params.findIndex(p=>p.name==="Mode"),step=rooms.params[mode].choices[3];');
  assert.ok(run(ctx, "step.was[0]>rooms.params[mode].max"), "the old number lies beyond the steps");
  run(ctx, "var old=rooms.params.map(p=>p.default||0);old[mode]=step.was[0];");
  const now = () => run(ctx, "patch.fx[0][mode+2]"),
    want = run(ctx, "step.value");
  await run(ctx, "setSlotBlocks([[0,{id:rooms.id,on:1,values:old}]])");
  assert.equal(now(), want, "a favorite, or a copied slot");
  await run(ctx, "setSlotEffect(0,rooms)");
  assert.notEqual(now(), want);
  run(ctx, "presetLoad(0,rooms,old)");
  assert.equal(now(), want, "a preset");
  await run(ctx, "setSlotEffect(0,rooms)");
  assert.equal(await run(ctx, "takeSlot(0,[1,rooms.id,...old],mode)"), true);
  assert.equal(now(), want, "one knob of another patch");
});

test("blockRoom moves the effects aside, loses none and keeps their order", () => {
  const { ctx } = bootEditorVm();
  const all = JSON.parse(run(ctx, `JSON.stringify([4,5,6].flatMap(N=>Array.from({length:2**N},(_,bits)=>Array.from({length:N},(_,i)=>!!(bits>>i&1)))
    .flatMap(empty=>Array.from({length:N+1},(_,at)=>at).flatMap(at=>[0,1,2,3,4,5,6].map(n=>({empty,at,n,room:blockRoom(empty,at,n)}))))))`));
  assert.ok(all.length > 3000);
  for (const { empty, at, n, room } of all) {
    const what = JSON.stringify({ empty, at, n, room }),
      held = empty.flatMap((e, i) => (e ? [] : [i]));
    if (n < 1 || n > empty.length - held.length) {
      assert.equal(room, null, what);
      continue;
    }
    const { start, order } = room;
    assert.deepEqual([...order].sort(), empty.map((_, i) => i), what);
    assert.ok(order.slice(start, start + n).length === n && order.slice(start, start + n).every(o => empty[o]), what);
    assert.deepEqual(order.filter(o => !empty[o]), held, what);
    assert.equal(order.slice(0, start).filter(o => !empty[o]).length, held.filter(i => i < at).length, what);
    // Where the right has room nothing on the left moves
    if (at + n + held.filter(i => i >= at).length <= empty.length) {
      assert.equal(start, at, what);
      assert.ok(held.filter(i => i < at).every(i => order[i] === i), what);
    }
  }
});

test("a piece of a chain goes in between, with the buses, the mixer and Undo intact", async () => {
  const { ctx } = bootEditorVm(),
    sent = levelPedal(ctx);
  // Two effects on Bus A, one on Bus B, three slots free
  run(ctx, `for(const s of [3,4,5])patch.fx[s].fill(0);
    rawFromPedal=encodePatch(patch,rawFromPedal);[1,1,2,1,0,0].forEach((z,s)=>{rawFromPedal[MS_ROUTE[s]]=rawFromPedal[MS_ROUTE[s]]&~3|z;});rawPatch=rawFromPedal.slice();
    ram.live[0]=1;updateActionState()`);
  await run(ctx, "mstReadLive()");
  assert.equal(run(ctx, "mstZones.join()"), "1,1,2,1,0,0");
  const ids = () => run(ctx, "patch.fx.map(f=>f[1]).join()").split(",").map(Number),
    was = ids(),
    before = run(ctx, "JSON.stringify(patch.fx)"),
    blocks = "[slotBlock(2),{...slotBlock(0),on:0}]";
  run(ctx, "ram.forget=1");
  const from = sent.length;
  assert.equal(await run(ctx, `insertBlocks(1,${blocks})`), true);
  assert.deepEqual(ids(), [was[0], was[2], was[0], was[1], was[2], 0]);
  assert.equal(run(ctx, "patch.fx[2][0]"), 0, "an effect kept as off goes in off");
  assert.equal(run(ctx, "mstFromDump(rawFromPedal).zones.join()"), "1,1,1,1,2,2", "Bus A takes them, Bus B stays with its effect");
  const mode = sent.slice(from).findLastIndex(m => m[0] === 0xb0 && m[1] === 93);
  assert.ok(mode > sent.slice(from).findLastIndex(m => m[4] === 0x28), "still Parallel");
  assert.equal(run(ctx, "undoStack.length"), 1);
  await run(ctx, "doUndo()");
  assert.equal(run(ctx, "JSON.stringify(patch.fx)"), before);
  assert.equal(run(ctx, "mstFromDump(rawFromPedal).zones.slice(0,3).join()"), "1,1,2");
  // At the end of a bus
  assert.equal(await run(ctx, `insertBlocks(2,${blocks},{zone:1})`), true);
  assert.deepEqual(ids(), [was[0], was[1], was[2], was[0], was[2], 0]);
  assert.equal(run(ctx, "mstFromDump(rawFromPedal).zones.join()"), "1,1,1,1,2,2");
  // No room: nothing happens
  const now = run(ctx, "JSON.stringify(patch.fx)"),
    steps = run(ctx, "undoStack.length");
  assert.equal(await run(ctx, `insertBlocks(0,${blocks})`), false);
  assert.equal(run(ctx, "JSON.stringify(patch.fx)"), now);
  assert.equal(run(ctx, "undoStack.length"), steps);
});

test("likelyProg: the pedal's number, else the one stored patch of this name, else unknown", () => {
  const { ctx, els } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  fakePedal(ctx);
  const stored = at => run(ctx, `libraryRaw[${at}]=Array.from(snapBytes());library[${at}]=decodePatch(libraryRaw[${at}]);`);
  const heading = () => (run(ctx, "updateEditorHeading()"), [els.get("currentPatch").textContent, els.get("currentPatch").title]);
  assert.equal(run(ctx, "likelyProg()"), null, "nothing stored under this name");
  assert.match(heading()[0], /^-- · Shoegaze/);
  assert.match(heading()[1], /has not said which patch/);

  stored(6);
  run(ctx, "patch.fx[0][2]=(patch.fx[0][2]+1)%40"); // edited: no longer byte-equal to the stored patch
  assert.equal(run(ctx, "likelyProg()"), 6);
  assert.match(heading()[0], /^07 · Shoegaze/);
  assert.match(heading()[1], /found by its name/);
  assert.equal(run(ctx, "bufferDiffersFromStored()"), true);

  stored(20); // a second patch of the same name: it can no longer be told
  assert.equal(run(ctx, "likelyProg()"), null);
  assert.match(heading()[0], /^-- · /);

  run(ctx, "curProg=20"); // the pedal says so: that settles it, twins or not
  assert.equal(run(ctx, "likelyProg()"), 20);
  assert.deepEqual(heading(), ["21 · Shoegaze", ""]);

  run(ctx, 'curProg=null;patch.name=""');
  assert.equal(run(ctx, "likelyProg()"), null, "a patch with no name matches nothing");
});

test("askProgram: the pedal's answer is a hint that changes nothing by itself", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  fakePedal(ctx);
  // A pedal that answers the request for its program with a program change, as an MS-70CDR does
  run(ctx, "midiOut.send=d=>{__sent.push(Array.from(d));if(d[4]===0x33)setTimeout(()=>onMidi({data:new Uint8Array([0xc0,7])}),5);}");
  run(ctx, "curProg=null;pushUndo();patch.fx[0][2]=3;actionCancelled=false;");
  assert.equal(await run(ctx, "askProgram()"), 7);
  assert.equal(run(ctx, "curProg"), null, "the caller decides whether to believe it");
  assert.equal(run(ctx, "undoStack.length"), 1, "and it is not a patch change: the history stays");
  assert.equal(run(ctx, "actionCancelled"), false);
  assert.equal(ctx.__sent.filter(m => m[4] === 0x33).length, 1);

  // A program change that nobody asked for is still the pedal changing patch
  run(ctx, "onMidi({data:new Uint8Array([0xc0,9])})");
  assert.equal(run(ctx, "curProg"), 9);

  // No answer: null
  run(ctx, "midiOut.send=d=>{__sent.push(Array.from(d));};");
  assert.equal(await run(ctx, "askProgram(60)"), null);

  // A read-only pedal is not asked at all
  ctx.__sent.length = 0;
  run(ctx, "READ_ONLY=true");
  assert.equal(await run(ctx, "askProgram(60)"), null);
  assert.equal(ctx.__sent.length, 0);
});

test("a quick reconnect believes the pedal's patch number only when the stored patch agrees", () => {
  const src = PE_HTML;
  assert.match(src, /const probed=got\?await askProgram\(\):null;/);
  assert.match(src, /snapRestore\(snap,probed\)/);
  assert.match(src, /curProg=whichProg\(rawFromPedal,probed,snap\.cur\);/);
  const from = src.indexOf("const agrees=i=>", src.indexOf("function whichProg("));
  const rule = src.slice(from, src.indexOf("\n}", from));
  // The same rule, run on plain data
  const run = new Function("hits", "exact", "nm", "library", "probed", "before", rule);
  const pick = (hits, nm, library, probed, snap) => run(hits, hits, nm, library, probed, snap.cur);
  const lib = n => Array.from({ length: 50 }, (_, i) => ({ name: n[i] || "Empty" }));
  const names = { 4: "Roland SPC" };
  assert.equal(pick([], "Roland SPC", lib(names), 4, { cur: null }, 50), 4, "edited buffer, same name: believed");
  assert.equal(pick([], "Roland SPC", lib(names), 49, { cur: null }, 50), null, "the pedal named a patch of another name: not believed");
  assert.equal(pick([5, 6, 49], "Empty", lib(names), 49, { cur: 5 }, 50), 49, "identical patches: the answer tells them apart");
  assert.equal(pick([4], "Roland SPC", lib(names), 49, { cur: null }, 50), 4, "a wrong answer does not beat the one patch that matches");
  assert.equal(pick([5, 6], "Empty", lib(names), null, { cur: null }, 50), null, "no answer, twins: unknown, as before");
});

test("the kept copy of the bank follows every change to it", () => {
  const src = PE_HTML;
  const body = (name, to) => src.slice(src.indexOf(name), src.indexOf(to, src.indexOf(name)));
  // Every bank change redraws the list, and the list's redraw brings the quick-reconnect snapshot up to date
  assert.match(body("function renderLibrary(){", "library.slice"), /snapSoon\(\);/);
  assert.match(src, /function snapSoon\(\)\{[^}]*snapSave\(\)/);
  // An erase leaves the raw copy an empty patch too, not the patch that was erased
  const erase = body("async function libDelete(i){", "log(`erased");
  assert.match(erase, /libraryRaw\[i\]=back/);
  assert.match(erase, /else libraryRaw\[i\]=/);
  // A store makes the bank's copy of that patch what was stored
  const store = body('$("storebtn").onclick', "banner(fresh?");
  assert.match(store, /libraryRaw\[curProg\]=fresh\.slice\(\)/);
});

test("a damaged file list is not kept for the quick reconnect, nor believed from it", () => {
  const { ctx } = bootEditorVm();
  run(ctx, 'fsIndex=[{file:"Hydra.ZDL",gid:8,fxid:1},{file:"Spool.ZDL",gid:8,fxid:2}]');
  const sound = files => run(ctx, `fsFilesSound(${JSON.stringify(files)})`);
  const info = { gid: 8, fxid: 1, version: "1.00" };
  assert.equal(sound([{ name: "HYDRA.ZDL", info }, { name: "STOCK.ZDL", info: null }, { name: "FLST_SEQ.ZDT" }]), true);
  assert.equal(sound([{ name: "HYDRA.ZDL", info }, { name: "HYDRA.ZDL", info }]), false, "a file named twice");
  assert.equal(sound([{ name: "HYDRA.ZDL", info: null }]), false, "one of this project's effects with no header");
  assert.equal(sound(null), false);
  const src = PE_HTML;
  assert.match(src, /if\(!fsFilesSound\(snap\.files\)\)throw/);
  assert.match(src, /fsFilesSound\(fsFiles\.files\)&&!fsFiles\.files\.some\(f=>f\.id&&f\.info===undefined\)\?fsFiles\.files\.map/);
});

test("a guess never decides where Store writes: it only fills in the question", () => {
  const src = PE_HTML;
  const store = src.slice(src.indexOf('$("storebtn").onclick'), src.indexOf("await waitIdle(3000)", src.indexOf('$("storebtn").onclick')));
  assert.match(store, /if\(curProg==null\)\{/, "Store still asks whenever the pedal has not named the patch");
  assert.match(store, /prompt\([\s\S]*likelyProg\(\)/, "and offers the likely number as the answer");
  assert.doesNotMatch(store.replace(/prompt\([\s\S]*?\);/, ""), /curProg=likelyProg/);
});

test("whatever leaves the current patch asks first when it has unsaved changes, once, and only then", async () => {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch()");
  fakePedal(ctx);
  const asked = [];
  let answer = false;
  ctx.confirm = m => (asked.push(m), answer);
  ctx.prompt = m => (asked.push(m), answer ? "New" : null);
  // Past the question: the first thing each action does is wait for the pedal or read from it
  run(ctx, `globalThis.went=0;const stop=()=>{went++;throw new Error("went on");};
    waitIdle=stop;readOnce=stop;readAll=stop;writeRaw=stop;writeSlot=stop;
    curProg=4;for(const i of [4,5,6]){libraryRaw[i]=Array.from(snapBytes());library[i]=decodePatch(libraryRaw[i]);}
    LLIB.folders=[{name:"Mine",patches:[{name:"Kept",raw:b64FromBytes(snapBytes()),ts:0}]}];curFolder=0;`);
  const actions = {
    load: "loadStoredPatch(5)", swap: "libSwap(5,6)", rename: "libRename(5)", erase: "libDelete(5)",
    write: "llWriteToSlot(0,0,5)", copy: "llSaveFromPedal(5,0)", backup: "backupBank()",
    saveBank: "llSaveBank()", writeFolder: "llWriteFolder()", clear: "clearBank()",
  };
  const act = async code => {
    asked.length = 0;
    run(ctx, "went=0;busy=false");
    await Promise.resolve(run(ctx, `(async()=>{try{await ${code}}catch(e){if(e.message!=="went on")throw e;}})()`));
    return { asked: asked.length, warned: asked.filter(m => /has unsaved changes/.test(m)).length, went: run(ctx, "went") > 0 };
  };
  const asksAnyway = new Set(["rename", "erase", "write", "saveBank", "writeFolder", "clear"]);
  for (const [name, code] of Object.entries(actions)) {
    run(ctx, "patch=decodePatch(libraryRaw[4]);library[5]=decodePatch(libraryRaw[5]);curProg=4;");
    answer = true;
    assert.deepEqual(await act(code), { asked: asksAnyway.has(name) ? 1 : 0, warned: 0, went: true }, name + ", nothing edited");
    run(ctx, "library[5]=decodePatch(libraryRaw[5]);curProg=4;patch=decodePatch(libraryRaw[4]);patch.fx[0][2]++;");
    answer = false;
    assert.deepEqual(await act(code), { asked: 1, warned: 1, went: false }, name + ", edited, cancelled");
    assert.equal(run(ctx, "curProg"), 4);
    assert.equal(run(ctx, "unsavedEdits()"), true, name + " keeps the edits");
    answer = true;
    assert.deepEqual(await act(code), { asked: 1, warned: 1, went: true }, name + ", edited, confirmed");
  }
  // Renaming the current patch keeps its edits, so it has nothing to warn about
  run(ctx, "curProg=4;patch=decodePatch(libraryRaw[4]);patch.fx[0][2]++;");
  answer = false;
  assert.equal((await act("libRename(4)")).warned, 0);
});

test("reconnecting by itself never settles for a MIDI port that is not the pedal's", async () => {
  const { ctx } = bootEditorVm();
  const port = { name: "Keystation 49", state: "connected", connection: "closed", open: async () => {}, send() {} };
  ctx.navigator.requestMIDIAccess = async () => ({ inputs: new Map([["i", port]]), outputs: new Map([["o", port]]) });
  await run(ctx, "connect({quick:true})");
  assert.equal(run(ctx, "midiOut"), null);
});

// Ports that answer (or not) the two questions Connect asks first: who are you, and what are you playing
function fakePorts(ctx, name, answer) {
  const sent = [];
  const inp = { name, state: "connected", connection: "open", open: async () => {} };
  const out = {
    name,
    state: "connected",
    connection: "open",
    send(d) {
      d = Array.from(d);
      sent.push(d);
      const back = answer(d);
      if (back) setTimeout(() => inp.onmidimessage && inp.onmidimessage({ data: Uint8Array.from(back) }), 1);
    }
  };
  ctx.performance.now = () => Date.now();
  ctx.navigator.requestMIDIAccess = async () => ({ inputs: new Map([["i", inp]]), outputs: new Map([["o", out]]) });
  return sent;
}
const IDENTITY = [0xf0, 0x7e, 0, 6, 2, 0x52, 0x61, 0, 0, 0, 0x32, 0x2e, 0x31, 0x30, 0xf7];

for (const [what, name, answer] of [
  ["another MIDI device", "Keystation 49", () => null],
  ["a pedal that does not answer", "ZOOM MS Series", () => null],
  ["a pedal that names itself but sends no patch", "ZOOM MS Series", d => (d[1] === 0x7e ? IDENTITY : null)]
])
  test("Connect with " + what + ": the demo on screen is not taken for its patch, and nothing is read", async () => {
    const { ctx, els } = bootEditorVm();
    run(ctx, "loadDemoPatch()");
    const sent = fakePorts(ctx, name, answer);
    const t = Date.now();
    await run(ctx, "connect()");
    assert.ok(Date.now() - t < 5000, "gives up quickly");
    assert.equal(run(ctx, "midiOut"), null);
    assert.equal(run(ctx, "PEDAL_ID"), null);
    assert.equal(run(ctx, "patch.name").trim(), "Shoegaze", "the demo is still there");
    assert.equal(run(ctx, "library.filter(Boolean).length"), 0);
    assert.equal(sent.filter(d => d[0] === 0xc0 || d[0] === 0xb0).length, 0, "no patch was changed");
    assert.match(els.get("connectionState").textContent, /Offline/);
  });

// A pedal that can be unplugged, muted and plugged in again: patch 5 and patch 10 of its bank, and its edit buffer
async function livePedal() {
  const { ctx } = bootEditorVm();
  run(ctx, "loadDemoPatch();fsReadInstalled=async()=>{};DEVID=0x61;");
  const make = name => JSON.parse(run(ctx, `(()=>{const p=decodePatch(snapBytes());p.name=${JSON.stringify(name)};return JSON.stringify(Array.from(encodePatch(p,snapBytes())));})()`));
  const pedal = { bank: { 4: make("Five"), 9: make("Ten") }, at: 4, mute: false, on: true };
  pedal.buffer = pedal.bank[4].slice();
  pedal.sent = fakePorts(ctx, "ZOOM MS Series", d => {
    if (!pedal.on || pedal.mute) return null;
    if (d[1] === 0x7e) return IDENTITY;
    if (d[0] === 0xc0) {
      pedal.at = d[1];
      pedal.buffer = pedal.bank[d[1]].slice();
    } else if (d.length === 146) pedal.buffer = d.slice();
    else if (d[4] === 0x29) return pedal.buffer;
    else if (d[4] === 0x33) return [0xc0, pedal.at];
    return null;
  });
  const ports = await ctx.navigator.requestMIDIAccess();
  ctx.navigator.requestMIDIAccess = async () => ports;
  ctx._bank = pedal.bank;
  run(ctx, "readAll=async()=>{for(const i of [4,9]){libraryRaw[i]=_bank[i].slice();library[i]=decodePatch(_bank[i].slice());}curProg=4;}");
  const plug = on => {
    pedal.on = on;
    for (const p of [ports.inputs.get("i"), ports.outputs.get("o")]) {
      p.state = on ? "connected" : "disconnected";
      ports.onstatechange({ port: p });
    }
  };
  await run(ctx, "connect()");
  assert.equal(run(ctx, "LINK.up&&LINK.full&&!!midiOut"), true, "connected");
  const until = async js => {
    for (const end = Date.now() + 9000; Date.now() < end; await new Promise(r => setTimeout(r, 30))) if (run(ctx, js)) return;
    assert.fail("never: " + js);
  };
  return { ctx, pedal, plug, until };
}

test("the cable goes: the patch stays, what was running stops, and the pedal's return changes nothing", async () => {
  const { ctx, pedal, plug, until } = await livePedal();
  ctx._cut = () => plug(false);
  assert.equal(await run(ctx, "midiAction(async()=>{_cut();send(zx([0x29]));return 'ran on';})()"), false);
  assert.equal(run(ctx, "LINK.state"), "lost");
  assert.equal(run(ctx, "midiOut"), null);
  assert.equal(run(ctx, "patch.name.trim()"), "Five");
  assert.equal(run(ctx, "PEDAL_ID.model"), "MS-70CDR", "still that pedal: its look and DSP budget stay");
  pedal.sent.length = 0;
  plug(true);
  await until("!LINK.state");
  assert.equal(run(ctx, "patch.name.trim()+curProg"), "Five4");
  assert.equal(pedal.sent.filter(d => d.length === 146 || d[0] === 0xc0).length, 0, "nothing written, no patch changed");
});

test("edits made while the pedal was away go to the patch they belong to, and only when asked for", async () => {
  for (const choice of ["mine", "pedal"]) {
    const { ctx, pedal, plug, until } = await livePedal();
    ctx._choice = choice;
    run(ctx, "linkChoice=async()=>_choice");
    plug(false);
    run(ctx, "patch.fx[1][0]=0;markDirty(1,0)");
    pedal.at = 9; // it woke up on another patch
    pedal.buffer = pedal.bank[9].slice();
    pedal.sent.length = 0;
    plug(true);
    await until("!LINK.state");
    const first = pedal.sent.find(d => d.length === 146 || d[0] === 0xc0);
    if (choice === "mine") {
      assert.deepEqual(first, [0xc0, 4], "back to its own patch before anything is written");
      ctx._buffer = pedal.buffer;
      assert.equal(run(ctx, "(p=>p.name.trim()+p.fx[1][0])(decodePatch(_buffer))"), "Five0");
      assert.equal(run(ctx, "curProg"), 4);
    } else {
      assert.equal(first, undefined, "nothing written");
      assert.equal(run(ctx, "patch.name.trim()+curProg"), "Ten9");
    }
  }
});

test("a pedal that stops answering is noticed after something was sent, and never asked while left alone", async () => {
  const { ctx, pedal, until } = await livePedal();
  run(ctx, "LINK.okAt=-1e9");
  pedal.sent.length = 0;
  pedal.mute = true;
  await new Promise(r => setTimeout(r, 1800));
  assert.equal(pedal.sent.length, 0);
  assert.equal(run(ctx, "LINK.state"), "");
  run(ctx, "rawParam(0,2,5)");
  await until("LINK.state==='silent'");
  assert.equal(pedal.sent.filter(d => d[1] === 0x7e).length, 2, "asked twice before giving up");
  pedal.mute = false;
  await until("!LINK.state&&!midiActionActive");
  assert.equal(run(ctx, "!!midiOut"), true);
});
