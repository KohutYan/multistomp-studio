/* Browser smoke test for the editor shell. It needs the real page (DOM, the engine, localStorage), so it
   is not part of the node:test suite. Open tools/editor.html offline (the demo patch), then in the console:

     (await import("./tests/editor_shell.smoke.mjs?"+Date.now())).default()

   It drives the page the way a hand would and returns {pass, fail, failed[]}. It edits the demo patch,
   the clipboard block and the favorites, and puts storage back the way it found it; reload afterwards.
   Never run it with a pedal connected: several steps write to the edit buffer. */
export default async function smoke() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const q = s => document.querySelector(s),
    qa = s => [...document.querySelectorAll(s)];
  const failed = [];
  let pass = 0;
  const check = (name, ok, detail) => {
    if (ok) pass++;
    else failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
  };
  const note = () => q("#noticeText").textContent;
  const tab = () => q(".mw-nav button.active").textContent;
  const drop = async (target, files, ms = 700) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    await wait(ms);
  };
  if (typeof midiOut !== "undefined" && midiOut)
    return { pass: 0, fail: 1, failed: ["a pedal is connected: this test only runs offline"] };

  const KEYS = ["pe-slot-clip-v1", "pe-fav-blocks-v1", "pe-pedal-theme-v1", "pe-layout-view-v1", "pe-vibe-v1"];
  const saved = KEYS.map(k => [k, localStorage.getItem(k)]);
  const realPrompt = window.prompt,
    realConfirm = window.confirm;
  try {
    // The way in: a fresh tab is asked first (which visits ask is startPlan's, in the node tests)
    if (q("#connectDialog").open) {
      check("asks for the pedal or the demo", qa(".start-actions button").length === 2);
      qa(".start-actions button")[1].click();
      check("the demo is behind the question", !q("#connectDialog").open && !!patch);
    }
    localStorage.removeItem("pe-slot-clip-v1");
    localStorage.removeItem("pe-fav-blocks-v1");
    window.loadDemoPatch();
    await wait(300);
    q("#navGrid").click();
    await wait(50);

    // Layout
    check(
      "three tabs",
      qa(".mw-nav button")
        .map(b => b.textContent)
        .join() === "Grid,Patches,Effects",
      qa(".mw-nav button").map(b => b.textContent)
    );
    check("six chain nodes", qa(".chain-node").length === 6, qa(".chain-node").length);
    check("one inspector card selected", qa(".slot.mw-selected").length === 1);
    check(
      "fader rows match the effect's parameters",
      qa(".slot.mw-selected .kslider").length ===
        BYID[patch.fx[0][1]].params.filter(p => !(p.choices && p.choices.length > 1)).length,
      qa(".slot.mw-selected .kslider").length
    );
    check(
      "status strip names the DSP cost",
      /DSP \d+ \/ \d+/.test((q(".slot.mw-selected .strip-dsp") || {}).textContent || "")
    );

    check("modulation is not in the chain head", !q(".chain-mod-btn"));
    {
      const kn = q(".slot.mw-selected .knob:has(.kslider)");
      const parts = () =>
        [...kn.querySelectorAll(".kslider u, .kslider s")].map(x => getComputedStyle(x).display !== "none");
      check("a fader without a cable shows no range", !parts().some(Boolean), parts());
      kn._mod(0.5, { low: 0.25, high: 0.75, moves: true });
      const r = kn.querySelector(".kslider u").getBoundingClientRect(),
        k = kn.querySelector(".kslider").getBoundingClientRect();
      check("the range is as wide as its span", Math.abs(r.width - (k.width - 16) / 2) < 1.5, [r.width, k.width]);
      kn._mod(0.5, { low: 0.25, high: 0.75, moves: false });
      check("a slot that is off has a range and no moving mark", parts().join() === "true,false", parts());
      kn._mod(null);
      check("the range goes with the cable", !parts().some(Boolean), parts());
    }
    {
      const pic = () => q("#fxNamIcon").value;
      q("#fxNamDraw").click();
      for (let i = 0; i < 40 && !q("#painterDialog").open; i++) await wait(50);
      check(
        "the picture window opens on the icon chosen in the form",
        q("#painterDialog").open && !pic().startsWith("art:")
      );
      q('[data-act="clear"]').click();
      const cv = q("#painterCanvas"),
        r = cv.getBoundingClientRect();
      const press = (type, x, y) =>
        cv.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: r.left + cv.clientLeft + ((x + 0.5) * cv.clientWidth) / 128,
            clientY: r.top + cv.clientTop + ((y + 0.5) * cv.clientHeight) / 64,
            bubbles: true
          })
        );
      press("pointerdown", 10, 10);
      press("pointermove", 19, 10);
      press("pointerup", 19, 10);
      q("#painterNamed").click();
      q("#painterUse").click();
      const lit = CoverArt.isArt(pic()) ? CoverArt.unpackArt(pic()) : { lit: [] };
      check(
        "what was drawn is in the form, pixel for pixel",
        lit.lit.reduce((a, b) => a + b, 0) === 10 && !lit.named,
        pic()
      );
      check("the window closed", !q("#painterDialog").open);
      q("#fxNamIcon").querySelector("[data-art]").remove();
    }
    {
      const E = window.EditorEngine,
        delay = E.DB.stock.find(e => e.name === "Delay"),
        gyre = E.DB.custom.find(e => e.name === "Gyre"),
        amp = E.DB.stock.find(e => e.name === "MS 1959");
      const badge = () => q('.chain-node[data-slot="0"] .st-badge');
      const was = [...E.patch.fx[0]];
      const put = async (e, knob, v) => {
        E.patch.fx[0] = [1, e.id, ...e.params.map(p => p.default || 0)];
        if (knob != null) E.patch.fx[0][knob + 2] = v;
        E.render();
        await wait(60);
      };
      await put(delay, 4, 0);
      check(
        "a delay set to mono shows one circle",
        badge().dataset.out === "mono" && !badge().hidden && badge().querySelectorAll("circle").length === 1
      );
      E.patch.fx[0][6] = 1;
      E.render();
      await wait(60);
      check(
        "its P-P knob turns it to two circles",
        badge().dataset.out === "stereo" && badge().querySelectorAll("circle").length === 2
      );
      await put(gyre);
      check("a measured effect of this project shows one circle", badge().dataset.out === "mono");
      await put(amp);
      check("an effect nothing is known about has no badge", badge().hidden && !badge().textContent);
      // Stereo collapse: slot 0 StereoCho (stereo) into slot 1 Gyre (mono) flags slot 1 on chain and inspector
      const was1 = [...E.patch.fx[1]];
      E.patch.fx[0] = was;
      E.patch.fx[1] = [1, gyre.id, ...gyre.params.map(p => p.default || 0)];
      q('.chain-node[data-slot="1"]').click();
      E.render();
      await wait(60);
      const b1 = q('.chain-node[data-slot="1"] .st-badge');
      check(
        "mono effect after stereo flags stereo collapse on chain and inspector",
        b1.dataset.collapse === "mono" &&
          q('.chain-node[data-slot="1"]').classList.contains("stereo-collapse") &&
          !!q(".slot.mw-selected .collapse-chip")
      );
      E.patch.fx[1] = was1;
      q('.chain-node[data-slot="0"]').click();
      E.render();
      await wait(60);
      const chips = [...document.querySelectorAll("#shopGrid .st-chip")].map(n => n.textContent);
      check(
        "the library's cards show it too",
        chips.length >= 30 && chips.includes("Stereo") && chips.includes("Mono")
      );
    }
    check("offline there is no modulation row to open", getComputedStyle(q("#modDisclosure")).display === "none");

    // Themes
    for (const t of ["ms50g", "ms60b", "ms70cdr"]) {
      q(`.pedal-mini[data-theme=${t}]`).click();
      await wait(30);
      check(
        "theme " + t,
        document.documentElement.dataset.pedalTheme === t,
        document.documentElement.dataset.pedalTheme
      );
    }
    q(".pedal-auto").click();
    await wait(30);
    check("auto theme falls back to MS-70CDR offline", document.documentElement.dataset.pedalTheme === "ms70cdr");

    // Chain selection
    q('.chain-node[data-slot="2"]').click();
    await wait(60);
    check(
      "clicking a node selects its slot",
      q(".chain-node.sel").dataset.slot === "2" && qa(".slot")[2].classList.contains("mw-selected")
    );
    const routeNode = q('[data-node="route"]') || q('[data-node="in"]');
    if (routeNode) {
      routeNode.click();
      await wait(60);
      check("a routing node opens the routing inspector", !q("#routeInspector").hidden && q("#slots").hidden);
    }
    q('.chain-node[data-slot="0"]').click();
    await wait(60);
    check("back to a slot hides the routing inspector", q("#routeInspector").hidden && !q("#slots").hidden);

    // Parallel: six effects before the split fit the screen, since the empty buses give way
    {
      const wasFx = patch.fx.map(f => f.slice());
      const some = Object.values(BYID).slice(0, 6);
      patch.fx.forEach((f, i) => ((f[1] = some[i].id), (f[0] = 1)));
      qa(".mode-seg button")[1].click();
      render();
      await wait(120);
      const w = { body: q(".chain-body").scrollWidth, seen: q(".chain-scroll").clientWidth };
      const nodes = 6 * q(".chain-node").offsetWidth;
      check(
        "the parallel chain is no wider than the screen or what is in it",
        w.body <= Math.max(w.seen, nodes * 3),
        w
      );
      qa(".mode-seg button")[0].click();
      patch.fx.forEach((f, i) => f.splice(0, f.length, ...wasFx[i]));
      render();
      await wait(80);
    }

    // Fader drives the knob
    const sl = q(".slot.mw-selected .kslider");
    sl.focus();
    const before = patch.fx[0][2];
    sl.dispatchEvent(new KeyboardEvent("keydown", { key: before > 0 ? "ArrowLeft" : "ArrowRight", bubbles: true }));
    await wait(60);
    check("a fader key moves the parameter by one", Math.abs(patch.fx[0][2] - before) === 1, [before, patch.fx[0][2]]);

    // Copy / paste / undo
    q(".slot.mw-selected .blk-btn[data-kind=copy]").click();
    await wait(60);
    check("copy enables paste", !q(".slot.mw-selected .blk-btn[data-kind=paste]").classList.contains("na"));
    q('.chain-node[data-slot="4"]').click();
    await wait(80);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "v", ctrlKey: true, bubbles: true }));
    await wait(500);
    check("paste copies the slot exactly", patch.fx[4].join() === patch.fx[0].join(), [
      patch.fx[0].join(),
      patch.fx[4].join()
    ]);
    q("#undoBtn").click();
    await wait(400);
    check("undo empties the pasted slot", patch.fx[4][1] === 0, patch.fx[4][1]);

    // Favorites
    window.confirm = () => true;
    q('.chain-node[data-slot="0"]').click();
    await wait(80);
    const keep = async (name, more = []) => {
      q(".slot.mw-selected .blk-btn[data-kind=fav]").click();
      for (const s of more) q(`#keepSlots input[value="${s}"]`).click();
      const offered = q("#keepName").value;
      q("#keepName").value = name;
      q("#keepName").dispatchEvent(new Event("input"));
      const note = q("#keepNote").textContent;
      q("#keepGo").click();
      await wait(120);
      return { offered, note };
    };
    await keep("Smoke block");
    check(
      "favorite is listed",
      qa(".fav-item").length === 1 && q(".fav-item .nm").textContent === "Smoke block",
      qa(".fav-item").map(x => x.textContent)
    );
    check("star is filled for a kept slot", q(".slot.mw-selected .blk-btn[data-kind=fav]").classList.contains("is-on"));
    q('.chain-node[data-slot="5"]').click();
    await wait(80);
    q(".fav-item").click();
    await wait(500);
    check("a favorite lands in the selected slot", patch.fx[5].join() === patch.fx[0].join());
    q(".fav-x").click();
    await wait(120);
    check("favorite removed", qa(".fav-item").length === 0);

    // Several slots kept as one piece: it goes in between, and what is there moves right
    {
      const start = JSON.stringify(patch.fx),
        ids = () => patch.fx.map(f => f[1]);
      q('.chain-node[data-slot="0"]').click();
      await wait(80);
      const said = await keep("Pair", [1]);
      check(
        "a piece is offered under the names of its effects",
        said.offered.includes(" + ") && /move[sd]? right/.test(said.note),
        said
      );
      check("a piece shows its effects in order", q(".fav-item .fav-fx").textContent.includes(" \u2192 "));
      await window.setSlotBlocks([4, 5].map(s => [s, null]));
      const was = ids();
      q('.chain-node[data-slot="1"]').click();
      await wait(80);
      q(".fav-item").click();
      await wait(500);
      check(
        "a piece goes in from the selected slot and replaces nothing",
        ids().join() === [was[0], was[0], was[1], was[1], was[2], was[3]].join(),
        [was, ids()]
      );
      const full = ids().join();
      q(".fav-item").click();
      await wait(200);
      check("a piece without room changes nothing", ids().join() === full);
      q("#undoBtn").click();
      await wait(400);
      check("one Undo takes the whole piece out", ids().join() === was.join(), [was, ids()]);
      q("#undoBtn").click();
      await wait(400);
      check("the patch is as before", JSON.stringify(patch.fx) === start);
      q(".fav-x").click();
      await wait(120);
    }

    // Effects browser
    q('.chain-node[data-slot="3"]').click();
    await wait(80);
    const group = qa(".cat-group:not(.fav-group)")[1];
    group.querySelector(".cat-tile").click();
    await wait(80);
    const item = q(".cat-group.open:not(.fav-group) .fxb-item");
    const wantId = +item.dataset.id;
    item.click();
    await wait(500);
    check("an effect from the list loads into the selected slot", patch.fx[3][1] === wantId, [wantId, patch.fx[3][1]]);
    // By the real device (search.js), with the reason under the name
    q("#fxBrowserSearch").value = "carbon copy";
    q("#fxBrowserSearch").oninput();
    check(
      "the sidebar finds an effect by the device it is modeled on",
      /CarbonDly/.test(q("#fxBrowserBody").textContent) &&
        /MXR Carbon Copy/.test(q("#fxBrowserBody .fxb-why").textContent),
      q("#fxBrowserBody").textContent.slice(0, 200)
    );
    {
      const kept = library.slice(),
        has = n => Object.values(BYID).find(e => e.name === n).id;
      library[3] = {
        ...emptyPatch(),
        name: "Wide",
        fx: [[1, has("Detune"), ...Array(9).fill(0)], ...emptyPatch().fx.slice(1)]
      };
      library[4] = { ...emptyPatch(), name: "Plain" };
      LLIB.folders.push({ name: "Smoke", patches: [{ name: "Kept", raw: b64FromBytes(encodePatch(library[3])) }] });
      const f = q("#ppFilter");
      f.hidden = false;
      f.value = "detune";
      f.dispatchEvent(new Event("input"));
      const rows = qa("#ppPedalList .pp-row");
      check(
        "a patch is found by an effect in it",
        rows.length === 1 &&
          /Wide/.test(rows[0].textContent) &&
          /Detune/.test(rows[0].querySelector(".pp-why").textContent),
        rows.map(r => r.textContent).join()
      );
      check(
        "in the library too",
        /Kept/.test(q("#ppLibList").textContent) && !!q("#ppLibList .pp-why"),
        q("#ppLibList").textContent
      );
      f.value = "";
      f.dispatchEvent(new Event("input"));
      f.hidden = true;
      LLIB.folders.pop();
      kept.forEach((p, i) => (library[i] = p));
      renderLibrary();
      renderLocalLib();
    }
    q("#fxBrowserSearch").value = "zzzz-no-such";
    q("#fxBrowserSearch").oninput();
    await wait(60);
    check("search with no hits says so", /No matching effects/.test(q("#fxBrowserBody").textContent));
    q("#fxBrowserSearch").value = "";
    q("#fxBrowserSearch").oninput();
    await wait(60);

    // Views and tabs
    const view = q("#slots").dataset.view;
    q("#toggleViewBtn").click();
    await wait(60);
    check("view toggles between inspector and grid", q("#slots").dataset.view !== view);
    q("#toggleViewBtn").click();
    await wait(60);
    for (const [id, name] of [
      ["navPatches", "Patches"],
      ["navEffects", "Effects"],
      ["navGrid", "Grid"]
    ]) {
      q("#" + id).click();
      await wait(40);
      check("tab " + name, tab() === name, tab());
    }
    // The pedal icon: the editor's mark everywhere, a button only on a narrow Grid
    {
      const side = q("#mwShell").className,
        btn = q("#toggleSideBtn");
      const narrow = innerWidth <= 960;
      q("#navGrid").click();
      await wait(40);
      check("the pedal icon is shown on Grid", getComputedStyle(btn).display !== "none");
      check("on a wide Grid it is a mark, not a button", narrow || btn.classList.contains("mark-only"));
      btn.click();
      await wait(40);
      check("and a click on the mark changes nothing", narrow || q("#mwShell").className === side);
      if (narrow) btn.click();
    }

    // Drop Anything
    const edited = JSON.parse(JSON.stringify(patch));
    edited.name = "SmokeDrop";
    const bytes = Uint8Array.from(encodePatch(edited, null));
    const hex = new TextEncoder().encode(Array.from(bytes, x => x.toString(16).padStart(2, "0")).join(" "));
    await drop(q(".mw-main"), [new File([hex], "SmokeDrop.70cdr")]);
    check("a dropped hex-text patch loads", patch.name === "SmokeDrop" && tab() === "Grid", [
      patch.name,
      tab(),
      note()
    ]);
    await drop(q(".mw-main"), [new File([new Uint8Array(64)], "X.ZDL")]);
    check(
      "a dropped .ZDL is chosen on Effects, not installed",
      tab() === "Effects" && q("#fxFile").files.length === 1,
      [tab(), note()]
    );
    await drop(q(".mw-main"), [new File(["x"], "notes.pdf")]);
    check("an unknown file is named in the notice", /notes\.pdf/.test(note()), note());
    q("#navGrid").click();
    await wait(40);

    // Chain Randomizer
    const namesNow = () => patch.fx.map(f => f[1]).join();
    q('.chain-node[data-slot="0"] .chain-lock').click();
    await wait(80);
    check("a lock marks its node", q('.chain-node[data-slot="0"]').classList.contains("locked"));
    const lockedFx = patch.fx[0].join(),
      beforeRoll = namesNow(),
      depth = undoStack.length;
    q(".chain-vibe").value = "ambient";
    q(".chain-vibe").onchange();
    q(".chain-dice").click();
    await wait(700);
    check("the dice changes the chain", namesNow() !== beforeRoll, namesNow());
    check("a locked slot is left alone", patch.fx[0].join() === lockedFx);
    const rolledCost = patch.fx.reduce((t, f) => t + (f[1] && BYID[f[1]] ? BYID[f[1]].cost : 0), 0);
    check("the roll stays under the DSP budget", rolledCost <= dspBudget(), [rolledCost, dspBudget()]);
    check("the roll is one undo step", undoStack.length === depth + 1, [depth, undoStack.length]);
    check("the notice names the vibe", /^Ambient: /.test(note()), note());
    q("#undoBtn").click();
    await wait(500);
    check("undo brings the old chain back", namesNow() === beforeRoll, namesNow());
    q('.chain-node[data-slot="0"] .chain-lock').click();
    await wait(80);
    check("unlocking clears the mark", !q('.chain-node[data-slot="0"]').classList.contains("locked"));

    // MIDI clock: offline it explains itself and sends nothing
    const clock = q("#clockBtn");
    check("the clock button is in the tempo group", !!clock && clock.closest("#bpmPill") === q("#bpmPill"));
    check("without a pedal the clock is marked unavailable", clock.classList.contains("na"));
    clock.click();
    await wait(60);
    check("and says what it needs", /MIDISTOMP/.test(note()) && !clock.classList.contains("on"), note());

    // The Patches page: the pedal on the left, the library on the right
    {
      check("the Patches page has its two columns", !!q("#ppPedal") && !!q("#ppLib"));
      check(
        "the engine's own lists are not shown on it",
        ["#pedalPane", "#browserPane"].every(s => !q(s) || getComputedStyle(q(s)).display === "none")
      );
      check(
        "offline it says to connect",
        /Connect a pedal/.test(q("#ppPedalList").textContent),
        q("#ppPedalList").textContent
      );
      q("#navPatches").click();
      await wait(40);
      check(
        "with the same button as Effects, and no tools that cannot work",
        !!q("#ppPedalList .pp-connect button").offsetParent && !q("#ppPedalTools").offsetParent
      );
      check(
        "Share is six rows, each with an icon",
        qa("#shareTools > .pp-tool").length === 6 && qa("#shareTools > .pp-tool > svg").length === 6
      );
      check("and says whose patch goes out", q("#ppShareNote").textContent === patch.name.trim());
      {
        const name = patch.name,
          before = Array.from(
            encodePatch(patch, window.EditorEngine.rawPatch || window.EditorEngine.rawFromPedal)
          ).join();
        q("#makeCard").click();
        for (let i = 0; i < 60 && !q("#cardDialog").open; i++) await wait(50);
        const img = q("#cardImg");
        for (let i = 0; i < 40 && !img.naturalWidth; i++) await wait(50);
        check("Make a picture shows the card", q("#cardDialog").open && img.naturalWidth === 1980, img.naturalWidth);
        const png = new Uint8Array(await (await fetch(img.src)).arrayBuffer());
        q("#cardClose").click();
        // The saved picture, dropped on the window after the patch was changed, brings the patch back
        patch.name = "Changed";
        const dt = new DataTransfer();
        dt.items.add(new File([png], "card.png"));
        document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
        for (let i = 0; i < 40 && patch.name !== name; i++) await wait(50);
        check(
          "the picture dropped on the window opens as its patch",
          patch.name === name &&
            Array.from(encodePatch(patch, window.EditorEngine.rawPatch || window.EditorEngine.rawFromPedal)).join() ===
              before
        );
        q("#navGrid").click();
        await wait(40);
        const inReach = innerWidth <= 640 || !!q("#sharePatch").offsetParent;
        q("#sharePatch").click();
        for (let i = 0; i < 60 && !q("#cardDialog").open; i++) await wait(50);
        check("Share is on Grid too, and opens the same card", inReach && q("#cardDialog").open);
        q("#cardClose").click();
        q("#navPatches").click();
      }
      check(
        "the library always has a folder, and a way to add one",
        qa(".pp-frow").length >= 1 && /New folder/.test(q("#ppLibMenuItems").textContent)
      );
      check(
        "every row action has a name",
        qa(".pp-act").every(b => b.getAttribute("aria-label") && b.title)
      );
    }

    // The effect library on the Effects page
    {
      for (let i = 0; i < 40 && !q(".shop-card"); i++) await wait(50); // shop.json is fetched
      const cards = () => qa(".shop-card").map(c => c.dataset.name);
      const type = v => {
        q("#shopSearch").value = v;
        q("#shopSearch").dispatchEvent(new Event("input", { bubbles: true }));
      };
      check("the effect library shows every card", cards().length > 50, String(cards().length));
      const mode = m => q(`.fxp-modes [data-mode="${m}"]`).click();
      q("#navGrid").click();
      qa(".mw-nav button")
        .find(b => /effects/i.test(b.textContent))
        .click();
      mode("pedal");
      check("On the pedal hides the library", !q("#shopPanel").offsetParent && !!q("#fxPedal").offsetParent);
      check("offline it says to connect", /Connect a pedal/.test(q("#fxpList").textContent));
      check(
        "once, with a button to do it",
        !!q("#fxpList .pp-connect button").offsetParent && !q("#fxStatus").offsetParent && !q("#fxpTools").offsetParent
      );
      {
        const rows = qa("#fxTools .fxp-tool");
        check("the four tools are one card", rows.length === 4 && rows.every(d => !!d.offsetParent), rows.length);
        rows[0].querySelector("summary").click();
        rows[1].querySelector("summary").click();
        await wait(40);
        check("one tool is open at a time", !rows[0].open && rows[1].open && !!q("#fxInstallFile").offsetParent);
        rows[1].querySelector("summary").click();
      }
      mode("nam");
      check(
        "NAM / Cab is the page's third view, alone",
        !!q("#fxNamBox").offsetParent && !q("#shopPanel").offsetParent && !q("#fxPedal").offsetParent
      );
      check("with both of its file buttons", !!q("#fxNamFileBtn").offsetParent && !!q("#fxCabFileBtn").offsetParent);
      mode("library");
      check(
        "and Library brings it back",
        !!q("#shopPanel").offsetParent && !q("#fxPedal").offsetParent && !q("#fxNamBox").offsetParent
      );
      const all = cards().length;
      check("the library's search starts closed", !q("#shopSearch").offsetParent && !!q("#shopFind").offsetParent);
      q("#shopFind").click();
      check("its button opens it, ready to type", document.activeElement === q("#shopSearch"));
      type("hydra");
      const found = cards().length;
      q("#shopSearch").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      check(
        "Escape closes it and shows every card again",
        found > 0 && found < all && cards().length === all && !q("#shopSearch").offsetParent,
        found + "/" + cards().length
      );
      check("offline no card offers Install", qa(".shop-card button.primary").length === 0);
      check(
        "and none claims to know what the pedal holds",
        qa(".shop-card .shop-chip.on, .shop-card .shop-chip.off").length === 0
      );
      type("tape echo");
      check("a search goes through every card", cards().includes("Spool"), cards().join());
      type("");
      check("cleared, it is all of them again", cards().length > 50);

      // Playing an effect here (listen.js)
      const tryIt = name =>
        [...q(`.shop-card[data-name="${name}"]`).querySelectorAll("button")].find(b => b.textContent === "Try it");
      for (let i = 0; i < 40 && !tryIt("Spool"); i++) await wait(50); // listen/index.json is fetched
      check("an effect made here can be tried", !!tryIt("Spool"));
      check("one that makes no sound cannot", !tryIt("Scope") && !tryIt("LFO"));
      tryIt("Spool").click();
      const player = q("#listenDialog");
      check(
        "it opens with every knob at its default",
        player.open &&
          qa(".listen-row").length === Object.values(BYID).find(e => e.name === "Spool").params.length &&
          q(".listen-row output").textContent === "SYNC",
        q(".listen-row output")?.textContent
      );
      q("#listenPlay").click();
      check("Play turns into Stop", /Stop/.test(q("#listenPlay").textContent));
      await wait(600);
      check("nothing went wrong while loading", q("#listenNote").textContent === "", q("#listenNote").textContent);
      q("#listenOn").click();
      check("it switches off as with the foot", q("#listenOn").getAttribute("aria-pressed") === "false");
      q("#listenClose").click();
      await wait(50);
      check("closing it stops the sound", !player.open && /Play/.test(q("#listenPlay").textContent));
      q("#navGrid").click();

      // The compatibility report (report.js) without a pedal
      q("#compatOpen").click();
      q("#compatRun").click();
      check("the report asks for a pedal", /Connect/.test(q("#compatNote").textContent) && q("#compatText").hidden);
      q("#compatClose").click();

      // The wheel scrolls the list; it never changes a mode or a knob under the pointer (inspector.js)
      {
        const under = qa("#slots .mode-selector select, #slots .knob canvas"),
          before = JSON.stringify(patch.fx);
        let held = 0;
        for (const n of under)
          for (const deltaY of [120, -120]) {
            const turn = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
            n.dispatchEvent(turn);
            if (turn.defaultPrevented) held++;
          }
        check(
          "the wheel over a mode list or a knob only scrolls",
          under.some(n => n.tagName === "SELECT") && !held && JSON.stringify(patch.fx) === before,
          [under.length, held]
        );
      }

      // What the knob under the pointer does (help.js), and the words the pedal has for a switch
      {
        const kept = patch.fx.map(f => [...f]);
        const e = Object.values(BYID).find(x => x.name === "DuoPhase");
        patch.fx[0] = [1, e.id, ...Array.from({ length: 9 }, (_, i) => e.params[i]?.default ?? 0)];
        q('.chain-node[data-slot="0"]').click();
        render();
        await wait(150);
        const card = qa("#slots .slot")[0],
          line = card.querySelector(".knob-help"),
          knob = name => [...card.querySelectorAll(".knob")].find(w => w.querySelector(".kl").textContent === name),
          point = (node, type) => node.dispatchEvent(new PointerEvent(type, { bubbles: type !== "pointerleave" }));
        check("the line says what the effect is", /^DuoPhase\s*Two phasers/.test(line.textContent), line.textContent);
        const height = line.offsetHeight;
        point(knob("RateB").querySelector(".kslider"), "pointerover");
        check(
          "and what the knob under the pointer does",
          /^Speed B.*SyncA.*Default 6$/.test(line.textContent),
          line.textContent
        );
        point(card, "pointerleave");
        check("then the effect again", /Two phasers/.test(line.textContent), line.textContent);
        knob("ResoA").querySelector(".kslider").focus();
        check("a knob reached with the keyboard counts too", /^Resonance A/.test(line.textContent), line.textContent);
        check("its text changes without moving anything", line.offsetHeight === height && height > 0, height);
        document.activeElement.blur();
        const link = knob("Link").querySelector("select");
        check(
          "a switch has the pedal's words",
          [...link.options].map(o => o.textContent).join() === "Seri,Para,STR",
          link.textContent
        );
        link.value = "2";
        link.dispatchEvent(new Event("change", { bubbles: true }));
        check("and stores the pedal's number", patch.fx[0][2 + e.params.findIndex(p => p.name === "Link")] === 2);
        q("#toggleViewBtn").click();
        await wait(50);
        check(
          "with all six slots in view the text is on the knob's name",
          line.offsetHeight === 0 && /^Speed A: /.test(knob("RateA").querySelector(".kl").title),
          knob("RateA").querySelector(".kl").title
        );
        q("#toggleViewBtn").click();
        // Rooms: the words follow its mode
        const rooms = Object.values(BYID).find(x => x.name === "Rooms");
        patch.fx[0] = [1, rooms.id, 0, 55, 45, 45, 50, 0, 0, 0, 0];
        render();
        await wait(150);
        const words = () => qa("#slots .slot")[0].querySelector(".knob-help").textContent;
        check("an effect with modes says which it is in", /^Rooms: Room\s*The plain reverb/.test(words()), words());
        const now = qa("#slots .slot")[0],
          row = name => [...now.querySelectorAll(".knob")].find(w => w.querySelector(".kl").textContent === name);
        row("Mode").querySelector("select").value = "3";
        row("Mode")
          .querySelector("select")
          .dispatchEvent(new Event("change", { bubbles: true }));
        await wait(50);
        check("choosing another says what that one is", /cut off as your note fades/.test(words()), words());
        point(row("Depth").querySelector(".kslider"), "pointerover");
        check("and its knobs have their own words there", /^Cut point/.test(words()), words());
        patch.fx.splice(0, kept.length, ...kept);
        render();
        await wait(100);
      }

      // Even loudness (level.js): a stand-in for the pedal's meter plays two patches
      {
        const kept = library.slice(),
          was = [midiOut, PEDAL_ID, curProg],
          own = {},
          fake = (name, fn) => {
            own[name] = window[name];
            window[name] = fn;
          },
          asked = [],
          lufs = { 2: -18, 6: -24 };
        let open = false,
          played = 0;
        for (let i = 0; i < 50; i++) library[i] = i in lufs ? { ...patch, name: "Level " + i } : emptyPatch();
        midiOut = { state: "connected", send() {} };
        PEDAL_ID = { id: 0x61, model: "MS-70CDR", midistomp: "2.0.5", fw: "M205" };
        curProg = 2;
        fake("mayLeavePatch", () => true);
        fake("loadStoredPatch", async i => {
          curProg = i;
          played = 0;
        });
        fake("levelLive", async () => Object.assign(Array(24).fill(0), { 6: 100, 11: 77 }));
        fake("levelRead", async () => {
          const hist = Array(704).fill(0);
          played += 130;
          if (open && lufs[curProg]) hist[(lufs[curProg] + 70) * 10] = played;
          return { open, hist: open ? hist : null };
        });
        fake("levelStore", async (i, want) => {
          asked.push([i, want]);
          return { ok: true, master: want };
        });
        renderLibrary();
        updateActionState();
        await wait(100);
        const btn = qa("#ppPedalTools button").find(b => /Even loudness/.test(b.textContent));
        check("a pedal that measures loudness gets the button", !!btn);
        if (btn) {
          btn.disabled = false;
          btn.click();
          await wait(1200);
          check(
            "it asks for the pedal's MASTER page",
            /MENU > MASTER/.test(q("#levelSay").textContent),
            q("#levelSay").textContent
          );
          open = true;
          for (let i = 0; i < 60 && q("#levelGoal").hidden; i++) await wait(150);
          const rows = qa("#levelList .level-row").map(r => r.textContent);
          check(
            "it goes through the patches by itself and says what each needs",
            rows.length === 2 && /18\.0 LUFS.*too loud.*Master 100 →/.test(rows[0]) && /→ 150/.test(rows[1]),
            rows.join(" / ")
          );
          check(
            "nothing is stored before the button",
            !asked.length && /Store 2 patches/.test(q("#levelGo").textContent)
          );
          q("#levelGo").click();
          for (let i = 0; i < 40 && q("#levelBack").hidden; i++) await wait(150);
          check(
            "then each patch gets its Master",
            asked.length === 2 && asked[1].join() === "6,150",
            JSON.stringify(asked)
          );
          q("#levelBack").click();
          await wait(100);
          for (let i = 0; i < 40 && asked.length < 4; i++) await wait(150);
          check(
            "and the old ones can be put back",
            asked.slice(2).every(a => a[1] === 100),
            JSON.stringify(asked)
          );
          for (let i = 0; i < 40 && q("#levelBack").hidden; i++) await wait(150);
          q("#levelClose").click();
          await wait(300);
          check("closing goes back to the patch it began on", curProg === 2, curProg);
        }
        for (const n in own) window[n] = own[n];
        kept.forEach((p, i) => (library[i] = p));
        [midiOut, PEDAL_ID, curProg] = was;
        renderLibrary();
        updateActionState();
        await wait(100);
      }

      // Solo (blocks.js): one slot alone and back
      {
        const wasOut = midiOut,
          press = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true })),
          idle = async () => {
            for (let i = 0; i < 60 && (await wait(50), midiActionActive); i++);
          },
          flags = () => patch.fx.map(f => (f[1] ? f[0] : "-")).join(""),
          before = flags(),
          k = patch.fx.findIndex(f => f[1]);
        q(`.chain-node[data-slot="${k}"]`).click();
        await wait(60);
        const btn = () => q("#slots .slot.mw-selected [data-kind=solo]");
        check("without the pedal Solo has nothing to play", btn().classList.contains("na"));
        midiOut = { state: "connected", send() {} };
        press();
        await idle();
        check(
          "S plays the selected slot alone",
          flags() === patch.fx.map((f, s) => (f[1] ? +(s === k) : "-")).join("") && btn().classList.contains("is-on"),
          flags()
        );
        check(
          "the label says so",
          q("#editStatus").textContent === `Only slot ${k + 1} plays`,
          q("#editStatus").textContent
        );
        btn().click();
        await idle();
        check(
          "its button brings the others back as they were",
          flags() === before && !btn().classList.contains("is-on"),
          flags()
        );
        midiOut = wasOut;
        render();
        updateActionState();
        await wait(60);
      }

      // Stored | Edited (ab.js): shown only while the two differ
      {
        const was = [midiOut, curProg, library[4], libraryRaw[4], rawFromPedal],
          box = q("#abSwitch"),
          now = () => qa("#abSwitch button").find(b => b.getAttribute("aria-pressed") === "true")?.textContent,
          press = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
        rawFromPedal = Array.from(encodePatch(patch));
        midiOut = { state: "connected", send() {} };
        curProg = 4;
        libraryRaw[4] = rawFromPedal.slice();
        library[4] = decodePatch(rawFromPedal);
        updateActionState();
        await wait(20);
        check("with nothing changed there is nothing to compare", box.hidden);
        const k = patch.fx.findIndex(f => f[1]),
          old = patch.fx[k][2];
        patch.fx[k][2] = old ? old - 1 : 1;
        updateActionState();
        await wait(20);
        check("a change brings Stored | Edited", !box.hidden && now() === "Edited", box.textContent);
        press("b");
        for (let i = 0; i < 60 && (now() !== "Stored" || midiActionActive); i++) await wait(50);
        check(
          "B plays the stored one, and the screen shows it",
          now() === "Stored" && patch.fx[k][2] === old && /stored patch plays/.test(q("#editStatus").textContent),
          q("#editStatus").textContent
        );
        press("b");
        for (let i = 0; i < 60 && (now() !== "Edited" || midiActionActive); i++) await wait(50);
        check("and B again the changes", now() === "Edited" && patch.fx[k][2] !== old, patch.fx[k].join());
        check("without MIDISTOMP's meter there is no Same level", q("#abLevel").hidden);

        // Same level (samelevel.js): a stand-in for the meter hears the changes 6 dB louder
        {
          const own = [PEDAL_ID, window.levelLive, window.levelRead],
            hist = Array(704).fill(0),
            say = () => q("#sameSay").textContent,
            until = async ok => {
              for (let i = 0; i < 80 && !ok(); i++) await wait(100);
            };
          let open = false;
          PEDAL_ID = { id: 0x61, model: "MS-70CDR", midistomp: "2.0.5", fw: "M205" };
          window.levelLive = async () => Object.assign(Array(24).fill(0), { 6: 100, 11: 77, 19: 100 });
          window.levelRead = async () => {
            if (open) hist[abSide() === "stored" ? 400 : 460] += 30;
            return { open, hist: open ? hist.slice() : null };
          };
          updateActionState();
          await wait(20);
          const btn = q("#abLevel");
          check("with it the button is there", !btn.hidden && btn.textContent === "Same level");
          btn.click();
          await until(() => /MENU > MASTER/.test(say()));
          check("it plays the stored one first and asks for the MASTER page", now() === "Stored", say());
          open = true;
          await until(() => abLevels);
          check(
            "it hears both and turns the louder one down",
            abLevels && abLevels.stored.play === 100 && Math.abs(abLevels.edited.play - 50) <= 1 && now() === "Edited",
            JSON.stringify(abLevels)
          );
          check("and says by how much", /^Edited is 6\.0 dB louder/.test(say()), say());
          q("#sameDone").click();
          await wait(50);
          check(
            "the button shows that it is on",
            btn.getAttribute("aria-pressed") === "true" && !q("#sameDialog").open
          );
          const v = patch.fx[k][2];
          patch.fx[k][2] = v + 2;
          updateActionState();
          await wait(20);
          check("another change asks to measure again", btn.textContent === "Level again", btn.textContent);
          patch.fx[k][2] = v;
          updateActionState();
          await wait(20);
          btn.click();
          await until(() => !abLevels && !midiActionActive);
          check("a click turns it off", !abLevels && btn.getAttribute("aria-pressed") === "false");
          open = false;
          btn.click();
          await until(() => /MENU > MASTER/.test(say()));
          q("#sameClose").click();
          await until(() => now() === "Edited" && !midiActionActive);
          check("closed half way, the changes play again", now() === "Edited" && !abLevels, now());
          [PEDAL_ID, window.levelLive, window.levelRead] = own;
        }
        patch.fx[k][2] = old;
        [midiOut, curProg, library[4], libraryRaw[4], rawFromPedal] = was;
        render();
        updateActionState();
        await wait(50);
      }

      // Save as… (saveas.js): the nearest empty place is chosen, and what a place holds is said first
      {
        const btn = q("#saveasbtn"),
          kept = library.slice(),
          wasProg = curProg,
          wasStore = window.storePatchAs,
          asked = [];
        check("without a pedal there is nowhere to save", btn.disabled);
        for (let i = 0; i < 50; i++) library[i] = { ...patch, name: "Full " + i, fx: patch.fx.map(f => [...f]) };
        library[12] = emptyPatch();
        library[30] = null;
        curProg = 9;
        window.storePatchAs = async (at, name) => asked.push([at, name]);
        btn.disabled = false;
        btn.click();
        const dlg = q("#saveAsDialog"),
          place = i => dlg.querySelectorAll(".save-place input")[i],
          note = () => q("#saveAsNote").textContent,
          go = q("#saveAsGo");
        check(
          "Save as opens on the nearest empty place",
          dlg.open && place(12).checked && go.textContent === "Save to 13" && /13 is empty/.test(note()),
          note()
        );
        check("under the patch's own name", q("#saveAsName").value === patch.name.trim(), q("#saveAsName").value);
        place(3).click();
        check(
          "a full one says what would be lost",
          go.textContent === "Replace 04" && /replaces 04 .Full 3/.test(note()),
          note()
        );
        place(30).click();
        check("one not read is not called empty", go.textContent === "Replace 31" && /not known/.test(note()), note());
        q("#saveAsName").value = "  ";
        q("#saveAsName").dispatchEvent(new Event("input"));
        check("a patch needs a name", go.disabled);
        q("#saveAsName").value = "Copy";
        q("#saveAsName").dispatchEvent(new Event("input"));
        place(12).click();
        go.click();
        await wait(250);
        check("the button saves there", !dlg.open && JSON.stringify(asked) === '[[12,"Copy"]]', JSON.stringify(asked));
        window.storePatchAs = wasStore;
        kept.forEach((p, i) => (library[i] = p));
        curProg = wasProg;
        updateActionState();
      }

      // How an effect starts (ownstart.js): the knobs now, in the editor and, for our own, in the file on the pedal
      {
        const kept = [
            patch.fx.map(f => [...f]),
            midiOut,
            fsInstalled,
            window.fsStartWrite,
            localStorage.getItem("pe-fx-start-v1")
          ],
          spool = Object.values(BYID).find(x => x.name === "Spool" && !x.legacy),
          hall = Object.values(BYID).find(x => x.name === "Hall"),
          dlg = q("#ownStartDialog"),
          pedalText = () => q("#ownStartPedal").textContent,
          open = async (e, values) => {
            patch.fx[0] = [1, e.id, ...Array.from({ length: 9 }, (_, i) => values?.[i] ?? e.params[i]?.default ?? 0)];
            q('.chain-node[data-slot="0"]').click();
            render();
            await wait(120);
            qa("#slots .slot")[0].querySelector(".own-start-btn").click();
          };
        localStorage.removeItem("pe-fx-start-v1");
        await fsLoadIndex();
        await open(spool, [272, 4, 45]);
        const rows = [...dlg.querySelectorAll("tbody tr")];
        check("the window shows how it starts and how it is now", dlg.open && rows.length === 9, rows.length);
        check(
          "and marks what differs, in the pedal's own words",
          rows.filter(x => x.className === "differs").length === 2 && /Time.*SYNC.*225 ms/.test(rows[0].textContent),
          rows[0].textContent
        );
        q("#ownStartGo").click();
        check(
          "one press keeps it",
          window.fxStart(spool)[0] === 272 && q("#ownStartGo").disabled && !q("#ownStartBack").hidden
        );
        check(
          "without a pedal it says when the file gets it",
          /when you install or update/.test(pedalText()),
          pedalText()
        );
        check(
          "the presets have it",
          [...qa("#slots .slot")[0].querySelectorAll(".preset-bar option")].some(o => o.textContent === "My start")
        );
        dlg.close();
        // On a pedal that has the effect it can be written there
        midiOut = { state: "connected", send() {} };
        fsInstalled = new Set([spool.id >>> 0, hall.id >>> 0]);
        const wrote = [];
        window.fsStartWrite = async e => (wrote.push(e.name), true);
        await open(spool, [272, 4, 45]);
        check(
          "the pedal still starts as in the factory",
          /still starts with the factory/.test(pedalText()),
          pedalText()
        );
        q("#ownStartWrite").click();
        for (let i = 0; i < 40 && !wrote.length; i++) await wait(50);
        check("and is written on request", !dlg.open && wrote.join() === "Spool", wrote.join());
        await wait(200);
        await open(hall, [1]);
        check(
          "Zoom's own files are left alone",
          q("#ownStartWrite").hidden && /as its maker set it/.test(pedalText()),
          pedalText()
        );
        dlg.close();
        await open(spool, [272, 4, 45]);
        q("#ownStartBack").click();
        check("back to the factory's", window.fxStart(spool) === null && q("#ownStartBack").hidden);
        dlg.close();
        [, midiOut, fsInstalled, window.fsStartWrite] = kept;
        if (kept[4] === null) localStorage.removeItem("pe-fx-start-v1");
        else localStorage.setItem("pe-fx-start-v1", kept[4]);
        patch.fx.splice(0, 6, ...kept[0]);
        render();
        updateActionState();
        await wait(100);
      }

      // Restore a backup (restore.js): only what differs is listed, only what is ticked is written
      {
        const kept = [library.slice(), libraryRaw.slice(), window.restorePatches],
          raw = Array.from(encodePatch(patch)),
          named = (name, change = () => {}) => {
            const p = decodePatch(raw);
            p.name = name;
            change(p);
            return Array.from(encodePatch(p));
          },
          asked = [],
          say = (items, sure = true) => {
            const e = new Event("pe:restore", { cancelable: true });
            Object.assign(e, { fileName: "bank.syx", items, sure });
            return window.dispatchEvent(e);
          },
          dlg = q("#restoreDialog"),
          rows = () => [...dlg.querySelectorAll(".restore-row")],
          note = () => q("#restoreNote").textContent,
          go = q("#restoreGo");
        for (let i = 0; i < 50; i++) library[i] = decodePatch((libraryRaw[i] = named("P" + i)));
        const file = Array.from({ length: 50 }, (_, at) => ({ at, raw: libraryRaw[at].slice() }));
        file[3].raw = named("P3", p => (p.fx[0][2] = p.fx[0][2] ? 0 : 1));
        file[7].raw = named("Then", p => (p.fx[1] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        check("the page shows the list itself", say(file) === false && dlg.open);
        check(
          "only the patches that differ are listed, none ticked",
          rows().length === 2 && go.disabled && !dlg.querySelector(".restore-row input:checked"),
          q("#restoreSum").textContent
        );
        check("the rest are counted", /2 patches of 50 differ.*48 are the same/.test(q("#restoreSum").textContent));
        check("a row says what differs", /other settings/.test(rows()[0].textContent), rows()[0].textContent);
        check("and shows both names", rows()[1].querySelector("s").textContent === "P7", rows()[1].textContent);
        rows()[1].querySelector("input").click();
        check("one ticked can be restored", !go.disabled && go.textContent === "Restore 1 patch", go.textContent);
        check("and it says that this replaces it", /replaces it on the pedal/.test(note()), note());
        window.restorePatches = async (list, step) => {
          asked.push(list.map(x => x.at));
          step(0, list.length);
          asked.push(note(), q("#restoreCancel").disabled);
          return { ok: [], bad: list.map(x => x.at) };
        };
        go.click();
        for (let i = 0; i < 40 && q("#restoreCancel").disabled; i++) await wait(50);
        check(
          "only that one is written, and the window stays until it is",
          asked[0].join() === "7" && /1 of 1: 08/.test(asked[1]) && asked[2] === true,
          JSON.stringify(asked)
        );
        check(
          "what the pedal did not confirm stays listed",
          dlg.open && rows().length === 2 && /08/.test(note()),
          note()
        );
        window.restorePatches = async list => {
          for (const x of list) library[x.at] = decodePatch((libraryRaw[x.at] = x.raw.slice()));
          return { ok: list.map(x => x.at), bad: [] };
        };
        q("#restoreAll").click();
        check("all at once", go.textContent === "Restore 2 patches", go.textContent);
        go.click();
        for (let i = 0; i < 40 && dlg.open; i++) await wait(50);
        check("done, it closes", !dlg.open);
        say(file);
        check(
          "a backup like the pedal has nothing to restore",
          !rows().length && go.disabled && /nothing to restore/.test(q("#restoreSum").textContent)
        );
        file[3].raw = named("Early");
        say(file.slice(0, 49), false);
        check("a file without numbers warns", /counted from 1/.test(q("#restoreSum").textContent));
        dlg.close();
        window.restorePatches = kept[2];
        for (let i = 0; i < 50; i++) [library[i], libraryRaw[i]] = [kept[0][i], kept[1][i]];
        updateActionState();
      }

      // Exact values: typed, back to the default, and the mark of the stored patch (values.js)
      {
        const kept = patch.fx.map(f => [...f]),
          e = Object.values(BYID).find(x => x.name === "Delay"),
          wasOut = midiOut,
          wasStored = library[4],
          wasProg = curProg;
        patch.fx[0] = [1, e.id, ...Array.from({ length: 9 }, (_, i) => e.params[i]?.default ?? 0)];
        q('.chain-node[data-slot="0"]').click();
        render();
        await wait(150);
        const card = qa("#slots .slot")[0],
          at = name => e.params.findIndex(p => p.name === name),
          knob = name => [...card.querySelectorAll(".knob")].find(w => w._param.name === name),
          key = (node, k) =>
            node.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })),
          typed = (name, t) => {
            knob(name).querySelector(".kv").click();
            const f = knob(name).querySelector(".kv-edit");
            f.value = t;
            key(f, "Enter");
            return f;
          };
        typed("Time", "1.2 s");
        check(
          "a typed time is the time",
          knob("Time").querySelector(".kv").textContent === "1200 ms" && patch.fx[0][2 + at("Time")] === 1199,
          patch.fx[0].join()
        );
        check(
          "and the fader has the keyboard again",
          document.activeElement === knob("Time").querySelector(".kslider")
        );
        const bad = typed("Mix", "loud");
        check(
          "a word that is no value stays in the field, marked",
          bad.isConnected && bad.classList.contains("bad") && /0.*100/.test(bad.title),
          bad.title
        );
        key(bad, "Escape");
        check(
          "Escape leaves the knob alone",
          !bad.isConnected && patch.fx[0][2 + at("Mix")] === e.params[at("Mix")].default
        );
        key(knob("Mix").querySelector(".kslider"), "4");
        const live = knob("Mix").querySelector(".kv-edit");
        check(
          "a digit on a focused fader starts the field",
          !!live && live.value === "4" && document.activeElement === live
        );
        live.value = "42";
        live.blur();
        check("leaving the field keeps what was typed", patch.fx[0][2 + at("Mix")] === 42, patch.fx[0].join());
        library[4] = { ...patch, fx: patch.fx.map(f => [...f]) };
        library[4].fx[0][2 + at("Mix")] = 90;
        curProg = 4;
        midiOut = { state: "connected", send() {} };
        knob("Mix")._value.show();
        knob("Level")._value.show();
        const mark = knob("Mix").querySelector("em");
        check(
          "a mark shows where the stored patch has the knob",
          !mark.hidden && mark.style.getPropertyValue("--was") === "0.9" && knob("Mix").classList.contains("edited"),
          mark.style.cssText
        );
        check("and nothing where the two agree", knob("Level").querySelector("em").hidden);
        midiOut = wasOut;
        curProg = wasProg;
        library[4] = wasStored;
        knob("Mix")
          .querySelector(".kl")
          .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        check("a double-click on the name is the default", patch.fx[0][2 + at("Mix")] === e.params[at("Mix")].default);
        patch.fx.splice(0, kept.length, ...kept);
        render();
        await wait(100);
      }

      // A time knob as a note (inspector.js)
      const was = { fx: patch.fx.map(f => [...f]), tempo: patch.tempo };
      const put = (slot, name) => {
        const e = Object.values(BYID).find(x => x.name === name);
        patch.fx[slot] = [1, e.id, ...Array.from({ length: 9 }, (_, i) => e.params[i]?.default ?? 0)];
      };
      put(0, "TapeEcho");
      put(1, "PitchDly");
      window.setPatchTempo(120);
      render();
      await wait(100);
      const time = slot => qa("#slots .slot")[slot].querySelector(".knob");
      const note = async (slot, v) => {
        const sel = time(slot).querySelector(".note-pick select");
        sel.value = v;
        sel.dispatchEvent(new Event("change"));
        await wait(50);
      };
      await note(0, "1/8.");
      check("a note on a delay that knows them", patch.fx[0][2] === 2005, patch.fx[0][2]);
      await note(1, "1/8.");
      check("and in milliseconds on one that does not", patch.fx[1][2] === 374, patch.fx[1][2]);
      window.setPatchTempo(100);
      await wait(100);
      const fix = () => time(1).querySelector(".note-fix");
      check("a new tempo changes nothing by itself", patch.fx[0][2] === 2005 && patch.fx[1][2] === 374);
      check("but offers the new time", !fix().hidden && /450/.test(fix().textContent), fix().textContent);
      fix().click();
      await wait(50);
      check("one click takes it", patch.fx[1][2] === 449 && fix().hidden, patch.fx[1][2]);
      await note(0, "");
      check("back from the note, the time stays as long", patch.fx[0][2] === 449, patch.fx[0][2]);
      window.setPatchTempo(was.tempo);
      patch.fx.splice(0, was.fx.length, ...was.fx);
      render();
      await wait(100);
    }

    // A picture of one's own in an effect file, written to a stand-in pedal: nothing here reaches a real one
    if (!midiOut) {
      const KEY = "pe-fx-pictures-v1",
        kept = localStorage.getItem(KEY),
        real = Object.fromEntries(["fsRead", "fsWrite", "fsScan_", "confirm"].map(k => [k, window[k]])),
        was = { fsInstalled, fsFiles, DEVID, READ_ONLY },
        card = () => q('.shop-card[data-name="Klang"]'),
        find = t => [...card().querySelectorAll(".shop-acts button")].find(b => b.textContent === t),
        text = sel => q(sel).textContent,
        opened = async () => {
          for (let i = 0; i < 60 && !q("#painterDialog").open; i++) await wait(50);
          return q("#painterDialog").open;
        },
        original = new Uint8Array(await (await fetch("../dist/Klang.ZDL")).arrayBuffer()),
        pic = CoverArt.effectPicture(original),
        writes = [];
      let disk = Array.from(original);
      try {
        localStorage.removeItem(KEY);
        check(
          "effects with a live screen have no picture button, the others do",
          qa(".shop-card").length > 40 &&
            !/Picture/.test(q('.shop-card[data-name="Skull"] .shop-acts')?.textContent || "") &&
            !!find("Picture")
        );
        find("Picture").click();
        check("an effect's picture opens as it is in the file", await opened(), text("#painterTitle"));
        check("its name is part of the picture", q("#painterNamed").closest("label").hidden);
        check("nothing is over the room at the start", !q("#painterUse").disabled, text("#painterRoom"));
        const blob = await new Promise(ok => {
          const c = document.createElement("canvas");
          c.width = 128;
          c.height = 36;
          const g = c.getContext("2d");
          for (let i = 0; i < 4608; i++) {
            g.fillStyle = (i * 7919) % 13 < 6 ? "#fff" : "#000";
            g.fillRect(i % 128, i >> 7, 1, 1);
          }
          c.toBlob(ok);
        });
        const from = new DataTransfer();
        from.items.add(new File([blob], "dots.png", { type: "image/png" }));
        q("#painterFile").files = from.files;
        q("#painterFile").dispatchEvent(new Event("change"));
        for (let i = 0; i < 60 && q("#painterSource").hidden; i++) await wait(50);
        q('[data-slider="contrast"]').value = "100";
        q('[data-slider="contrast"]').dispatchEvent(new Event("input"));
        check(
          "a picture over the room is not let through, and it says why",
          q("#painterUse").disabled && parseInt(text("#painterRoom")) > 100 && /Dots/.test(text("#painterNote")),
          text("#painterRoom")
        );
        q('[data-act="clear"]').click();
        check("a cleared picture takes little room", parseInt(text("#painterRoom")) < 60, text("#painterRoom"));
        q('[data-tool="line"]').click();
        const cv = q("#painterCanvas"),
          r = cv.getBoundingClientRect(),
          press = (type, x, y) =>
            cv.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 1,
                button: 0,
                clientX: r.left + cv.clientLeft + ((x + 0.5) * cv.clientWidth) / 128,
                clientY: r.top + cv.clientTop + ((y + 0.5) * cv.clientHeight) / 64,
                bubbles: true
              })
            );
        press("pointerdown", 0, 10);
        press("pointermove", 127, 10);
        press("pointerup", 127, 10);
        q("#painterUse").click();
        await wait(100);
        const saved = JSON.parse(localStorage.getItem(KEY) || "{}")["KLANG.ZDL"],
          lit = saved ? CoverArt.unpackBits(saved.lit, 128 * 36) : [];
        check(
          "the drawn line is saved, dark on light",
          lit.length === 4608 && lit.every((v, i) => v === (i >> 7 === 10 ? 0 : 1))
        );
        check("the card says so", /Your picture/.test(card().textContent) && !!find("Edit picture"));

        // The same effect on a pedal: written once, only after a yes, and only the picture differs
        window.fsRead = async () => disk.slice();
        window.fsWrite = async (name, data) => {
          writes.push(name);
          disk = Array.from(data);
        };
        window.fsScan_ = async () => {
          fsFiles = { files: [{ name: "KLANG.ZDL", size: disk.length, info: fsInfo(disk) }], free: 200000 };
        };
        midiOut = { state: "connected", send() {} };
        DEVID = 0x61;
        READ_ONLY = false;
        await window.fsScan_();
        fsInstalled = new Set([1074660112]);
        render();
        q("#shopOnly").dispatchEvent(new Event("input"));
        await wait(60);
        const put = async answer => {
          window.confirm = () => answer;
          find("Edit picture").click();
          await opened();
          q("#painterUse").click();
          await wait(600);
        };
        await put(false);
        check("a no writes nothing", writes.length === 0, writes);
        await put(true);
        check("a yes writes the effect once", writes.join() === "KLANG.ZDL", writes);
        check(
          "only the picture's bytes changed",
          disk.length === original.length &&
            disk.some((b, i) => b !== original[i]) &&
            disk.every((b, i) => b === original[i] || (i >= pic.at && i < pic.at + pic.room))
        );
        // Opened again before the window's close event was heard, it still shows the saved drawing
        {
          const deaf = e => e.stopImmediatePropagation();
          window.addEventListener("close", deaf, true);
          await put(false);
          await put(false);
          window.removeEventListener("close", deaf, true);
          window.confirm = () => true;
          check("a late close event does not lose the picture", !!find("Edit picture"));
        }
        // Back to the original
        find("Edit picture").click();
        await opened();
        q("#painterOriginal").click();
        q("#painterUse").click();
        await wait(600);
        check(
          "the original picture brings the original file back",
          writes.length === 2 && disk.every((b, i) => b === original[i]) && !!find("Picture"),
          writes
        );
      } finally {
        if (q("#painterDialog").open) q("#painterDialog").close();
        Object.assign(window, real);
        midiOut = null;
        ({ fsInstalled, fsFiles, DEVID, READ_ONLY } = was);
        if (kept == null) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, kept);
        q("#shopOnly").dispatchEvent(new Event("input"));
        render();
        await wait(60);
      }
    }

    // Missing effects: said only for a pedal whose effects were read
    {
      const strip = q("#healthStrip");
      const marked = () => qa(".chain-node.missing").length;
      check("offline nothing is called missing", !!strip && strip.hidden && marked() === 0);
      const wasOut = midiOut,
        wasInstalled = fsInstalled;
      try {
        const used = patch.fx.map(f => f[1] >>> 0).filter(Boolean);
        midiOut = { state: "connected", send() {} };
        fsInstalled = new Set(used);
        render();
        await wait(60);
        check("a pedal that holds every effect of the patch gets no notice", strip.hidden && marked() === 0);
        const at = patch.fx.findIndex(f => f[1]);
        fsInstalled = new Set(used.filter(id => id !== patch.fx[at][1] >>> 0));
        render();
        await wait(60);
        check(
          "an effect the pedal lacks is named with its slot",
          !strip.hidden &&
            /Not on the pedal/i.test(strip.textContent) &&
            strip.textContent.includes(`(slot ${at + 1})`),
          strip.textContent
        );
        check("and its node on the chain is marked", marked() >= 1 && !!q(`.chain-node.missing[data-slot="${at}"]`));

        // One of Zoom's, one of ours, one of another pedal's and one of another maker's, then the updater and the file
        const was = patch.fx.map(f => f.slice()),
          wasLibrary = library.slice(),
          wasTake = ZdlStrip.updaterEffects,
          wasMany = window.fsInstallMany;
        const say = () => strip.textContent,
          act = re => [...strip.querySelectorAll("button")].find(b => re.test(b.textContent));
        const zdl = (gid, fxid) => {
          const d = new Uint8Array(0x50);
          d.set([0x53, 0x49, 0x5a, 0x45], 4); // SIZE
          d[12] = 0x38;
          d[0x3c] = gid;
          d[0x40] = fxid & 255;
          d[0x41] = fxid >> 8;
          d.set([0x31, 0x2e, 0x30, 0x30], 0x44);
          d.set([0x7f, 0x45, 0x4c, 0x46], 0x4c);
          return d;
        };
        const give = async (id, name, data) => {
          const box = new DataTransfer();
          box.items.add(new File([data], name));
          q(id).files = box.files;
          q(id).dispatchEvent(new Event("change"));
          await wait(300);
        };
        try {
          await fsStockStore(null);
          fsStockOwn = null;
          await fsLoadIndex();
          library.fill(null);
          const amp = DB.stock.find(e => e.gid === 4),
            uro = 8 * 2 + ((501 & 63) << 17) + (((501 >> 6) & 1) << 30) + (((501 >> 7) & 7) << 8);
          const ids = [2097168, fsPatchId(fsIndex[0]), amp.id, uro];
          patch.fx.forEach((f, i) => {
            f.fill(0);
            f[0] = 1;
            f[1] = ids[i] || 0;
          });
          fsInstalled = new Set();
          render();
          await wait(60);
          check(
            "each missing effect says where it comes from",
            /TapeEcho: Zoom's own/.test(say()) &&
              new RegExp(amp.name + ": made by Zoom for another pedal").test(say()) &&
              /Marc Fuentes/.test(say()) &&
              !!act(/^Install /) &&
              !!act(/updater/) &&
              !!act(/\.ZDL/),
            say()
          );
          ZdlStrip.updaterEffects = async () =>
            Array.from({ length: 60 }, (_, i) => ({ file: `D${i}.ZDL`, data: zdl(3, i) }));
          await give("#healthUpdater", "MS-50G.zip", new Uint8Array(4));
          check("another pedal's updater is refused", /not the MS-70CDR's updater/.test(say()) && !fsStockOwn, say());
          ZdlStrip.updaterEffects = async () =>
            Array.from({ length: 60 }, (_, i) => ({ file: `Z${i}.ZDL`, data: zdl(8, i) }));
          await give("#healthUpdater", "MS-70CDR.zip", new Uint8Array(4));
          check(
            "the pedal's own is taken, and asked for no more",
            !act(/updater/) && !!act(/Install 2 effects/),
            say()
          );
          fsStockOwn = null;
          await fsStockLoad();
          check("and the next visit still has it", !!fsStockOwn && fsStockOwn.length === 60);
          await give("#healthZdl", "WRONG.ZDL", zdl(8, 777));
          check("a file the patch does not need is refused", /no patch here is missing/.test(say()), say());
          await give("#healthZdl", "UROBOROS (1).ZDL", zdl(8, 501));
          check("the one it needs joins the same button", !act(/\.ZDL/) && !!act(/Install 3 effects/), say());
          let asked = null;
          window.fsInstallMany = async list => {
            asked = list.map(e => e.file);
            return list.length;
          };
          act(/Install 3/).click();
          await wait(150);
          check(
            "one click installs them all",
            !!asked && asked.join() === `Z16.ZDL,${fsIndex[0].file},UROBOROS.ZDL` && /Power-cycle/.test(say()),
            [asked, say()]
          );
        } finally {
          ZdlStrip.updaterEffects = wasTake;
          window.fsInstallMany = wasMany;
          await fsStockStore(null);
          fsStockOwn = null;
          wasLibrary.forEach((p, i) => (library[i] = p));
          patch.fx.forEach((f, i) => f.forEach((_, k) => (f[k] = was[i][k])));
        }
      } finally {
        midiOut = wasOut;
        fsInstalled = wasInstalled;
        render();
        await wait(60);
      }
      check("gone again without the pedal", strip.hidden && marked() === 0);
    }

    // PERFORM is an optional block: no row without a pedal whose firmware has it
    const perfRow = q("#performDisclosure");
    check("PERFORM is not in the chain head", !q(".chain-perform-btn"));
    check("offline there is no PERFORM row", !!perfRow && perfRow.hidden);
    {
      // A stand-in pedal that answers MIDISTOMP's hello and PERFORM reads, for as long as this block runs
      const core = globalThis.EditorCore;
      const blank = core.encodePerform(core.emptyPerform());
      let onPedal = blank; // the entry the stand-in holds
      const rawBefore = libraryRaw[4];
      const input = new EventTarget();
      const answer = (cmd, n, ...d) =>
        setTimeout(
          () =>
            input.dispatchEvent(
              Object.assign(new Event("midimessage"), { data: Uint8Array.from(core.mstMessage(cmd, n, ...d)) })
            ),
          2
        );
      const pedal = features => ({
        state: "connected",
        send(d) {
          const m = core.mstParse(Array.from(d));
          if (!m) return;
          if (m.command === core.MST.HELLO) {
            answer(0x41, m.nonce, 2, 0, 5);
            answer(0x42, m.nonce, features, 0x0f, 0, 0);
          } else if (m.command === core.MST.PERFORM_READ)
            answer(0x45, m.nonce, m.data[0], m.data[1], 1, ...core.pack7(core.performChunk(onPedal, m.data[1])));
        }
      });
      const connectAs = async features => {
        midiIn = input;
        midiOut = pedal(features);
        READ_ONLY = false;
        PEDAL_ID = { id: 0x61, model: "MS-70CDR", midistomp: "2.0.5", fw: "M205" };
        curProg = 4;
        updateActionState();
        await wait(2600); // the shell looks at the connection every two seconds
      };
      await connectAs(0x3f); // every feature but PERFORM (bit 6)
      check("a firmware without PERFORM gets no row either", perfRow.hidden);
      await connectAs(0x7f);
      check(
        "a firmware with PERFORM gets the row, folded",
        !perfRow.hidden && perfRow.getAttribute("aria-expanded") === "false"
      );
      check("the row names the firmware", /MIDISTOMP 2\.0\.5/.test(perfRow.textContent), perfRow.textContent);
      check("folded, the panel is not shown", getComputedStyle(q("#performPanel")).display === "none");
      perfRow.click();
      await wait(900);
      check(
        "opening it shows the panel and reads the entry",
        getComputedStyle(q("#performPanel")).display !== "none" &&
          /As on the pedal/.test(q("#performStatus").textContent),
        q("#performStatus").textContent
      );
      check(
        "the screen shows seven controls and the looper",
        qa(".pf-screen .pf-tile").length === 8,
        qa(".pf-tile").length
      );
      check("three of them are the knobs' tall tiles", qa(".pf-knobs .pf-tile.tall").length === 3);
      check("nothing edited: Write is off", q("#performWrite").disabled);
      check(
        "knob 1 is selected, with no target and so no moves",
        q(".pf-tile.sel") === qa(".pf-tile")[0] && qa(".pf-detail .pf-move").length === 0
      );
      check("without a target it offers four templates", qa(".pf-template").length === 4);
      check("they say what starts the bars", /Clock running/.test(q(".pf-detail").textContent));
      {
        // The patch is stored with other effects: the pedal's entry is another one now
        const held = core.emptyPerform();
        held.controls[0].target = 86;
        onPedal = core.encodePerform(held);
        libraryRaw[4] = Array.from(encodePatch({ ...emptyPatch(), name: "Reordered" }));
        await wait(3200);
        check(
          "a patch stored anew is read again, without a click",
          /XFade/.test(qa(".pf-tile")[0].textContent) && /As on the pedal/.test(q("#performStatus").textContent),
          qa(".pf-tile")[0].textContent
        );
        onPedal = blank;
        libraryRaw[4] = Array.from(encodePatch({ ...emptyPatch(), name: "Again" }));
        await wait(3200);
        check("and an entry the pedal cleared shows as empty", qa(".pf-tile.idle").length === 8);
      }
      const swell = q('.pf-template[data-template="swell"]');
      if (!swell.disabled) swell.click();
      await wait(80);
      check(
        "one click fills in the target and both moves",
        !qa(".pf-template").length && /press \d+ › \d+/.test(qa(".pf-tile")[0].textContent),
        qa(".pf-tile")[0].textContent
      );
      const clearTarget = q(".pf-detail .pf-target");
      clearTarget.value = "255";
      clearTarget.onchange();
      await wait(80);
      check("taking the target away brings the templates back", qa(".pf-template").length === 4);
      q("#performClear").click();
      await wait(80);
      const knob1 = q(".pf-detail .pf-target");
      knob1.value = String(14 + 10 * 0 + 1);
      knob1.onchange();
      await wait(80);
      check("a knob with a target shows its six moves", qa(".pf-detail .pf-move").length === 6);
      check(
        "and its tile names the target",
        !qa(".pf-tile")[0].classList.contains("idle") && /FX1/.test(qa(".pf-tile")[0].textContent)
      );
      check("an edit turns Write on", !q("#performWrite").disabled);
      qa(".pf-detail .pf-move")[1].querySelector("input[type=checkbox]").click();
      await wait(80);
      const pressValue = qa(".pf-detail .pf-move")[1].querySelector(".pf-value");
      pressValue.value = "7";
      pressValue.onchange();
      await wait(60);
      check(
        "a move's value shows on the screen tile",
        /press 7/.test(qa(".pf-tile")[0].textContent),
        qa(".pf-tile")[0].textContent
      );
      qa(".pf-tile")[3].click();
      await wait(80);
      check(
        "a cursor key is selected by its tile",
        qa(".pf-tile")[3].classList.contains("sel") && /Cursor/.test(q(".pf-detail-head b").textContent)
      );
      const key = q(".pf-detail .pf-target");
      key.value = "99";
      key.onchange();
      await wait(80);
      check("a key has five moves: no turn", qa(".pf-detail .pf-move").length === 5);
      qa(".pf-tile")[7].click();
      await wait(80);
      check("the looper opens its own panel", /Looper/.test(q(".pf-detail-head b").textContent));
      q("#performClear").click();
      await wait(80);
      check("Clear empties the form", qa(".pf-tile.idle").length === 8, qa(".pf-tile.idle").length);
      libraryRaw[4] = rawBefore;
      perfRow.click();
      await wait(80);
      check("the row folds the panel again", getComputedStyle(q("#performPanel")).display === "none");
      // The pedal goes away: so does the row
      midiOut = null;
      midiIn = null;
      PEDAL_ID = null;
      curProg = null;
      updateActionState();
      await wait(2600);
      check("without the pedal the row is gone", perfRow.hidden);
    }

    // Patch diff
    const base = Uint8Array.from(encodePatch(patch, null));
    patch.fx[0][2] = patch.fx[0][2] > 0 ? patch.fx[0][2] - 1 : 1;
    render();
    q("#diffBtn").click();
    await wait(120);
    check("compare opens", q("#diffDialog").open);
    await drop(q("#diffDialog"), [new File([base], "before.syx")], 400);
    check(
      "compare shows the one changed knob",
      q("#diffSum").textContent === "1 slot differs · 1 knob",
      q("#diffSum").textContent
    );
    check("the changed slot lists its knob", qa(".diff-slot.changed .diff-knob").length === 1);
    q("#diffSwap").click();
    await wait(60);
    check("swap keeps the same difference", q("#diffSum").textContent === "1 slot differs · 1 knob");
    // Take: the difference goes into the patch being edited, whichever side that is on
    const mine = patch.fx[0][2],
      theirs = decodePatch(Array.from(base)).fx[0][2],
      take = () => q("#diffBody .diff-take");
    check(
      "one difference has one Take",
      qa(".diff-take").length === 1 && /before\.syx/.test(q("#diffNote").textContent),
      q("#diffNote").textContent
    );
    take().click();
    await wait(150);
    check("Take sets the knob to the other patch's value", patch.fx[0][2] === theirs, patch.fx[0][2]);
    check("and nothing differs any more", /^Identical/.test(q("#diffSum").textContent) && !take());
    check("Undo has the focus then", document.activeElement === q("#diffUndo"));
    q("#diffUndo").click();
    await wait(250);
    check("Undo in the window takes it back", patch.fx[0][2] === mine && !!take() && q("#diffUndo").hidden);
    const slot3 = patch.fx[2].slice();
    patch.fx[2] = Array(11).fill(0);
    render();
    await wait(60);
    check(
      "the window follows a change made meanwhile",
      q("#diffSum").textContent === "2 slots differ · 1 knob",
      q("#diffSum").textContent
    );
    const whole = qa(".diff-take").find(b => b.textContent === "Take slot");
    // Two quick clicks: the second waits for the first
    whole.click();
    take().click();
    await wait(400);
    check(
      "Take slot brings the effect with its knobs, and a quick second Take is not lost",
      JSON.stringify(patch.fx[2]) === JSON.stringify(slot3) && patch.fx[0][2] === theirs,
      JSON.stringify(patch.fx[2])
    );
    q("#diffA").value = q("#diffB").value = "cur";
    q("#diffA").onchange();
    check("the same patch on both sides offers nothing to take", !take());
    q("#diffDialogClose").click();
    await wait(40);
    check("compare closes", !q("#diffDialog").open);

    await stageChecks({ check, wait, q, qa });
  } catch (err) {
    failed.push("threw: " + ((err && err.stack) || err));
  } finally {
    window.prompt = realPrompt;
    window.confirm = realConfirm;
    for (const [k, v] of saved) {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  }
  return { pass, fail: failed.length, failed };
}

/* Stage mode, offline and then with a stand-in pedal that keeps a bank and an edit buffer, answers patch
   requests and takes patch writes. It counts what it is sent, so what reached "the pedal" can be checked. */
async function stageChecks({ check, wait, q, qa }) {
  const text = s => q("#stage " + s).textContent;
  const press = key =>
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  const until = async (ok, ms = 9000) => {
    for (const end = performance.now() + ms; performance.now() < end; await wait(40)) if (ok()) return true;
    return false;
  };
  const sw = s => qa("#stage .stage-sw")[s];

  window.loadDemoPatch();
  await wait(100);
  q("#stageBtn").click();
  check("stage opens over the editor", !q("#stage").hidden && q("#mwShell").inert);
  check("stage names the patch", text(".stage-name") === "Shoegaze", text(".stage-name"));
  check(
    "stage says it is offline, with nowhere to go",
    text(".stage-notice") === "Offline" && q(".stage-next").disabled
  );
  check("four switches lit, two empty", qa(".stage-sw.on").length === 4 && qa(".stage-sw.empty").length === 2);
  press("2");
  await until(() => !patch.fx[1][0]);
  await wait(60);
  check("key 2 switches slot 2 off", patch.fx[1][0] === 0 && !sw(1).classList.contains("on"));
  press("/");
  check("the editor's own keys are held back", !q("dialog[open]"));
  press("Escape");
  check("Escape leaves", q("#stage").hidden && !q("#mwShell").inert);

  const was = { midiOut, READ_ONLY, PEDAL_ID, curProg, library: library.slice(), libraryRaw: libraryRaw.slice() };
  const realConfirm = window.confirm;
  let asked = 0;
  window.confirm = () => (asked++, true);
  try {
    window.loadDemoPatch();
    const demo = Array.from(encodePatch(patch, rawPatch));
    const make = (name, tempo, slots) => {
      const p = decodePatch(demo.slice());
      p.name = name;
      p.tempo = tempo;
      p.fx.forEach((f, i) => i >= slots && f.fill(0));
      return Array.from(encodePatch(p, demo));
    };
    const bank = Array.from({ length: 50 }, () => make("Empty", 120, 0));
    bank[0] = make("Clean", 92, 1);
    bank[2] = make("Shoegaze", 118, 4);
    bank[3] = make("Drone", 70, 3);
    let buffer = bank[2].slice();
    const loads = [];
    let writes = 0;
    midiOut = {
      state: "connected",
      send(d) {
        d = Array.from(d);
        if (d[0] === 0xc0) {
          loads.push(d[1]);
          buffer = bank[d[1]].slice();
        } else if (d.length === 146) {
          writes++;
          buffer = d.slice();
        } else if (d[4] === 0x29) setTimeout(() => onMidi({ data: Uint8Array.from(buffer) }), 15);
      }
    };
    READ_ONLY = false;
    PEDAL_ID = { id: 0x61, model: "MS-70CDR", fw: "2.10" };
    bank.forEach((raw, i) => {
      libraryRaw[i] = raw.slice();
      library[i] = decodePatch(raw.slice());
    });
    curProg = 2;
    rawFromPedal = bank[2].slice();
    patch = decodePatch(bank[2].slice());
    render();
    updateActionState();
    await wait(50);

    q("#stageBtn").click();
    check("nothing unsaved, nothing asked", asked === 0 && !q("#stage").hidden, asked);
    check("number and next patch", text(".stage-no") === "03" && text(".stage-after b") === "Drone", [
      text(".stage-no"),
      text(".stage-after b")
    ]);
    sw(3).click();
    check("a switch shows at once", !sw(3).classList.contains("on"));
    check("and reaches the pedal", await until(() => decodePatch(buffer).fx[3][0] === 0));

    sw(0).click(); // asked for while the pedal may still be busy
    sw(1).click();
    check(
      "two quick presses both arrive",
      await until(() => decodePatch(buffer).fx[0][0] === 0 && decodePatch(buffer).fx[1][0] === 0)
    );

    writes = 0;
    q(".stage-tap").click();
    await wait(500);
    q(".stage-tap").click();
    const tapped = +text(".stage-tap span");
    check("two taps make a tempo", tapped > 90 && tapped < 125 && tapped === patch.tempo, tapped);
    check(
      "the tempo reaches the pedal, in one write",
      (await until(() => writes > 0)) && decodePatch(buffer).tempo === tapped
    );

    q(".stage-next").click();
    check("the new name shows at once", text(".stage-name") === "Drone" && text(".stage-no") === "04");
    q(".stage-next").click(); // past 46 empty patches, round to the first
    check("a second press while loading is kept", text(".stage-name") === "Clean", text(".stage-name"));
    check(
      "the pedal ends on the last one asked for",
      (await until(() => curProg === 0 && patch.name.trim() === "Clean")) && loads.at(-1) === 0,
      loads
    );
    await until(() => !q("#stage").classList.contains("waiting"));
    check("without a question", asked === 0, asked);
    press("PageUp");
    check("a page turner goes back", await until(() => curProg === 3 && patch.name.trim() === "Drone"));
    await until(() => !q("#stage").classList.contains("waiting"));
    press("PageUp");
    await until(() => curProg === 2 && patch.name.trim() === "Shoegaze" && !q("#stage").classList.contains("waiting"));
    check(
      "what was switched on stage is gone: the patch is as stored",
      qa(".stage-sw.on").length === 4 && patch.tempo === 118
    );
    onMidi({ data: Uint8Array.from([0xc0, 0]) }); // the pedal's own footswitch
    buffer = bank[0].slice();
    check(
      "a patch chosen on the pedal shows here",
      await until(() => text(".stage-name") === "Clean" && text(".stage-no") === "01")
    );
    await wait(400);
    q(".stage-leave").click();

    // The tempo outside Stage mode: typed in the status bar, or taken over in Compare
    q("#bpmInput").value = "133";
    q("#bpmInput").dispatchEvent(new Event("change"));
    check("a tempo typed in reaches the pedal", await until(() => decodePatch(buffer).tempo === 133));
    await until(() => !window.EditorEngine.editingBlocked()); // the write is still being finished
    q("#diffBtn").click();
    const tempoTake = qa("#diffBody .diff-take").find(b => /tempo/.test(b.title));
    check("Compare offers the stored tempo", !!tempoTake && /92/.test(tempoTake.title), tempoTake?.title);
    tempoTake?.click();
    check("Take on the tempo reaches the pedal", await until(() => decodePatch(buffer).tempo === 92));
    await until(() => q("#diffNote").textContent.startsWith("Taken"));
    q("#diffDialogClose").click();

    // Edits made before: no question in the way, but the screen says they are at stake
    patch.fx[0][2] = patch.fx[0][2] ? 0 : 9;
    q("#stageBtn").click();
    check("opens over unsaved edits without a question", asked === 0 && !q("#stage").hidden, asked);
    check("and names them", text(".stage-notice").startsWith("Unsaved changes"), text(".stage-notice"));
    q(".stage-next").click();
    await until(() => curProg === 2 && patch.name.trim() === "Shoegaze" && !q("#stage").classList.contains("waiting"));
    await until(() => text(".stage-notice") === "", 6000);
    check("until the patch changes", text(".stage-notice") === "", text(".stage-notice"));
    sw(0).click();
    await until(() => decodePatch(buffer).fx[0][0] === 0);
    check("switches pressed on stage are not reported", !text(".stage-notice").startsWith("Unsaved"));
  } finally {
    q(".stage-leave").click();
    window.confirm = realConfirm;
    await wait(400);
    ({ midiOut, READ_ONLY, PEDAL_ID, curProg } = was);
    library.splice(0, library.length, ...was.library);
    libraryRaw.splice(0, libraryRaw.length, ...was.libraryRaw);
    window.loadDemoPatch();
    updateActionState();
  }
}

/* A fingerprint of how the shell looks, for restyling without changing anything: the computed style of
   every element (and its ::before / ::after) in each theme and both slot views, at the current window
   size. Take one before a stylesheet change and one after, then compare:

     const m=await import("./tests/editor_shell.smoke.mjs?"+Date.now());
     localStorage.setItem("style-before",JSON.stringify(await m.styleSnapshot()));   // before
     m.styleDiff(JSON.parse(localStorage.getItem("style-before")),await m.styleSnapshot());   // after

   styleDiff returns the elements whose look changed, by state; an empty list means none did. */
export async function styleSnapshot() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const hash = s => {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };
  // Custom properties are left out: a renamed or added token is not a change in looks, its effect on the
  // real properties is, and those are all here
  const text = cs => {
    let t = "";
    for (let i = 0; i < cs.length; i++)
      if (!cs[i].startsWith("--")) t += cs[i] + ":" + cs.getPropertyValue(cs[i]) + ";";
    return t;
  };
  const name = el =>
    el.tagName.toLowerCase() +
    (el.id ? "#" + el.id : "") +
    (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).join(".") : "");
  const out = {};
  // Transitions would leave values caught mid-way (and a hidden tab freezes them): hold everything still
  const still = document.createElement("style");
  still.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
  document.head.appendChild(still);
  const view = document.querySelector("#slots").dataset.view;
  const theme = localStorage.getItem("pe-pedal-theme-v1");
  for (const t of ["ms70cdr", "ms50g", "ms60b"]) {
    document.querySelector(`.pedal-mini[data-theme=${t}]`).click();
    for (const v of ["inspector", "grid"]) {
      if (document.querySelector("#slots").dataset.view !== v) document.querySelector("#toggleViewBtn").click();
      await wait(500);
      const rows = [];
      for (const el of document.querySelectorAll("#mwShell *, dialog, dialog *")) {
        let h = hash(text(getComputedStyle(el)));
        for (const pseudo of ["::before", "::after"]) {
          const cs = getComputedStyle(el, pseudo);
          if (cs.content && cs.content !== "none" && cs.content !== "normal") h += "/" + hash(text(cs));
        }
        rows.push([name(el), h]);
      }
      out[`${t} ${v} ${innerWidth}px`] = rows;
    }
  }
  if (document.querySelector("#slots").dataset.view !== view) document.querySelector("#toggleViewBtn").click();
  if (theme == null) {
    localStorage.removeItem("pe-pedal-theme-v1");
    document.querySelector(".pedal-auto").click();
  } else document.querySelector(theme === "auto" ? ".pedal-auto" : `.pedal-mini[data-theme=${theme}]`).click();
  still.remove();
  return out;
}
export function styleDiff(before, after) {
  const changed = [];
  for (const state of Object.keys(before)) {
    const a = before[state],
      b = after[state];
    if (!b) {
      changed.push(`${state}: missing after`);
      continue;
    }
    if (a.length !== b.length) {
      changed.push(`${state}: ${a.length} elements before, ${b.length} after`);
      continue;
    }
    a.forEach((row, i) => {
      if (row[1] !== b[i][1]) changed.push(`${state}: ${row[0]}${row[0] !== b[i][0] ? " (now " + b[i][0] + ")" : ""}`);
    });
  }
  return changed;
}

/* A recording of the signal chain, for rewriting it without changing what it does: the chain's markup
   (wires included), the notice, the patch and the routing after each step of a fixed walk through serial,
   parallel and split. Record before a change, record after, compare with chainDiff. Offline only. */
export async function chainSnapshot() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const q = s => document.querySelector(s),
    qa = s => [...document.querySelectorAll(s)];
  const still = document.createElement("style");
  still.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
  document.head.appendChild(still);
  const steps = [];
  const record = name =>
    steps.push([
      name,
      q("#lcdChain").innerHTML,
      q("#noticeText").textContent,
      patch.fx.map(f => f.slice(0, 3).join(",")).join("/"),
      q("#routeInspector").hidden ? "" : q("#routeInspector .ri-head").textContent,
      String(Math.round((q(".chain-scroll") || {}).scrollLeft || 0))
    ]);
  const drop = async (target, text) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    await wait(450);
  };
  const click = async (el, ms = 200) => {
    el.click();
    await wait(ms);
  };
  const mode = i => qa(".mode-seg button")[i];
  window.loadDemoPatch();
  q("#navGrid").click();
  await wait(400);
  record("serial");
  await click(q('.chain-node[data-slot="2"]'));
  record("select slot 3");
  await click(q('[data-node="in"]'));
  record("select IN");
  await click(q('[data-node="in"]'));
  record("deselect IN");
  await click(q('.chain-node[data-slot="0"] .chain-led'), 500);
  record("led off slot 1");
  await click(q('.chain-node[data-slot="0"] .chain-led'), 500);
  record("led on slot 1");
  await drop(q('.chain-node[data-slot="3"]'), "S1");
  record("swap slots 2 and 4");
  await drop(q('.chain-node[data-slot="4"]'), "FX:" + patch.fx[0][1]);
  record("effect onto empty slot 5");
  await click(mode(1), 300);
  record("parallel");
  await click(q('[data-node="route"]'));
  record("select ROUTE");
  await click(q('[data-node="mix"]'));
  record("select MIX");
  await click(q('[data-node="mix"]'));
  record("deselect MIX");
  await click(q('.helix-bus[data-mute="muteA"] [data-ms="m"]'));
  record("mute A");
  await click(q('.helix-bus[data-mute="muteB"] [data-ms="s"]'));
  record("solo B");
  await click(q('.helix-bus[data-mute="muteA"] [data-ms="m"]'));
  await click(q('.helix-bus[data-mute="muteB"] [data-ms="s"]'));
  record("unmute, unsolo");
  await drop(q('.helix-bus[data-mute="muteB"]'), "S0");
  record("slot 1 to bus B");
  await drop(qa(".helix-zone")[1], "FX:" + patch.fx[1][1]);
  record("effect into Post");
  await drop(qa(".helix-zone")[0], "FAV:nothing");
  record("favorite onto a zone");
  await drop(qa(".helix-zone")[0], "FX:" + patch.fx[1][1]);
  record("effect into a zone with no free slot");
  await drop(q('.chain-node[data-slot="2"]'), "S5");
  record("swap inside split view");
  await click(q('.chain-node[data-slot="1"]'));
  record("select slot 2 in split view");
  await click(mode(2), 300);
  record("split");
  await click(mode(0), 300);
  record("serial again");
  still.remove();
  return steps;
}
export function chainDiff(before, after) {
  const out = [];
  if (before.length !== after.length) out.push(`${before.length} steps before, ${after.length} after`);
  before.forEach((b, i) => {
    const a = after[i];
    if (!a) return;
    ["markup", "notice", "patch", "inspector", "scroll"].forEach((what, k) => {
      if (b[k + 1] === a[k + 1]) return;
      let at = 0;
      while (at < b[k + 1].length && b[k + 1][at] === a[k + 1][at]) at++;
      out.push(
        `${b[0]}: ${what} differs at ${at}: …${b[k + 1].slice(Math.max(0, at - 40), at + 60)}… → …${a[k + 1].slice(Math.max(0, at - 40), at + 60)}…`
      );
    });
  });
  return out;
}
