/* The one doorway to the engine (patch_editor.html). The engine keeps its state in top-level variables;
   the shell reads them only here, so everything it depends on is listed in one place. A name the engine
   does not define reads as undefined instead of throwing, which is what lets the shell's parts ask
   "is this there" in plain terms. Nothing is cached: every read is the engine's value at that moment. */
(function (root) {
  "use strict";
  /* global fxStart, fxStarts, fxStartSave, fsStartFile, fsStartWrite, restoresSame, restorePatches, unsavedNote, fsArtStart, fsUseArt, fsPics, fsPicStart, fsPicSave, fsPicWrite, LINK, connectPedal, unsavedEdits, materialize, likelyProg, midiIn, send, reread, bufferDiffersFromStored, blockRoom, insertBlocks, setSlotBlocks, MOD, modSync, patch, BYID, DB, LLIB, MST, PEDAL_ID, READ_ONLY, curProg, library, libraryRaw, midiOut, fsInstalled, fsExternalFx, fsIndex, fsStockOwn, fsStockTake, fsGivenFile, fsLoadIndex, fsInstallMany, fsInstall, fsFiles, fsRoom, fsBlocks, fsZoomOf, fsOurs, fsPatchId, fsRemove, fsRemoveMany, fsUpdatable, fsNews, fsInstallIndexed, loadStoredPatch, storePatchAs, abSide, abSwitch, abLevels, abLevelOn, abLevelOff, soloKept, soloSlot, soloReal, mstReadSoon, levelRam, levelRead, levelLive, levelStore, levelReach, mayLeavePatch, libSwap, libRename, libDelete, llFolder, llSave, llWriteToSlot, llSaveFromPedal, llLoadToEditor, renderLocalLib, mstVal, mstZones, bankSize, banner, bytesFromB64, decodePatch, encodePatch, rawPatch, rawFromPedal, patchToUrlHash, dspBudget, editingBlocked, formatKnobVal, KNOB_NOTES, compatChecks, ms60bWide, fwLabel, midiAction, mstMax, mstMove, mstOn, mstPan, mstSet, mstStereo, openFxPicker, render, setActiveSlot, setSlotBlock, setSlotEffect, doUndo, slotBlock, stepRaw, takeSlot, slotSwap, tempoToPedal */
  const read = get => {
    try {
      return get();
    } catch (_) {
      return undefined;
    }
  };
  const api = {
    // State
    get patch() {
      return read(() => patch);
    },
    get BYID() {
      return read(() => BYID);
    },
    get DB() {
      return read(() => DB);
    },
    get LLIB() {
      return read(() => LLIB);
    },
    get MST() {
      return read(() => MST);
    },
    get PEDAL_ID() {
      return read(() => PEDAL_ID);
    },
    get READ_ONLY() {
      return read(() => READ_ONLY);
    },
    get likelyProg() {
      return read(() => likelyProg);
    },
    get curProg() {
      return read(() => curProg);
    },
    get library() {
      return read(() => library);
    },
    get libraryRaw() {
      return read(() => libraryRaw);
    },
    get midiOut() {
      return read(() => midiOut);
    },
    get fsInstalled() {
      return read(() => fsInstalled);
    },
    get fsExternalFx() {
      return read(() => fsExternalFx);
    },
    get fsIndex() {
      return read(() => fsIndex);
    },
    get fsStockOwn() {
      return read(() => fsStockOwn);
    },
    get fsStockTake() {
      return read(() => fsStockTake);
    },
    get fsGivenFile() {
      return read(() => fsGivenFile);
    },
    get fsLoadIndex() {
      return read(() => fsLoadIndex);
    },
    get fsInstallMany() {
      return read(() => fsInstallMany);
    },
    get fsArtStart() {
      return read(() => fsArtStart);
    },
    get fsPics() {
      return read(() => fsPics);
    },
    get fsPicStart() {
      return read(() => fsPicStart);
    },
    get fsPicSave() {
      return read(() => fsPicSave);
    },
    get fsPicWrite() {
      return read(() => fsPicWrite);
    },
    get fsUseArt() {
      return read(() => fsUseArt);
    },
    get fsInstall() {
      return read(() => fsInstall);
    },
    get mstVal() {
      return read(() => mstVal);
    },
    get mstZones() {
      return read(() => mstZones);
    },
    get midiIn() {
      return read(() => midiIn);
    },
    get MOD() {
      return read(() => MOD);
    },
    // Functions
    get send() {
      return read(() => send);
    },
    get reread() {
      return read(() => reread);
    },
    get bufferDiffersFromStored() {
      return read(() => bufferDiffersFromStored);
    },
    get blockRoom() {
      return read(() => blockRoom);
    },
    get insertBlocks() {
      return read(() => insertBlocks);
    },
    get setSlotBlocks() {
      return read(() => setSlotBlocks);
    },
    get modSync() {
      return read(() => modSync);
    },
    get bankSize() {
      return read(() => bankSize);
    },
    get banner() {
      return read(() => banner);
    },
    get bytesFromB64() {
      return read(() => bytesFromB64);
    },
    get decodePatch() {
      return read(() => decodePatch);
    },
    get encodePatch() {
      return read(() => encodePatch);
    },
    get rawPatch() {
      return read(() => rawPatch);
    },
    get rawFromPedal() {
      return read(() => rawFromPedal);
    },
    get patchToUrlHash() {
      return read(() => patchToUrlHash);
    },
    get dspBudget() {
      return read(() => dspBudget);
    },
    get editingBlocked() {
      return read(() => editingBlocked);
    },
    get ms60bWide() {
      return read(() => ms60bWide);
    },
    get compatChecks() {
      return read(() => compatChecks);
    },
    get KNOB_NOTES() {
      return read(() => KNOB_NOTES);
    },
    get formatKnobVal() {
      return read(() => formatKnobVal);
    },
    get fwLabel() {
      return read(() => fwLabel);
    },
    get mstReadSoon() {
      return read(() => mstReadSoon);
    },
    get levelRam() {
      return read(() => levelRam);
    },
    get levelRead() {
      return read(() => levelRead);
    },
    get levelLive() {
      return read(() => levelLive);
    },
    get levelStore() {
      return read(() => levelStore);
    },
    get levelReach() {
      return read(() => levelReach);
    },
    get mayLeavePatch() {
      return read(() => mayLeavePatch);
    },
    get soloKept() {
      return read(() => soloKept);
    },
    get soloSlot() {
      return read(() => soloSlot);
    },
    get soloReal() {
      return read(() => soloReal);
    },
    get abSide() {
      return read(() => abSide);
    },
    get abSwitch() {
      return read(() => abSwitch);
    },
    get abLevels() {
      return read(() => abLevels);
    },
    get abLevelOn() {
      return read(() => abLevelOn);
    },
    get abLevelOff() {
      return read(() => abLevelOff);
    },
    get restoresSame() {
      return read(() => restoresSame);
    },
    get restorePatches() {
      return read(() => restorePatches);
    },
    get unsavedNote() {
      return read(() => unsavedNote);
    },
    get fxStart() {
      return read(() => fxStart);
    },
    get fxStarts() {
      return read(() => fxStarts);
    },
    get fxStartSave() {
      return read(() => fxStartSave);
    },
    get fsStartFile() {
      return read(() => fsStartFile);
    },
    get fsStartWrite() {
      return read(() => fsStartWrite);
    },
    get storePatchAs() {
      return read(() => storePatchAs);
    },
    get midiAction() {
      return read(() => midiAction);
    },
    get mstMax() {
      return read(() => mstMax);
    },
    get mstMove() {
      return read(() => mstMove);
    },
    get mstOn() {
      return read(() => mstOn);
    },
    get mstPan() {
      return read(() => mstPan);
    },
    get mstSet() {
      return read(() => mstSet);
    },
    get mstStereo() {
      return read(() => mstStereo);
    },
    get openFxPicker() {
      return read(() => openFxPicker);
    },
    get render() {
      return read(() => render);
    },
    get setActiveSlot() {
      return read(() => setActiveSlot);
    },
    get setSlotBlock() {
      return read(() => setSlotBlock);
    },
    get setSlotEffect() {
      return read(() => setSlotEffect);
    },
    get undoEdit() {
      return read(() => doUndo);
    },
    get stepRaw() {
      return read(() => stepRaw);
    },
    get takeSlot() {
      return read(() => takeSlot);
    },
    get slotBlock() {
      return read(() => slotBlock);
    },
    get slotSwap() {
      return read(() => slotSwap);
    },
    get connectPedal() {
      return read(() => connectPedal);
    },
    // "" while all is well (or nothing was connected), "lost" with the port gone, "silent" when it does not answer
    get linkState() {
      return read(() => LINK.state) || "";
    },
    get unsavedEdits() {
      return read(() => unsavedEdits);
    },
    get materialize() {
      return read(() => materialize);
    },
    get loadStoredPatch() {
      return read(() => loadStoredPatch);
    },
    get libSwap() {
      return read(() => libSwap);
    },
    get libRename() {
      return read(() => libRename);
    },
    get libDelete() {
      return read(() => libDelete);
    },
    get llFolder() {
      return read(() => llFolder);
    },
    get llSave() {
      return read(() => llSave);
    },
    get llWriteToSlot() {
      return read(() => llWriteToSlot);
    },
    get llSaveFromPedal() {
      return read(() => llSaveFromPedal);
    },
    get llLoadToEditor() {
      return read(() => llLoadToEditor);
    },
    get renderLocalLib() {
      return read(() => renderLocalLib);
    },
    get fsFiles() {
      return read(() => fsFiles);
    },
    get fsRoom() {
      return read(() => fsRoom);
    },
    get fsBlocks() {
      return read(() => fsBlocks);
    },
    get fsZoomOf() {
      return read(() => fsZoomOf);
    },
    get fsOurs() {
      return read(() => fsOurs);
    },
    get fsPatchId() {
      return read(() => fsPatchId);
    },
    get fsRemove() {
      return read(() => fsRemove);
    },
    get fsRemoveMany() {
      return read(() => fsRemoveMany);
    },
    get fsNews() {
      return read(() => fsNews);
    },
    get fsUpdatable() {
      return read(() => fsUpdatable);
    },
    get fsInstallIndexed() {
      return read(() => fsInstallIndexed);
    },
    get tempoToPedal() {
      return read(() => tempoToPedal);
    },
    // What the engine puts on window for the shell
    get loadDemoPatch() {
      return root.loadDemoPatch;
    },
    get setPatchTempo() {
      return root.setPatchTempo;
    }
  };
  root.EditorEngine = api;
})(globalThis);
