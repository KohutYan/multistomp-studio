/* The effects list in the sidebar: Favorites, then every category as a collapsible group. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.fxbrowser = function (S) {
    const { $ } = S;
    const { CAT_META, catKeyFor, svgIcon } = root.EditorCategories;
    const { favoriteBlocks } = root.EditorCore;

    // Left Sidebar: Unified Collapsible Category Tree (all categories + nested effects in one list)
    const fxBody = $("fxBrowserBody"),
      fxSearch = $("fxBrowserSearch");
    const openCats = new Set();
    let lastFxSig = "";

    function allBrowserEffects() {
      if (E.DB === undefined) return [];
      const custom = (E.DB.custom || [])
        .filter(e => !e.legacy && !e.namSlot && !e.cabSlot)
        .map(e => ({ ...e, _custom: true }));
      const stock = (E.DB.stock || []).filter(e => !e.legacy);
      const ext = E.fsExternalFx ? [...E.fsExternalFx.values()].map(e => ({ ...e, _custom: true, _ext: true })) : [];
      const seen = new Set(),
        out = [];
      for (const e of [...ext, ...custom, ...stock]) {
        if (!e || !e.id || seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(e);
      }
      return out;
    }

    const find = (q, e) =>
      S.findEffect
        ? S.findEffect(q, e)
        : (e.name + " " + (e.category || "")).toLowerCase().includes(q)
          ? { rank: 0, why: "" }
          : null;
    function renderFxBrowser() {
      const all = allBrowserEffects();
      const q = (fxSearch.value || "").trim().toLowerCase();
      const installed = E.fsInstalled;
      const curEid = E.patch && E.patch.fx && E.patch.fx[S.selectedSlot] ? E.patch.fx[S.selectedSlot][1] : 0;
      const favs = S.favList();
      const fxSig = [
        q,
        S.helpLoaded, // the words arrive after the list
        [...openCats].join(),
        all.length,
        installed ? [...installed].join() : "-",
        favs.map(b => b.key + b.name).join()
      ].join("|");
      if (fxSig === lastFxSig && fxBody.firstChild) {
        // Same list: only move the highlight, so the item under the cursor is not recreated.
        fxBody.querySelectorAll(".fxb-item").forEach(b => b.classList.toggle("active", +b.dataset.id === curEid));
        return;
      }
      lastFxSig = fxSig;
      const prevScroll = fxBody.scrollTop;
      fxBody.innerHTML = "";
      const order = ["Custom", "Delay", "Reverb", "Modulation", "Drive", "Dynamics", "Filter", "Amp", "SFX"];
      let totalShown = 0;

      // Favorites: named blocks, each an effect with its settings
      {
        const items = q ? favs.filter(b => (b.name + " " + S.favFxNames(b).join(" ")).toLowerCase().includes(q)) : favs;
        if (!q || items.length) {
          totalShown += items.length;
          const isOpen = q ? true : openCats.has(S.FAV_CAT);
          const grp = document.createElement("div");
          grp.className = "cat-group fav-group" + (isOpen ? " open" : "");
          const head = document.createElement("button");
          head.type = "button";
          head.className = "cat-tile";
          head.setAttribute("aria-expanded", String(isOpen));
          head.innerHTML =
            `<span class="cat-ico">${svgIcon(S.BLK_ICONS.fav)}</span>` +
            `<span class="cat-tile-txt"><b>Favorites</b><span>${q ? `${items.length} of ${favs.length}` : favs.length === 1 ? "1 block" : favs.length + " blocks"}</span></span>` +
            `<span class="cat-chev">${svgIcon('<path d="M9 6l6 6-6 6"/>')}</span>`;
          head.onclick = () => {
            if (q) return;
            if (openCats.has(S.FAV_CAT)) openCats.delete(S.FAV_CAT);
            else openCats.add(S.FAV_CAT);
            renderFxBrowser();
          };
          grp.appendChild(head);
          if (isOpen) {
            const sub = document.createElement("div");
            sub.className = "cat-children";
            sub.setAttribute("role", "group");
            if (!items.length) {
              const p = document.createElement("p");
              p.className = "fav-empty";
              p.textContent =
                "Dial in a slot, then press the star in its header to keep it here, alone or with the slots around it.";
              sub.appendChild(p);
            }
            for (const b of items) {
              const blocks = favoriteBlocks(b),
                piece = blocks.length > 1;
              const effectOf = x => (E.BYID !== undefined ? E.BYID[x.id] : null);
              const e = effectOf(blocks[0]),
                fx = S.favFxNames(b).join(" \u2192 ");
              const isCust = !!e && E.DB !== undefined && E.DB.custom && E.DB.custom.some(x => x.id === e.id);
              const m = CAT_META[e ? catKeyFor({ ...e, _custom: isCust }) : "SFX"] || CAT_META.SFX;
              const has = !installed || blocks.every(x => installed.has(x.id));
              const btn = document.createElement("div");
              btn.className = "fxb-item fav-item" + (piece ? " piece" : "") + (has ? "" : " not-installed");
              btn.setAttribute("role", "button");
              btn.tabIndex = 0;
              btn.draggable = true;
              btn.style.setProperty("--c", m.color);
              const about = x => {
                const fxOf = effectOf(x),
                  vals = fxOf ? fxOf.params.map((pd, k) => `${pd.name} ${x.values[k]}`).join(" \u00b7 ") : "";
                return `${S.blockFxName(x)}${x.on ? "" : " (off)"}${vals ? ": " + vals : ""}`;
              };
              btn.title =
                `${b.name}\n${blocks.map(about).join("\n")}\n` +
                (!has
                  ? piece
                    ? "Not all of these effects are on the pedal"
                    : "This effect is not on the pedal"
                  : piece
                    ? "Click to put them in from the selected slot on, or drag them onto a slot: what is there moves right"
                    : "Click to put it in the selected slot, or drag it onto a slot in the chain");
              btn.ondragstart = ev => {
                ev.dataTransfer.setData("text/plain", "FAV:" + b.key);
                ev.dataTransfer.effectAllowed = "copy";
              };
              const go = () => {
                S.placeFavorite(S.selectedSlot, b);
                S.shell.classList.remove("side-open-mobile");
              };
              btn.onclick = go;
              btn.onkeydown = ev => {
                if (ev.target === btn && (ev.key === "Enter" || ev.key === " ")) {
                  ev.preventDefault();
                  go();
                }
              };
              const ico = document.createElement("span");
              ico.className = "fxb-mini-ico";
              ico.innerHTML = svgIcon(piece ? S.BLK_ICONS.piece : m.svg);
              const nm = document.createElement("span");
              nm.className = "fav-txt";
              const nb = document.createElement("span");
              nb.className = "nm";
              nb.textContent = b.name;
              const nf = document.createElement("span");
              nf.className = "fav-fx";
              nf.textContent = fx + (piece || b.on ? "" : " \u00b7 off");
              nm.append(nb, nf);
              const meta = document.createElement("span");
              meta.className = "meta";
              const x = document.createElement("button");
              x.type = "button";
              x.className = "fav-x";
              x.textContent = "\u00d7";
              x.title = `Remove \u201c${b.name}\u201d from Favorites`;
              x.setAttribute("aria-label", x.title);
              x.onclick = ev => {
                ev.stopPropagation();
                S.favRemove(b.key);
              };
              meta.appendChild(x);
              btn.append(ico, nm, meta);
              sub.appendChild(btn);
            }
            grp.appendChild(sub);
          }
          fxBody.appendChild(grp);
        }
      }

      for (const k of order) {
        const allCat = all.filter(e => catKeyFor(e) === k);
        if (!allCat.length) continue;
        const hits = new Map(q ? allCat.map(e => [e, find(q, e)]).filter(([, hit]) => hit) : []);
        const items = q ? [...hits.keys()].sort((a, b) => hits.get(a).rank - hits.get(b).rank) : allCat;
        if (q && !items.length) continue;
        totalShown += items.length;

        const m = CAT_META[k] || CAT_META.SFX;
        const isOpen = q ? true : openCats.has(k);
        const grp = document.createElement("div");
        grp.className = "cat-group" + (isOpen ? " open" : "");
        grp.style.setProperty("--c", m.color);

        const head = document.createElement("button");
        head.type = "button";
        head.className = "cat-tile";
        head.setAttribute("aria-expanded", String(isOpen));
        const onPedal = installed ? allCat.filter(e => installed.has(e.id)).length : 0;
        const countTxt = q
          ? `${items.length} of ${allCat.length}`
          : installed
            ? `${onPedal} on pedal · ${allCat.length}`
            : `${allCat.length} effects`;
        // Installed effects first, the rest after a divider
        if (installed) items.sort((a, b) => installed.has(b.id) - installed.has(a.id));
        head.innerHTML =
          `<span class="cat-ico">${svgIcon(m.svg)}</span>` +
          `<span class="cat-tile-txt"><b>${m.label}</b><span>${countTxt}</span></span>` +
          `<span class="cat-chev">${svgIcon('<path d="M9 6l6 6-6 6"/>')}</span>`;
        head.onclick = () => {
          if (q) return;
          if (openCats.has(k)) openCats.delete(k);
          else openCats.add(k);
          renderFxBrowser();
        };
        grp.appendChild(head);

        if (isOpen) {
          const sub = document.createElement("div");
          sub.className = "cat-children";
          sub.setAttribute("role", "group");
          let sepDone = false;
          for (const e of items) {
            const has = !installed || installed.has(e.id);
            if (installed && !has && !sepDone) {
              sepDone = true;
              const sep = document.createElement("div");
              sep.className = "cat-sep";
              sep.textContent = "Not on the pedal";
              sub.appendChild(sep);
            }
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "fxb-item" + (curEid === e.id ? " active" : "") + (has ? "" : " not-installed");
            btn.draggable = true;
            btn.dataset.id = String(e.id);
            btn.style.setProperty("--c", m.color);
            const about = S.aboutEffect ? S.aboutEffect(e) : "";
            btn.title =
              (about ? about + "\n" : "") +
              (has
                ? `Click to load ${e.name} into the selected slot, or drag onto any node in the chain`
                : `${e.name} is not on the pedal — install it in the Effects tab. Click still loads it into the selected slot.`);
            btn.ondragstart = ev => {
              ev.dataTransfer.setData("text/plain", "FX:" + e.id);
              ev.dataTransfer.effectAllowed = "copy";
            };
            btn.onclick = () => {
              if (!E.patch) {
                if (E.loadDemoPatch) E.loadDemoPatch();
              }
              if (E.setSlotEffect) E.setSlotEffect(S.selectedSlot, e);
              S.shell.classList.remove("side-open-mobile"); // on a narrow screen, show the result
            };
            const ico = document.createElement("span");
            ico.className = "fxb-mini-ico";
            ico.innerHTML = svgIcon(m.svg);
            const nm = document.createElement("span");
            nm.className = "nm";
            nm.textContent = e.name;
            const meta = document.createElement("span");
            meta.className = "meta";
            if (installed && has) {
              const d = document.createElement("span");
              d.className = "dot";
              d.title = "Installed on pedal";
              meta.appendChild(d);
            }
            const st = document.createElement("span");
            st.className = "st-badge";
            st.hidden = true;
            if (S.markStereo) S.markStereo(st, e.id);
            if (!st.hidden) meta.appendChild(st);
            if (Number.isFinite(e.cost)) {
              const c = document.createElement("span");
              c.textContent = String(Math.round(e.cost));
              meta.appendChild(c);
            }
            const why = q ? hits.get(e).why : "";
            if (why) {
              const txt = document.createElement("span"),
                small = document.createElement("span");
              txt.className = "fxb-found";
              small.className = "fxb-why";
              small.textContent = why;
              txt.append(nm, small);
              const dot = meta.querySelector(".dot"); // the reason needs the room of the cost and the stereo badge
              meta.replaceChildren(...(dot ? [dot] : []));
              btn.append(ico, txt, meta);
            } else btn.append(ico, nm, meta);
            sub.appendChild(btn);
          }
          grp.appendChild(sub);
        }
        fxBody.appendChild(grp);
      }

      if (!totalShown) {
        const p = document.createElement("p");
        p.className = "hint";
        p.style.padding = "8px";
        p.textContent = "No matching effects.";
        fxBody.appendChild(p);
      }
      fxBody.scrollTop = prevScroll;
    }
    fxSearch.oninput = renderFxBrowser;
    renderFxBrowser();

    Object.assign(S, { openCats, renderFxBrowser });
  };
})(globalThis);
