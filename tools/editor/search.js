/* Search by what is inside: effects by the device they are modeled on and by their sound, patches by the effects
   in them. The sidebar, the slot's effect picker and both lists of patches ask here. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.search = function (S) {
    const { effectMatch, patchMatch } = root.EditorCore;
    // Name, group, the real device, and one sentence about the sound; the last two once their files are read
    const facts = effect => ({
      name: effect.name,
      group: effect.category || "",
      ...(S.effectFacts ? S.effectFacts(effect) : {}),
      ...(S.inspiredBy && S.inspiredBy(effect.id) ? { like: S.inspiredBy(effect.id) } : {})
    });
    const findEffect = (query, effect) => effectMatch(query, facts(effect));
    const findPatch = (query, i, patch, name) =>
      patchMatch(query, i + 1, name ?? (patch && patch.name) ?? "", patchEffects(patch));
    function patchEffects(patch) {
      return ((patch && patch.fx) || [])
        .map(f => f && f[1] && E.BYID && E.BYID[f[1] >>> 0])
        .filter(Boolean)
        .map(facts);
    }
    // The engine draws the picker and the pop-over of patches itself
    root.fxFind = (query, id, label, group) => {
      const effect = E.BYID && E.BYID[id];
      return effect ? findEffect(query, effect) : effectMatch(query, { name: label, group });
    };
    root.patchFind = (query, i, patch) => findPatch(query, i, patch);
    Object.assign(S, { findEffect, findPatch });
  };
})(globalThis);
