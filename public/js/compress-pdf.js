/* FileToWhere: Compress a PDF in the browser.
   Each page is drawn with PDF.js and saved again as a JPG image inside a new PDF.
   Nothing is uploaded. */
import * as pdfjs from "/vendor/pdfjs/pdf.min.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";

const $ = (id) => document.getElementById(id);
const dropZone = $("dropZone"), input = $("pdfFile"), statusEl = $("status");
const workspace = $("workspace"), goBtn = $("compressBtn"), result = $("result"), dl = $("downloadLink");
const PRESETS = { small: { dpi: 96, q: 0.55 }, balanced: { dpi: 144, q: 0.7 }, sharp: { dpi: 200, q: 0.8 } };
const MAX_PIXELS = 16e6; // keep each page canvas within browser limits
let file = null;

const size = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
const baseName = (n) => n.replace(/\.pdf$/i, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "document";

function setFile(f) {
  if (!f || !(f.type === "application/pdf" || /\.pdf$/i.test(f.name))) {
    statusEl.textContent = "That isn't a PDF. Choose a .pdf file.";
    return;
  }
  file = f;
  statusEl.textContent = `${f.name}: ${size(f.size)}. Pick a level, then compress.`;
  workspace.hidden = false;
  result.textContent = "";
  dl.hidden = true;
}

/* Minimal PDF writer: one JPG image per page. */
async function buildPdf(pages) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let pos = 0;
  const push = (data) => { const u = typeof data === "string" ? enc.encode(data) : data; chunks.push(u); pos += u.length; };
  const obj = (n, body) => { offsets[n] = pos; push(`${n} 0 obj\n`); body(); push("\nendobj\n"); };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = pages.length, kids = [];
  for (let i = 0; i < n; i++) kids.push(`${3 + i * 3} 0 R`);
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${kids.join(" ")}] >>`));
  for (let i = 0; i < n; i++) {
    const p = pages[i], pageId = 3 + i * 3, imgId = pageId + 1, cId = pageId + 2;
    const w = p.w.toFixed(2), h = p.h.toFixed(2);
    obj(pageId, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${cId} 0 R >>`));
    obj(imgId, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.pw} /Height ${p.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`);
      push(p.jpg);
      push("\nendstream");
    });
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(cId, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  }
  const xref = pos, count = 3 + n * 3;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) table += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  push(table + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: "application/pdf" });
}

async function run() {
  if (!file) return;
  goBtn.disabled = true;
  dl.hidden = true;
  result.textContent = "";
  const preset = PRESETS[document.querySelector('input[name="level"]:checked').value];
  let doc, task;
  try {
    task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    doc = await task.promise;
  } catch (e) {
    statusEl.textContent = e && e.name === "PasswordException"
      ? "This PDF is password-protected. Remove the password first, then try again."
      : "This PDF couldn't be read. It may be damaged.";
    goBtn.disabled = false;
    return;
  }
  const pages = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      statusEl.textContent = `Compressing page ${i} of ${doc.numPages}…`;
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      let scale = preset.dpi / 72;
      if (base.width * base.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
      const vp = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", preset.q));
      pages.push({ w: base.width, h: base.height, pw: c.width, ph: c.height, jpg: new Uint8Array(await blob.arrayBuffer()) });
      c.width = c.height = 0;
      page.cleanup();
    }
  } catch (e) {
    statusEl.textContent = "A page couldn't be drawn, so the PDF wasn't compressed.";
    goBtn.disabled = false;
    task.destroy();
    return;
  }
  const out = await buildPdf(pages);
  task.destroy();
  const saved = 1 - out.size / file.size;
  statusEl.textContent = "Done.";
  if (out.size >= file.size) {
    result.textContent = `This PDF is already well compressed: the new copy would be ${size(out.size)}, bigger than the original ${size(file.size)}. Keep your original, or try "Smallest file".`;
  } else {
    result.textContent = `${size(file.size)} → ${size(out.size)} (${Math.round(saved * 100)}% smaller, ${pages.length} page${pages.length > 1 ? "s" : ""}).`;
    if (dl.href) URL.revokeObjectURL(dl.href);
    dl.href = URL.createObjectURL(out);
    dl.download = `${baseName(file.name)}-compressed.pdf`;
    dl.hidden = false;
  }
  goBtn.disabled = false;
}

goBtn.addEventListener("click", run);
input.addEventListener("change", () => { if (input.files.length) setFile(input.files[0]); });
["dragenter", "dragover"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.add("dragging"); }));
["dragleave", "drop"].forEach((t) => dropZone.addEventListener(t, (e) => { e.preventDefault(); dropZone.classList.remove("dragging"); }));
dropZone.addEventListener("drop", (e) => { if (e.dataTransfer.files.length) setFile(e.dataTransfer.files[0]); });
