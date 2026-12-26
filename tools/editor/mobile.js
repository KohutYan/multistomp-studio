/* The phone layout (640px and narrower): one row on top, the four views at the bottom, everything else in
   the "…" sheet. Nothing is copied: the page's own controls move there and move back when it widens. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  Shell.parts.mobile = function (S) {
    const { $, shell } = S;
    const { svgIcon } = root.EditorCategories;
    const { VIBES } = root.EditorCore;
    const phone = window.matchMedia("(max-width: 640px)");
    const make = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      if (tag === "button") n.type = "button";
      return n;
    };

    /* ---------- The tabs' icons ---------- */

    const TAB_ICONS = {
      navGrid:
        '<rect x="3" y="8.500" width="7" height="7" rx="1.500"/><rect x="14" y="8.500" width="7" height="7" rx="1.500"/><path d="M10 12h4"/>',
      navPatches: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
      navEffects: '<path d="M12 3.500l2 6.500 6.500 2-6.500 2-2 6.500-2-6.500-6.500-2 6.500-2z"/>'
    };
    for (const [id, icon] of Object.entries(TAB_ICONS))
      if ($(id)) $(id).insertAdjacentHTML("afterbegin", svgIcon(icon));

    /* ---------- The "…" sheet ---------- */

    const more = make("button", "icon-btn", "");
    more.id = "mobileMore";
    more.setAttribute("aria-label", "More");
    more.innerHTML = svgIcon('<path d="M5 12h.01M12 12h.01M19 12h.01"/>');
    $("mwTopRight").appendChild(more);

    const sheet = make("dialog", "m-sheet");
    sheet.id = "mobileMenu";
    sheet.setAttribute("aria-label", "More");
    const actions = make("div", "m-actions"),
      looks = make("div", "m-row"),
      tempo = make("div", "m-row"),
      dice = make("label", "m-row");
    looks.appendChild(make("span", "", "Pedal look"));
    dice.appendChild(make("span", "", "Random chain style"));
    const vibe = make("select");
    for (const [key, v] of Object.entries(VIBES)) {
      const o = make("option", "", v.label);
      o.value = key;
      vibe.appendChild(o);
    }
    vibe.onchange = () => {
      S.setVibe(vibe.value);
      const own = S.lcdChain.querySelector(".chain-vibe");
      if (own) own.value = vibe.value;
    };
    dice.appendChild(vibe);
    const browse = make("button", "", "Browse effects");
    browse.onclick = () => {
      S.setTab("grid");
      shell.classList.add("side-open-mobile");
    };
    const close = make("button", "m-close", "Close");
    close.onclick = () => sheet.close();
    sheet.append(actions, tempo, dice, looks, close);
    document.body.appendChild(sheet);
    more.onclick = () => {
      vibe.value = S.vibe;
      sheet.showModal();
    };
    sheet.addEventListener("click", e => {
      if (e.target === sheet) sheet.close();
    });
    // What opens something else closes the sheet first
    actions.addEventListener("click", e => e.target.closest("button") && sheet.close(), true);

    /* ---------- What moves where ---------- */

    const nav = $("mwNav");
    const name = document.querySelector("#presetBar .preset-pick");
    const MOVES = [
      [$("presetBar"), () => $("mwTop").insertBefore($("presetBar"), $("mwTopRight"))],
      [$("editStatus"), () => name.appendChild($("editStatus"))],
      [$("abSwitch"), () => actions.before($("abSwitch"))],
      [$("storebtn"), () => $("mwTopRight").insertBefore($("storebtn"), more)],
      [nav, () => shell.appendChild(nav)],
      [$("dspmeter"), () => S.lcdChain.after($("dspmeter"))],
      [$("sharePatch"), () => actions.appendChild($("sharePatch")), "Share"],
      [$("stageBtn"), () => actions.appendChild($("stageBtn")), "Stage mode"],
      [$("diffBtn"), () => actions.appendChild($("diffBtn")), "Compare"],
      [$("saveasbtn"), () => actions.appendChild($("saveasbtn")), "Save as…"],
      [$("store"), () => actions.appendChild($("store")), "Apply changes"],
      [$("redoBtn"), () => actions.appendChild($("redoBtn")), "Redo"],
      [$("tunerOn"), () => actions.appendChild($("tunerOn"))],
      [$("tunerOff"), () => actions.appendChild($("tunerOff"))],
      [$("openSettings"), () => actions.appendChild($("openSettings")), "Settings"],
      [$("bpmPill"), () => tempo.appendChild($("bpmPill"))],
      [document.querySelector(".pedal-pick"), () => looks.appendChild(document.querySelector(".pedal-pick"))]
    ].filter(([el]) => el);
    const homes = new Map(); // element -> the mark left in its desktop place
    function arrange() {
      const on = phone.matches;
      document.documentElement.classList.toggle("phone", on);
      if (on === homes.size > 0) return;
      if (on) {
        for (const [el, go, label] of MOVES) {
          const mark = document.createComment("");
          el.before(mark);
          homes.set(el, mark);
          if (label) el.dataset.label = label;
          go();
        }
        actions.prepend(browse);
        // Six columns do not fit a phone, and the button that leaves them is not shown
        if (S.slotsEl.dataset.view === "grid") S.viewBtn.click();
      } else {
        for (const [el, mark] of homes) mark.replaceWith(el);
        homes.clear();
        if (sheet.open) sheet.close();
        shell.classList.remove("side-open-mobile");
      }
      S.renderLcdChain();
    }

    /* ---------- Messages: the status bar has no room, so each one shows for a moment ---------- */

    let toastTimer = 0;
    new MutationObserver(() => {
      if (!phone.matches) return;
      $("mwFoot").classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => $("mwFoot").classList.remove("show"), 4500);
    }).observe($("footNotice"), { childList: true, characterData: true, subtree: true });

    /* ---------- Patches: one list at a time, a row's actions behind its "…" ---------- */

    const pp = $("patchesPage");
    if (pp) {
      const view = $("viewPatches"),
        seg = make("div", "fxp-modes m-only");
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", "Patches page");
      const show = side => {
        view.dataset.side = side;
        for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.side === side));
      };
      for (const [side, label] of [
        ["pedal", "On the pedal"],
        ["library", "My library"]
      ]) {
        const b = make("button", "", label);
        b.dataset.side = side;
        b.onclick = () => show(side);
        seg.appendChild(b);
      }
      pp.before(seg);
      show("pedal");

      const foldActions = list => {
        for (const row of list.querySelectorAll(".pp-row")) {
          if (!row.querySelector(".pp-acts") || row.querySelector(".pp-more")) continue;
          const b = make("button", "pp-act pp-more m-only");
          b.innerHTML = more.innerHTML;
          b.setAttribute("aria-label", "Actions");
          b.title = "Actions";
          b.setAttribute("aria-expanded", "false");
          b.onclick = ev => {
            ev.stopPropagation();
            const open = !row.classList.contains("acts-open");
            for (const r of pp.querySelectorAll(".acts-open")) {
              r.classList.remove("acts-open");
              r.querySelector(".pp-more").setAttribute("aria-expanded", "false");
            }
            row.classList.toggle("acts-open", open);
            b.setAttribute("aria-expanded", String(open));
          };
          row.appendChild(b);
        }
      };
      for (const id of ["ppPedalList", "ppLibList"]) {
        new MutationObserver(() => foldActions($(id))).observe($(id), { childList: true });
        foldActions($(id));
      }
    }

    phone.addEventListener("change", arrange);
    arrange();
  };
})(globalThis);
