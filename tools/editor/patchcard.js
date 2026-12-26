/* Share > Make a picture: the patch being edited as a picture to post, with a QR code that opens it in the
   editor. The patch is inside the saved file as well, so the picture dropped on this window opens too. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  // Where the code leads when this copy of the editor is one only this computer can open
  const PUBLIC_EDITOR = "https://kohutyan.github.io/multistomp-studio/tools/editor.html";
  const PEDALS = { 0x61: "MS-70CDR", 0x58: "MS-50G", 0x5f: "MS-60B" };

  Shell.parts.patchcard = function (S) {
    const { $, say } = S;
    const { valueText, patchGlance } = root.EditorCore;
    const { svgIcon } = root.EditorCategories;
    const { cardSvg, pngWithPatch, patchFromPng, CARD_W, CARD_H, CARD_SCALE } = root.EditorCardArt;

    // A dropped picture as the .syx file it carries, or null
    S.patchFileFromPicture = async file => {
      const bytes = patchFromPng(new Uint8Array(await file.arrayBuffer()));
      return bytes && new File([bytes], file.name.replace(/\.png$/i, "") + ".syx");
    };

    const rows = $("shareTools");
    if (!rows || !S.toolRow) return;

    function patchBytes() {
      if (!E.patch || E.patch.g1 || !E.encodePatch) return null;
      const b = E.encodePatch(E.soloReal ? E.soloReal() : E.patch, E.rawPatch || E.rawFromPedal);
      return b && b.length === 146 ? Uint8Array.from(b) : null;
    }
    function cardOf(patch, bytes) {
      const slots = [];
      for (const f of patch.fx) {
        const id = f && f[1] ? f[1] >>> 0 : 0;
        if (!id) continue;
        const e = (E.BYID && E.BYID[id]) || { name: "0x" + id.toString(16), params: [] };
        const params = e.params || [];
        slots.push({
          name: e.name,
          on: !!f[0],
          more: Math.max(0, params.length - 3),
          knobs: params.slice(0, 3).map((p, k) => {
            const v = f[k + 2] ?? p.default ?? 0;
            return { name: p.name, text: valueText(p, v, E.formatKnobVal), part: v / (p.max || 100) };
          })
        });
      }
      const facts = [];
      if (Number.isFinite(patch.tempo)) facts.push(patch.tempo + " BPM");
      const cost = patchGlance(patch, id => E.BYID && E.BYID[id]).cost,
        budget = E.dspBudget ? E.dspBudget() : 0;
      if (cost && budget) facts.push("DSP " + Math.round((cost / budget) * 100) + "%");
      const here = location.protocol === "https:" ? location.origin + location.pathname : PUBLIC_EDITOR;
      return {
        name: (patch.name || "").trim() || "Untitled",
        pedal: PEDALS[bytes[3]] || "MultiStomp",
        facts,
        slots,
        url: here + E.patchToUrlHash(bytes)
      };
    }
    async function drawPng(svg) {
      const img = new Image();
      // Not decode(): it can wait for ever in a page that is not on screen
      await new Promise((done, fail) => {
        img.onload = done;
        img.onerror = () => fail(new Error("the browser could not read the drawing"));
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      });
      const canvas = document.createElement("canvas");
      canvas.width = CARD_W * CARD_SCALE;
      canvas.height = CARD_H * CARD_SCALE;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(done => canvas.toBlob(done, "image/png"));
      if (!blob) throw new Error("the browser could not draw it");
      return new Uint8Array(await blob.arrayBuffer());
    }

    const dlg = document.createElement("dialog");
    dlg.id = "cardDialog";
    dlg.setAttribute("aria-labelledby", "cardTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="cardTitle">Patch picture</h2><button type="button" id="cardClose" aria-label="Close">✕</button></div>' +
      '<img id="cardImg" alt="">' +
      '<div class="card-acts"><button type="button" class="primary" id="cardSave">Save picture</button>' +
      '<button type="button" id="cardShare" hidden>Share…</button>' +
      '<button type="button" id="cardCopy">Copy picture</button><span class="hint" id="cardNote" role="status"></span></div>';
    document.body.appendChild(dlg);
    let made = null; // {png, name, url}
    const drop = () => {
      if (made) URL.revokeObjectURL(made.url);
      made = null;
      $("cardImg").removeAttribute("src");
    };
    dlg.addEventListener("close", drop);
    dlg.addEventListener("click", ev => ev.target === dlg && dlg.close());
    $("cardClose").onclick = () => dlg.close();

    async function open() {
      const patch = E.patch,
        bytes = patchBytes();
      if (!bytes) return say("No patch to make a picture of.");
      try {
        const card = cardOf(patch, bytes);
        const svg = cardSvg(card, document.documentElement.getAttribute("data-pedal-theme"));
        const png = pngWithPatch(await drawPng(svg), bytes);
        drop();
        made = { png, name: card.name, url: URL.createObjectURL(new Blob([png], { type: "image/png" })) };
        $("cardImg").src = made.url;
        $("cardImg").alt = `${card.name}: ${card.slots.map(s => s.name).join(", ") || "no effects"}`;
        $("cardNote").textContent = "";
        $("cardShare").hidden = !(navigator.canShare && navigator.canShare({ files: [cardFile()] }));
        if (!dlg.open) dlg.showModal();
      } catch (err) {
        say("The picture was not made: " + ((err && err.message) || err));
      }
    }
    const fileName = () => made.name.replace(/[\\/:*?"<>|]+/g, "-") + ".png";
    S.openPatchCard = open;
    $("cardSave").onclick = () => {
      if (!made) return;
      const a = document.createElement("a");
      a.href = made.url;
      a.download = fileName();
      a.click();
      $("cardNote").textContent = "Saved to your downloads.";
    };
    // The system's own Share menu, where the browser has one that takes a picture
    const cardFile = () => new File([made.png], fileName(), { type: "image/png" });
    $("cardShare").onclick = async () => {
      if (!made) return;
      try {
        await navigator.share({ files: [cardFile()], title: made.name });
      } catch (err) {
        if (!err || err.name !== "AbortError") $("cardNote").textContent = "Sharing did not work. Save it instead.";
      }
    };
    $("cardCopy").onclick = async () => {
      if (!made) return;
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": new Blob([made.png], { type: "image/png" }) })
        ]);
        $("cardNote").textContent = "Copied.";
      } catch (_) {
        $("cardNote").textContent = "The browser did not allow copying. Save it instead.";
      }
    };

    const b = document.createElement("button");
    b.type = "button";
    b.id = "makeCard";
    b.title = "A picture of the patch being edited, with a QR code that opens it";
    b.onclick = open;
    S.toolRow(
      b,
      svgIcon(
        '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="M21 16l-5-5-8 9"/>'
      ),
      "Make a picture",
      "With a QR code, to post anywhere"
    );
    rows.prepend(b);
  };
})(globalThis);
