/* Exact values in the slot inspector: a number that can be typed, the way back to the knob's default, and a mark
   where the patch stored on the pedal has the knob. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.values = function (S) {
    const { defaultOf, typedValue, valueText } = root.EditorCore;
    const textOf = (param, raw) => valueText(param, raw, E.formatKnobVal);
    const onPhone = () => document.documentElement.classList.contains("phone");

    // The same slot of the patch stored under this number, when it holds the same effect; else null
    function storedSlot(idx) {
      const at = E.midiOut && E.likelyProg ? E.likelyProg() : null,
        kept = at == null || !E.library ? null : E.library[at],
        now = E.patch && E.patch.fx[idx];
      return now && kept && kept.fx[idx] && kept.fx[idx][1] >>> 0 === now[1] >>> 0 ? kept.fx[idx] : null;
    }

    function mountValues(card, idx) {
      card.querySelectorAll(".knob").forEach((w, k) => {
        const p = w._param;
        if (!p || typeof w._setNorm !== "function") return;
        if (!w._value) mountValue(w, idx, k, p);
        w._value.show();
      });
    }

    function mountValue(w, idx, k, p) {
      const max = p.max || 100,
        dflt = defaultOf(p),
        kv = w.querySelector(".kv"),
        label = w.querySelector(".kl"),
        slider = w.querySelector(".kslider"),
        dial = w.querySelector("canvas"), // the knob of the six-slot view
        now = () => E.patch.fx[idx][k + 2],
        set = raw => {
          w._setNorm(raw / max);
          if (typeof w._release === "function") w._release();
        };

      // Where the stored patch has it. Only while the two differ: over the cap there is nothing to see.
      const mark = document.createElement("em");
      mark.hidden = true;
      if (slider) slider.append(mark);
      const show = () => {
        const kept = storedSlot(idx),
          was = kept ? kept[k + 2] : null,
          differs = was != null && was !== now();
        w.classList.toggle("edited", differs);
        mark.hidden = !differs;
        if (differs) mark.style.setProperty("--was", String(Math.max(0, Math.min(1, was / max))));
        const value = kv || w.querySelector("select");
        if (value) value.title = differs ? `Stored in the patch: ${textOf(p, was)}` : kv ? "Click to type a value" : "";
      };

      const reset = () => {
        if (dflt != null && now() !== dflt) set(dflt);
        show();
      };
      label.addEventListener("dblclick", () => {
        if (!onPhone()) reset(); // there a tap opens the knob's text, which has a button for this
      });

      let field = null;
      const type = first => {
        if (field || !kv || kv.hidden || E.editingBlocked()) return;
        field = document.createElement("input");
        field.className = "kv-edit";
        field.type = "text";
        field.autocomplete = "off";
        field.enterKeyHint = "done";
        field.setAttribute("aria-label", `${p.name}, exact value`);
        field.value = first == null ? kv.textContent.replace(/ ms$/, "") : first; // the unit it is in anyway
        // A phone's number pad has no letters and no minus: only for a knob that needs neither
        if (/^\d+$/.test(textOf(p, 0)) && /^\d+$/.test(textOf(p, max))) field.inputMode = "numeric";
        const box = field;
        const close = back => {
          if (field !== box) return;
          field = null;
          w.classList.remove("typing");
          box.remove();
          if (back) (dial.offsetParent || !slider ? dial : slider).focus();
        };
        const take = back => {
          const text = box.value.trim(),
            raw = typedValue(p, text, now(), E.formatKnobVal);
          if (raw == null && text && back) {
            box.classList.add("bad");
            box.title = `From ${textOf(p, 0)} to ${textOf(p, max)}`;
            box.select();
            return;
          }
          close(back);
          if (raw != null && raw !== now()) set(raw);
          show();
        };
        box.addEventListener("input", () => box.classList.remove("bad"));
        box.addEventListener("keydown", e => {
          e.stopPropagation();
          if (e.key === "Enter") take(true);
          else if (e.key === "Escape") close(true);
          else return;
          e.preventDefault();
        });
        box.addEventListener("blur", () => take(false));
        w.classList.add("typing");
        kv.before(box);
        box.focus();
        if (first == null) box.select();
      };
      if (kv) {
        kv.classList.add("typed");
        kv.addEventListener("click", () => type());
      }
      for (const node of kv ? [slider, dial] : [])
        node?.addEventListener("keydown", e => {
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          if (e.key === "Enter") type();
          else if (/^[\d+.-]$/.test(e.key)) type(e.key);
          else if (e.key === "Delete" || e.key === "Backspace") reset();
          else return;
          e.preventDefault();
        });
      new MutationObserver(show).observe(dial, {
        attributes: true,
        attributeFilter: ["aria-valuenow"]
      });
      w._value = {
        show,
        reset,
        isDefault: () => dflt == null || now() === dflt,
        defaultText: dflt == null ? "" : textOf(p, dflt)
      };
    }

    // The label is written again whenever the edited patch or the stored one changes, a save included
    const status = S.$("editStatus");
    if (status)
      new MutationObserver(() => {
        for (const w of S.slotsEl.querySelectorAll(".knob")) if (w._value && E.patch) w._value.show();
      }).observe(status, { childList: true });

    Object.assign(S, { mountValues });
  };
})(globalThis);
