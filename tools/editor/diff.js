/* Visual Patch Diff: two patches side by side, slot by slot, and Take: one difference, or a slot, moves into the
   patch being edited. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.diff = function (S) {
    const { $ } = S;
    const { patchesFromBytes, clonePatch, diffPatches, diffSummary } = root.EditorCore;

    // Visual Patch Diff: any two patches side by side, slot by slot. Sources are the patch being edited, the
    // one stored on the pedal under its number, the pedal's bank, the browser's library and files added here
    // (one patch, or a bank backup with many). Take changes the patch being edited, never a stored one.
    const diffDlg = $("diffDialog"),
      diffFiles = [];
    const decodeRaw = raw => {
      try {
        if (!raw || raw.length !== 146 || !E.decodePatch) return null;
        // As the pedal would get it: a knob that became steps since the patch was saved
        return clonePatch(E.decodePatch(Array.from(E.stepRaw ? E.stepRaw(raw) : raw)));
      } catch (_) {
        return null;
      }
    };
    function diffSources() {
      const groups = [];
      const cur = E.patch && !E.patch.g1 ? (E.soloReal ? E.soloReal() : E.patch) : null; // a slot Solo muted is on
      const live = E.midiOut !== undefined && !!E.midiOut;
      const here = [];
      if (cur)
        here.push({ key: "cur", label: "Being edited: " + (cur.name || "Untitled"), get: () => clonePatch(cur) });
      // The stored patch this buffer belongs to, by number or (the number unknown) by name
      const at = live && E.likelyProg ? E.likelyProg() : null;
      if (at != null && E.libraryRaw[at])
        here.push({
          key: "stored",
          label: `Stored on the pedal: ${String(at + 1).padStart(2, "0")} ${(E.library[at] && E.library[at].name) || ""}`,
          get: () => decodeRaw(E.libraryRaw[at])
        });
      if (here.length) groups.push(["This patch", here]);
      if (diffFiles.length)
        groups.push([
          "Added files",
          diffFiles.map((f, i) => ({ key: "file:" + i, label: f.label, get: () => decodeRaw(f.raw) }))
        ]);
      if (E.libraryRaw !== undefined) {
        const n = E.bankSize ? E.bankSize() : 50,
          bank = [];
        for (let i = 0; i < n; i++)
          if (E.libraryRaw[i] && E.libraryRaw[i].length === 146)
            bank.push({
              key: "bank:" + i,
              label: `${String(i + 1).padStart(2, "0")} ${(E.library[i] && E.library[i].name) || ""}`,
              get: () => decodeRaw(E.libraryRaw[i])
            });
        if (bank.length) groups.push(["On the pedal", bank]);
      }
      if (E.LLIB && Array.isArray(E.LLIB.folders) && E.bytesFromB64) {
        const lib = [];
        E.LLIB.folders.forEach((f, fi) =>
          (f.patches || []).forEach((e, k) => {
            if (!e || typeof e.raw !== "string") return;
            lib.push({
              key: `lib:${fi}:${k}`,
              label: `${f.name || "Library"} / ${e.name || "E.patch " + (k + 1)}`,
              get: () => {
                try {
                  return decodeRaw(E.bytesFromB64(e.raw));
                } catch (_) {
                  return null;
                }
              }
            });
          })
        );
        if (lib.length) groups.push(["My library", lib]);
      }
      return groups;
    }
    const DIFF_TAG = {
      same: "Same",
      empty: "Empty",
      changed: "Changed",
      added: "Added",
      removed: "Removed",
      replaced: "Replaced"
    };
    // Take: from the side that is not the patch being edited, into it
    const note = $("diffNote"),
      undo = $("diffUndo");
    let taken = 0, // Takes that this window's Undo can still take back
      own = false, // this window is changing the patch just now
      last = Promise.resolve();
    // One after another: a quick second click waits for the pedal instead of being refused
    const inTurn = fn =>
      (last = last.then(async () => {
        own = true;
        try {
          await fn();
        } catch (_) {
          tell("That did not work: nothing more was changed.");
        } finally {
          own = false;
        }
      }));
    const tell = text => (note.textContent = text);
    const curKey = () => (E.patch ? JSON.stringify([E.patch.name, E.patch.tempo, E.patch.fx]) : "");
    function takeButton(text, title, what, act) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "diff-take";
      b.textContent = text;
      b.title = title;
      b.setAttribute("aria-label", title);
      b.onclick = () => {
        const nth = [...$("diffBody").querySelectorAll(".diff-take")].indexOf(b);
        inTurn(async () => {
          if (E.editingBlocked && E.editingBlocked())
            return tell("The pedal is busy or read-only: nothing was changed.");
          const before = curKey();
          if ((await act()) === false || curKey() === before)
            return tell(`${what} could not be taken: nothing was changed.`);
          taken++;
          diffRender();
          tell(takenNote(what));
          const left = $("diffBody").querySelectorAll(".diff-take");
          (left[Math.min(nth, left.length - 1)] || undo).focus();
        });
      };
      return b;
    }
    // What the new patch asks for that the pedal may not give
    function takenNote(what) {
      const p = E.patch,
        used = p.fx.map(f => f[1] >>> 0).filter(Boolean),
        nameOf = id => (E.BYID[id] || {}).name || "one not known",
        absent = E.fsInstalled ? [...new Set(used)].filter(id => !E.fsInstalled.has(id)).map(nameOf) : [],
        cost = used.reduce((sum, id) => sum + ((E.BYID[id] || {}).cost || 0), 0),
        limit = E.dspBudget ? E.dspBudget() : 228;
      return (
        `Taken: ${what}. Save the patch to keep it.` +
        (absent.length ? ` Not on the pedal, so silent until installed: ${absent.join(", ")}.` : "") +
        (cost > limit ? ` The patch now takes ${Math.round(cost)} of ${limit} DSP: the pedal may say DSP Full.` : "")
      );
    }
    undo.onclick = () => {
      inTurn(async () => {
        if (!taken) return;
        const before = curKey();
        await E.undoEdit();
        if (curKey() === before) return tell("The pedal is busy: try Undo again.");
        taken--;
        diffRender();
        tell("Taken back.");
        if (undo.hidden) $("diffDialogClose").focus();
      });
    };

    function diffRender() {
      const groups = diffSources(),
        all = groups.flatMap(g => g[1]);
      const fill = (sel, want) => {
        const keep = want || sel.value;
        sel.textContent = "";
        for (const [title, list] of groups) {
          const og = document.createElement("optgroup");
          og.label = title;
          for (const it of list) {
            const o = document.createElement("option");
            o.value = it.key;
            o.textContent = it.label;
            og.appendChild(o);
          }
          sel.appendChild(og);
        }
        if (all.some(x => x.key === keep)) sel.value = keep;
      };
      const A = $("diffA"),
        B = $("diffB");
      fill(A, diffRender.wantA);
      fill(B, diffRender.wantB);
      diffRender.wantA = diffRender.wantB = null;
      const sum = $("diffSum"),
        body = $("diffBody"),
        scroll = body.scrollTop;
      body.textContent = "";
      tell("");
      undo.hidden = !taken;
      diffRender.drawn = curKey();
      const sa = all.find(x => x.key === A.value),
        sb = all.find(x => x.key === B.value);
      const pa = sa && sa.get(),
        pb = sb && sb.get();
      if (all.length < 2) {
        sum.textContent =
          "Only one patch to look at so far. Add a file or drop one here, or connect the pedal to compare with what it stores.";
        return;
      }
      if (!pa || !pb) {
        sum.textContent = "One of these could not be read as a patch.";
        return;
      }
      if (sa.key === sb.key) {
        sum.textContent = "Both sides are the same patch. Pick another one on either side.";
        return;
      }
      const d = diffPatches(pa, pb, {
        effectOf: id => (E.BYID !== undefined && E.BYID[id]) || null,
        formatKnobVal: E.formatKnobVal ? E.formatKnobVal : null
      });
      sum.textContent = diffSummary(d);
      const canTake = !!E.takeSlot && (sa.key === "cur" || sb.key === "cur"),
        from = sa.key === "cur" ? pb : pa,
        theirs = x => (sa.key === "cur" ? x.b : x.a);
      body.classList.toggle("taking", canTake);
      if (canTake && (d.slots || d.knobs))
        tell(`Take copies it from \u201c${(sa.key === "cur" ? sb : sa).label}\u201d into the patch being edited.`);
      else if (E.takeSlot && !canTake && all.some(x => x.key === "cur") && (d.slots || d.meta.length))
        tell("To take something over, choose the patch being edited on one side.");
      const slotTake = (s, k) => {
        const run = () => E.takeSlot(s, from.fx[s], k);
        // A knob is moved as by hand; a slot or its switch is one write of the whole patch
        return k >= 0 && k !== null ? run() : E.midiAction ? E.midiAction(run)() : run();
      };
      const line = (cls, cells) => {
        const r = document.createElement("div");
        r.className = cls;
        for (const c of cells) {
          const x = document.createElement("span");
          if (c && c.cls) x.className = c.cls;
          x.textContent = c && c.cls ? c.t : c;
          r.appendChild(x);
        }
        return r;
      };
      for (const m of d.meta) {
        const row = line("diff-row meta changed", [
          { cls: "diff-no", t: m.name },
          { cls: "diff-a", t: m.a },
          { cls: "diff-arrow", t: "→" },
          { cls: "diff-b", t: m.b },
          { cls: "diff-tag", t: "Changed" }
        ]);
        // The name is given when the patch is saved
        if (canTake && m.name === "Tempo" && E.setPatchTempo)
          row.appendChild(
            takeButton("Take", `Set the tempo to ${theirs(m)}`, `tempo ${theirs(m)}`, async () => {
              E.setPatchTempo(from.tempo);
              await E.tempoToPedal();
            })
          );
        body.appendChild(row);
      }
      for (const r of d.rows) {
        const blk = document.createElement("div");
        blk.className = "diff-slot " + r.kind;
        const head = line("diff-row " + r.kind, [
            { cls: "diff-no", t: "Slot " + (r.slot + 1) },
            { cls: "diff-a", t: r.a },
            { cls: "diff-arrow", t: r.kind === "same" || r.kind === "empty" ? "=" : "→" },
            { cls: "diff-b", t: r.b },
            { cls: "diff-tag", t: DIFF_TAG[r.kind] }
          ]),
          n = r.slot + 1;
        // With one difference its own button says it all
        if (canTake && r.kind !== "same" && r.kind !== "empty" && r.changes.length !== 1) {
          const gets = from.fx[r.slot][1] ? theirs(r) : "";
          head.appendChild(
            takeButton(
              "Take slot",
              gets
                ? `Make slot ${n} the other patch's: ${gets} with all its knobs`
                : `Empty slot ${n}, as in the other patch`,
              gets ? `slot ${n}, ${gets}` : `slot ${n}, now empty`,
              () => slotTake(r.slot, null)
            )
          );
        }
        blk.appendChild(head);
        for (const c of r.changes) {
          const row = line("diff-knob", [
            { cls: "diff-kn", t: c.name },
            { cls: "diff-ka", t: c.a }
          ]);
          const bar = document.createElement("span");
          bar.className = "diff-bar";
          if (c.pa != null) {
            bar.style.setProperty("--lo", String(Math.min(c.pa, c.pb)));
            bar.style.setProperty("--hi", String(Math.max(c.pa, c.pb)));
            bar.style.setProperty("--a", String(c.pa));
            bar.style.setProperty("--b", String(c.pb));
            bar.append(document.createElement("i"), document.createElement("u"), document.createElement("b"));
          } else bar.classList.add("none");
          row.appendChild(bar);
          const kb = document.createElement("span");
          kb.className = "diff-kb";
          kb.textContent = c.b;
          row.appendChild(kb);
          if (canTake)
            row.appendChild(
              takeButton("Take", `Slot ${n}: set ${c.name} to ${theirs(c)}`, `slot ${n}, ${c.name}: ${theirs(c)}`, () =>
                slotTake(r.slot, c.k)
              )
            );
          blk.appendChild(row);
        }
        body.appendChild(blk);
      }
      body.scrollTop = scroll;
    }
    // The patch changed under the open window: Cmd/Ctrl+Z, or a knob on the pedal
    root.addEventListener("pe:render", () => {
      if (own || !diffDlg.open || diffRender.drawn === curKey()) return;
      taken = 0; // the last undo step is no longer this window's
      diffRender();
    });
    function openDiff() {
      const keys = diffSources()
        .flatMap(g => g[1])
        .map(x => x.key);
      diffRender.wantA = keys.includes("stored") ? "stored" : keys.find(k => k !== "cur") || keys[0];
      diffRender.wantB = keys.includes("cur") ? "cur" : keys[1];
      taken = 0;
      diffRender();
      if (!diffDlg.open) diffDlg.showModal();
    }
    async function diffAddFiles(files) {
      let added = 0,
        last = null;
      for (const f of files) {
        let list = [];
        try {
          list = patchesFromBytes(new Uint8Array(await f.arrayBuffer()), E.ms60bWide);
        } catch (_) {}
        list.forEach((raw, i) => {
          const p = decodeRaw(raw);
          if (!p) return;
          diffFiles.push({
            label:
              list.length > 1 ? `${f.name} · ${String(i + 1).padStart(2, "0")} ${p.name}` : `${f.name} · ${p.name}`,
            raw
          });
          added++;
          if (last == null) last = "file:" + (diffFiles.length - 1);
        });
      }
      if (!added) {
        $("diffSum").textContent =
          "No patch found in " +
          (files.length === 1 ? files[0].name : "those files") +
          ". A patch file or a bank backup is expected.";
        return;
      }
      diffRender.wantA = last;
      diffRender.wantB = $("diffB").value || "cur";
      diffRender();
    }
    $("diffBtn").onclick = openDiff;
    $("diffDialogClose").onclick = () => diffDlg.close();
    diffDlg.addEventListener("click", e => {
      if (e.target === diffDlg) diffDlg.close();
    });
    $("diffA").onchange = diffRender;
    $("diffB").onchange = diffRender;
    $("diffSwap").onclick = () => {
      diffRender.wantA = $("diffB").value;
      diffRender.wantB = $("diffA").value;
      diffRender();
    };
    $("diffFileBtn").onclick = () => $("diffFile").click();
    $("diffFile").onchange = ev => {
      const fs = [...ev.target.files];
      ev.target.value = "";
      if (fs.length) diffAddFiles(fs);
    };
    if ($("editStatus")) {
      $("editStatus").title = "Show what changed";
      $("editStatus").setAttribute("role", "button");
      $("editStatus").tabIndex = 0;
      $("editStatus").onclick = openDiff;
      $("editStatus").onkeydown = e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDiff();
        }
      };
    }

    Object.assign(S, { diffAddFiles, diffDlg });
  };
})(globalThis);
