/* Stored | Edited: hears the patch as it is stored and as it is edited, back and forth with one key. The engine's
   abSwitch keeps the edits meanwhile; this shows which of the two plays. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.ab = function (S) {
    const { $ } = S;
    const status = $("editStatus");
    if (!E.abSwitch || !status) return;
    const box = document.createElement("div");
    box.id = "abSwitch";
    box.className = "ab-switch"; // samelevel.js puts its button beside the two
    const seg = document.createElement("div");
    seg.className = "mode-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Which one plays");
    box.appendChild(seg);
    const make = (side, text, title) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = title + " (B switches)";
      b.onclick = () => {
        if (E.abSide() !== side) E.abSwitch();
      };
      seg.appendChild(b);
      return b;
    };
    const stored = make("stored", "Stored", "Play the patch as it is stored on the pedal. Your changes are kept"),
      edited = make("edited", "Edited", "Play it with your changes");
    status.after(box);

    const draw = () => {
      const side = E.abSide(); // "" when there is nothing to compare
      box.hidden = !side;
      stored.setAttribute("aria-pressed", String(side === "stored"));
      edited.setAttribute("aria-pressed", String(side === "edited"));
    };
    // The engine writes the label again after everything that can change the answer
    new MutationObserver(draw).observe(status, { childList: true });
    draw();

    document.addEventListener("keydown", e => {
      if (e.key.toLowerCase() !== "b" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]") || !E.abSide()) return;
      e.preventDefault();
      E.abSwitch();
    });
  };
})(globalThis);
