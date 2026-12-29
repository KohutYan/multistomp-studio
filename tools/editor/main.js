/* The editor shell's entry point: one shared object for what its parts hand each other, the parts run in
   order, then the wiring that ties them to the engine's events. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  // S carries what more than one part needs: the page frame's elements, each part's entry points, and which
  // slot or routing node is selected. A part reads another's function from S when it calls it, never earlier.
  Shell.arrange = function () {
    const $ = id => document.getElementById(id);
    const S = {
      $,
      say: msg => {
        if (E.banner) E.banner(msg);
      },
      selectedSlot: 0,
      selectedMstNode: null
    };
    for (const part of [
      "layout",
      "drop",
      "diff",
      "ab",
      "samelevel",
      "blocks",
      "stereo",
      "help",
      "values",
      "search",
      "routing",
      "inspector",
      "chain",
      "fxbrowser",
      "randomizer",
      "clock",
      "perform",
      "health",
      "listen",
      "report",
      "shop",
      "storage",
      "patches",
      "patchcard",
      "saveas",
      "restore",
      "keep",
      "ownstart",
      "level",
      "stage",
      "start",
      "painter",
      "mobile"
    ])
      if (Shell.parts[part]) Shell.parts[part](S); // a page older than its scripts may not have loaded a new part

    // Keep drawers/dialogs visible outside #pe
    const pe = $("pe");
    pe.hidden = false;
    for (const n of [...pe.children]) if (!(n.tagName === "DIALOG" || n.id === "noticeBar")) n.hidden = true;

    Shell.parts.modulation(S);
    Shell.parts.theme(S);

    // A slot's On/Off lands a moment after the click and fires no render event: follow the card's
    // own state so the LED on the chain never lags behind it.
    let slotStatePending = false;
    new MutationObserver(() => {
      if (slotStatePending) return;
      slotStatePending = true;
      requestAnimationFrame(() => {
        slotStatePending = false;
        S.renderLcdChain();
        S.syncInspectorCards();
      });
    }).observe(S.slotsEl, { attributes: true, attributeFilter: ["class"], subtree: true });

    if (S.loadStereo) S.loadStereo();
    if (S.loadHelp) S.loadHelp();
    window.addEventListener("pe:render", () => {
      S.syncModColors();
      S.syncInspectorCards();
      S.renderLcdChain();
      S.renderRouteInspector();
      S.renderFxBrowser();
    });
    window.addEventListener("pe:mst", () => {
      S.renderLcdChain();
      S.syncInspectorCards();
      S.renderRouteInspector();
    });

    // Auto-load demo patch when opened offline without a #patch= link, so the Signal Chain is immediately alive
    if (!E.patch && !(location.hash && location.hash.includes("patch=")) && E.loadDemoPatch) {
      E.loadDemoPatch();
    } else {
      try {
        if (E.render) E.render();
      } catch (e) {}
    }

    if (S.askStart) S.askStart();

    const model = $("mwModel");
    const syncModel = () => {
      try {
        const on = !!E.midiOut && E.midiOut.state !== "disconnected";
        model.textContent = E.PEDAL_ID
          ? E.PEDAL_ID.model +
            (E.PEDAL_ID.fw ? " · " + (E.fwLabel ? E.fwLabel(E.PEDAL_ID) : E.PEDAL_ID.fw) : "") +
            (E.READ_ONLY ? " · read-only" : "")
          : on
            ? "Connecting…"
            : "";
        model.hidden = !model.textContent;
        S.shell.classList.toggle("mw-online", on);
        const cs = $("connectionState"),
          cb = $("connect");
        if (cs && cb) cb.title = (cs.textContent || "").replace(/^[●○]\s*/, "");
        const away = E.linkState;
        S.lcdChain.classList.toggle("offline-demo", !on && !away && !E.PEDAL_ID);
        S.lcdChain.classList.toggle("pedal-away", !!away);
        S.lcdChain.dataset.away = away === "lost" ? "PEDAL DISCONNECTED  ·  PLUG IT BACK IN" : "PEDAL NOT ANSWERING";
        S.applyPedalTheme(true);
        if (S.syncClock) S.syncClock();
        if (S.syncPerform) S.syncPerform();
        if (S.syncHealth) S.syncHealth();
        if (S.syncShop) S.syncShop();
        if (S.syncStorage) S.syncStorage();
        if (S.syncPatches) S.syncPatches();
        if (S.syncStage) S.syncStage();
        if (S.syncStart) S.syncStart();
      } catch (e) {}
    };
    syncModel();
    setInterval(syncModel, 2000);
    // The lamp and the band change with the news, not up to two seconds later
    window.addEventListener("pe:connectfailed", syncModel);
    window.addEventListener("pe:link", syncModel);
  };
})(globalThis);
