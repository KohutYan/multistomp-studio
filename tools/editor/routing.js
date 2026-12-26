/* MIDISTOMP routing values, with a stand-in so Parallel and Split can be explored offline. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.routing = function (S) {
    // Offline demo routing fallback so Helix Path Split works even without a connected pedal
    const demoMst = {
      mode: 0,
      send: 50,
      in: 100,
      ra: 100,
      rb: 100,
      xf: 50,
      master: 100,
      curve: 1,
      ma: 100,
      mb: 100,
      phase: 0,
      inR: 100,
      mR: 100,
      out: 0,
      muteA: 0,
      muteB: 0,
      solo: 0
    };
    const demoZones = [0, 1, 2, 3, 3, 3];
    const isLiveMst = () => E.mstOn && E.mstOn();
    const curMstVal = () => (isLiveMst() && E.mstVal ? E.mstVal : demoMst);
    const curMstZones = () => (isLiveMst() && E.mstZones ? E.mstZones : demoZones);
    const setRoutingParam = (k, v, soon = false) => {
      if (isLiveMst() && E.mstSet) {
        E.mstSet(k, v, { soon });
      } else {
        demoMst[k] = v;
      }
      S.renderLcdChain();
      S.renderRouteInspector();
    };
    const moveSlotToZone = (s, z) => {
      if (isLiveMst() && E.mstMove) {
        E.mstMove(s, z);
      } else {
        demoZones[s] = z;
        S.renderLcdChain();
      }
    };

    // Back from the pedal to this window: what was set there meanwhile is read
    window.addEventListener("focus", () => {
      if (E.mstReadSoon) E.mstReadSoon();
    });

    Object.assign(S, { curMstVal, curMstZones, isLiveMst, moveSlotToZone, setRoutingParam });
  };
})(globalThis);
