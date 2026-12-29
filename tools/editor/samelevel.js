/* Same level: louder almost always sounds better, so Stored | Edited can fool the ear. The pedal measures one phrase
   on both (MIDISTOMP's MASTER pages), and while they are compared the louder one plays with a lower Master. The
   engine's abLevelOn keeps that Master out of everything that is stored. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  const HUM = -60; // LUFS: what is quieter is the noise of the setup, not playing
  const ENOUGH = 8; // seconds of playing on each side; silence is not counted
  const SETTLE = 500; // ms after a switch that still hold the sound of the other side
  const NAMES = { stored: "Stored", edited: "Edited" };
  Shell.parts.samelevel = function (S) {
    const { $ } = S;
    const { loudness, histSince, sameLevel } = root.EditorCore;
    const box = $("abSwitch");
    if (!box || !E.abLevelOn) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "abLevel";
    btn.className = "ab-level";
    btn.textContent = "Same level";
    box.appendChild(btn);

    const dlg = document.createElement("dialog");
    dlg.id = "sameDialog";
    dlg.setAttribute("aria-labelledby", "sameTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="sameTitle">Same level</h2><button type="button" id="sameClose" aria-label="Close">✕</button></div>' +
      '<p id="sameSay" role="status"></p>' +
      ["stored", "edited"]
        .map(
          k =>
            `<div class="same-row" data-side="${k}"><b>${NAMES[k]}</b><span class="level-bar" aria-hidden="true"><i></i></span><span class="level-lufs"></span></div>`
        )
        .join("") +
      '<p id="sameNote"></p>' +
      '<div class="card-acts"><button type="button" class="primary" id="sameDone">Compare</button><button type="button" id="sameAgain">Measure again</button></div>';
    document.body.appendChild(dlg);

    const wait = ms => new Promise(r => setTimeout(r, ms)),
      num = v => (v < 0 ? "−" : "") + Math.abs(v).toFixed(1),
      act = fn => E.midiAction(fn)();
    let side = "", // the one being measured; "" when none is
      got = {},
      since = null, // the meter's count when this side began to play
      run = 0, // a new number stops the measuring before it
      last = null; // {diff, mark}: what was measured, and the edits it was measured with
    // What the edits sound like depends on; Solo does not change them
    const mark = () => {
      const p = E.soloReal ? E.soloReal() : E.patch;
      return p ? JSON.stringify([p.fx, p.tempo]) : "";
    };
    const say = text => {
      if ($("sameSay").textContent !== text) $("sameSay").textContent = text;
    };

    function drawRows() {
      for (const row of dlg.querySelectorAll(".same-row")) {
        const g = got[row.dataset.side];
        row.classList.toggle("now", row.dataset.side === side);
        row.querySelector("i").style.width = Math.min(100, ((g ? g.seconds : 0) / ENOUGH) * 100) + "%";
        row.querySelector(".level-lufs").textContent = g ? `${num(g.lufs)} LUFS` : "–";
      }
      $("sameDone").hidden = $("sameAgain").hidden = !!side;
    }
    async function read() {
      const r = await E.levelRead();
      return !r ? "none" : r.open ? r.hist : "closed";
    }
    async function go(to) {
      for (let i = 0; i < 40 && E.abSide() && E.abSide() !== to; i++) {
        if ((await E.abSwitch()) === false) await wait(100); // the pedal was busy with something else
      }
      return E.abSide() === to;
    }
    // Plays one side and reads the meter until it has heard enough. false: stopped, or the pedal would not
    async function measure(which, mine) {
      side = which;
      since = null;
      drawRows();
      say(which === "stored" ? "Play a phrase of about ten seconds." : "Now the same phrase with your changes.");
      if (!(await go(which)) || mine !== run) return false;
      const live = await act(() => E.levelLive());
      if (!live) {
        say("The pedal's mixer settings could not be read. Close this and try again.");
        return false;
      }
      if (live[20] === 2) {
        say("This patch's output is Split, with two Masters, so its two sides cannot be brought to one level.");
        return false;
      }
      await wait(SETTLE);
      for (; mine === run; await wait(300)) {
        const hist = await read();
        if (mine !== run) return false;
        if (typeof hist === "string") {
          since = null;
          say(
            hist === "closed"
              ? "On the pedal open MENU > MASTER, any page of it. It measures only while that is open."
              : "The pedal does not answer."
          );
          continue;
        }
        const heard = since && histSince(hist, since);
        if (!heard) {
          since = hist; // the first look, or the count was started again on the pedal
          got[which] = null;
          say(which === "stored" ? "Play a phrase of about ten seconds." : "Now the same phrase with your changes.");
          drawRows();
          continue;
        }
        const l = loudness(heard);
        if (!l || l.lufs <= HUM) continue;
        got[which] = { ...l, master: live[6], right: live[19] };
        say(which === "stored" ? "This is the stored patch. Keep playing." : "These are your changes. Keep playing.");
        drawRows();
        if (l.seconds >= ENOUGH) return true;
      }
      return false;
    }
    async function start() {
      const mine = ++run;
      got = {};
      $("sameNote").textContent = "Play the same way both times. Nothing is stored.";
      if (E.abLevels) await E.abLevelOff();
      last = null;
      for (const which of ["stored", "edited"]) if (!(await measure(which, mine))) return;
      side = "";
      const levels = sameLevel(got.stored, got.edited, E.levelReach);
      last = { diff: levels.diff, mark: mark() };
      const ok = await act(() => E.abLevelOn({ stored: levels.stored, edited: levels.edited }));
      drawRows();
      const loud = levels.diff > 0 ? "edited" : "stored",
        l = levels[loud];
      say(
        !ok
          ? "The pedal was busy. Measure again."
          : l.play === l.base
            ? "Both are equally loud as they are."
            : `${NAMES[loud]} is ${num(Math.abs(levels.diff))} dB louder. While you compare, its Master is ${l.play} instead of ${l.base}, so both are equally loud.`
      );
      $("sameNote").textContent =
        "The B key switches between them. Saving here, or another patch, brings the patch's own Master back. Do not press STORE on the pedal meanwhile: it would keep the lower one.";
      draw();
      $("sameDone").focus();
    }

    function draw() {
      const on = !!E.abLevels,
        old = on && last && E.abSide() === "edited" && last.mark !== mark();
      btn.hidden = !(E.levelRam && E.levelRam());
      btn.setAttribute("aria-pressed", String(on));
      btn.classList.toggle("stale", !!old);
      btn.textContent = old ? "Level again" : "Same level";
      btn.title = old
        ? "You changed something since both were measured. Measure again"
        : on
          ? "Both play equally loud. Click to hear them as they are"
          : "Louder sounds better. Measure both and hear them equally loud";
    }
    btn.onclick = async () => {
      if (E.abLevels && !btn.classList.contains("stale")) {
        await E.abLevelOff();
        return draw();
      }
      if (!E.abSide()) return;
      dlg.showModal();
      start();
    };
    $("sameAgain").onclick = start;
    $("sameDone").onclick = $("sameClose").onclick = () => dlg.close();
    dlg.addEventListener("close", async () => {
      const early = !!side;
      run++;
      side = "";
      if (early && E.abSide()) await go("edited"); // left before the end: back to the edits, as they were
      draw();
    });
    new MutationObserver(draw).observe($("editStatus"), { childList: true });
    draw();
  };
})(globalThis);
