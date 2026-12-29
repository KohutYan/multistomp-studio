// Lint rules for the editor shell (tools/editor) and its tests. The engine, patch_editor.html, comes from
// upstream and is left as it is.
import js from "@eslint/js";
import globals from "globals";

const rules = {
  ...js.configs.recommended.rules,
  eqeqeq: ["error", "always", { null: "ignore" }],
  "no-var": "error",
  "prefer-const": ["error", { destructuring: "all" }],
  "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
  "no-empty": ["error", { allowEmptyCatch: true }]
};

export default [
  {
    // Browser scripts: each file is one function that hangs its API on the global object
    files: ["tools/editor/**/*.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "script", globals: { ...globals.browser, module: "readonly" } },
    rules
  },
  {
    files: ["tools/tests/editor_core.test.cjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: globals.node },
    rules
  },
  {
    files: ["tools/tests/run_smoke.mjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: globals.node },
    rules
  },
  {
    // Runs in the page, where the engine's variables are in scope
    files: ["tools/tests/editor_shell.smoke.mjs"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: {
        ...globals.browser,
        patch: "writable",
        CoverArt: "readonly",
        BYID: "readonly",
        encodePatch: "readonly",
        decodePatch: "readonly",
        onMidi: "readonly",
        library: "readonly",
        LLIB: "readonly",
        abLevels: "readonly",
        abSide: "readonly",
        midiActionActive: "readonly",
        b64FromBytes: "readonly",
        renderLibrary: "readonly",
        renderLocalLib: "readonly",
        libraryRaw: "readonly",
        emptyPatch: "readonly",
        rawPatch: "readonly",
        rawFromPedal: "writable",
        undoStack: "readonly",
        dspBudget: "readonly",
        updateActionState: "readonly",
        // set by the stand-in pedal of the PERFORM checks
        midiOut: "writable",
        midiIn: "writable",
        PEDAL_ID: "writable",
        READ_ONLY: "writable",
        curProg: "writable",
        // the missing-effect checks stand in for a pedal whose effects were read
        fsInstalled: "writable",
        // and the effect-picture checks for one that is written to
        DEVID: "writable",
        fsFiles: "writable",
        fsInfo: "readonly",
        // and the ones for the kept updater
        ZdlStrip: "readonly",
        DB: "readonly",
        fsIndex: "readonly",
        fsLoadIndex: "readonly",
        fsPatchId: "readonly",
        fsStockLoad: "readonly",
        fsStockOwn: "writable",
        fsStockStore: "readonly",
        render: "readonly"
      }
    },
    rules
  }
];
