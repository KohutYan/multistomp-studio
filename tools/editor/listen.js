/* "Try it" on a library card: this project's own effects played in the browser, with a sample or the user's
   recording, their knobs live. The sound comes from the effect's own code (tools/listen/, built by
   build/make_listen.py, run in tools/listen/worklet.js). Zoom's and other makers' effects have no source here,
   so they get no button. Nothing is sent to the pedal or anywhere else. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  const RATE = 44100; // the pedal's
  const SOUNDS = [
    ["guitar", "Guitar"],
    ["riff", "Guitar riff"],
    ["chord", "Chord"],
    ["drone", "Drone"],
    ["drums", "Drums"]
  ];
  Shell.parts.listen = function (S) {
    const { $ } = S;
    let effects = {}; // name -> {file}
    const canListen = name => !!effects[name] && !!root.AudioWorkletNode && !!root.WebAssembly;

    const dlg = document.createElement("dialog");
    dlg.id = "listenDialog";
    dlg.setAttribute("aria-labelledby", "listenTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="listenTitle"></h2><button type="button" id="listenClose" aria-label="Close">✕</button></div>' +
      '<div class="listen-bar"><button type="button" class="primary" id="listenPlay">▶ Play</button>' +
      '<button type="button" id="listenOn" title="The effect\'s foot switch"></button>' +
      `<select id="listenSound" aria-label="What to play">${SOUNDS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>` +
      '<button type="button" id="listenPick">Your recording…</button><input type="file" id="listenFile" accept="audio/*" hidden></div>' +
      '<div class="listen-knobs" id="listenKnobs"></div><div id="listenHelp" hidden></div>' +
      '<p class="listen-note" id="listenNote" role="status"></p>' +
      '<p class="hint">The effect\'s own code, running in this browser. Close to the pedal, but the pedal may sound different.</p>';
    document.body.appendChild(dlg);

    const own = document.createElement("option"); // joins the list once a recording is chosen
    own.value = "own";
    let effect = null,
      knobs = [],
      on = true,
      recording = null, // the chosen File
      playing = null; // {ctx, node, source}
    const say = text => ($("listenNote").textContent = text || "");
    const rowParam = node => (node.closest && node.closest(".listen-row") ? node.closest(".listen-row")._param : null);
    const drawHelp = S.helpLine
      ? S.helpLine(
          $("listenHelp"),
          $("listenKnobs"),
          rowParam,
          () => effect,
          () => knobs
        )
      : () => {};
    const send = (index, value) => playing && playing.node && playing.node.port.postMessage({ index, value });

    function stop() {
      const was = playing;
      playing = null;
      if (was) was.ctx.close().catch(() => {});
      $("listenPlay").textContent = "▶ Play";
    }
    const bytes = async url => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(url + ": " + r.status);
      return r.arrayBuffer();
    };
    async function play() {
      stop();
      say("");
      const mine = (playing = { ctx: new AudioContext({ sampleRate: RATE }), node: null, source: null });
      const { ctx } = mine;
      $("listenPlay").textContent = "■ Stop";
      const sound = $("listenSound").value;
      try {
        const [wasm, buffer] = await Promise.all([
          bytes("listen/" + effects[effect.name].file),
          (sound === "own" ? recording.arrayBuffer() : bytes(`../previews/audio/dry_${sound}.wav`))
            .then(b => ctx.decodeAudioData(b))
            .catch(err => {
              if (sound !== "own") throw err;
              throw Object.assign(new Error(recording.name + " is not a recording this browser can play."), {
                own: true
              });
            }),
          ctx.audioWorklet.addModule("listen/worklet.js")
        ]);
        if (playing !== mine) return;
        mine.node = new AudioWorkletNode(ctx, "effect-player", { outputChannelCount: [2] });
        const params = new Float32Array(64);
        params[0] = on ? 1 : 0;
        knobs.forEach((v, i) => (params[5 + i] = v * 0.01));
        await new Promise((resolve, reject) => {
          mine.node.port.onmessage = ({ data }) => {
            if (data === "ready") return resolve();
            reject(new Error(data));
            if (playing === mine) fail(new Error(data)); // it may also stop later, while playing
          };
          mine.node.port.postMessage({ wasm, params });
        });
        if (playing !== mine) return;
        mine.source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
        mine.source.connect(mine.node).connect(ctx.destination);
        mine.source.start();
      } catch (err) {
        if (playing === mine) fail(err);
      }
    }
    function fail(err) {
      stop();
      say(err.own ? err.message : "It can't be played: " + (err.message || err));
    }

    function drawOn() {
      const b = $("listenOn");
      b.textContent = on ? "Effect on" : "Effect off";
      b.setAttribute("aria-pressed", String(on));
    }
    function knobRow(p, i) {
      const row = document.createElement("label"),
        name = document.createElement("span");
      row.className = "listen-row";
      row._param = p;
      name.textContent = p.name;
      row.appendChild(name);
      const set = v => {
        knobs[i] = v;
        send(5 + i, v * 0.01);
      };
      if (p.choices && p.choices.length > 1) {
        const sel = document.createElement("select");
        for (const c of p.choices) sel.add(new Option(c.label, c.value));
        sel.value = String((p.choices.find(c => knobs[i] >= c.from && knobs[i] <= c.to) || p.choices[0]).value);
        sel.onchange = () => set(+sel.value);
        row.appendChild(sel);
      } else {
        const range = document.createElement("input"),
          out = document.createElement("output");
        const text = v => E.formatKnobVal(v, p.disp | 0, p.fmt || null, p.minMs || 10);
        const show = () => {
          out.textContent = text(+range.value);
          range.setAttribute("aria-valuetext", out.textContent);
        };
        range.type = "range";
        range.min = "0";
        range.max = String(p.max);
        range.value = String(knobs[i]);
        range.oninput = () => {
          set(+range.value);
          show();
        };
        show();
        row.append(range, out);
      }
      return row;
    }
    function listenTo(card) {
      effect = E.BYID[card.id];
      knobs = effect.params.map(p => p.default ?? 0);
      on = true;
      drawOn();
      say("");
      $("listenTitle").textContent = "Try " + card.name;
      $("listenKnobs").replaceChildren(...effect.params.map(knobRow));
      drawHelp();
      dlg.showModal();
      $("listenPlay").focus();
    }

    $("listenPlay").onclick = () => (playing ? stop() : play());
    $("listenOn").onclick = () => {
      on = !on;
      drawOn();
      send(0, on ? 1 : 0);
    };
    $("listenSound").onchange = () => playing && play();
    $("listenPick").onclick = () => $("listenFile").click();
    $("listenFile").onchange = () => {
      const file = $("listenFile").files[0];
      $("listenFile").value = "";
      if (!file) return;
      recording = file;
      own.textContent = file.name;
      $("listenSound").appendChild(own);
      $("listenSound").value = "own";
      play();
    };
    $("listenClose").onclick = () => dlg.close();
    dlg.addEventListener("close", stop);

    fetch("listen/index.json", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(data => {
        effects = data.effects;
        if (S.renderShop) S.renderShop();
      })
      .catch(() => {}); // without the list the cards have no "Try it"

    Object.assign(S, { canListen, listenTo });
  };
})(globalThis);
