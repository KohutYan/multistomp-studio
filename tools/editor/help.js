/* What the knobs do: the line under a slot's faders and under "Try it", and the tooltips where there is no room
   for a line. The words are in help.json; docs/HELP-TEXTS.md says how to write them. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.help = function (S) {
    const { readHelp, knobHelp, modeHelp, effectHelp, effectHelpKey, defaultOf, valueText } = root.EditorCore;
    let texts = null,
      stock = null;
    const isZoom = effect => {
      stock = stock || new Set(E.DB.stock.map(e => e.id));
      return stock.has(effect.id);
    };
    const helpFor = (effect, param, values) =>
      texts && effect ? knobHelp(texts, effect, param, isZoom(effect), values) : null;
    const aboutEffect = effect => (texts && effect ? effectHelp(texts, effect) : "");
    const effectFacts = effect => {
      const own = texts && texts.effects.get(effectHelpKey(effect.name));
      return { is: own ? own.is : "", like: own ? own.like : "" };
    };
    const helpTip = (effect, param) => {
      const h = helpFor(effect, param);
      return h ? `${h.name}: ${h.text}` : param.name;
    };

    // Fills `line` with the knob under the pointer, else the focused one, else what the effect is.
    // `paramOf(node)` finds the knob a node of `box` belongs to; `valuesOf()` gives the knobs' values, for an effect
    // whose knobs change with its mode. Returns the function that redraws it.
    function helpLine(line, box, paramOf, effectOf, valuesOf = () => null) {
      const name = document.createElement("b"),
        text = document.createElement("span"),
        dflt = document.createElement("small");
      line.classList.add("knob-help");
      line.append(name, text, dflt);
      let over = null,
        focused = null;
      const draw = () => {
        const effect = effectOf(),
          param = over || focused;
        const help = param && helpFor(effect, param, valuesOf());
        line.hidden = !effect || !texts;
        if (line.hidden) return;
        const mode = param ? null : modeHelp(texts, effect, valuesOf());
        name.textContent = param
          ? help
            ? help.name
            : param.name
          : (effect.shortName || effect.name) + (mode ? ": " + mode.label : "");
        text.textContent = param ? (help ? help.text : "") : mode ? mode.is : aboutEffect(effect);
        const start = param ? defaultOf(param) : null;
        dflt.textContent = start == null ? "" : "Default " + valueText(param, start, E.formatKnobVal);
      };
      box.addEventListener("pointerover", e => {
        over = paramOf(e.target);
        draw();
      });
      box.addEventListener("pointerleave", () => {
        over = null;
        draw();
      });
      box.addEventListener("focusin", e => {
        focused = paramOf(e.target);
        draw();
      });
      box.addEventListener("focusout", () => {
        focused = null;
        draw();
      });
      // A mode just chosen says what it is
      box.addEventListener("change", () => draw());
      draw();
      return draw;
    }

    // The slot inspector's line, one per card. The engine makes new cards, so this runs at every sync.
    const onPhone = () => document.documentElement.classList.contains("phone");
    const paramAt = node => {
      const w = !onPhone() && node.closest && node.closest(".knob");
      return (w && w._param) || null;
    };
    function mountKnobHelp(card, idx) {
      const effectOf = () => (E.patch && E.patch.fx[idx] && E.BYID[E.patch.fx[idx][1]]) || null,
        valuesOf = () => E.patch.fx[idx].slice(2);
      if (!card._drawHelp) {
        const line = document.createElement("div");
        card.querySelector(".knobs").before(line); // on a phone it reads under the header; the desktop grid puts it last
        card._drawHelp = helpLine(line, card, paramAt, effectOf, valuesOf);
        card.addEventListener("click", toggleNote);
      }
      card._drawHelp();
      const effect = effectOf(),
        inGrid = S.slotsEl.dataset.view === "grid";
      for (const w of card.querySelectorAll(".knob")) {
        const help = effect && w._param ? helpFor(effect, w._param, valuesOf()) : null,
          label = w.querySelector(".kl"),
          slider = w.querySelector('[role="slider"], select');
        w.classList.toggle("has-help", !!help);
        if (label) {
          const back =
            w._value && w._value.defaultText && !onPhone()
              ? `Double-click for the default, ${w._value.defaultText}`
              : "";
          label.title = [!help ? label.textContent : inGrid ? `${help.name}: ${help.text}` : "", back]
            .filter(Boolean)
            .join("\n");
        }
        if (slider && help) slider.setAttribute("aria-description", help.text);
      }
    }

    // A phone has no pointer to rest on a name: a tap on it opens the text under the fader, another closes it
    function toggleNote(e) {
      const label = e.target.closest(".kl"),
        w = label && label.closest(".knob");
      if (!w || !w._param || !onPhone()) return;
      const open = w.querySelector(".knob-note"),
        fx = E.patch.fx[S.selectedSlot],
        help = helpFor(E.BYID[fx[1]], w._param, fx.slice(2));
      if (open) open.remove();
      else if (help) {
        const note = document.createElement("p");
        note.className = "knob-note";
        note.textContent = (help.name === w._param.name ? "" : help.name + ". ") + help.text;
        if (w._value && !w._value.isDefault()) {
          const back = document.createElement("button");
          back.type = "button";
          back.textContent = "Default " + w._value.defaultText;
          back.onclick = () => {
            w._value.reset();
            back.remove();
          };
          note.append(back);
        }
        w.appendChild(note);
      }
    }

    function loadHelp() {
      return fetch("help.json", { cache: "no-store" })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error("help.json: " + r.status))))
        .then(file => {
          texts = readHelp(file);
          S.helpLoaded = true;
          if (S.syncInspectorCards) S.syncInspectorCards();
          if (S.renderFxBrowser) S.renderFxBrowser();
          if (S.renderShop) S.renderShop();
        })
        .catch(() => {}); // without it the knobs have their names, as before
    }
    Object.assign(S, { aboutEffect, effectFacts, helpTip, helpLine, mountKnobHelp, loadHelp });
  };
})(globalThis);
