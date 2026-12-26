/* Save as…: the patch being edited into any place on the pedal. The nearest empty one is chosen already, and what
   the chosen place holds now is said before anything is written. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.saveas = function (S) {
    const { $ } = S;
    const { nearestEmpty, patchGlance } = root.EditorCore;
    const button = $("saveasbtn");
    if (!button || !E.storePatchAs) return;

    const dlg = document.createElement("dialog");
    dlg.id = "saveAsDialog";
    dlg.setAttribute("aria-labelledby", "saveAsTitle");
    dlg.innerHTML =
      '<form method="dialog"><div class="bank-head"><h2 id="saveAsTitle">Save as</h2><button type="button" id="saveAsClose" aria-label="Close">✕</button></div>' +
      '<label class="save-name"><span>Name</span><input type="text" id="saveAsName" maxlength="10" autocomplete="off" data-1p-ignore data-lpignore="true" spellcheck="false"></label>' +
      '<div class="save-places" id="saveAsPlaces" role="radiogroup" aria-label="Place on the pedal"></div>' +
      '<p id="saveAsNote" role="status"></p>' +
      '<div class="card-acts"><button type="submit" class="primary" id="saveAsGo"></button><button type="button" id="saveAsCancel">Cancel</button></div></form>';
    document.body.appendChild(dlg);

    const nameField = $("saveAsName"),
      places = $("saveAsPlaces"),
      two = i => String(i + 1).padStart(2, "0"),
      titleOf = p => (p.name || "").trim() || "Untitled";
    // What a place holds: {text, empty}; a patch not read yet, or of effects not known, is never called empty
    const holds = p => {
      if (!p) return { text: "Not read yet", empty: false };
      if (p.unmapped) return { text: "", empty: false };
      const list = patchGlance(p, id => E.BYID && E.BYID[id]).effects;
      return { text: list.map(e => e.name).join(", ") || "Empty", empty: !list.length };
    };
    const chosen = () => {
      const r = places.querySelector("input:checked");
      return r ? +r.value : null;
    };

    function tell() {
      const at = chosen(),
        go = $("saveAsGo"),
        note = $("saveAsNote");
      go.disabled = at == null || !nameField.value.trim();
      if (at == null) {
        note.textContent = "No place is empty. Choose one to replace.";
        go.textContent = "Save";
        note.classList.remove("warn");
        return;
      }
      const p = E.library[at],
        what = holds(p),
        here = at === E.curProg;
      note.classList.toggle("warn", !what.empty);
      go.textContent = `${what.empty ? "Save to" : "Replace"} ${two(at)}`;
      note.textContent = what.empty
        ? `${two(at)} is empty.`
        : here
          ? `${two(at)} is the patch you are editing. This saves over it.`
          : p
            ? `This replaces ${two(at)} “${titleOf(p)}”${what.text ? ": " + what.text : ""}.`
            : `${two(at)} has not been read, so what it holds is not known. This replaces it.`;
    }

    function open() {
      if (!E.patch || button.disabled) return;
      const count = E.bankSize ? E.bankSize() : 50,
        here = E.likelyProg ? E.likelyProg() : null,
        first = nearestEmpty(E.library, here, count);
      nameField.value = (E.patch.name || "").trim();
      places.replaceChildren(
        ...Array.from({ length: count }, (_, i) => {
          const p = E.library[i],
            what = holds(p),
            row = document.createElement("label"),
            pick = document.createElement("input"),
            no = document.createElement("b"),
            name = document.createElement("span"),
            list = document.createElement("small");
          pick.type = "radio";
          pick.name = "saveAsPlace";
          pick.value = String(i);
          pick.checked = i === first;
          no.textContent = two(i);
          name.textContent = what.empty ? "—" : p ? titleOf(p) : "?";
          list.textContent = (i === here ? "Editing now. " : "") + what.text;
          row.className = "save-place" + (what.empty ? " empty" : "");
          row.append(pick, no, name, list);
          return row;
        })
      );
      tell();
      dlg.showModal();
      nameField.select();
      const row = places.children[first ?? here ?? 0];
      if (row) places.scrollTop = row.offsetTop - places.offsetTop - (places.clientHeight - row.offsetHeight) / 2;
    }

    button.addEventListener("click", open);
    places.addEventListener("change", tell);
    // The pedal's screen has only plain characters; the engine drops the rest as well
    nameField.addEventListener("input", () => {
      const plain = nameField.value.replace(/[^\x20-\x7e]/g, "");
      if (plain !== nameField.value) nameField.value = plain;
      tell();
    });
    $("saveAsClose").onclick = $("saveAsCancel").onclick = () => dlg.close();
    dlg.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    });
    dlg.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      const at = chosen(),
        name = nameField.value.trim();
      if (at == null || !name) return;
      dlg.close();
      E.midiAction(() => E.storePatchAs(at, name))();
    });
  };
})(globalThis);
