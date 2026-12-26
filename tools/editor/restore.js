/* Restore a backup: what the file holds against what the pedal holds, and only the ticked patches are written.
   The engine reads both (restoreBank), says pe:restore, and writes and checks the chosen ones (restorePatches). */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.restore = function (S) {
    const { $ } = S;
    const { diffPatches, restoreRow, missingInPatch } = root.EditorCore;
    if (!E.restorePatches) return;

    const dlg = document.createElement("dialog");
    dlg.id = "restoreDialog";
    dlg.setAttribute("aria-labelledby", "restoreTitle");
    dlg.innerHTML =
      '<form method="dialog"><div class="bank-head"><h2 id="restoreTitle">Restore a backup</h2><button type="button" id="restoreClose" aria-label="Close">✕</button></div>' +
      '<p class="restore-sum" id="restoreSum"></p>' +
      '<label class="restore-all" id="restoreAllRow"><input type="checkbox" id="restoreAll"><span>All that differ</span></label>' +
      '<div class="restore-list" id="restoreList"></div>' +
      '<p id="restoreNote" role="status"></p>' +
      '<div class="card-acts"><button type="submit" class="primary" id="restoreGo"></button><button type="button" id="restoreCancel">Cancel</button></div></form>';
    document.body.appendChild(dlg);

    const list = $("restoreList"),
      all = $("restoreAll"),
      go = $("restoreGo"),
      note = $("restoreNote"),
      two = i => String(i + 1).padStart(2, "0"),
      count = n => `${n} patch${n === 1 ? "" : "es"}`,
      el = (tag, cls, text) => {
        const x = document.createElement(tag);
        if (cls) x.className = cls;
        if (text != null) x.textContent = text;
        return x;
      };
    let file = { items: [], sure: true, name: "" },
      writing = false;
    const boxes = () => [...list.querySelectorAll("input[type=checkbox]")];
    const picked = () => boxes().filter(b => b.checked);

    // What restoring means beyond the list: said once, under it
    function tell() {
      const n = picked().length,
        rows = boxes().length;
      all.checked = n > 0 && n === rows;
      all.indeterminate = n > 0 && n < rows;
      go.disabled = writing || !n;
      go.textContent = n ? `Restore ${count(n)}` : "Restore";
      if (writing) return;
      const said = [];
      if (n) {
        said.push(`This replaces ${n === 1 ? "it" : "them"} on the pedal.`);
        const lost = E.unsavedNote ? E.unsavedNote().trim() : "";
        if (lost) said.push(lost);
        if (E.PEDAL_ID && E.PEDAL_ID.midistomp)
          said.push(
            "A backup does not hold MIDISTOMP's Mode, levels and Crossfade. " +
              (E.levelRam && E.levelRam()
                ? "A patch whose effects are the same keeps those it has now, any other starts in Serial."
                : "Each patch starts in Serial.")
          );
      }
      note.textContent = said.join(" ");
      note.classList.remove("warn");
    }

    function rowOf(item) {
      const there = E.library[item.at],
        mine = E.decodePatch(item.raw),
        effectOf = id => (E.BYID && E.BYID[id]) || null,
        d = there && !there.g1 ? diffPatches(there, mine, { effectOf, formatKnobVal: E.formatKnobVal || null }) : null,
        r = restoreRow(there, mine, d, effectOf),
        row = el("div", "restore-row"),
        head = el("label", "restore-head"),
        box = el("input"),
        name = el("span", "restore-name");
      box.type = "checkbox";
      box.value = String(item.at);
      if (r.renamed) name.append(el("s", "", r.was), " → ");
      name.append(el("b", "", r.name));
      head.append(box, el("span", "restore-no", two(item.at)), name, el("small", "", r.text));
      row.append(head);
      const absent = missingInPatch(mine.fx, E.fsInstalled || null).map(
        m => (effectOf(m.id) || {}).name || "one not known"
      );
      if (absent.length)
        row.append(el("p", "restore-absent", `Not on the pedal, so their slots will be empty: ${absent.join(", ")}.`));
      if (r.lines.length) {
        const more = el("details"),
          ul = el("ul");
        more.append(el("summary", "", "What differs: pedal → file"), ul);
        for (const l of r.lines) ul.append(el("li", "", l));
        row.append(more);
      }
      return row;
    }

    function draw() {
      const differ = file.items.filter(x => !E.restoresSame(x.raw, E.libraryRaw[x.at])),
        same = file.items.length - differ.length;
      $("restoreSum").textContent =
        (file.name ? file.name + ": " : "") +
        (!differ.length
          ? `all ${count(file.items.length)} are the same on the pedal. There is nothing to restore.`
          : `${count(differ.length)} of ${file.items.length} ${differ.length === 1 ? "differs" : "differ"} from the pedal's` +
            (same ? `, ${same} ${same === 1 ? "is" : "are"} the same and not listed.` : ".")) +
        (file.sure || !differ.length
          ? ""
          : " The file does not say which numbers its patches had, so they are counted from 1. If one was missing, all after it are a place too early.");
      $("restoreSum").classList.toggle("warn", !file.sure && !!differ.length);
      $("restoreAllRow").hidden = differ.length < 2;
      list.hidden = !differ.length;
      list.replaceChildren(...differ.map(rowOf));
      tell();
    }

    const lock = on => {
      writing = on;
      for (const x of [all, $("restoreCancel"), $("restoreClose"), ...boxes()]) x.disabled = on;
    };
    async function write() {
      const at = new Set(picked().map(b => +b.value)),
        chosen = file.items.filter(x => at.has(x.at));
      if (!chosen.length) return;
      lock(true);
      tell();
      note.classList.remove("warn");
      note.textContent = "Starting…";
      let done = null;
      try {
        done = await E.midiAction(() =>
          E.restorePatches(chosen, (k, n) => {
            note.textContent = `Writing ${k + 1} of ${n}: ${two(chosen[k] ? chosen[k].at : 0)}. Leave the pedal connected.`;
          })
        )();
      } finally {
        lock(false);
      }
      if (done && !done.bad.length) {
        dlg.close(); // the engine's notice says what was restored
        return;
      }
      draw(); // what still differs stays listed
      note.classList.add("warn");
      note.textContent = done
        ? `The pedal did not confirm ${done.bad.map(two).join(", ")}. ${done.bad.length === 1 ? "It is" : "They are"} still listed.`
        : "Stopped before the end. Connect the pedal again and open the file once more to see what is left.";
    }

    root.addEventListener("pe:restore", e => {
      e.preventDefault();
      file = { items: e.items, sure: e.sure, name: e.fileName || "" };
      draw();
      if (!dlg.open) dlg.showModal();
    });
    all.addEventListener("change", () => {
      const on = all.checked;
      for (const b of boxes()) b.checked = on;
      tell();
    });
    list.addEventListener("change", tell);
    const close = () => {
      if (!writing) dlg.close();
    };
    $("restoreClose").onclick = $("restoreCancel").onclick = close;
    dlg.addEventListener("cancel", e => {
      if (writing) e.preventDefault();
    });
    dlg.addEventListener("click", e => {
      if (e.target === dlg) close();
    });
    dlg.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      if (!writing) write();
    });
  };
})(globalThis);
