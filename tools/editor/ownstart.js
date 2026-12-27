/* How an effect starts when it is put into a slot: with the knobs as they are now instead of the factory's. Kept in
   this browser (the engine's fxStart); for this project's effects it can go into the file on the pedal as well, so
   that one added on the pedal itself starts the same (fsStartWrite). */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.ownstart = function (S) {
    const { $, say } = S;
    const { valueText } = root.EditorCore;
    if (!E.fxStart) return;

    const dlg = document.createElement("dialog");
    dlg.id = "ownStartDialog";
    dlg.setAttribute("aria-labelledby", "ownStartTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="ownStartTitle"></h2><button type="button" id="ownStartClose" aria-label="Close">✕</button></div>' +
      '<p id="ownStartNote" role="status"></p>' +
      '<table class="own-start"><thead><tr><th scope="col">Knob</th><th scope="col">Starts at</th><th scope="col">Now</th></tr></thead><tbody id="ownStartRows"></tbody></table>' +
      '<div class="card-acts"><button type="button" class="primary" id="ownStartGo">Start with these</button><button type="button" id="ownStartBack">Back to factory</button></div>' +
      '<div class="own-start-pedal"><p id="ownStartPedal"></p><button type="button" id="ownStartWrite">Write to the pedal…</button></div>';
    document.body.appendChild(dlg);

    const el = (tag, text, cls) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      n.textContent = text;
      return n;
    };
    const same = (a, b) => a.length === b.length && a.every((v, k) => v === b[k]);
    const factoryOf = effect => effect.params.map(p => p.default ?? 0);
    let slot = 0;
    const effectOf = () => (E.patch && E.BYID[E.patch.fx[slot][1]]) || null;
    const nowOf = effect => effect.params.map((p, k) => E.patch.fx[slot][k + 2] | 0);

    // The pedal's side: what an effect added on the pedal itself starts with
    function pedalSays(effect, start, factory) {
      const file = E.fsStartFile(effect),
        name = effect.name;
      if (!file)
        return {
          text: `This is for the editor. Added on the pedal itself, ${name} starts as its maker set it.`,
          write: false
        };
      const there = !!E.midiOut && !E.READ_ONLY && !!E.fsInstalled && E.fsInstalled.has(effect.id >>> 0),
        kept = (E.fxStarts()[effect.id >>> 0] || {}).pedal || factory;
      if (!there)
        return {
          text: same(start, factory)
            ? ""
            : `It goes into the file of ${name} too when you install or update it here, for when you add it on the pedal itself.`,
          write: false
        };
      return same(kept, start)
        ? { text: `Added on the pedal itself, ${name} starts the same way.`, write: false }
        : {
            text: `Added on the pedal itself, ${name} still starts with ${same(kept, factory) ? "the factory settings" : "the settings you wrote before"}. To change that, its file is written to the pedal again.`,
            write: true
          };
    }

    function draw() {
      const effect = effectOf();
      if (!effect) return dlg.close();
      const factory = factoryOf(effect),
        own = E.fxStart(effect),
        start = own || factory,
        now = nowOf(effect),
        show = (p, v) => valueText(p, v, E.formatKnobVal || null);
      $("ownStartTitle").textContent = `How ${effect.name} starts`;
      $("ownStartNote").textContent =
        `Put into a slot, ${effect.name} starts with ${own ? "your own settings" : "the factory settings"}` +
        (same(start, now) ? ", and that is how its knobs are now." : ".");
      $("ownStartRows").replaceChildren(
        ...effect.params.map((p, k) => {
          const row = document.createElement("tr");
          if (start[k] !== now[k]) row.className = "differs";
          const name = el("th", p.name);
          name.scope = "row";
          row.append(name, el("td", show(p, start[k])), el("td", show(p, now[k])));
          return row;
        })
      );
      $("ownStartGo").disabled = same(start, now);
      $("ownStartBack").hidden = !own;
      const pedal = pedalSays(effect, start, factory);
      $("ownStartPedal").textContent = pedal.text;
      $("ownStartWrite").hidden = !pedal.write;
    }

    function keep(values) {
      const effect = effectOf();
      if (!effect) return;
      // The factory's own positions are no start of one's own
      if (!E.fxStartSave(effect, values && !same(values, factoryOf(effect)) ? values : null)) return;
      E.render(); // "My start" among the presets
      draw();
    }
    $("ownStartGo").onclick = () => keep(nowOf(effectOf()));
    $("ownStartBack").onclick = () => keep(null);
    $("ownStartWrite").onclick = async () => {
      const effect = effectOf();
      dlg.close();
      if (effect && (await E.midiAction(() => E.fsStartWrite(effect))()) === true)
        say(`${effect.name} is written and read back. Power-cycle the pedal, then it starts this way there too.`);
    };
    $("ownStartClose").onclick = () => dlg.close();
    dlg.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    });

    // The button beside a slot's presets. The engine makes new cards, so this runs at every sync
    function mountOwnStart(card, idx) {
      const bar = card.querySelector(".preset-bar");
      if (!bar || bar.querySelector(".own-start-btn")) return;
      const b = el("button", "Start…", "own-start-btn");
      b.type = "button";
      b.title = "Choose how this effect starts when you add it";
      b.onclick = () => {
        slot = idx;
        if (!effectOf()) return;
        draw();
        dlg.showModal();
      };
      bar.append(b);
    }
    Object.assign(S, { mountOwnStart });
  };
})(globalThis);
