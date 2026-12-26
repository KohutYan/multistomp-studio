/* Blocks: copy / paste of a slot, and the Favorites kept in this browser: a slot or a piece of the chain. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  // eslint-disable-next-line no-control-regex -- control characters are exactly what a name must not carry
  const CONTROL_CHARS = /[\u0000-\u001f]/g;
  Shell.parts.blocks = function (S) {
    const { say } = S;
    const { validBlock, favoriteBlocks, sameFavorite, validFavorite } = root.EditorCore;
    const { svgIcon } = root.EditorCategories;

    // Blocks: one slot as dialed in (effect, on/off, knob values). Copy / Paste moves one between slots and
    // patches; a favorite is a named block, or several that go in together. Both live in this browser, so they outlast a reload.
    const CLIP_KEY = "pe-slot-clip-v1",
      FAV_KEY = "pe-fav-blocks-v1",
      FAV_CAT = "\u2605fav";

    const lsGet = (k, d) => {
      try {
        const v = JSON.parse(localStorage.getItem(k) || "null");
        return v == null ? d : v;
      } catch (_) {
        return d;
      }
    };
    const lsSet = (k, v) => {
      try {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch (_) {
        say("This browser didn't keep it: its storage is off or full.");
        return false;
      }
    };
    const clipGet = () => {
      const b = lsGet(CLIP_KEY, null);
      return validBlock(b) ? b : null;
    };
    const favList = () => {
      const l = lsGet(FAV_KEY, []);
      return Array.isArray(l) ? l.filter(validFavorite) : [];
    };
    const blockFxName = b => (E.BYID !== undefined && E.BYID[b.id] ? E.BYID[b.id].name : b.fx) || "Unknown effect";
    const favFxNames = f => favoriteBlocks(f).map(blockFxName);
    const curBlock = s => (E.slotBlock && E.patch ? E.slotBlock(s) : null);
    const editLocked = () => E.editingBlocked && E.editingBlocked();
    // Hear one slot alone; the second time the others are as they were
    function solo(s) {
      if (!E.midiOut) return say("Connect the pedal to hear a slot alone.");
      if (E.soloSlot && curBlock(s)) E.soloSlot(s);
    }
    function copySlot(s) {
      const b = curBlock(s);
      if (!b) {
        say(`Slot ${s + 1} is empty: nothing to copy.`);
        return;
      }
      if (!lsSet(CLIP_KEY, b)) return;
      say(`Copied ${blockFxName(b)} with its settings. Paste it into any slot, in this patch or another.`);
      S.syncInspectorCards();
    }
    function placeBlock(s, b) {
      if (!E.patch) {
        if (E.loadDemoPatch) E.loadDemoPatch();
      }
      if (!E.setSlotBlock || !E.patch || !E.patch.fx[s]) return;
      if (editLocked()) {
        say("The pedal is busy or read-only: nothing was changed.");
        return;
      }
      S.selectedMstNode = null;
      S.selectedSlot = s;
      const run = E.midiAction ? E.midiAction(() => E.setSlotBlock(s, b)) : () => E.setSlotBlock(s, b);
      Promise.resolve(run()).then(ok => {
        if (ok === false) return;
        const inst = E.fsInstalled;
        say(
          inst && !inst.has(b.id)
            ? `${blockFxName(b)} is not on the pedal: slot ${s + 1} stays silent until it is installed in the Effects tab.`
            : `${blockFxName(b)} is in slot ${s + 1} with its settings.`
        );
      });
    }
    function pasteSlot(s) {
      const b = clipGet();
      if (!b) {
        say("Nothing copied yet: copy a slot first.");
        return;
      }
      placeBlock(s, b);
    }
    // A favorite of several slots goes in from slot `s` on, or at the end of a bus, and moves what is there; one of
    // a single slot replaces the slot, as a paste does, unless it is dropped on a bus.
    function placeFavorite(s, f, zone = null) {
      const blocks = favoriteBlocks(f);
      if (blocks.length < 2 && zone == null) return placeBlock(s, blocks[0]);
      if (!E.patch && E.loadDemoPatch) E.loadDemoPatch();
      const p = E.patch;
      if (!p || !E.insertBlocks) return;
      if (editLocked()) return say("The pedal is busy or read-only: nothing was changed.");
      const n = p.slots || (p.g1 ? 5 : 6),
        empty = p.fx.slice(0, n).map(x => !x[1]),
        free = empty.filter(Boolean).length;
      if (zone != null) {
        const zones = S.curMstZones();
        s = 0;
        for (let i = 0; i < n; i++) if (!empty[i] && zones[i] <= zone) s = i + 1;
      }
      const room = E.blockRoom(empty, s, blocks.length);
      if (!room) {
        const need = blocks.length === 1 ? "1 free slot" : `${blocks.length} free slots`;
        return say(
          `\u201c${f.name}\u201d needs ${need}, there ${free === 1 ? "is 1" : `are ${free}`}. Nothing was changed.`
        );
      }
      S.selectedMstNode = null;
      S.selectedSlot = room.start;
      const put = () => E.insertBlocks(s, blocks, { zone });
      Promise.resolve((E.midiAction ? E.midiAction(put) : put)()).then(ok => {
        if (ok === false) return;
        if (zone != null && !S.isLiveMst()) blocks.forEach((_, k) => S.moveSlotToZone(room.start + k, zone));
        const inst = E.fsInstalled,
          missing = inst ? blocks.filter(b => !inst.has(b.id)).map(blockFxName) : [],
          cost = p.fx.reduce((sum, x) => sum + ((x[1] && E.BYID[x[1]] && E.BYID[x[1]].cost) || 0), 0),
          limit = E.dspBudget ? E.dspBudget() : 228;
        const last = room.start + blocks.length,
          where = blocks.length === 1 ? `slot ${last}` : `slots ${room.start + 1} to ${last}`;
        say(
          `\u201c${f.name}\u201d is in ${where}.` +
            (missing.length ? ` Not on the pedal, so silent until installed: ${missing.join(", ")}.` : "") +
            (cost > limit
              ? ` The patch now takes ${Math.round(cost)} of ${limit} DSP: the pedal may say DSP Full. Undo takes it out.`
              : "")
        );
      });
    }
    const favName = raw => raw.replace(CONTROL_CHARS, "").trim().slice(0, 40);
    function favPut(name, fav) {
      const next = favList().filter(x => x.name !== name && !sameFavorite(x, fav));
      next.unshift({ ...fav, name, key: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
      if (!lsSet(FAV_KEY, next)) return;
      S.openCats.add(FAV_CAT);
      say(`Saved \u201c${name}\u201d. It is under Favorites in the effects list, in this browser.`);
      S.syncInspectorCards();
      S.renderFxBrowser();
    }
    function favAsk(s) {
      if (!curBlock(s)) say(`Slot ${s + 1} is empty: nothing to keep.`);
      else if (S.openKeep) S.openKeep(s);
    }
    function favRemove(key) {
      const list = favList(),
        b = list.find(x => x.key === key);
      if (!b) return;
      if (!confirm(`Remove \u201c${b.name}\u201d from Favorites?`)) return;
      if (
        !lsSet(
          FAV_KEY,
          list.filter(x => x.key !== key)
        )
      )
        return;
      S.syncInspectorCards();
      S.renderFxBrowser();
    }
    // Copy / Paste / Favorite in the slot header
    const BLK_ICONS = {
      solo: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4.500" height="6.500" rx="1.500"/><rect x="16.500" y="14" width="4.500" height="6.500" rx="1.500"/>',
      piece:
        '<rect x="2.5" y="8.500" width="7" height="7" rx="1.500"/><rect x="14.500" y="8.500" width="7" height="7" rx="1.500"/><path d="M9.500 12h5"/>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
      paste:
        '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9 12h6M9 16h4"/>',
      fav: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>'
    };
    function mountBlockTools(card, idx) {
      const h = card.querySelector("h3");
      if (!h) return;
      let box = h.querySelector(".blk-tools");
      if (!box) {
        box = document.createElement("span");
        box.className = "blk-tools";
        const mk = (kind, fn) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "blk-btn";
          b.dataset.kind = kind;
          b.innerHTML = svgIcon(BLK_ICONS[kind]);
          b.onclick = ev => {
            ev.stopPropagation();
            fn(idx);
          };
          box.appendChild(b);
        };
        mk("solo", solo);
        mk("copy", copySlot);
        mk("paste", pasteSlot);
        mk("fav", favAsk);
        h.insertBefore(box, h.querySelector(".slot-state"));
        // On a phone the tools, the presets and the picture open from this button
        const more = document.createElement("button");
        more.type = "button";
        more.className = "blk-more m-only";
        more.innerHTML = svgIcon('<path d="M5 12h.01M12 12h.01M19 12h.01"/>');
        more.setAttribute("aria-label", "Presets, copy and paste");
        more.onclick = ev => {
          ev.stopPropagation();
          const open = S.slotsEl.classList.toggle("more-open");
          for (const b of S.slotsEl.querySelectorAll(".blk-more")) b.setAttribute("aria-expanded", String(open));
        };
        more.setAttribute("aria-expanded", String(S.slotsEl.classList.contains("more-open")));
        h.insertBefore(more, h.querySelector(".slot-state"));
      }
      const b = curBlock(idx),
        clip = clipGet(),
        kept = b ? favList().find(x => sameFavorite(x, b)) : null;
      const mod = /Mac|iPhone|iPad/.test(navigator.platform || "") ? "\u2318" : "Ctrl+";
      const set = (kind, na, tip, on) => {
        const el = box.querySelector(`[data-kind="${kind}"]`);
        el.classList.toggle("na", na);
        el.classList.toggle("is-on", !!on);
        el.title = tip;
        el.setAttribute("aria-label", tip);
      };
      const alone = !!E.soloKept && E.soloKept.slot === idx;
      set(
        "solo",
        !b || !E.midiOut,
        !b
          ? "Empty slot: nothing to hear"
          : !E.midiOut
            ? "Connect the pedal to hear this slot alone"
            : alone
              ? "Solo is on: bring the other slots back as they were (S)"
              : "Solo: hear this slot alone (S)",
        alone
      );
      set("copy", !b, b ? `Copy this slot with its settings (${mod}C)` : "Empty slot: nothing to copy");
      set("paste", !clip, clip ? `Paste ${blockFxName(clip)} here with its settings (${mod}V)` : "Nothing copied yet");
      set(
        "fav",
        !b,
        !b
          ? "Empty slot: nothing to keep"
          : kept
            ? `Kept in Favorites as \u201c${kept.name}\u201d. Click to rename or save again`
            : "Keep this slot in Favorites, alone or with others",
        kept
      );
    }
    document.addEventListener("keydown", e => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]") || S.shell.classList.contains("full-page") || S.selectedMstNode)
        return;
      if (!E.patch || !E.midiOut) return;
      e.preventDefault();
      solo(E.soloKept ? E.soloKept.slot : S.selectedSlot); // while one plays alone the key ends it, whatever is selected
    });
    document.addEventListener("keydown", e => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k !== "c" && k !== "v") return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]") || S.shell.classList.contains("full-page") || S.selectedMstNode)
        return;
      if (!E.patch) return;
      if (k === "c" && String(window.getSelection() || "").length) return; // selected text: the browser's own copy
      e.preventDefault();
      if (k === "c") copySlot(S.selectedSlot);
      else pasteSlot(S.selectedSlot);
    });

    Object.assign(S, {
      BLK_ICONS,
      FAV_CAT,
      blockFxName,
      favFxNames,
      favList,
      favName,
      favPut,
      favRemove,
      mountBlockTools,
      placeFavorite
    });
  };
})(globalThis);
