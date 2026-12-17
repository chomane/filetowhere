/* FileToWhere: Compress an image to a target size in KB.
   Runs fully in the browser. 1 KB = 1000 bytes here, so the result also fits
   forms that count 1 KB as 1024 bytes. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const dropZone = $("dropZone"), input = $("imageFiles"), statusEl = $("status");
  const workspace = $("workspace"), tbody = document.querySelector("#list tbody");
  const goBtn = $("compressBtn"), customKb = $("customKb"), summary = $("summary");
  const MAX_FILES = 50, MAX_EDGE = 2400, Q_MIN = 0.45, Q_MAX = 0.95;
  const KEEPABLE = { "image/jpeg": "jpg" };
  let items = [];

  const kb = (b) => (b >= 1e6 ? (b / 1e6).toFixed(2) + " MB" : (b / 1000).toFixed(b < 10000 ? 1 : 0) + " KB");
  const baseName = (n) => n.replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "image";

  function targetBytes() {
    const v = document.querySelector('input[name="target"]:checked').value;
    const n = v === "custom" ? Number(customKb.value) : Number(v);
    return Number.isFinite(n) && n >= 5 && n <= 20000 ? Math.floor(n * 1000) : 0;
  }

  function setFiles(list) {
    const files = [...list].filter((f) => f.type.startsWith("image/")).slice(0, MAX_FILES);
    if (!files.length) { statusEl.textContent = "Those files aren't images. Choose JPG, PNG, WebP, GIF or BMP."; return; }
    items = files.map((file) => ({ file }));
    tbody.innerHTML = "";
    for (const it of items) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td class="file-name"></td><td>${kb(it.file.size)}</td><td class="after">–</td><td class="act"></td>`;
      tr.firstChild.textContent = it.file.name;
      it.row = tr;
      tbody.appendChild(tr);
    }
    statusEl.textContent = `${files.length} image${files.length > 1 ? "s" : ""} selected. Pick a size, then compress.`;
    workspace.hidden = false;
    summary.textContent = "";
  }

  async function decode(file) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) {
      const url = URL.createObjectURL(file);
      try { const img = new Image(); img.src = url; await img.decode(); return img; }
      finally { URL.revokeObjectURL(url); }
    }
  }

  function draw(src, edge) {
    const k = Math.min(1, edge / Math.max(src.width, src.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(src.width * k));
    c.height = Math.max(1, Math.round(src.height * k));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  const jpg = (c, q) => new Promise((res) => c.toBlob(res, "image/jpeg", q));

  /* Keep the image as large as possible; within that size, the highest quality that fits. */
  async function fit(src, target) {
    let edge = Math.min(MAX_EDGE, Math.max(src.width, src.height));
    while (true) {
      const c = draw(src, edge);
      const top = await jpg(c, Q_MAX);
      if (top.size <= target) return { blob: top, w: c.width, h: c.height, q: Q_MAX };
      const low = await jpg(c, Q_MIN);
      if (low.size <= target) {
        let lo = Q_MIN, hi = Q_MAX, best = low;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) / 2, b = await jpg(c, mid);
          if (b.size <= target) { best = b; lo = mid; } else { hi = mid; }
        }
        return { blob: best, w: c.width, h: c.height, q: lo };
      }
      if (edge <= 64) {
        const b = await jpg(c, 0.2);
        return { blob: b, w: c.width, h: c.height, q: 0.2 };
      }
      // Size scales roughly with pixel count: jump close to the right size.
      const ratio = Math.sqrt(target / low.size);
      edge = Math.max(64, Math.floor(edge * Math.min(0.9, ratio * 1.05)));
    }
  }

  async function run() {
    const target = targetBytes();
    if (!target) { summary.textContent = "Enter a size between 5 and 20000 KB."; return; }
    if (!items.length) return;
    goBtn.disabled = true;
    let okCount = 0, missed = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      statusEl.textContent = `Compressing ${i + 1} of ${items.length}…`;
      const cell = it.row.querySelector(".after"), act = it.row.querySelector(".act");
      cell.textContent = "…"; act.innerHTML = "";
      try {
        const src = await decode(it.file);
        let r = await fit(src, target);
        const sw = src.width, sh = src.height;
        if (src.close) src.close();
        let ext = "jpg";
        if (KEEPABLE[it.file.type] && it.file.size <= target && Math.max(sw, sh) <= MAX_EDGE) {
          r = { blob: it.file, w: sw, h: sh };
        }
        const name = `${baseName(it.file.name)}-${Math.round(target / 1000)}kb.${ext}`;
        const over = r.blob.size > target;
        if (over) missed++; else okCount++;
        cell.textContent = `${kb(r.blob.size)} · ${r.w}×${r.h}` + (over ? " (smallest possible)" : "");
        const a = document.createElement("a");
        a.className = "link-btn"; a.textContent = "Download";
        a.download = name; a.href = URL.createObjectURL(r.blob);
        act.appendChild(a);
      } catch (e) {
        cell.textContent = "Couldn't read this image";
      }
    }
    statusEl.textContent = "Done.";
    summary.textContent = `${okCount} image${okCount !== 1 ? "s" : ""} now under ${kb(target)}.` +
      (missed ? ` ${missed} couldn't get that small.` : "") + (items.length > 1 ? " Download them from the list." : " Download it from the list.");
    goBtn.disabled = false;
  }

  goBtn.addEventListener("click", run);
  customKb.addEventListener("focus", () => { $("targetCustom").checked = true; });
  input.addEventListener("change", () => { if (input.files.length) setFiles(input.files); });
  ["dragenter", "dragover"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.add("dragging"); }));
  ["dragleave", "drop"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.remove("dragging"); }));
  dropZone.addEventListener("drop", (e) => { if (e.dataTransfer.files.length) setFiles(e.dataTransfer.files); });
})();
