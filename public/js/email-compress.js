/* FileToWhere: Compress photos for email.
   Everything runs in the browser: photos are decoded, scaled and re-encoded locally. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const dropZone = $("dropZone"), input = $("imageFiles"), statusEl = $("status");
  const workspace = $("workspace"), tbody = document.querySelector("#list tbody");
  const compressBtn = $("compressBtn"), zipBtn = $("zipBtn"), summary = $("summary");
  const MAX_FILES = 100;
  const HEADROOM = 0.75; // email encoding adds about a third
  const KEEPABLE = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" };
  let items = []; // {file, out: Blob|null, name, row}

  const fmt = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
  const selected = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  const baseName = (n) => n.replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "photo";

  function setFiles(list) {
    const files = [...list].filter((f) => f.type.startsWith("image/")).slice(0, MAX_FILES);
    if (!files.length) { statusEl.textContent = "Those files aren't images. Choose JPG, PNG, WebP, GIF or BMP photos."; return; }
    items = files.map((file) => ({ file, out: null, name: "" }));
    tbody.innerHTML = "";
    for (const it of items) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td class="file-name"></td><td>${fmt(it.file.size)}</td><td class="after">–</td><td class="act"></td>`;
      tr.firstChild.textContent = it.file.name;
      it.row = tr;
      tbody.appendChild(tr);
    }
    const total = files.reduce((s, f) => s + f.size, 0);
    const skipped = list.length - files.length;
    statusEl.textContent = `${files.length} photo${files.length > 1 ? "s" : ""} selected, ${fmt(total)} in total.` +
      (skipped > 0 ? ` ${skipped} file${skipped > 1 ? "s were" : " was"} skipped.` : "") + " Pick a limit, then compress.";
    workspace.hidden = false;
    zipBtn.hidden = true;
    summary.textContent = "";
    compressBtn.disabled = false;
  }

  async function decode(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      } finally { URL.revokeObjectURL(url); }
    }
  }

  const toBlob = (canvas, q) => new Promise((res) => canvas.toBlob(res, "image/jpeg", q));

  function draw(src, maxEdge) {
    const w0 = src.width, h0 = src.height;
    const k = Math.min(1, maxEdge / Math.max(w0, h0));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff"; // JPG has no transparency
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  /* Largest quality (0.5-0.9) that fits; if even 0.5 is too big, shrink and retry. */
  async function compress(src, maxEdge, budget) {
    let edge = Math.min(maxEdge, Math.max(src.width, src.height));
    for (let round = 0; round < 8; round++) {
      const c = draw(src, edge);
      let best = await toBlob(c, 0.9);
      if (best.size <= budget) return { blob: best, w: c.width, h: c.height };
      let lo = 0.5, hi = 0.9, fit = null;
      const low = await toBlob(c, lo);
      if (low.size <= budget) {
        fit = low;
        for (let i = 0; i < 5; i++) {
          const mid = (lo + hi) / 2, b = await toBlob(c, mid);
          if (b.size <= budget) { fit = b; lo = mid; } else { hi = mid; }
        }
        return { blob: fit, w: c.width, h: c.height };
      }
      edge = Math.round(edge * 0.8);
    }
    const c = draw(src, edge);
    return { blob: await toBlob(c, 0.5), w: c.width, h: c.height };
  }

  async function run() {
    if (!items.length) return;
    compressBtn.disabled = true;
    zipBtn.hidden = true;
    const limitMb = Number(selected("limit")), maxEdge = Number(selected("edge"));
    const budget = Math.floor((limitMb * 1048576 * HEADROOM) / items.length);
    const used = new Set();
    let total = 0, failed = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      statusEl.textContent = `Compressing ${i + 1} of ${items.length}…`;
      it.row.querySelector(".after").textContent = "…";
      try {
        const src = await decode(it.file);
        let r = await compress(src, maxEdge, budget);
        const srcW = src.width, srcH = src.height;
        if (src.close) src.close();
        // Never make a photo bigger: keep an original that already fits.
        let ext = "jpg";
        if (KEEPABLE[it.file.type] && it.file.size <= budget && it.file.size <= r.blob.size) {
          r = { blob: it.file, w: srcW, h: srcH };
          ext = KEEPABLE[it.file.type];
        }
        let name = `${baseName(it.file.name)}-email.${ext}`, n = 2;
        while (used.has(name.toLowerCase())) name = `${baseName(it.file.name)}-email-${n++}.${ext}`;
        used.add(name.toLowerCase());
        it.out = r.blob; it.name = name;
        total += r.blob.size;
        it.row.querySelector(".after").textContent = `${fmt(r.blob.size)} · ${r.w}×${r.h}`;
        const a = document.createElement("a");
        a.className = "link-btn";
        a.textContent = "Download";
        a.download = name;
        a.href = URL.createObjectURL(r.blob);
        const act = it.row.querySelector(".act");
        act.innerHTML = "";
        act.appendChild(a);
      } catch (e) {
        failed++;
        it.out = null;
        it.row.querySelector(".after").textContent = "Couldn't read this image";
      }
    }
    const before = items.reduce((s, it) => s + it.file.size, 0);
    const ok = items.filter((it) => it.out).length;
    statusEl.textContent = `Done. ${ok} photo${ok !== 1 ? "s" : ""} compressed.` + (failed ? ` ${failed} couldn't be read.` : "");
    summary.textContent = `${fmt(before)} → ${fmt(total)} in total, under the ${limitMb} MB limit. ` +
      `Attach the files${ok > 1 ? ", or the ZIP," : ""} to your email.`;
    zipBtn.hidden = ok < 2;
    compressBtn.disabled = false;
  }

  /* Minimal ZIP writer (stored, no compression: JPGs don't shrink further). */
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  })();

  async function makeZip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = CRC(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, date, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(lh, name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(ch, name);
      offset += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: "application/zip" });
  }

  zipBtn.addEventListener("click", async () => {
    const files = items.filter((it) => it.out).map((it) => ({ name: it.name, blob: it.out }));
    const zip = await makeZip(files);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(zip);
    a.download = "photos-for-email.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  compressBtn.addEventListener("click", run);
  document.querySelectorAll('input[name="limit"], input[name="edge"]').forEach((el) =>
    el.addEventListener("change", () => { if (items.some((it) => it.out)) run(); }));
  input.addEventListener("change", () => { if (input.files.length) setFiles(input.files); });
  ["dragenter", "dragover"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.add("dragging"); }));
  ["dragleave", "drop"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.remove("dragging"); }));
  dropZone.addEventListener("drop", (e) => { if (e.dataTransfer.files.length) setFiles(e.dataTransfer.files); });
})();
