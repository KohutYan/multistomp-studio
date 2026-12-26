/* Even loudness: play one phrase on every patch while the pedal measures it (MIDISTOMP's MASTER pages), then bring
   the patches to one level with each patch's Master. The editor changes the patches and reads the numbers; nothing
   is stored before the last button. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  const HUM = -60; // LUFS: what is quieter is the noise of the setup, not playing
  const ENOUGH = 12; // seconds of playing before it goes on to the next patch; silence is not counted
  Shell.parts.level = function (S) {
    const { $ } = S;
    const { loudness, levelPlan, patchGlance } = root.EditorCore;
    if (!E.levelRead) return;

    const dlg = document.createElement("dialog");
    dlg.id = "levelDialog";
    dlg.setAttribute("aria-labelledby", "levelTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="levelTitle">Even loudness</h2><button type="button" id="levelClose" aria-label="Close">✕</button></div>' +
      '<div class="level-now" id="levelNow"><p id="levelSay" role="status"></p><b id="levelPatch"></b>' +
      '<span class="level-bar" aria-hidden="true"><i id="levelBar"></i></span>' +
      '<label><input type="checkbox" id="levelAuto" checked> Go on to the next patch by itself</label></div>' +
      '<div class="level-list" id="levelList"></div>' +
      '<label class="level-goal" id="levelGoal">Bring them to <select id="levelLike"></select></label>' +
      '<p id="levelNote" role="status"></p>' +
      '<div class="card-acts"><button type="button" class="primary" id="levelGo"></button><button type="button" id="levelNext"></button>' +
      '<button type="button" id="levelBack" hidden>Put the old Masters back</button></div>';
    document.body.appendChild(dlg);

    // step: "measure" while playing, "plan" with the numbers, "write" while storing, "done" after it
    let step = "",
      rows = [],
      at = 0,
      timer = 0,
      reading = false,
      switching = false, // between two patches the meter still holds the one before
      from = null, // the patch the pedal was on
      wrote = null;
    const two = i => String(i + 1).padStart(2, "0"),
      num = (v, digits = 1) => (v < 0 ? "−" : "") + Math.abs(v).toFixed(digits),
      act = fn => E.midiAction(fn)();
    const plan = () => {
      const like = $("levelLike").value;
      return levelPlan(rows, like === "" ? null : +like);
    };
    // What the pedal can set nearest to it, and whether that is a change
    const goals = () =>
      plan().rows.map((r, k) => {
        const want = r.want == null || !rows[k].use ? null : E.levelReach(r.want);
        return { ...r, want, change: want != null && want !== rows[k].master };
      });

    function draw() {
      const measuring = step === "measure",
        have = rows.filter(r => r.lufs != null).length,
        list = $("levelList");
      $("levelNow").hidden = !measuring;
      $("levelGoal").hidden = step !== "plan";
      const g = measuring ? [] : goals(),
        target = measuring ? null : plan().target;
      list.replaceChildren(
        ...rows.map((r, k) => {
          const row = document.createElement("div");
          row.className = "level-row" + (measuring && k === at ? " now" : "");
          const cell = (cls, text) => {
            const c = document.createElement("span");
            c.className = cls;
            c.textContent = text;
            row.appendChild(c);
            return c;
          };
          const pick = document.createElement("input");
          pick.type = "checkbox";
          pick.checked = r.use && r.lufs != null;
          pick.disabled = step !== "plan" || r.lufs == null;
          pick.setAttribute("aria-label", `Change patch ${two(r.i)} ${r.name}`);
          pick.onchange = () => {
            r.use = pick.checked;
            draw();
          };
          row.appendChild(pick);
          cell("level-no", two(r.i));
          cell("level-name", r.name);
          cell("level-lufs", r.lufs == null ? "–" : `${num(r.lufs)} LUFS`);
          if (measuring) cell("level-more", r.lufs == null ? "" : `${Math.round(r.seconds)} s`);
          else if (r.result)
            cell(
              "level-result " + (r.result.ok ? "ok" : "warn"),
              r.result.ok ? `Stored, Master ${r.master}` : "Left: " + r.result.why
            );
          else if (r.lufs == null) cell("level-more", "Not measured");
          else {
            const off = r.lufs - target;
            cell(
              "level-more",
              Math.abs(off) < 0.5 ? "Fits" : `${num(Math.abs(off))} dB too ${off > 0 ? "loud" : "quiet"}`
            );
          }
          if (!measuring && !r.result) {
            const to = cell(
              "level-to",
              g[k].want == null ? "" : g[k].change ? `Master ${r.master} → ${g[k].want}` : "Stays"
            );
            if (g[k].want != null && g[k].short > 0.5) {
              to.classList.add("warn");
              to.title = `Even at 150, the most there is, it stays ${num(g[k].short)} dB quieter`;
              to.textContent += ` (${num(g[k].short)} dB short)`;
            }
          }
          return row;
        })
      );
      const go = $("levelGo"),
        next = $("levelNext"),
        note = $("levelNote");
      next.hidden = step === "write";
      if (step === "done") next.textContent = "Measure again";
      $("levelBack").hidden = !(step === "done" && wrote && wrote.length);
      go.hidden = step === "write" || step === "done";
      if (measuring) {
        go.textContent = "Show the result";
        go.disabled = have < 2;
        next.textContent = at < rows.length - 1 ? "Next patch" : "From the first again";
        note.textContent = "Nothing is stored while you play.";
      } else if (step === "plan") {
        const n = g.filter(x => x.change).length;
        go.textContent = n === 1 ? "Store 1 patch" : `Store ${n} patches`;
        go.disabled = !n;
        next.textContent = "Measure again";
        note.textContent = n
          ? `This replaces Master in ${n === 1 ? "that patch" : "those patches"} on the pedal, nothing else. About ${n * 5} seconds, silent.`
          : "Nothing to change.";
      }
    }

    function live(found, total) {
      const r = rows[at];
      $("levelPatch").textContent = `${two(r.i)} ${r.name}`;
      $("levelBar").style.width = Math.min(100, ((found ? found.seconds : 0) / ENOUGH) * 100) + "%";
      $("levelSay").textContent =
        total === "closed"
          ? "On the pedal open MENU > MASTER, any page of it. It measures only while that is open."
          : total === "none"
            ? "The pedal does not answer."
            : found
              ? `${num(found.lufs)} LUFS. Keep playing.`
              : "Play a phrase of about ten seconds, the same one on every patch.";
    }

    async function tick() {
      if (reading || switching || step !== "measure" || !dlg.open) return;
      reading = true;
      try {
        const got = await E.levelRead(),
          r = rows[at];
        if (switching || step !== "measure") return;
        if (!got || !got.open) return live(null, got ? "closed" : "none");
        const heard = loudness(got.hist),
          found = heard && heard.lufs > HUM ? heard : null;
        live(found);
        if (!found) return;
        r.lufs = found.lufs;
        r.seconds = found.seconds;
        draw();
        if (found.seconds >= ENOUGH && $("levelAuto").checked) {
          if (at < rows.length - 1) await play(at + 1);
          else finish();
        }
      } finally {
        reading = false;
      }
    }
    // Plays patch `k` of the list; its Master is read, since the number is worth nothing without it
    async function play(k) {
      at = k;
      live(null);
      draw();
      const r = rows[k];
      r.lufs = null;
      switching = true;
      const ok = await act(async () => {
        await E.loadStoredPatch(r.i, { ask: false });
        const now = await E.levelLive();
        if (now) r.master = now[6];
        return !!now;
      });
      switching = false;
      if (!ok) $("levelSay").textContent = "The pedal's mixer settings could not be read.";
    }
    function finish() {
      step = "plan";
      const like = $("levelLike");
      like.replaceChildren(
        new Option("the loudest level all of them can reach", ""),
        ...rows.map((r, k) => (r.lufs == null ? null : new Option(`patch ${two(r.i)} ${r.name}`, k))).filter(Boolean)
      );
      draw();
    }

    async function store(list) {
      step = "write";
      draw();
      wrote = [];
      for (const [n, { r, want }] of list.entries()) {
        $("levelNote").textContent = `Storing ${n + 1} of ${list.length}: ${two(r.i)} ${r.name}…`;
        const old = r.master;
        r.result = (await act(() => E.levelStore(r.i, want))) || { ok: false, why: "stopped" };
        if (r.result.ok) {
          r.master = r.result.master;
          wrote.push({ r, want: old });
        }
        draw();
      }
      const bad = list.filter(x => !x.r.result.ok).length;
      step = "done";
      draw();
      $("levelNote").textContent = bad
        ? `${list.length - bad} stored, ${bad} left as ${bad === 1 ? "it was" : "they were"}. The reason stands beside the patch.`
        : "Stored. To hear and check it, open MASTER on the pedal and measure again.";
    }

    function open() {
      if (!E.levelRam || !E.levelRam())
        return S.say("This needs an MS-70CDR with MIDISTOMP 2.0.5, whose MASTER page measures loudness.");
      const count = E.bankSize ? E.bankSize() : 50;
      rows = [];
      for (let i = 0; i < count; i++) {
        const p = E.library[i];
        // One with an effect the pedal lacks does not sound as it should, so its level says nothing
        const there = !E.fsInstalled || (p && patchGlance(p).effects.every(e => E.fsInstalled.has(e.id)));
        if (p && !p.unmapped && there && !patchGlance(p).empty)
          rows.push({ i, name: (p.name || "").trim() || "Untitled", lufs: null, seconds: 0, master: 100, use: true });
      }
      if (rows.length < 2)
        return S.say("Even loudness compares patches: the pedal needs at least two that are not empty.");
      if (!E.mayLeavePatch("Measuring goes through the patches, and that")) return;
      step = "measure";
      wrote = null;
      from = E.curProg;
      dlg.showModal();
      play(0);
      clearInterval(timer);
      timer = setInterval(tick, 700);
    }

    $("levelGo").onclick = () => {
      if (step === "measure") return finish();
      store(
        goals()
          .map((g, k) => ({ r: rows[k], want: g.want, change: g.change }))
          .filter(x => x.change)
      );
    };
    $("levelNext").onclick = () => {
      if (step === "measure") return play((at + 1) % rows.length);
      step = "measure";
      rows.forEach(r => (r.result = undefined));
      play(0);
    };
    $("levelBack").onclick = () => store(wrote.slice());
    $("levelLike").onchange = draw;
    $("levelClose").onclick = () => step !== "write" && dlg.close();
    dlg.addEventListener("cancel", e => {
      if (step === "write") e.preventDefault(); // a store is not left half way
    });
    dlg.addEventListener("close", () => {
      clearInterval(timer);
      if (from != null && E.curProg !== from && E.midiOut) act(() => E.loadStoredPatch(from, { ask: false }));
    });
    Object.assign(S, { openLevel: open });
  };
})(globalThis);
