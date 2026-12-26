/* The Patches page: the pedal's stored patches on the left, the library kept in this browser on the
   right, and dragging between them. Every action is the engine's own (swap, rename, erase, write a
   library patch to a slot, copy a slot to the library, backup); this part only lays them out in the
   open, with names instead of symbols. The engine's own lists stay in the page, unseen: it redraws
   them on every change, which is what tells this part to redraw. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.patches = function (S) {
    const { $ } = S;
    const { patchGlance } = root.EditorCore;
    const { CAT_META, catKeyFor, svgIcon } = root.EditorCategories;
    const view = $("viewPatches"),
      page = view && view.querySelector(".tab-page");
    if (!page) return;

    const el0 = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
    const ICONS = {
      rename: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
      erase: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
      toLibrary: '<path d="M5 12h13M13 7l5 5-5 5"/>',
      folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
      chevron: '<path d="M9 6l6 6-6 6"/>',
      fromPedal: '<path d="M12 4v10M8 10l4 4 4-4M5 19h14"/>',
      toPedal: '<path d="M12 15V5M8 9l4-4 4 4M5 19h14"/>',
      more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
      copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
      openFile: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 17v-6M9 14l3-3 3 3"/>',
      paste: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M9 12h6M9 16h4"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
      hideEmpty:
        '<path d="M3 3l18 18"/><path d="M10.5 6.2A9.6 9.6 0 0 1 12 6c5 0 8.5 4.2 9.5 6-.5.9-1.4 2.100-2.700 3.200M6.400 7.700C4.500 9 3.100 10.800 2.500 12c1 1.800 4.500 6 9.500 6 1.300 0 2.500-.3 3.500-.7"/><path d="M9.900 9.900a3 3 0 0 0 4.200 4.200"/>'
    };

    // A button as a row: its icon, what it does, a short note
    S.toolRow = (b, icon, text, note) => {
      b.classList.add("pp-tool");
      b.innerHTML = icon;
      const txt = el0("span", "pp-tool-txt");
      txt.append(
        Object.assign(document.createElement("b"), { textContent: text }),
        Object.assign(document.createElement("small"), { textContent: note })
      );
      b.append(txt);
    };

    const panel = document.createElement("div");
    panel.id = "patchesPage";
    panel.className = "pp";
    panel.innerHTML =
      '<section class="pp-col" id="ppPedal" aria-labelledby="ppPedalTitle">' +
      '<div class="pp-head"><h3 id="ppPedalTitle">On the pedal</h3><span class="pp-count" id="ppPedalCount"></span>' +
      '<input type="search" id="ppFilter" placeholder="Name, number or effect…" aria-label="Find a patch by its name, number or an effect in it" autocomplete="off" hidden>' +
      '<button type="button" class="pp-headbtn" id="ppHideEmpty"></button>' +
      '<button type="button" class="pp-headbtn" id="ppSearch"></button>' +
      '<span class="pp-tools" id="ppPedalTools"></span>' +
      '<details class="pp-menu" id="ppPedalMenu"><summary aria-label="More pedal actions" title="More pedal actions"></summary>' +
      '<div class="pp-menu-items" id="ppPedalMenuItems"></div></details></div>' +
      '<div class="pp-list" id="ppPedalList"></div>' +
      "</section>" +
      '<section class="pp-col" id="ppLib" aria-labelledby="ppLibTitle">' +
      '<div class="pp-head"><h3 id="ppLibTitle">My library</h3><span class="pp-count">kept in this browser</span>' +
      '<details class="pp-menu" id="ppLibMenu"><summary aria-label="Library actions" title="Library actions"></summary>' +
      '<div class="pp-menu-items" id="ppLibMenuItems"></div></details></div>' +
      '<div class="pp-list" id="ppLibList"></div>' +
      "</section>";
    const head = page.querySelector(".tab-page-head");
    if (head) head.after(panel);
    else page.prepend(panel);
    view.classList.add("pp-on"); // hides the engine's own two lists on this page

    // The right column is the library and, under it, the engine's "Share a patch" tools: both in view
    // beside the pedal's list, with nothing below the fold. The file field becomes a button like the rest.
    const side = el0("div", "pp-side");
    panel.appendChild(side);
    side.appendChild($("ppLib"));
    const share = $("shareTools") && $("shareTools").closest("section");
    if (share) {
      share.classList.add("pp-col", "pp-share");
      side.appendChild(share);
      const file = $("impsyx");
      if (file) {
        const lab = file.previousElementSibling;
        if (lab && lab.tagName === "LABEL") lab.hidden = true;
        file.hidden = true;
        const b = document.createElement("button");
        b.type = "button";
        b.id = "ppOpenFile";
        b.title = "Load a patch file into the editor: .syx, .70cdr, .50g or .60b. Nothing is stored on the pedal";
        b.onclick = () => file.click();
        file.after(b);
      }
      // Rows like the tools of Effects > On the pedal. Each says what it does, not which format it uses
      const rows = $("shareTools");
      for (const [id, icon, text, note, title] of [
        ["shareurl", "link", "Copy a link", "Opens this editor with your patch", ""],
        [
          "copyhex",
          "copy",
          "Copy as text",
          "To paste into a message",
          "Copy the patch being edited to the clipboard, as text"
        ],
        ["expsyx", "fromPedal", "Save as a file", "A .syx on your computer", "Download the patch being edited"],
        ["ppOpenFile", "openFile", "Open a file", "A .syx, .70cdr, .50g or .60b", null],
        ["pastehex", "paste", "Paste from clipboard", "A patch that was copied as text", null]
      ]) {
        const b = $(id);
        if (!b) continue;
        S.toolRow(b, svgIcon(ICONS[icon]), text, note);
        b.title =
          title === null
            ? "Loads it into the editor. Nothing is stored on the pedal"
            : title || "Copy a link that opens this editor with the patch being edited";
        rows.appendChild(b);
      }
      const h = share.querySelector("h3"),
        hint = share.querySelector(".hint");
      if (h && hint) {
        h.textContent = "Share";
        hint.id = "ppShareNote";
        hint.className = "pp-count";
        const bar = el0("div", "pp-head");
        h.before(bar);
        bar.append(h, hint);
      }
    }
    // Whose patch goes out
    const shareNote = () => {
      const n = $("ppShareNote");
      if (n) n.textContent = E.patch && E.patch.name ? String(E.patch.name).trim() : "no patch loaded";
    };

    /* ---------- Small helpers ---------- */

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };
    const run = fn => (E.midiAction ? E.midiAction(fn)() : fn());
    const online = () => !!E.midiOut;
    const writable = () => online() && !E.READ_ONLY;
    function button(text, title, onclick, cls) {
      const b = el("button", cls || "", text);
      b.type = "button";
      b.title = title;
      b.onclick = onclick;
      return b;
    }
    function iconButton(icon, name, title, onclick) {
      const b = el("button", "pp-act");
      b.type = "button";
      b.innerHTML = svgIcon(ICONS[icon]);
      b.setAttribute("aria-label", name);
      b.title = title;
      b.onclick = ev => {
        ev.stopPropagation();
        onclick();
      };
      return b;
    }
    // The engine's own button does the work: same checks, same confirmations
    const engineButton = (id, text, title, cls) => {
      const src = $(id);
      const b = button(text, title || (src && src.title) || "", () => src && src.click(), cls);
      b.dataset.engine = id;
      return b;
    };

    const info = id => {
      const e = E.BYID && E.BYID[id];
      if (!e) return null;
      const custom = !!(E.DB && E.DB.custom && E.DB.custom.some(x => x.id === e.id));
      return { name: e.name, cost: e.cost, cat: catKeyFor({ ...e, _custom: custom }) };
    };
    // Library entries hold a raw dump: decoded once each
    const decoded = new Map();
    function fromRaw(raw) {
      if (!decoded.has(raw)) {
        let p = null;
        try {
          p = E.decodePatch(E.bytesFromB64(raw));
        } catch (_) {}
        decoded.set(raw, p);
      }
      return decoded.get(raw);
    }
    // The effects of a patch as dots in their categories' colours, and its DSP share
    function glanceNode(patch) {
      const g = patchGlance(patch, info);
      const box = el("span", "pp-glance");
      for (const fx of g.effects) {
        const dot = el("i", "pp-dot" + (fx.on ? "" : " off"));
        if (fx.cat && CAT_META[fx.cat]) dot.style.setProperty("--c", CAT_META[fx.cat].color);
        dot.title = fx.name + (fx.on ? "" : " (off)");
        box.appendChild(dot);
      }
      if (g.cost) {
        const budget = E.dspBudget ? E.dspBudget() : 228;
        box.appendChild(el("small", "", Math.round((g.cost / budget) * 100) + "%"));
        box.title =
          g.effects.map(f => f.name).join(" → ") + " · DSP " + Math.round(g.cost) + " of " + Math.round(budget);
      }
      return { node: box, empty: g.empty };
    }

    // Only the innermost target under the pointer lights up, and every mark goes when the drag ends
    const clearOver = () => panel.querySelectorAll(".pp-over").forEach(n => n.classList.remove("pp-over"));
    function dropTarget(node, accepts, onDrop) {
      node.ondragover = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!node.classList.contains("pp-over")) {
          clearOver();
          node.classList.add("pp-over");
        }
      };
      node.ondragleave = ev => {
        if (!node.contains(ev.relatedTarget)) node.classList.remove("pp-over");
      };
      node.ondrop = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        clearOver();
        const t = ev.dataTransfer.getData("text/plain") || "";
        if (accepts.includes(t[0])) onDrop(t);
      };
    }
    document.addEventListener("dragend", clearOver);

    /* ---------- The head's two switches: hide the empty patches, find one by name ---------- */

    const HIDE_KEY = "pe-patches-hide-empty-v1";
    let hideEmpty = false;
    try {
      hideEmpty = localStorage.getItem(HIDE_KEY) === "1";
    } catch (_) {}
    const hideBtn = $("ppHideEmpty"),
      searchBtn = $("ppSearch"),
      filter = $("ppFilter");
    hideBtn.innerHTML = svgIcon(ICONS.hideEmpty);
    searchBtn.innerHTML = svgIcon(ICONS.search);
    const syncHead = () => {
      hideBtn.setAttribute("aria-pressed", String(hideEmpty));
      hideBtn.setAttribute("aria-label", "Hide empty patches");
      hideBtn.title = hideEmpty ? "Empty patches are hidden: show all fifty" : "Hide the empty patches";
      const finding = !filter.hidden;
      searchBtn.setAttribute("aria-pressed", String(finding));
      searchBtn.setAttribute("aria-label", "Find a patch");
      searchBtn.title = finding
        ? "Close the search"
        : "Find a patch by its name, number or an effect in it, on the pedal and in the library";
    };
    hideBtn.onclick = () => {
      hideEmpty = !hideEmpty;
      try {
        localStorage.setItem(HIDE_KEY, hideEmpty ? "1" : "0");
      } catch (_) {}
      syncHead();
      drawPedal();
    };
    const closeSearch = () => {
      filter.value = "";
      filter.hidden = true;
      syncHead();
      drawPedal();
      drawLibrary();
    };
    searchBtn.onclick = () => {
      if (!filter.hidden) return closeSearch();
      filter.hidden = false;
      syncHead();
      filter.focus();
    };
    filter.addEventListener("keydown", ev => {
      if (ev.key === "Escape") {
        closeSearch();
        searchBtn.focus();
      }
    });
    syncHead();

    /* ---------- Opening a patch, and moving through the lists ---------- */

    // One click loads the patch. The second click of a double-click loads nothing again: it waits for
    // that load and then shows the patch in Grid.
    let loading = Promise.resolve();
    function loadThen(ev, load) {
      if (ev.detail >= 2) {
        loading.then(() => S.setTab("grid"));
        return;
      }
      loading = Promise.resolve(load()).catch(() => {});
    }
    // Up and Down step through the names of a list, Home and End go to its ends; Enter is the click
    for (const id of ["ppPedalList", "ppLibList"])
      $(id).addEventListener("keydown", ev => {
        const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[ev.key];
        if (step === undefined || !ev.target.classList.contains("pp-name")) return;
        const names = [...$(id).querySelectorAll(".pp-name")];
        const at = names.indexOf(ev.target);
        const next = names[Math.max(0, Math.min(names.length - 1, at + step))];
        if (next) {
          ev.preventDefault();
          next.focus();
          next.scrollIntoView({ block: "nearest" });
        }
      });

    /* ---------- The two "more" menus: each item presses the engine's own button ---------- */

    function menuItems(menuId, rows) {
      const menu = $(menuId),
        items = menu.querySelector(".pp-menu-items");
      items.textContent = "";
      for (const [text, title, id, danger] of rows) {
        const b = button(text, title, () => {
          menu.open = false;
          if ($(id)) $(id).click();
        });
        b.disabled = !!($(id) && $(id).disabled);
        if (danger) b.classList.add("danger"); // it destroys something: said in red
        items.appendChild(b);
      }
    }
    for (const m of panel.querySelectorAll(".pp-menu")) m.querySelector("summary").innerHTML = svgIcon(ICONS.more);
    document.addEventListener("click", ev => {
      for (const m of panel.querySelectorAll(".pp-menu")) if (m.open && !m.contains(ev.target)) m.open = false;
    });

    /* ---------- The pedal's side ---------- */

    const find = (q, i, p, name) =>
      S.findPatch
        ? S.findPatch(q, i, p, name)
        : `${i + 1} ${name || (p && p.name) || ""}`.toLowerCase().includes(q)
          ? { why: [] }
          : null;
    function drawPedal() {
      const list = $("ppPedalList"),
        lib = E.library || [],
        n = E.bankSize ? E.bankSize() : 50,
        cur = E.likelyProg ? E.likelyProg() : null,
        q = $("ppFilter").value.trim().toLowerCase();
      const read = lib.slice(0, n).filter(Boolean).length;
      list.textContent = "";
      const used = lib.slice(0, n).filter(p => p && !patchGlance(p).empty).length;
      $("ppPedal").classList.toggle("offline", !online());
      $("ppPedalCount").textContent = !online()
        ? ""
        : !read
          ? "not read yet"
          : read < n
            ? `${read} of ${n} read`
            : hideEmpty
              ? `${used} of ${n} · empty hidden`
              : `${used} of ${n} in use`;

      const tools = $("ppPedalTools");
      tools.textContent = "";
      tools.append(
        engineButton(
          "readall",
          "Read all",
          "Read every patch from the pedal again. The MS-70CDR does it without a sound"
        ),
        engineButton("backup", "Back up", "Save all the pedal's patches to a file")
      );
      for (const b of tools.children) b.disabled = !!($(b.dataset.engine) && $(b.dataset.engine).disabled);
      if (S.openLevel && E.levelRam && E.levelRam()) {
        const b = button(
          "Even loudness",
          "Measure the patches with the pedal's own meter and bring them to one level",
          () => S.openLevel()
        );
        b.disabled = !read;
        tools.appendChild(b);
      }
      // What replaces or empties the whole pedal is kept out of the row of everyday buttons
      menuItems("ppPedalMenu", [
        [
          "Restore a backup…",
          "See what a backup file holds against the pedal, and write back only the patches you choose",
          "restoreBtn"
        ],
        ["Clear all patches…", "Write an empty patch into every slot of the pedal", "clearBank", true]
      ]);

      if (!read) {
        list.appendChild(
          online()
            ? el(
                "p",
                "pp-empty",
                "The pedal's patches have not been read. Read all lists them (the pedal plays each one for a moment)."
              )
            : S.connectNote("Connect a pedal to see its patches.")
        );
        return;
      }
      for (let i = 0; i < n; i++) {
        const p = lib[i];
        const hit = q ? find(q, i, p) : null;
        if (q && !hit) continue;
        const row = el("div", "pp-row" + (i === cur ? " cur" : ""));
        row.dataset.slot = String(i);
        const g = p ? glanceNode(p) : { node: el("span", "pp-glance"), empty: true };
        // Hidden with the rest of the empty ones, unless the pedal is on it or a search asked for it
        if (g.empty && hideEmpty && i !== cur && !q) continue;
        if (g.empty) row.classList.add("blank");
        const name = el("button", "pp-name", p ? p.name || "(unnamed)" : "…");
        name.type = "button";
        name.title = `Click: switch the pedal to patch ${i + 1}. Double-click: open it in Grid too`;
        name.onclick = ev => loadThen(ev, () => run(() => E.loadStoredPatch(i)));
        if (hit && hit.why.length) name.append(el("small", "pp-why", hit.why.join(", ")));
        row.append(el("span", "pp-num", String(i + 1).padStart(2, "0")), name, g.node);
        if (p) {
          const acts = el("span", "pp-acts");
          acts.append(
            iconButton("toLibrary", "Copy to the library", `Copy patch ${i + 1} into the open library folder`, () =>
              run(() => E.llSaveFromPedal(i, E.llFolder()))
            ),
            iconButton("rename", "Rename", `Rename patch ${i + 1} on the pedal`, () => run(() => E.libRename(i))),
            iconButton("erase", "Erase", `Erase patch ${i + 1} on the pedal: it becomes an empty one`, () =>
              run(() => E.libDelete(i))
            )
          );
          for (const b of acts.children)
            b.disabled = !writable() && b.getAttribute("aria-label") !== "Copy to the library";
          row.appendChild(acts);
          row.draggable = true;
          row.ondragstart = ev => {
            ev.dataTransfer.setData("text/plain", "L" + i);
            ev.dataTransfer.effectAllowed = "copyMove";
          };
        }
        // Another pedal patch dropped here swaps the two; a library patch is written to this slot
        dropTarget(row, "LP", t => {
          if (t[0] === "L") {
            const a = +t.slice(1);
            if (a !== i) run(() => E.libSwap(a, i));
          } else {
            const [f, k] = t.slice(1).split(":").map(Number);
            run(() => E.llWriteToSlot(f, k, i));
          }
        });
        list.appendChild(row);
      }
      if (!list.children.length)
        list.appendChild(el("p", "pp-empty", q ? "No patch matches." : "Every patch on the pedal is empty."));
    }

    /* ---------- The library's side ---------- */

    // A tree: every folder with its patches under it. Folders fold; a folded one is remembered while the
    // page is open. A folder's own actions are in its row, the library's in the menu of the head.
    const folded = new Set(); // the folder objects that are folded
    const withFolder = (i, id) => {
      E.llFolder(i); // the engine's folder actions work on its current folder
      if ($(id)) $(id).click();
    };
    function drawLibrary() {
      const L = E.LLIB,
        list = $("ppLibList");
      list.textContent = "";
      if (!L || !E.llFolder) return;
      const cur = E.llFolder();
      const off = id => !!($(id) && $(id).disabled);
      const q = $("ppFilter").value.trim().toLowerCase();

      L.folders.forEach((f, i) => {
        // A search opens every folder that has something, and leaves out the others
        const hits = new Map();
        if (q)
          f.patches.forEach((p, k) => {
            const hit = find(q, k, fromRaw(p.raw), p.name);
            if (hit) hits.set(k, hit);
          });
        if (q && !hits.size) return;
        const open = !!q || !folded.has(f);
        const row = el("div", "pp-row pp-frow" + (i === cur ? " cur-folder" : ""));
        const name = el("button", "pp-name");
        name.type = "button";
        name.innerHTML = svgIcon(ICONS.chevron);
        name.append(
          el("span", "", f.name),
          el("small", "", q ? `${hits.size} of ${f.patches.length}` : String(f.patches.length))
        );
        name.setAttribute("aria-expanded", String(open));
        name.title = open ? "Fold this folder" : "Show this folder's patches";
        name.onclick = () => {
          if (q) return; // the search holds it open
          if (open) folded.add(f);
          else folded.delete(f);
          E.llFolder(i);
          drawLibrary();
        };
        const acts = el("span", "pp-acts");
        const act = (icon, label, title, id) => {
          const b = iconButton(icon, label, title, () => withFolder(i, id));
          b.disabled = off(id);
          return b;
        };
        acts.append(
          act(
            "fromPedal",
            "Copy the pedal here",
            "Read every patch from the pedal and add them all to this folder",
            "locsaveall"
          ),
          act(
            "toPedal",
            "Write to the pedal",
            "Write this folder's patches to the pedal's slots 1, 2, 3… It replaces what is there",
            "locwriteall"
          ),
          act("rename", "Rename folder", "Rename this folder", "locren"),
          act("erase", "Delete folder", "Delete this folder and its patches. The pedal is not touched", "locdel")
        );
        row.append(name, acts);
        // A pedal patch dropped on a folder, or among its patches, is copied into it
        const drop = t => run(() => E.llSaveFromPedal(+t.slice(1), i));
        dropTarget(row, "L", drop);
        list.appendChild(row);
        if (!open) return;

        const kids = el("div", "pp-kids");
        dropTarget(kids, "L", drop);
        if (!f.patches.length) kids.appendChild(el("p", "pp-empty", "Empty. Drag a patch here from the pedal."));
        f.patches.forEach((p, k) => {
          if (q && !hits.has(k)) return;
          const prow = el("div", "pp-row");
          const g = glanceNode(fromRaw(p.raw));
          const pname = el("button", "pp-name", p.name);
          pname.type = "button";
          if (q && hits.get(k).why.length) pname.append(el("small", "pp-why", hits.get(k).why.join(", ")));
          pname.title =
            "Click: load into the editor (nothing is stored on the pedal until Save to pedal). Double-click: open it in Grid too";
          pname.onclick = ev => loadThen(ev, () => run(() => E.llLoadToEditor(i, k)));
          const pacts = el("span", "pp-acts");
          pacts.append(
            iconButton("rename", "Rename", "Rename this library entry (the patch inside keeps its own name)", () => {
              const n = prompt("Library name:", p.name);
              if (n === null) return;
              p.name = (n || p.name).slice(0, 24);
              E.llSave();
              E.renderLocalLib();
            }),
            iconButton("erase", "Remove", "Remove from the library. The pedal is not touched", () => {
              if (!confirm(`Remove "${p.name}" from the library?`)) return;
              f.patches.splice(k, 1);
              E.llSave();
              E.renderLocalLib();
            })
          );
          prow.append(el("span", "pp-num", String(k + 1).padStart(2, "0")), pname, g.node, pacts);
          prow.draggable = true;
          prow.ondragstart = ev => {
            ev.dataTransfer.setData("text/plain", "P" + i + ":" + k);
            ev.dataTransfer.effectAllowed = "copy";
          };
          kids.appendChild(prow);
        });
        list.appendChild(kids);
      });

      if (q && !list.children.length) list.appendChild(el("p", "pp-empty", "No patch matches."));

      // The library as a whole
      menuItems("ppLibMenu", [
        ["New folder", "Add a folder to the library", "locnew"],
        ["Import library…", "Add the folders of a library file", "locimpBtn"],
        ["Export library", "Download the whole library as a file: the real backup of what this browser keeps", "locexp"]
      ]);
    }
    // Anywhere else on the library column, a pedal patch goes into the folder last opened
    dropTarget($("ppLib"), "L", t => run(() => E.llSaveFromPedal(+t.slice(1), E.llFolder())));

    /* ---------- Redrawing ---------- */

    let queued = false;
    function draw() {
      queued = false;
      // A redraw rebuilds the rows: the keyboard's place in a list is put back on the same row
      const f = document.activeElement,
        inList = f && f.classList.contains("pp-name") && f.closest(".pp-list");
      const at = inList ? [...inList.querySelectorAll(".pp-name")].indexOf(f) : -1;
      drawPedal();
      drawLibrary();
      shareNote();
      if (at >= 0) {
        const again = inList.querySelectorAll(".pp-name")[at];
        if (again) again.focus();
      }
    }
    const later = () => {
      if (queued) return;
      queued = true;
      setTimeout(draw, 0); // not an animation frame: those wait while the page is not painted
    };
    $("ppFilter").addEventListener("input", () => {
      drawPedal();
      drawLibrary();
    });
    // The engine redraws its own two lists whenever the bank or the library changes
    for (const id of ["librows", "locrows"]) if ($(id)) new MutationObserver(later).observe($(id), { childList: true });
    let state = "";
    const sync = () => {
      const now = [
        online(),
        writable(),
        E.likelyProg ? E.likelyProg() : null,
        $("readall") && $("readall").disabled,
        E.patch && E.patch.name
      ].join();
      if (now === state) return;
      state = now;
      draw();
    };
    draw();
    Object.assign(S, { syncPatches: sync });
  };
})(globalThis);
