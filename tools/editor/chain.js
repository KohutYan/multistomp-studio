/* The signal chain on the LCD: slot nodes on a wire, or two buses for Parallel and Split.

   renderLcdChain() is the one entry point. It rebuilds the nodes only when the chain's structure changed
   (which effects, which view, which zones); anything else, such as selection, bypass or mute, is patched
   onto the nodes that are there. Recreating the node under the cursor drops its hover and replays its CSS
   transition, which showed as a flicker on every click. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.chain = function (S) {
    const { CAT_META, catKeyFor, svgIcon } = root.EditorCategories;
    const { VIBES, ZONE_NAMES, slotsInZone, firstEmptySlot, parseDrop, chainStructure, serialWire, splitWires } =
      root.EditorCore;
    const SVGNS = "http://www.w3.org/2000/svg";
    const PLUS_ICON = '<path d="M12 6v12M6 12h12"/>';
    const LOCK_ICON = '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/>';
    const DICE_ICON =
      '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.1"/><circle cx="15" cy="15" r="1.1"/><circle cx="15" cy="9" r="1.1"/><circle cx="9" cy="15" r="1.1"/><circle cx="12" cy="12" r="1.1"/>';

    const effectOf = id => (id && E.BYID !== undefined ? E.BYID[id] : null);
    const slotCount = () => E.patch.slots || (E.patch.g1 ? 5 : 6);

    /* ---------- What a click or a drop does ---------- */

    const selectSlot = s => {
      S.selectedMstNode = null;
      S.selectedSlot = s;
    };
    // IN, OUT, ROUTE and MIX: a click selects the node for the routing inspector, a second click lets go
    const toggleRoutingNode = key => {
      S.selectedMstNode = S.selectedMstNode === key ? null : key;
      if (E.mstReadSoon) E.mstReadSoon(0); // it may have been turned on the pedal since
      S.syncInspectorCards();
      renderLcdChain();
      S.renderRouteInspector();
    };
    // The LED presses the slot card's own toggle, so bypass has one implementation: the engine's
    const toggleSlot = s => {
      const toggle = S.slotsEl.querySelectorAll(".slot .toggle")[s];
      if (toggle) toggle.click();
    };
    const loadEffect = (s, id) => {
      if (!effectOf(id) || !E.setSlotEffect) return false;
      selectSlot(s);
      E.setSlotEffect(s, E.BYID[id]);
      return true;
    };

    function dropOnSlot(text, s) {
      const d = parseDrop(text);
      if (!d) return;
      if (d.kind === "slot") {
        if (d.slot !== s && E.slotSwap) E.slotSwap(d.slot, s);
      } else if (d.kind === "effect") {
        loadEffect(s, d.id);
      } else {
        const block = S.favList().find(x => x.key === d.key);
        if (block) S.placeFavorite(s, block);
      }
    }
    function dropOnZone(text, z) {
      const d = parseDrop(text);
      if (!d) return;
      if (d.kind === "slot") {
        S.moveSlotToZone(d.slot, z);
      } else if (d.kind === "favorite") {
        const fav = S.favList().find(x => x.key === d.key);
        if (fav) S.placeFavorite(0, fav, z);
      } else {
        const free = firstEmptySlot(E.patch.fx, slotCount());
        // No free slot: refuse instead of silently replacing whichever slot happens to be selected.
        if (free < 0) {
          if (E.banner) E.banner(`No free slot for ${ZONE_NAMES[z]} — drop the effect onto a slot to replace it.`);
          return;
        }
        if (loadEffect(free, d.id)) S.moveSlotToZone(free, z);
      }
    }
    // The + of an empty zone: take the first free slot into the zone and open the effect picker on it
    function addToZone(z) {
      const free = firstEmptySlot(E.patch.fx, slotCount());
      if (free < 0) return;
      selectSlot(free);
      S.moveSlotToZone(free, z);
      S.syncInspectorCards();
      renderLcdChain();
      const card = S.slotsEl.querySelectorAll(".slot")[free];
      const sel = card && (card.querySelector(".sel-row>select") || card.querySelector("select"));
      if (sel && E.openFxPicker) E.openFxPicker(free, sel);
    }
    // A drop target. A node keeps the event to itself, so the zone around it does not take the drop too.
    function acceptDrops(el, onDrop, { own = false } = {}) {
      el.ondragover = ev => {
        ev.preventDefault();
        if (own) ev.stopPropagation();
        el.classList.add("drag-over");
      };
      el.ondragleave = () => el.classList.remove("drag-over");
      el.ondrop = ev => {
        ev.preventDefault();
        if (own) ev.stopPropagation();
        el.classList.remove("drag-over");
        onDrop(ev.dataTransfer.getData("text/plain") || "");
      };
    }

    /* ---------- The pieces ---------- */

    /* The chain's nodes are drawn boxes, not buttons, so the keyboard needs telling: Tab reaches each one,
       Enter or Space does what a click does, and the arrow keys step along the chain. Activating a node
       redraws the chain, so the focus is handed to the node's new copy. */
    const NODES = ".chain-node, .chain-io, .helix-diamond";
    const nodeSelector = el =>
      el.dataset.slot != null ? `[data-slot="${el.dataset.slot}"]` : `[data-node="${el.dataset.node}"]`;
    function keyable(el, label, selected) {
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", label);
      el.setAttribute("aria-pressed", String(!!selected));
      el.onkeydown = ev => {
        if (ev.target !== el || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (step) {
          const all = [...S.lcdChain.querySelectorAll(NODES)];
          const next = all[all.indexOf(el) + step];
          if (next) next.focus();
        } else if (ev.key === "Enter" || ev.key === " ") {
          const again = nodeSelector(el);
          el.click();
          const now = S.lcdChain.querySelector(again);
          if (now) now.focus();
          // IN, OUT and the routing nodes are marked in place, not redrawn
          for (const n of S.lcdChain.querySelectorAll(NODES))
            n.setAttribute("aria-pressed", String(n.classList.contains("sel")));
        } else return;
        ev.preventDefault();
        ev.stopPropagation();
      };
    }

    // Read from a connected pedal and not among its effects: the slot is silent there
    function isAbsent(s) {
      const f = E.patch && E.patch.fx[s],
        eid = f ? f[1] : 0;
      return !!eid && !!E.midiOut && !!E.fsInstalled && !E.fsInstalled.has(eid >>> 0);
    }
    function makeChainNode(s) {
      const f = E.patch.fx[s];
      const eid = f[1],
        on = !!f[0];
      const e = effectOf(eid);
      const isCust = e && E.DB.custom && E.DB.custom.some(x => x.id === e.id);
      const ck = e ? catKeyFor({ ...e, _custom: isCust }) : null;
      const meta = ck ? CAT_META[ck] : null;

      const absent = isAbsent(s);
      const node = document.createElement("div");
      node.className =
        "chain-node" +
        (eid ? "" : " empty") +
        (on ? "" : " off") +
        (absent ? " missing" : "") +
        (s === S.selectedSlot && !S.selectedMstNode ? " sel" : "");
      if (meta) node.style.setProperty("--c", meta.color);
      node.draggable = true;
      node.dataset.slot = String(s);
      node.title = absent
        ? `Slot ${s + 1}: ${e ? e.name : "this effect"} is not on the pedal, so the slot is silent there`
        : e
          ? `Slot ${s + 1}: ${e.name} — click to edit, drag to swap or move bus`
          : `Slot ${s + 1}: Empty — click or drop effect here`;
      node.ondragstart = ev => {
        ev.dataTransfer.setData("text/plain", "S" + s);
        ev.dataTransfer.effectAllowed = "move";
      };
      acceptDrops(node, text => dropOnSlot(text, s), { own: true });
      node.onclick = () => {
        selectSlot(s);
        S.syncInspectorCards();
        renderLcdChain();
        S.renderFxBrowser();
        if (E.setActiveSlot)
          try {
            E.setActiveSlot(s, false);
          } catch (_) {}
      };

      const box = document.createElement("div");
      box.className = "chain-box";
      box.innerHTML = svgIcon(meta ? meta.svg : PLUS_ICON);
      if (eid) {
        const led = document.createElement("button");
        led.type = "button";
        led.className = "chain-led" + (on ? " on" : "");
        led.title = on ? "Bypass slot" : "Enable slot";
        led.setAttribute("aria-label", `Toggle slot ${s + 1}`);
        led.onclick = ev => {
          ev.stopPropagation();
          toggleSlot(s);
        };
        box.appendChild(led);
      }
      // The randomizer leaves a locked slot alone
      const lock = document.createElement("button");
      lock.type = "button";
      lock.className = "chain-lock";
      lock.innerHTML = svgIcon(LOCK_ICON);
      lock.onclick = ev => {
        ev.stopPropagation();
        S.toggleLock(s);
      };
      box.appendChild(lock);
      const caps = document.createElement("div");
      caps.className = "chain-captions";
      const lbl = document.createElement("div");
      lbl.className = "chain-node-lbl";
      lbl.textContent = e ? e.name : eid ? "0x" + (eid >>> 0).toString(16) : "Empty";
      const sub = document.createElement("div");
      sub.className = "chain-node-sub";
      sub.textContent = e && Number.isFinite(e.cost) ? `${Math.round(e.cost)} DSP` : `Slot ${s + 1}`;
      sub.appendChild(document.createElement("span")).className = "st-badge";
      caps.append(lbl, sub);
      node.append(box, caps);
      keyable(
        node,
        e
          ? `Slot ${s + 1}: ${e.name}${on ? "" : ", bypassed"}${absent ? ", not on the pedal" : ""}`
          : `Slot ${s + 1}: empty`,
        s === S.selectedSlot && !S.selectedMstNode
      );
      return node;
    }

    function makeIo(label, key) {
      const el = document.createElement("div");
      el.className = "chain-io" + (S.selectedMstNode === key ? " sel" : "");
      el.dataset.node = key;
      el.textContent = label;
      el.title = `Click to inspect ${label} level`;
      el.onclick = () => toggleRoutingNode(key);
      keyable(el, `${label} level`, S.selectedMstNode === key);
      return el;
    }
    function makeDiamond(label, sub, key) {
      const wrap = document.createElement("div");
      wrap.className = "helix-diamond-wrap";
      const diamond = document.createElement("div");
      diamond.className = "helix-diamond" + (S.selectedMstNode === key ? " sel" : "");
      diamond.dataset.node = key;
      diamond.title = `Click to inspect ${label} settings`;
      diamond.innerHTML = `<span class="helix-diamond-in">${label}<small>${sub}</small></span>`;
      diamond.onclick = () => toggleRoutingNode(key);
      keyable(diamond, `${label} settings`, S.selectedMstNode === key);
      wrap.appendChild(diamond);
      return { wrap, diamond };
    }
    function makePlus(z) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "helix-drop-plus";
      b.textContent = "+";
      b.title = `Add or drop an effect into ${ZONE_NAMES[z]}`;
      b.onclick = () => addToZone(z);
      return b;
    }
    // A zone's contents: its slots, or a + while the patch still has a free slot. Then it takes drops.
    function fillZone(el, z, view) {
      const list = slotsInZone(E.patch.fx, view.zones, view.nSlots, z);
      if (list.length) list.forEach(s => el.appendChild(makeChainNode(s)));
      else if (view.hasFreeSlot) el.appendChild(makePlus(z));
      acceptDrops(el, text => dropOnZone(text, z));
      return el;
    }
    function makeZone(label, z, view) {
      const el = document.createElement("div");
      el.className = "helix-zone";
      el.innerHTML = `<span class="helix-zone-lbl">${label}</span>`;
      return fillZone(el, z, view);
    }
    function makeBus(z, name, color, muteKey, soloIdx, view) {
      const mv = view.mv;
      const bus = document.createElement("div");
      bus.className = "helix-bus" + (mv[muteKey] ? " muted" : "");
      bus.style.setProperty("--bus-c", color);
      bus.dataset.mute = muteKey;
      const head = document.createElement("div");
      head.className = "helix-bus-head";
      const buttons = document.createElement("span");
      buttons.className = "helix-bus-ms";
      const button = (text, title, onclick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.title = title;
        b.onclick = e => {
          e.stopPropagation();
          onclick();
        };
        return b;
      };
      if (view.hasFreeSlot) buttons.appendChild(button("+", `Add effect to ${name}`, () => addToZone(z)));
      const mute = button("M", `Mute ${name}`, () => S.setRoutingParam(muteKey, S.curMstVal()[muteKey] ? 0 : 1, false));
      if (mv[muteKey]) mute.classList.add("on");
      mute.dataset.ms = "m";
      const solo = button("S", `Solo ${name}`, () =>
        S.setRoutingParam("solo", S.curMstVal().solo === soloIdx ? 0 : soloIdx, false)
      );
      if (mv.solo === soloIdx) solo.classList.add("on");
      solo.dataset.ms = "s";
      solo.dataset.solo = String(soloIdx);
      buttons.append(mute, solo);
      head.append(Object.assign(document.createElement("span"), { textContent: name }), buttons);
      bus.appendChild(head);
      return fillZone(bus, z, view);
    }

    // The bar above the chain: the three routing modes, the input mode when a pedal is there, the status
    // line and the Modulation button.
    function buildHead(view, sig) {
      const head = document.createElement("div");
      head.className = "chain-stage-head";
      head.dataset.sig = sig;
      const left = document.createElement("div");
      left.className = "chain-head-left";
      const tag = document.createElement("span");
      tag.className = "live-tag";
      tag.textContent = "SIGNAL CHAIN";
      const seg = document.createElement("div");
      seg.className = "mode-seg";
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", "Routing mode");
      ["Serial", "Parallel", "Split"].forEach((label, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        const blocked = idx === 2 && !view.stereoIn;
        if (blocked) {
          b.classList.add("needs-stereo");
          b.title = "Split sends L to Bus A and R to Bus B, so it needs stereo input";
        }
        b.onclick = () => {
          if (blocked) {
            if (E.banner)
              E.banner(
                "Split needs stereo input: set SETTINGS > INPUT to Stereo on the pedal, then switch IN: MONO to IN: STEREO next to the mode buttons."
              );
            return;
          }
          S.setRoutingParam("mode", idx, false);
        };
        seg.appendChild(b);
      });
      left.append(tag, seg);
      if (view.live && view.inputSel) {
        // Mirrors the pedal's SETTINGS > INPUT (it cannot be read over USB); Mode is scaled to it. The
        // engine keeps that choice in its own select, so the button drives the select.
        const inBtn = document.createElement("button");
        inBtn.type = "button";
        inBtn.className = "chain-in-mode";
        inBtn.textContent = view.stereoIn ? "In: Stereo" : "In: Mono";
        inBtn.title = "Must match SETTINGS > INPUT on the pedal. Split is offered only with Stereo. Click to switch.";
        inBtn.onclick = () => {
          view.inputSel.value = view.stereoIn ? "mono" : "stereo";
          view.inputSel.dispatchEvent(new Event("change"));
          renderLcdChain();
          S.renderRouteInspector();
        };
        left.appendChild(inBtn);
      }

      const right = document.createElement("div");
      right.className = "chain-head-right";
      // Chain Randomizer: pick a vibe, roll the dice
      const vibe = document.createElement("select");
      vibe.className = "chain-vibe";
      vibe.setAttribute("aria-label", "Randomizer vibe");
      vibe.title = "What kind of chain the dice rolls";
      for (const [key, v] of Object.entries(VIBES)) {
        const o = document.createElement("option");
        o.value = key;
        o.textContent = v.label;
        vibe.appendChild(o);
      }
      vibe.value = S.vibe;
      vibe.onchange = () => S.setVibe(vibe.value);
      const dice = document.createElement("button");
      dice.type = "button";
      dice.className = "chain-dice";
      dice.innerHTML = svgIcon(DICE_ICON);
      dice.title = "Roll a random chain in this vibe. Locked slots stay; Undo brings the old chain back";
      dice.setAttribute("aria-label", "Roll a random chain");
      dice.onclick = () => S.rollChain();
      const roller = document.createElement("span");
      roller.className = "chain-roller";
      roller.append(vibe, dice);
      if (S.allOffBtn) right.appendChild(S.allOffBtn); // the one button: moved here, not copied
      right.append(roller, Object.assign(document.createElement("span"), { className: "chain-head-status" }));
      head.append(left, right);
      return head;
    }

    // Serial: IN, the slots in order, OUT, on one wire. Returns the function that draws the wire.
    function buildSerial(body, svg, view) {
      const wire = document.createElement("div");
      wire.className = "chain-wire-wrap";
      const inEl = makeIo("IN", "in"),
        outEl = makeIo("OUT", "out");
      wire.appendChild(inEl);
      for (let s = 0; s < view.nSlots; s++) wire.appendChild(makeChainNode(s));
      wire.appendChild(outEl);
      body.appendChild(wire);
      return () => {
        const br = body.getBoundingClientRect();
        if (!br.width) return;
        const ir = inEl.getBoundingClientRect(),
          or = outEl.getBoundingClientRect();
        svg.innerHTML = serialWire({
          y: (ir.top + ir.bottom) / 2 - br.top,
          inRight: ir.right - br.left,
          outLeft: or.left - br.left
        });
      };
    }

    // Parallel / Split: IN -> [Pre] -> <ROUTE> -> (Bus A / Bus B) -> <MIX> -> [Post] -> OUT.
    // Returns the function that draws the wires.
    function buildSplit(body, svg, view) {
      const wrap = document.createElement("div");
      wrap.className = "helix-wrap";
      const preEl = makeZone("PRE", 0, view);
      const buses = document.createElement("div");
      buses.className = "helix-buses";
      const busAEl = makeBus(1, "BUS A", "var(--cat-reverb)", "muteA", 1, view);
      const busBEl = makeBus(2, "BUS B", "var(--cat-delay)", "muteB", 2, view);
      buses.append(busAEl, busBEl);
      const postEl = makeZone("POST", 3, view);
      const inEl = makeIo("IN", "in"),
        outEl = makeIo("OUT", "out");
      const route = makeDiamond("ROUTE", view.sendText, "route"),
        mix = makeDiamond("MIX", view.mixText, "mix");
      wrap.append(inEl, preEl, route.wrap, buses, mix.wrap, postEl, outEl);
      body.appendChild(wrap);

      return () => {
        const br = body.getBoundingClientRect();
        if (!br.width) return;
        // A bus's wire runs through the middle of its first node (or its +), not of the bus box
        const laneY = bus => {
          const target = bus.querySelector(".chain-box, .helix-drop-plus");
          if (target) {
            const r = target.getBoundingClientRect();
            return (r.top + r.bottom) / 2 - br.top;
          }
          const r = bus.getBoundingClientRect(),
            cs = getComputedStyle(bus);
          const pt = parseFloat(cs.paddingTop) || 30,
            pb = parseFloat(cs.paddingBottom) || 36;
          return r.top - br.top + pt + (r.height - pt - pb) / 2;
        };
        const span = el => {
          const r = el.getBoundingClientRect();
          return { left: r.left - br.left, right: r.right - br.left };
        };
        const ir = inEl.getBoundingClientRect();
        const busSpan = span(busAEl);
        const m = S.curMstVal();
        svg.innerHTML = splitWires({
          mainY: (ir.top + ir.bottom) / 2 - br.top,
          inRight: ir.right - br.left,
          outLeft: outEl.getBoundingClientRect().left - br.left,
          route: span(route.diamond),
          mix: span(mix.diamond),
          busLeft: busSpan.left,
          busRight: busSpan.right,
          busA: { y: laneY(busAEl), muted: !!m.muteA || m.solo === 2 },
          busB: { y: laneY(busBEl), muted: !!m.muteB || m.solo === 1 }
        });
      };
    }

    /* ---------- State that changes without a rebuild ---------- */

    function patchState(nSlots) {
      const m = S.curMstVal();
      const collapses = S.patchCollapses ? S.patchCollapses() : null;
      S.lcdChain.querySelectorAll(".chain-node[data-slot]").forEach(n => {
        const sl = +n.dataset.slot,
          on = !!E.patch.fx[sl][0];
        n.classList.toggle("sel", sl === S.selectedSlot && !S.selectedMstNode);
        n.classList.toggle("off", !on);
        n.classList.toggle("missing", isAbsent(sl)); // the pedal's effect list arrives after the first drawing
        const led = n.querySelector(".chain-led");
        if (led) {
          led.classList.toggle("on", on);
          led.title = on ? "Bypass slot" : "Enable slot";
        }
        // A Mode knob can turn an effect from mono to stereo, so this follows the knobs and upstream width
        const f = E.patch.fx[sl];
        const col = collapses ? collapses.get(sl) || null : null;
        n.classList.toggle("stereo-collapse", !!col);
        if (S.markStereo) S.markStereo(n.querySelector(".st-badge"), f[1], f.slice(2), false, col);
        const isLocked = S.lockedSlots.has(sl);
        n.classList.toggle("locked", isLocked);
        const lock = n.querySelector(".chain-lock");
        if (lock) {
          lock.title = isLocked
            ? "Locked: the dice leaves this slot alone. Click to unlock"
            : "Lock this slot against the dice";
          lock.setAttribute("aria-label", `${isLocked ? "Unlock" : "Lock"} slot ${sl + 1}`);
          lock.setAttribute("aria-pressed", String(isLocked));
        }
      });
      // "All slots off" is a toggle: lit while every effect of the patch is off
      const allOff = document.getElementById("allSlotsOff");
      if (allOff) {
        const dark = E.patch.fx.some(f => f[1]) && E.patch.fx.every(f => !f[0]);
        if (allOff.dataset.offTitle === undefined) allOff.dataset.offTitle = allOff.title;
        allOff.setAttribute("aria-pressed", String(dark));
        allOff.title = dark
          ? "Slots back on: switch on what was on before All slots off (not saved to pedal memory)"
          : allOff.dataset.offTitle;
      }
      S.lcdChain
        .querySelectorAll("[data-node]")
        .forEach(el => el.classList.toggle("sel", S.selectedMstNode === el.dataset.node));
      S.lcdChain.querySelectorAll(".mode-seg button").forEach((bt, i) => bt.classList.toggle("on", m.mode === i));
      S.lcdChain.querySelectorAll(".helix-bus[data-mute]").forEach(bus => {
        bus.classList.toggle("muted", !!m[bus.dataset.mute]);
        const mb = bus.querySelector('[data-ms="m"]'),
          sb = bus.querySelector('[data-ms="s"]');
        if (mb) mb.classList.toggle("on", !!m[bus.dataset.mute]);
        if (sb) sb.classList.toggle("on", m.solo === +sb.dataset.solo);
      });
      const st = S.lcdChain.querySelector(".chain-head-status");
      if (st)
        st.textContent = S.selectedMstNode
          ? `INSPECTING ${S.selectedMstNode.toUpperCase()}`
          : `SLOT ${S.selectedSlot + 1} OF ${nSlots}`;
    }

    // Bring the selected node into view when the chain is wider than its window
    function revealSelected(wrap) {
      const sel = wrap.querySelector(".chain-node.sel, .chain-io.sel, .helix-diamond.sel");
      if (!sel) return;
      const wr = wrap.getBoundingClientRect(),
        sr = sel.getBoundingClientRect(),
        pad = 24;
      if (sr.left < wr.left + pad) wrap.scrollLeft -= wr.left + pad - sr.left;
      else if (sr.right > wr.right - pad) wrap.scrollLeft += sr.right - (wr.right - pad);
    }

    /* ---------- Render ---------- */

    // What the last render drew, to tell a rebuild from a patch
    const drawn = { structure: "", selection: "", wires: null };
    const drawWires = () => {
      if (drawn.wires) drawn.wires();
    };
    const scheduleWireDraw = () => {
      if (drawn.wires) requestAnimationFrame(drawn.wires);
    };
    // The wires are measured from the laid-out nodes, so they are redrawn whenever the layout may have moved
    if (window.ResizeObserver) new ResizeObserver(scheduleWireDraw).observe(S.lcdChain);
    window.addEventListener("resize", scheduleWireDraw);

    // Everything one render needs to know about the patch and the routing
    function readView() {
      const nSlots = slotCount();
      const mv = S.curMstVal(),
        zones = S.curMstZones();
      const live = S.isLiveMst();
      return {
        nSlots,
        mv,
        zones,
        twoBus: mv.mode === 1 || mv.mode === 2,
        live,
        stereoIn: !live || (E.mstStereo && E.mstStereo()),
        inputSel: live ? document.querySelector("#mstRouting .mst-setup select") : null,
        sendText: E.mstPan ? E.mstPan(mv.send) : "AB",
        mixText: E.mstPan ? E.mstPan(mv.xf) : "AB",
        hasFreeSlot: firstEmptySlot(E.patch.fx, nSlots) >= 0
      };
    }

    function drawChain() {
      const hasPatch = !!E.patch;
      S.lcdChain.hidden = !hasPatch;
      if (!hasPatch) {
        drawn.wires = null;
        return;
      }
      if (document.activeElement !== S.bpmInput) S.bpmInput.value = String(E.patch.tempo || 120);
      if (S.selectedSlot >= slotCount()) S.selectedSlot = 0;
      const view = readView();

      const structure = chainStructure({ ...view, fx: E.patch.fx, effectOf });
      const headSig = [view.live, view.stereoIn, !!view.inputSel].join();
      // The selection moved (or what it points at changed): the chain may need to scroll to show it
      const selection = [
        view.mv.mode,
        S.selectedMstNode || "",
        S.selectedSlot,
        E.patch.fx[S.selectedSlot] ? E.patch.fx[S.selectedSlot][1] : 0,
        view.twoBus ? view.zones.join(",") : ""
      ].join("|");
      const selectionMoved = selection !== drawn.selection;
      drawn.selection = selection;

      let head = S.lcdChain.querySelector(".chain-stage-head");
      const oldScroll = S.lcdChain.querySelector(".chain-scroll");
      const headFits = !!head && head.dataset.sig === headSig;

      if (structure === drawn.structure && headFits && oldScroll) {
        patchState(view.nSlots);
        drawWires();
        if (selectionMoved) revealSelected(oldScroll);
        return;
      }

      drawn.structure = structure;
      const scrollLeft = oldScroll ? oldScroll.scrollLeft : 0;
      if (oldScroll) oldScroll.remove();
      if (!headFits) {
        S.lcdChain.innerHTML = "";
        head = buildHead(view, headSig);
        S.lcdChain.appendChild(head);
      }

      const scrollWrap = document.createElement("div");
      scrollWrap.className = "chain-scroll";
      const body = document.createElement("div");
      body.className = "chain-body";
      scrollWrap.appendChild(body);
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("class", "chain-svg");
      svg.setAttribute("aria-hidden", "true");
      body.appendChild(svg);

      drawn.wires = (view.twoBus ? buildSplit : buildSerial)(body, svg, view);
      S.lcdChain.appendChild(scrollWrap);
      scrollWrap.scrollLeft = scrollLeft;
      patchState(view.nSlots);
      if (selectionMoved) revealSelected(scrollWrap);
      drawWires();
    }

    // Function declarations hoist, so the handlers above reach this one
    function renderLcdChain() {
      drawChain();
      if (S.syncHealth) S.syncHealth(true); // the missing-effect notice follows whatever the chain now shows
    }

    Object.assign(S, { renderLcdChain });
  };
})(globalThis);
