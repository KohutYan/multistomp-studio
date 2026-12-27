/* The effect library: the first section of the Effects page. One card per effect in dist/ (shop.json,
   built by build/make_shop.py): its picture, what it does, what it is modelled on, its DSP cost, whether
   the connected pedal holds it, an Install button when it does not, and for some a sound sample to
   compare dry and wet. Nothing here writes to the pedal except Install, which is the engine's own. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.shop = function (S) {
    const { $ } = S;
    const { shopFilter, shopStatus } = root.EditorCore;
    const page = $("viewEffects") && $("viewEffects").querySelector(".tab-page");
    if (!page) return;

    const panel = document.createElement("section");
    panel.id = "shopPanel";
    panel.className = "shop";
    panel.innerHTML =
      '<div class="shop-head">' +
      '<h3>Effect library</h3><span class="shop-count" id="shopCount"></span>' +
      '<input type="search" id="shopSearch" placeholder="Search name, sound, knob…" aria-label="Search the effect library" autocomplete="off" spellcheck="false" hidden>' +
      '<button type="button" class="pp-headbtn" id="shopFind" aria-label="Search the effect library" aria-pressed="false" title="Search by name, sound or knob">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg></button>' +
      '<select id="shopGroup" aria-label="Show a group"></select>' +
      '<select id="shopOnly" aria-label="Show only">' +
      '<option value="">All</option><option value="off">Not on the pedal</option><option value="sample">With a sound sample</option>' +
      "</select></div>" +
      '<p class="shop-note" id="shopNote" role="status" hidden></p>' +
      '<div class="shop-grid" id="shopGrid"></div>' +
      '<p class="shop-credits" id="shopCredits"></p>';
    const head = page.querySelector(".tab-page-head");
    if (head) head.after(panel);
    else page.prepend(panel);

    let shop = null,
      busy = false,
      toCycle = null, // {output, names}: installed in this connection, loaded after a power-cycle
      drawn = "";
    const packOf = id => shop.packs.find(p => p.id === id) || { title: id, by: "" };
    const installed = () => (E.midiOut ? E.fsInstalled || null : null);
    const writable = () => !!E.midiOut && !E.READ_ONLY && !!E.fsInstallMany && !!E.midiAction;

    /* ---------- Sound samples: dry and wet run together, one of them muted ---------- */

    let playing = null; // {card, wet, dry, side, button, toggle}
    function stop() {
      if (!playing) return;
      playing.wet.pause();
      playing.dry.pause();
      playing.button.textContent = "▶ Sample";
      playing.button.setAttribute("aria-pressed", "false");
      playing.toggle.hidden = true;
      playing = null;
    }
    function setSide(side) {
      if (!playing) return;
      playing.side = side;
      playing.wet.muted = side !== "wet";
      playing.dry.muted = side !== "dry";
      for (const b of playing.toggle.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(b.dataset.side === side));
    }
    function play(card, button, toggle) {
      const same = playing && playing.card === card;
      stop();
      if (same) return;
      // The files are large: nothing is fetched until Play
      const wet = new Audio("../" + card.sample.wet),
        dry = new Audio("../" + card.sample.dry);
      playing = { card, wet, dry, side: "wet", button, toggle };
      const mine = playing;
      wet.onended = () => playing === mine && stop();
      wet.onerror = () => {
        if (playing !== mine) return;
        stop();
        say("The sample for " + card.name + " could not be loaded.");
      };
      button.textContent = "■ Stop";
      button.setAttribute("aria-pressed", "true");
      toggle.hidden = false;
      setSide("wet");
      Promise.all([wet.play(), dry.play()]).catch(() => playing === mine && stop());
    }

    /* ---------- Install ---------- */

    function say(text) {
      const n = $("shopNote");
      n.textContent = text || "";
      n.hidden = !text;
    }
    async function install(card) {
      if (busy || !writable()) return;
      busy = true;
      say("Installing " + card.name + "… Don't touch the pedal or the cable.");
      render(true);
      const output = E.midiOut;
      let done = false;
      try {
        await E.fsLoadIndex();
        const entry = (E.fsIndex || []).find(e => e.file === card.file);
        if (!entry) throw new Error(card.file + " is not in dist/index.json.");
        done = await E.midiAction(() => E.fsInstallMany([entry]))();
      } catch (err) {
        say(err.message || String(err));
      } finally {
        busy = false;
      }
      if (done) {
        const names = toCycle && toCycle.output === output ? toCycle.names.concat(card.name) : [card.name];
        toCycle = { output, names };
      }
      render(true);
    }

    // Remove or update a card's effect: the engine asks, does it, and says how it went in its status line
    async function change(fn) {
      if (busy) return;
      busy = true;
      render(true);
      const before = $("fxStatus") ? $("fxStatus").textContent : "";
      try {
        await E.midiAction(fn)();
      } finally {
        busy = false;
      }
      const after = $("fxStatus") ? $("fxStatus").textContent : "";
      if (after !== before) say("Done. Power-cycle the pedal for the change to take effect.");
      render(true);
    }

    // A picture of one's own. It is kept in this browser and goes into the file at every install and update;
    // for an effect the pedal already has, the engine asks and writes it at once.
    function paint(card) {
      const there = () => shopStatus(card, installed()) === "on" && writable();
      S.paintEffect(card.file, there() ? "Put on the pedal" : "Save picture", own => {
        if (there()) return change(() => E.fsPicWrite(card.file));
        say(
          own
            ? `Your picture for ${card.name} is saved in this browser. It goes to the pedal when you install or update the effect here.`
            : `${card.name} has its original picture again.`
        );
        render(true);
      });
    }

    /* ---------- Drawing ---------- */

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };
    // What the update brings to the copy on the pedal, newest first (the lines are build/effect_changes.json's)
    function newsNode(news) {
      const box = el("div", "shop-news");
      box.appendChild(el("b", "", "What changed"));
      if (!news.list.length)
        box.appendChild(
          el(
            "p",
            "",
            news.from === news.to ? "Another build of the same version." : "Nothing is noted for this version."
          )
        );
      for (const c of [...news.list].reverse()) {
        const p = el("p", "");
        p.append(el("small", "", "v" + c.version), " " + c.text);
        box.appendChild(p);
        if (c.knob) box.appendChild(el("p", "shop-warn", c.knob));
      }
      if (news.list.some(c => c.knob) && E.library && E.library.some(Boolean)) {
        const names = news.patches.map(n => `${String(n + 1).padStart(2, "0")} ${(E.library[n].name || "").trim()}`);
        box.appendChild(el("p", "", names.length ? `Used in ${names.join(", ")}.` : "No stored patch uses it."));
      }
      return box;
    }
    function cardNode(card, have, newer) {
      const status = shopStatus(card, have);
      const node = el("article", "shop-card");
      node.dataset.name = card.name;
      node.dataset.status = status;

      const pic = el("div", "shop-pic");
      const effect = E.BYID && E.BYID[card.id];
      if (root.FxVis && effect) {
        // The same live scene the slot inspector shows, knobs at their defaults, in the theme's screen
        // colours. It is drawn only while it is on screen, and dropped when the card is redrawn.
        const canvas = document.createElement("canvas");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", card.name + ": animation of its knobs");
        const knobs = [1, effect.id, ...(effect.params || []).map(p => p.default ?? 0)];
        pic.appendChild(canvas);
        root.FxVis.attach(canvas, effect, () => knobs);
      } else if (card.picture) {
        // Without the animation code: the picture rendered for EFFECTS.md
        const img = document.createElement("img");
        img.loading = "lazy";
        img.alt = card.name + " in the editor";
        img.src = "../" + card.picture;
        pic.appendChild(img);
      } else pic.appendChild(el("span", "", card.name));
      node.appendChild(pic);

      const body = el("div", "shop-body");
      const title = el("div", "shop-title");
      const news = newer && E.fsNews ? E.fsNews((E.fsIndex || []).find(e => e.file === card.file)) : null;
      title.append(
        el("b", "", card.name),
        el("small", "", (news && news.from !== news.to ? `v${news.from} → ` : "") + "v" + card.version)
      );
      if (status !== "unknown")
        title.appendChild(el("span", "shop-chip " + status, status === "on" ? "On pedal" : "Not on pedal"));
      body.appendChild(title);
      if (card.text) body.appendChild(el("p", "shop-text", card.text));
      if (card.note) body.appendChild(el("p", "shop-warn", card.note));
      if (news) body.appendChild(newsNode(news));

      const meta = el("div", "shop-meta");
      if (card.inspired) meta.appendChild(el("span", "shop-chip", "Inspired by " + card.inspired));
      if (Number.isFinite(card.cost)) {
        const budget = E.dspBudget ? E.dspBudget() : 228;
        const chip = el("span", "shop-chip", `DSP ${Math.round(card.cost)}`);
        chip.title = `About ${Math.round((card.cost / budget) * 100)}% of the pedal's ${Math.round(budget)}`;
        meta.appendChild(chip);
      }
      const st = el("span", "shop-chip st-chip");
      st.hidden = true;
      if (S.markStereo) S.markStereo(st, card.id, null, true);
      if (!st.hidden) meta.appendChild(st);
      meta.appendChild(el("span", "shop-chip quiet", packOf(card.pack).title));
      body.appendChild(meta);
      const knobs = el("p", "shop-knobs"),
        known = E.BYID && E.BYID[card.id];
      card.knobs.forEach((name, i) => {
        const word = el("span", "", name),
          param = known && known.params[i];
        if (param && S.helpTip) word.title = S.helpTip(known, param);
        knobs.append(i ? " · " : "", word);
      });
      body.appendChild(knobs);

      const acts = el("div", "shop-acts");
      if (S.canListen && S.canListen(card.name) && E.BYID && E.BYID[card.id]) {
        const b = el("button", "", "Try it");
        b.type = "button";
        b.title = "Play this effect here and turn its knobs. No pedal needed";
        b.onclick = () => {
          stop();
          S.listenTo(card);
        };
        acts.appendChild(b);
      }
      if (card.sample) {
        const toggle = el("span", "shop-ab");
        toggle.hidden = true;
        for (const side of ["dry", "wet"]) {
          const b = el("button", "", side === "dry" ? "Dry" : "Wet");
          b.type = "button";
          b.dataset.side = side;
          b.title = side === "dry" ? "The same playing without the effect" : "With the effect";
          b.onclick = () => setSide(side);
          toggle.appendChild(b);
        }
        const b = el("button", "", "▶ Sample");
        b.type = "button";
        b.title =
          shop.sampleNote +
          " Knobs: " +
          Object.entries(card.sample.knobs)
            .map(([k, v]) => k + " " + v)
            .join(", ");
        b.setAttribute("aria-pressed", "false");
        b.onclick = () => play(card, b, toggle);
        acts.append(b, toggle);
      }
      // Its own screen while it plays would hide the picture, so those effects don't get the button
      if (!card.live && S.paintEffect && E.fsPicStart) {
        const own = !!E.fsPics()[card.file.toUpperCase()],
          b = el("button", "quiet", own ? "Edit picture" : "Picture");
        b.type = "button";
        b.disabled = busy;
        b.title = "Change what the pedal's screen shows above this effect's knobs";
        b.onclick = () => paint(card);
        acts.appendChild(b);
        if (own) meta.appendChild(el("span", "shop-chip quiet", "Your picture"));
      }
      if (E.fxStarts && (E.fxStarts()[card.id >>> 0] || {}).values)
        meta.appendChild(el("span", "shop-chip quiet", "Your start"));
      if (status === "off") {
        const b = el("button", "primary", "Install");
        b.type = "button";
        b.disabled = busy || !writable();
        b.title = writable()
          ? `Write ${card.file} to the pedal. It needs a power-cycle afterwards`
          : "This pedal is read-only here";
        b.onclick = () => install(card);
        acts.appendChild(b);
      }
      if (status === "on" && writable()) {
        const act = (text, title, cls, fn) => {
          const b = el("button", cls, text);
          b.type = "button";
          b.disabled = busy;
          b.title = title;
          b.onclick = () => change(fn);
          acts.appendChild(b);
        };
        act("Remove", `Remove ${card.file} from the pedal. It asks first`, "quiet", () => E.fsRemove(card.file));
        if (newer)
          act("Update", `Replace the pedal's copy with v${card.version}`, "primary", async () => {
            await E.fsLoadIndex();
            await E.fsInstallIndexed(E.fsIndex.find(e => e.file === card.file));
          });
      }
      if (acts.children.length) body.appendChild(acts);
      node.appendChild(body);
      return node;
    }

    function render(force) {
      if (!shop) return;
      const have = installed();
      if (toCycle && toCycle.output !== E.midiOut) toCycle = null;
      const opts = {
        query: $("shopSearch").value,
        group: $("shopGroup").value,
        only: $("shopOnly").value,
        installed: have
      };
      const cards = shopFilter(shop.effects, opts);
      const newer = new Set(E.midiOut && E.fsUpdatable ? E.fsUpdatable().map(e => e.file) : []);
      const sig = JSON.stringify([
        opts.query,
        opts.group,
        opts.only,
        busy,
        writable(),
        cards.map(c => c.name + shopStatus(c, have) + newer.has(c.file)),
        newer.size && E.library ? E.library.filter(Boolean).length : 0
      ]);
      if (toCycle && !busy)
        say(
          `Installed: ${toCycle.names.join(", ")}. Power-cycle the pedal to load ${toCycle.names.length > 1 ? "them" : "it"}, then Connect.`
        );
      if (sig === drawn && !force) return;
      drawn = sig;
      stop();
      const on = have ? shop.effects.filter(c => have.has(c.id >>> 0)).length : null;
      $("shopCount").textContent =
        (cards.length === shop.effects.length
          ? `${shop.effects.length} effects`
          : `${cards.length} of ${shop.effects.length}`) + (on == null ? "" : ` · ${on} on the pedal`);
      const grid = $("shopGrid");
      grid.textContent = "";
      if (!cards.length)
        grid.appendChild(
          el(
            "p",
            "shop-empty",
            opts.only === "off" && !have
              ? "Connect a pedal to see which effects it lacks."
              : "No effect matches. Clear the search or pick another group."
          )
        );
      for (const c of cards) grid.appendChild(cardNode(c, have, newer.has(c.file)));
    }

    for (const id of ["shopSearch", "shopGroup", "shopOnly"]) $(id).addEventListener("input", () => render());

    // The search field opens from its button, as on the Patches page; closing it clears the search
    const search = $("shopSearch"),
      find = $("shopFind");
    const showSearch = on => {
      search.hidden = !on;
      find.setAttribute("aria-pressed", String(on));
      find.title = on ? "Close the search" : "Search by name, sound or knob";
      if (on) return search.focus();
      if (search.value) {
        search.value = "";
        render();
      }
      find.focus();
    };
    find.onclick = () => showSearch(search.hidden);
    search.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      showSearch(false);
    });

    fetch("shop.json", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("shop.json: " + r.status))))
      .then(data => {
        shop = data;
        const inspired = new Map(shop.effects.filter(c => c.inspired).map(c => [c.id >>> 0, c.inspired]));
        S.inspiredBy = id => inspired.get(id >>> 0) || "";
        const group = $("shopGroup");
        const all = document.createElement("option");
        all.value = "";
        all.textContent = "All groups";
        group.appendChild(all);
        for (const g of shop.groups) {
          const o = document.createElement("option");
          o.value = o.textContent = g;
          group.appendChild(o);
        }
        const credits = $("shopCredits");
        shop.packs.forEach((p, i) => {
          if (i) credits.append(" · ");
          const a = document.createElement("a");
          a.href = p.url;
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = p.title;
          a.title = p.about;
          credits.append(a, ` by ${p.by} (${p.licence})`);
        });
        render();
      })
      .catch(err => {
        say("The effect library could not be loaded (" + (err.message || err) + ").");
        $("shopGrid").hidden = true;
      });

    Object.assign(S, { syncShop: () => render(), renderShop: () => render(true) });
  };
})(globalThis);
