/* Keep in Favorites: one slot, or several of the patch as one piece of the chain. The slot whose star was pressed is
   ticked already; the name follows what is ticked until it is typed. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.keep = function (S) {
    const { $ } = S;
    const { favoriteOf, sameFavorite } = root.EditorCore;

    const dlg = document.createElement("dialog");
    dlg.id = "keepDialog";
    dlg.setAttribute("aria-labelledby", "keepTitle");
    dlg.innerHTML =
      '<form method="dialog"><div class="bank-head"><h2 id="keepTitle">Keep in Favorites</h2><button type="button" id="keepClose" aria-label="Close">✕</button></div>' +
      '<label class="save-name"><span>Name</span><input type="text" id="keepName" maxlength="40" autocomplete="off" data-1p-ignore data-lpignore="true" spellcheck="false"></label>' +
      '<div class="save-places" id="keepSlots" role="group" aria-label="Slots to keep"></div>' +
      '<p id="keepNote" role="status"></p>' +
      '<div class="card-acts"><button type="submit" class="primary" id="keepGo">Keep</button><button type="button" id="keepCancel">Cancel</button></div></form>';
    document.body.appendChild(dlg);

    const nameField = $("keepName"),
      slots = $("keepSlots");
    let typed = false;
    // The ticked slots as a favorite without a name, or null
    const chosen = () =>
      favoriteOf([...slots.querySelectorAll("input:checked")].map(x => E.slotBlock(+x.value)).filter(Boolean));

    function tell() {
      const fav = chosen(),
        list = S.favList(),
        twin = fav && list.find(x => sameFavorite(x, fav)),
        names = fav ? S.favFxNames(fav) : [];
      if (!typed) nameField.value = twin ? twin.name : names.join(" + ").slice(0, 40);
      const name = S.favName(nameField.value),
        other = list.find(x => x.name === name && x !== twin),
        note = $("keepNote");
      $("keepGo").disabled = !fav || !name;
      note.classList.toggle("warn", !!other);
      note.textContent = !fav
        ? "Tick at least one slot."
        : other
          ? `This replaces “${other.name}” in Favorites: ${S.favFxNames(other).join(" → ")}.`
          : names.length > 1
            ? `${names.join(" → ")}. They go into a patch together, and what stands after them moves right.`
            : `${names[0]} with its settings.`;
    }

    function open(s) {
      if (!E.patch || !E.slotBlock(s)) return;
      typed = false;
      slots.replaceChildren(
        ...E.patch.fx.flatMap((_, i) => {
          const b = E.slotBlock(i);
          if (!b) return [];
          const row = document.createElement("label"),
            pick = document.createElement("input"),
            no = document.createElement("b"),
            name = document.createElement("span"),
            state = document.createElement("small");
          pick.type = "checkbox";
          pick.value = String(i);
          pick.checked = i === s;
          no.textContent = String(i + 1);
          name.textContent = S.blockFxName(b);
          state.textContent = b.on ? "" : "Off, kept as off";
          row.className = "save-place";
          row.append(pick, no, name, state);
          return [row];
        })
      );
      tell();
      dlg.showModal();
      nameField.select();
    }

    slots.addEventListener("change", tell);
    nameField.addEventListener("input", () => {
      typed = true;
      tell();
    });
    $("keepClose").onclick = $("keepCancel").onclick = () => dlg.close();
    dlg.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    });
    dlg.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      const fav = chosen(),
        name = S.favName(nameField.value);
      if (!fav || !name) return;
      dlg.close();
      S.favPut(name, fav);
    });

    Object.assign(S, { openKeep: open });
  };
})(globalThis);
