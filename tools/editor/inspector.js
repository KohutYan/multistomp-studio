/* The slot inspector (fader rows, status strip, 6-Grid view) and the routing node inspector. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.inspector = function (S) {
    const { $ } = S;
    const { CAT_META, catKeyFor } = root.EditorCategories;
    const { clockBpm, noteChoices, noteToFree } = root.EditorCore;

    const slotsEl = $("slots");
    const VIEW_KEY = "pe-layout-view-v1";
    const applyViewMode = mode => {
      slotsEl.dataset.view = mode;
      S.setViewIcon(mode);
      try {
        localStorage.setItem(VIEW_KEY, mode);
      } catch (_) {}
      syncInspectorCards();
    };
    S.viewBtn.onclick = () => applyViewMode(slotsEl.dataset.view === "inspector" ? "grid" : "inspector");
    slotsEl.dataset.view = (typeof localStorage !== "undefined" && localStorage.getItem(VIEW_KEY)) || "inspector";
    S.setViewIcon(slotsEl.dataset.view);
    // The wheel only scrolls. The engine's own handlers would change the mode or the knob that happens to pass
    // under the pointer, so it is caught on the way down to them; the scrolling itself goes on.
    slotsEl.addEventListener("wheel", e => e.stopPropagation(), { capture: true, passive: true });

    // Inspector shows each parameter as a slider row. The knob stays the model: the slider drives the
    // knob's own _setNorm/_release (the path a drag takes) and mirrors the value the knob reports.
    function mountSliders(card) {
      card.querySelectorAll(".knob").forEach(w => {
        if (w._noteSync) w._noteSync(); // the tempo may have changed
        if (w.classList.contains("mode-selector") || w.querySelector(".kslider")) return;
        const cv = w.querySelector("canvas"),
          kv = w.querySelector(".kv");
        if (!cv || !kv || typeof w._setNorm !== "function") return;
        const sl = document.createElement("div");
        sl.className = "kslider";
        sl.tabIndex = 0;
        sl.setAttribute("role", "slider");
        sl.setAttribute("aria-label", cv.getAttribute("aria-label") || "");
        sl.setAttribute("aria-valuemin", "0");
        sl.append(document.createElement("i"), document.createElement("b"));
        const maxOf = () => +cv.getAttribute("aria-valuemax") || 1,
          nowOf = () => +cv.getAttribute("aria-valuenow") || 0;
        const sync = () => {
          sl.style.setProperty("--p", String(Math.max(0, Math.min(1, nowOf() / maxOf()))));
          sl.setAttribute("aria-valuemax", String(maxOf()));
          sl.setAttribute("aria-valuenow", String(nowOf()));
          sl.setAttribute("aria-valuetext", cv.getAttribute("aria-valuetext") || String(nowOf()));
        };
        new MutationObserver(sync).observe(cv, {
          attributes: true,
          attributeFilter: ["aria-valuenow", "aria-valuetext"]
        });
        sync();
        // The span a modulation cable moves the value across, and where it is now. Called for every tick of
        // the engine's modulation, so nothing is touched unless it changed.
        const range = document.createElement("u"),
          mark = document.createElement("s");
        range.hidden = mark.hidden = true;
        sl.insertBefore(range, sl.lastChild);
        sl.append(mark);
        const seen = {};
        const setVar = (name, v) => {
          if (seen[name] !== v) sl.style.setProperty(name, (seen[name] = v));
        };
        w._modShow = (n, span) => {
          const on = n != null && !!span && span.high > span.low; // depth 0 moves nothing
          if (range.hidden === on) range.hidden = !on;
          if (mark.hidden === (on && span.moves)) mark.hidden = !(on && span.moves);
          if (!on) return;
          setVar("--lo", span.low.toFixed(4));
          setVar("--hi", span.high.toFixed(4));
          setVar("--at", n.toFixed(4));
        };
        let drag = false;
        const at = e => {
          const r = sl.getBoundingClientRect();
          w._setNorm((e.clientX - r.left - 8) / Math.max(1, r.width - 16));
        };
        const end = () => {
          if (!drag) return;
          drag = false;
          if (typeof w._release === "function") w._release();
        };
        sl.addEventListener("pointerdown", e => {
          if (e.button !== 0) return;
          drag = true;
          try {
            sl.setPointerCapture(e.pointerId);
          } catch (_) {}
          sl.focus();
          at(e);
          e.preventDefault();
        });
        sl.addEventListener("pointermove", e => {
          if (!drag) return;
          if (e.buttons === 0) {
            end();
            return;
          }
          at(e);
        });
        sl.addEventListener("pointerup", end);
        sl.addEventListener("pointercancel", end);
        sl.addEventListener("lostpointercapture", end);
        sl.addEventListener("keydown", e => {
          const step = e.shiftKey ? 10 : 1;
          let next = nowOf();
          if (e.key === "ArrowUp" || e.key === "ArrowRight") next += step;
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next -= step;
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = maxOf();
          else return;
          e.preventDefault();
          w._setNorm(next / maxOf());
          if (typeof w._release === "function") w._release();
        });
        w.insertBefore(sl, kv);
        mountNotes(w, sl, kv, nowOf, maxOf);
      });
    }

    // "♪" beside a time or rate knob: its value as a note. A knob with notes of its own keeps the tempo by
    // itself from then on. For one without, the milliseconds are set once, and a button in the value's place
    // offers the new ones when the tempo has changed since.
    const noteSet = new Map(); // "slot:effect:knob" -> {label, raw}, for knobs without notes of their own
    function mountNotes(w, sl, kv, nowOf, maxOf) {
      const p = w._param;
      const bpm = () => clockBpm(E.patch && E.patch.tempo);
      const list = () => noteChoices(p, bpm(), E.KNOB_NOTES);
      if (!p || !list().length) return;
      const slot = [...slotsEl.querySelectorAll(".slot")].indexOf(w.closest(".slot"));
      const key = [slot, E.patch.fx[slot][1] >>> 0, p.name].join(":");
      const go = raw => {
        w._setNorm(raw / maxOf());
        if (typeof w._release === "function") w._release();
      };
      const box = document.createElement("span"),
        sel = document.createElement("select"),
        fix = document.createElement("button");
      box.className = "note-pick";
      box.append("♪", sel);
      sel.setAttribute("aria-label", p.name + " as a note");
      sel.title = p.fmt.set
        ? `Set ${p.name} to a note's length at the patch tempo`
        : `Set ${p.name} to a note: it then follows the tempo by itself`;
      fix.type = "button";
      fix.className = "note-fix";
      const sync = () => {
        const now = nowOf(),
          notes = list(),
          set = noteSet.get(key);
        if (set && set.raw !== now) noteSet.delete(key); // turned by hand since, or another patch
        const kept = noteSet.get(key),
          at = kept ? notes.find(n => n.label === kept.label) : notes.find(n => n.raw === now);
        const text = n => (p.fmt.set ? `${n.label} · ${n.raw + (p.disp | 0)} ms` : n.label);
        const first = (p.fmt.names && p.fmt.names[0]) || ""; // OFF on a Sync knob, a number on TremoloRv's Speed
        sel.replaceChildren(
          new Option(/[a-z]/i.test(first) ? first : "No note", ""),
          ...notes.map(n => new Option(text(n), n.label))
        );
        sel.value = at ? at.label : "";
        box.classList.toggle("on", !!at);
        const stale = !!kept && !!at && at.raw !== now;
        fix.hidden = !stale;
        kv.hidden = stale;
        if (!stale) return;
        fix.textContent = "→ " + (at.raw + (p.disp | 0));
        fix.title = `The tempo changed. Set ${p.name} to ${at.raw + (p.disp | 0)} ms, ${at.label} at ${bpm()} BPM. Now it is ${now + (p.disp | 0)} ms`;
        fix.setAttribute("aria-label", fix.title);
        fix.onclick = () => {
          noteSet.set(key, at);
          go(at.raw);
          sync();
        };
      };
      sel.onchange = () => {
        const pick = list().find(n => n.label === sel.value);
        if (p.fmt.set) {
          if (pick) noteSet.set(key, pick);
          else noteSet.delete(key);
        }
        if (pick || !p.fmt.set) go(pick ? pick.raw : noteToFree(p, nowOf(), bpm(), E.KNOB_NOTES));
        sync();
      };
      new MutationObserver(sync).observe(w.querySelector("canvas"), {
        attributes: true,
        attributeFilter: ["aria-valuenow"]
      });
      w._noteSync = sync;
      w.insertBefore(box, kv);
      w.insertBefore(fix, kv);
      sync();
    }

    // Status strip above the faders: what kind of effect this is, whether the pedal has it, and its share
    // of the DSP budget. It pairs with the "SLOT n / On" header of the left column.
    function mountStrip(card, idx) {
      const kn = card.querySelector(".knobs");
      if (!kn || !E.patch || !E.patch.fx[idx]) return;
      const eid = E.patch.fx[idx][1],
        e = eid && E.BYID !== undefined ? E.BYID[eid] : null;
      let strip = kn.querySelector(":scope>.slot-strip");
      if (!e) {
        if (strip) strip.remove();
        return;
      }
      const isCust = E.DB !== undefined && E.DB.custom && E.DB.custom.some(x => x.id === e.id);
      const ck = catKeyFor({ ...e, _custom: isCust }),
        meta = CAT_META[ck] || CAT_META.SFX;
      const installed = E.fsInstalled;
      const budget = E.dspBudget ? E.dspBudget() : 228;
      const cost = Number.isFinite(e.cost) ? Math.round(e.cost) : null;
      const col = S.patchCollapses ? S.patchCollapses().get(idx) || null : null;
      const sig = [
        e.id,
        ck,
        installed ? installed.has(e.id) : "?",
        budget,
        cost,
        !!e.lfoTarget,
        col ? col.kind + ":" + col.from : ""
      ].join("|");
      if (strip && strip.dataset.sig === sig) return;
      if (!strip) {
        strip = document.createElement("div");
        strip.className = "slot-strip";
        kn.prepend(strip);
      }
      strip.dataset.sig = sig;
      strip.textContent = "";
      const chip = (txt, ttl, cls) => {
        const c = document.createElement("span");
        c.className = "strip-chip" + (cls ? " " + cls : "");
        c.textContent = txt;
        if (ttl) c.title = ttl;
        strip.appendChild(c);
      };
      chip(meta.label, "Effect category");
      if (installed)
        chip(
          installed.has(e.id) ? "On pedal" : "Not on pedal",
          installed.has(e.id) ? "Installed on the connected pedal" : "Not installed: add it in the Effects tab",
          installed.has(e.id) ? "" : "warn"
        );
      if (col) chip(col.kind === "left" ? "Drops R ch" : "Mono collapse", col.text, "warn collapse-chip");
      if (e.lfoTarget) chip("LFO", "Its knobs can be driven by the editor's modulation sources");
      const sp = document.createElement("span");
      sp.style.flex = "1";
      strip.appendChild(sp);
      if (cost != null) {
        const d = document.createElement("span");
        d.className = "strip-dsp";
        d.textContent = `DSP ${cost} / ${budget}`;
        d.title = `This effect takes ${cost} of the pedal's ~${budget} DSP budget`;
        const bar = document.createElement("span");
        bar.className = "strip-bar";
        const fill = document.createElement("i");
        fill.style.width = Math.min(100, (cost / budget) * 100) + "%";
        bar.appendChild(fill);
        strip.append(d, bar);
      }
    }

    // Which edges of the fader list hide more rows (drives the fade at that edge)
    function syncScrollFade(sc) {
      if (!sc) return;
      sc.classList.toggle("can-up", sc.scrollTop > 1);
      sc.classList.toggle("can-down", sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
    }

    function syncInspectorCards() {
      const hasP = E.patch !== undefined && !!E.patch;
      slotsEl.hidden = !hasP || !!S.selectedMstNode;
      S.routeInsp.hidden = !hasP || !S.selectedMstNode;
      const cards = [...slotsEl.querySelectorAll(".slot")];
      if (S.selectedSlot >= cards.length) S.selectedSlot = Math.max(0, cards.length - 1);
      cards.forEach((card, idx) => {
        card.classList.toggle("mw-selected", idx === S.selectedSlot);
        if (!card.querySelector(".slot-left")) {
          const left = document.createElement("div");
          left.className = "slot-left";
          const knobs = card.querySelector(".knobs");
          for (const ch of [...card.children]) {
            if (ch !== knobs) left.appendChild(ch);
          }
          card.prepend(left);
        }
        mountSliders(card);
        if (S.mountValues) S.mountValues(card, idx);
        mountStrip(card, idx);
        S.mountBlockTools(card, idx);
        // Row pitch from the parameter count alone (242px is the left column without any hint line), so a
        // bypass hint appearing under the preview cannot change the spacing between faders.
        const kn = card.querySelector(".knobs");
        if (kn) {
          kn.style.setProperty("--pitch", "46px"); // test: constant pitch, the list scrolls when it is longer than the left column
          if (!kn.querySelector(":scope>.knob-scroll")) {
            const sc = document.createElement("div");
            sc.className = "knob-scroll";
            for (const ch of [...kn.children]) if (ch.classList.contains("knob")) sc.appendChild(ch);
            kn.appendChild(sc);
            sc.addEventListener("scroll", () => syncScrollFade(sc), { passive: true });
          }
          syncScrollFade(kn.querySelector(":scope>.knob-scroll"));
          if (S.mountKnobHelp) S.mountKnobHelp(card, idx);
          if (S.mountOwnStart) S.mountOwnStart(card, idx);
        }
      });
      // The view switch sits in the selected slot's header, in either view (not among the block tools:
      // those are hidden in the six-column grid, and this is the way back from it)
      const selHead = cards[S.selectedSlot] && cards[S.selectedSlot].querySelector("h3");
      if (selHead && S.viewBtn.parentElement !== selHead)
        selHead.insertBefore(S.viewBtn, selHead.querySelector(".slot-state"));
    }

    function renderRouteInspector() {
      if (!S.selectedMstNode) {
        S.routeInsp.hidden = true;
        return;
      }
      const mv = S.curMstVal();
      const NODE_MAP = {
        in: { title: "Input Level", keys: ["in", "inR"] },
        route: { title: "ROUTE · Signal Split", keys: ["mode", "send", "ra", "rb"] },
        mix: { title: "MIX · Bus Combine", keys: ["xf", "curve", "ma", "mb", "phase", "out"] },
        out: { title: "Master Output", keys: ["master", "mR"] }
      };
      const spec = NODE_MAP[S.selectedMstNode] || NODE_MAP.route;
      S.routeInsp.hidden = false;
      S.routeInsp.innerHTML = "";
      const head = document.createElement("div");
      head.className = "ri-head";
      const h3 = document.createElement("h3");
      h3.textContent = spec.title + (S.isLiveMst() ? " · MIDISTOMP" : " · Preview");
      const back = document.createElement("button");
      back.type = "button";
      back.textContent = "← Back to Effect";
      back.onclick = () => {
        S.selectedMstNode = null;
        syncInspectorCards();
        S.renderLcdChain();
      };
      head.append(h3, back);
      const grid = document.createElement("div");
      grid.className = "ri-grid";
      const defs = E.MST !== undefined ? E.MST : {};
      for (const k of spec.keys) {
        const d = defs[k];
        if (!d) continue;
        const row = document.createElement("label");
        row.className = "ri-row";
        const lbl = document.createElement("span");
        lbl.textContent = d.label;
        row.appendChild(lbl);
        if (d.options) {
          const sel = document.createElement("select");
          const nOpt = S.isLiveMst() && E.mstMax ? E.mstMax(k) + 1 : d.options.length;
          d.options.slice(0, nOpt).forEach((opt, idx) => {
            const o = document.createElement("option");
            o.value = String(idx);
            o.textContent = opt;
            sel.appendChild(o);
          });
          sel.value = String(mv[k] | 0);
          sel.onchange = () => S.setRoutingParam(k, +sel.value, false);
          row.appendChild(sel);
        } else {
          const inp = document.createElement("input");
          inp.type = "range";
          inp.min = "0";
          inp.max = String(d.max || 100);
          inp.value = String(mv[k] | 0);
          const out = document.createElement("output");
          const fmt = v => (d.pan ? (E.mstPan ? E.mstPan(v) : v + "%") : v + "%");
          out.textContent = fmt(+inp.value);
          inp.oninput = () => {
            out.textContent = fmt(+inp.value);
            S.setRoutingParam(k, +inp.value, true);
          };
          row.append(inp, out);
        }
        grid.appendChild(row);
      }
      S.routeInsp.append(head, grid);
    }

    Object.assign(S, { renderRouteInspector, slotsEl, syncInspectorCards });
  };
})(globalThis);
