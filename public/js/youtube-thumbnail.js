/* FileToWhere: Resize for YouTube Thumbnail.
   Everything runs in the browser. The image is never uploaded. */
(() => {
  "use strict";

  /* Per-page settings come from <body data-*>; defaults are the video thumbnail. */
  const cfg = document.body.dataset;
  const MIN_WIDTH = Number(cfg.minWidth || 640);            // smallest useful source width
  const MAX_BYTES = Number(cfg.maxMb || 50) * 1024 * 1024;  // destination upload limit
  const SLUG = cfg.slug || "youtube-thumbnail";
  const DEST = cfg.dest || "YouTube";
  const LIMIT_LABEL = (cfg.maxMb || 50) + " MB";
  const GUIDE = cfg.guide || "";
  const DONE_HINT = cfg.doneHint || "Ready to upload in YouTube Studio under Thumbnail → Upload file.";

  const $ = (id) => document.getElementById(id);
  const fileInput = $("imageFile");
  const dropZone = $("dropZone");
  const statusEl = $("status");
  const workspace = $("workspace");
  const feedPreview = $("feedPreview");
  const editCanvas = $("editCanvas");
  const editCtx = editCanvas.getContext("2d");
  const zoomInput = $("zoom");
  const zoomValue = $("zoomValue");
  const bgColor = $("bgColor");
  const warningEl = $("warning");
  const downloadBtn = $("downloadBtn");
  const resultEl = $("result");
  const minis = Array.from(document.querySelectorAll("canvas.mini"));
  const EDIT_W = editCanvas.width, EDIT_H = editCanvas.height;
  const SIZES = Array.from(document.querySelectorAll('input[name="size"]'))
    .map((el) => el.value.split("x").map(Number));

  const state = {
    image: null,
    name: "image",
    mode: "fill",
    zoom: 1,
    panX: 0,   // -1..1, share of the available slack on each axis
    panY: 0,
    color: "#000000",
    size: (document.querySelector('input[name="size"]:checked') || { value: "3840x2160" }).value.split("x").map(Number),
    format: "jpeg",
  };

  let blurSource = null; // tiny pre-blurred copy used for the blurred background

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(2) + " MB";
  }

  function selected(name) {
    const el = document.querySelector(`input[name="${name}"]:checked`);
    return el ? el.value : null;
  }

  /* Geometry of the main image inside a W×H frame. */
  function layout(W, H) {
    const img = state.image;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const base = state.mode === "fill"
      ? Math.max(W / iw, H / ih)
      : Math.min(W / iw, H / ih);
    const scale = base * state.zoom;
    const w = iw * scale, h = ih * scale;
    const slackX = Math.max(0, (w - W) / 2);
    const slackY = Math.max(0, (h - H) / 2);
    const x = (W - w) / 2 + state.panX * slackX;
    const y = (H - h) / 2 + state.panY * slackY;
    return { x, y, w, h, scale, slackX, slackY };
  }

  function makeBlurSource() {
    // Shrinking to a tiny size and scaling back up gives a smooth blur
    // that works in every browser, including ones without ctx.filter.
    const img = state.image;
    const c = document.createElement("canvas");
    c.width = 48; c.height = 27;
    const cx = c.getContext("2d");
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = "high";
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const s = Math.max(c.width / iw, c.height / ih);
    cx.drawImage(img, (c.width - iw * s) / 2, (c.height - ih * s) / 2, iw * s, ih * s);
    blurSource = c;
  }

  function render(ctx, W, H) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (state.mode === "blur" && blurSource) {
      ctx.drawImage(blurSource, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = state.mode === "color" ? state.color : "#000000";
      ctx.fillRect(0, 0, W, H);
    }
    const g = layout(W, H);
    ctx.drawImage(state.image, g.x, g.y, g.w, g.h);
    if (text.enabled) drawText(ctx, W, H);
    ctx.restore();
  }

  /* Optional headline layer, used by the thumbnail maker page. */
  const textInput = $("thumbText");
  const text = {
    enabled: !!textInput,
    value: "", size: 13, color: "#ffffff", outline: "#000000",
    align: "left", vpos: "bottom", shade: true, upper: true,
  };
  const FONT = '900 {px}px Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif';

  function wrapLines(ctx, str, maxW) {
    const lines = [];
    for (const para of str.split(/\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? line + " " + word : word;
        if (ctx.measureText(test).width <= maxW || !line) line = test;
        else { lines.push(line); line = word; }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function drawText(ctx, W, H) {
    let str = text.value.trim();
    if (!str) return;
    if (text.upper) str = str.toUpperCase();
    let px = Math.round(W * text.size / 100);
    const pad = W * 0.045;
    const maxW = text.align === "center" ? W - pad * 2 : W * 0.62;
    ctx.font = FONT.replace("{px}", px);
    let lines = wrapLines(ctx, str, maxW);
    // Shrink until the block fits in 80% of the height.
    while (lines.length * px * 1.05 > H * 0.8 && px > 8) {
      px = Math.round(px * 0.9);
      ctx.font = FONT.replace("{px}", px);
      lines = wrapLines(ctx, str, maxW);
    }
    const lh = px * 1.05;
    const blockH = lines.length * lh;
    let top;
    if (text.vpos === "top") top = pad;
    else if (text.vpos === "middle") top = (H - blockH) / 2;
    else top = H - pad * 1.2 - blockH;
    if (text.shade) {
      const fromTop = text.vpos === "top";
      const gr = ctx.createLinearGradient(0, fromTop ? 0 : H, 0, fromTop ? H * 0.75 : H * 0.25);
      gr.addColorStop(0, "rgba(0,0,0,0.7)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.textAlign = text.align;
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, px * 0.14);
    ctx.strokeStyle = text.outline;
    ctx.fillStyle = text.color;
    const x = text.align === "center" ? W / 2 : text.align === "right" ? W - pad : pad;
    lines.forEach((ln, i) => {
      const y = top + i * lh;
      ctx.strokeText(ln, x, y);
      ctx.fillText(ln, x, y);
    });
  }

  if (text.enabled) {
    const bind = (id, key, ev = "input", get = (el) => el.value) => {
      const el = $(id);
      if (!el) return;
      text[key] = el.type === "checkbox" ? el.checked : (key === "size" ? Number(el.value) : el.value);
      el.addEventListener(ev, () => {
        text[key] = el.type === "checkbox" ? el.checked : (key === "size" ? Number(get(el)) : get(el));
        redraw();
      });
    };
    bind("thumbText", "value");
    bind("textSize", "size");
    bind("textColor", "color");
    bind("outlineColor", "outline");
    bind("textShade", "shade", "change");
    bind("textUpper", "upper", "change");
    document.querySelectorAll('input[name="align"]').forEach((el) =>
      el.addEventListener("change", () => { text.align = selected("align"); redraw(); }));
    document.querySelectorAll('input[name="vpos"]').forEach((el) =>
      el.addEventListener("change", () => { text.vpos = selected("vpos"); redraw(); }));
  }

  /* Guides drawn on the editor only, never in the downloaded file. */
  const BANNER_SAFE = [1546 / 2560, 423 / 1440]; // text-and-logo area that shows on every device

  function drawGuide(ctx, W, H) {
    ctx.save();
    if (GUIDE === "circle") {
      ctx.fillStyle = "rgba(10,14,25,0.55)";
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, Math.PI * 2, true);
      ctx.fill("evenodd");
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = Math.max(2, W / 300);
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.min(W, H) / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (GUIDE === "banner") {
      const sw = W * BANNER_SAFE[0], sh = H * BANNER_SAFE[1];
      const sx = (W - sw) / 2, sy = (H - sh) / 2;
      // Outside the desktop strip: only TVs show it.
      ctx.fillStyle = "rgba(10,14,25,0.55)";
      ctx.fillRect(0, 0, W, sy);
      ctx.fillRect(0, sy + sh, W, H - sy - sh);
      // Desktop-only sides of the strip.
      ctx.fillStyle = "rgba(10,14,25,0.25)";
      ctx.fillRect(0, sy, sx, sh);
      ctx.fillRect(sx + sw, sy, W - sx - sw, sh);
      ctx.strokeStyle = "#ffd84a";
      ctx.lineWidth = Math.max(2, W / 400);
      ctx.setLineDash([W / 80, W / 120]);
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffd84a";
      ctx.font = `700 ${Math.round(W / 55)}px system-ui, sans-serif`;
      ctx.textBaseline = "bottom";
      ctx.fillText("Safe area: visible on all devices", sx + 6, sy - 6);
    } else if (GUIDE === "grid34") {
      // Profile grid shows a centred 3:4 crop of the 4:5 post.
      const gw = H * 3 / 4, gx = (W - gw) / 2;
      ctx.fillStyle = "rgba(10,14,25,0.35)";
      ctx.fillRect(0, 0, gx, H);
      ctx.fillRect(gx + gw, 0, W - gx - gw, H);
      ctx.strokeStyle = "#ffd84a";
      ctx.lineWidth = Math.max(2, W / 300);
      ctx.setLineDash([W / 50, W / 80]);
      ctx.strokeRect(gx, 1, gw, H - 2);
      ctx.setLineDash([]);
    } else if (GUIDE === "story") {
      // Instagram covers ~250 px at the top and ~340 px at the bottom of 1920.
      const top = H * 250 / 1920, bottom = H * 340 / 1920;
      ctx.fillStyle = "rgba(10,14,25,0.45)";
      ctx.fillRect(0, 0, W, top);
      ctx.fillRect(0, H - bottom, W, bottom);
      ctx.fillStyle = "#ffd84a";
      ctx.font = `700 ${Math.round(W / 26)}px system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillText("Name and progress bar", 12, top / 2);
      ctx.fillText("Reply box", 12, H - bottom / 2);
    } else if (GUIDE === "linkedin") {
      // Desktop profile photo covers about x 56-360, y 212-396 of a 1584x396 banner.
      const k = W / 1584, r = 152 * k, cx = 208 * k, cy = 212 * k + r;
      ctx.fillStyle = "rgba(10,14,25,0.5)";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffd84a";
      ctx.lineWidth = Math.max(2, W / 500);
      ctx.setLineDash([W / 120, W / 180]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffd84a";
      ctx.font = `700 ${Math.round(W / 70)}px system-ui, sans-serif`;
      ctx.textBaseline = "bottom";
      ctx.fillText("Profile photo", cx + r + 8, H - 8);
    } else if (GUIDE === "header") {
      // Generic cover/header guide. data-side-crop: fraction of width phones keep (centred).
      // data-avatar: "cx,cy,r" of the profile picture, cx and r as fractions of W, cy of H.
      const keep = Number(cfg.sideCrop || 0);
      if (keep > 0 && keep < 1) {
        const side = (W * (1 - keep)) / 2;
        ctx.fillStyle = "rgba(10,14,25,0.3)";
        ctx.fillRect(0, 0, side, H);
        ctx.fillRect(W - side, 0, side, H);
        ctx.strokeStyle = "#ffd84a";
        ctx.lineWidth = Math.max(2, W / 500);
        ctx.setLineDash([W / 100, W / 150]);
        ctx.strokeRect(side, 1, W - 2 * side, H - 2);
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffd84a";
        ctx.font = `700 ${Math.round(W / 60)}px system-ui, sans-serif`;
        ctx.textBaseline = "top";
        ctx.fillText("Phones show this part", side + 8, 8);
      }
      if (cfg.avatar) {
        const [ax, ay, ar] = cfg.avatar.split(",").map(Number);
        const cx = ax * W, cy = ay * H, r = ar * W;
        ctx.fillStyle = "rgba(10,14,25,0.5)";
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffd84a";
        ctx.lineWidth = Math.max(2, W / 500);
        ctx.setLineDash([W / 120, W / 180]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffd84a";
        ctx.font = `700 ${Math.round(W / 60)}px system-ui, sans-serif`;
        ctx.textBaseline = "bottom";
        ctx.fillText("Profile picture (approx.)", cx + r + 8, H - 8);
      }
    }
    ctx.restore();
  }

  /* A mini preview can show only part of the image: data-crop="x,y,w,h" as fractions. */
  function renderMini(c) {
    const ctx = c.getContext("2d");
    if (!c.dataset.crop) { render(ctx, c.width, c.height); return; }
    const [cx, cy, cw, ch] = c.dataset.crop.split(",").map(Number);
    const fw = Math.round(c.width / cw), fh = Math.round(c.height / ch);
    const off = document.createElement("canvas");
    off.width = fw; off.height = fh;
    render(off.getContext("2d"), fw, fh);
    ctx.drawImage(off, cx * fw, cy * fh, cw * fw, ch * fh, 0, 0, c.width, c.height);
  }

  function updateWarning() {
    const [W, H] = state.size;
    const g = layout(W, H);
    const msgs = [];
    const iw = state.image.naturalWidth || state.image.width;
    if (iw < MIN_WIDTH) {
      msgs.push(`Your image is only ${iw} px wide, under the ${MIN_WIDTH} px this needs, so it will be enlarged and may look blurry. A larger photo will look better.`);
    } else if (g.scale > 1.05) {
      const better = SIZES.find(([w, h]) => layout(w, h).scale <= 1.05);
      msgs.push(`At ${W} × ${H} your image is enlarged ${g.scale.toFixed(1)}×, so it may look soft.` +
        (better && better[0] !== W ? ` ${better[0]} × ${better[1]} keeps it sharp.` : ""));
    }
    warningEl.hidden = msgs.length === 0;
    warningEl.textContent = msgs.join(" ");
  }

  function redraw() {
    if (!state.image) return;
    render(editCtx, EDIT_W, EDIT_H);
    drawGuide(editCtx, EDIT_W, EDIT_H);
    for (const c of minis) renderMini(c);
    const g = layout(EDIT_W, EDIT_H);
    editCanvas.classList.toggle("draggable", g.slackX > 0 || g.slackY > 0);
    zoomValue.textContent = Math.round(state.zoom * 100) + "%";
    updateWarning();
    resultEl.textContent = "";
  }

  function loadFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      statusEl.textContent = "That file is not an image. Please choose a JPG, PNG, WebP, GIF or BMP.";
      return;
    }
    statusEl.textContent = "Reading your image…";
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      state.image = img;
      state.name = (file.name || "image").replace(/\.[^.]+$/, "")
        .replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "image";
      state.zoom = 1; state.panX = 0; state.panY = 0;
      zoomInput.value = 100;
      makeBlurSource();
      $("srcDims").textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
      $("srcBytes").textContent = formatBytes(file.size);
      $("srcName").textContent = file.name || "";
      workspace.hidden = false;
      feedPreview.hidden = false;
      downloadBtn.disabled = false;
      statusEl.textContent = "Image loaded. Adjust the framing, then download.";
      redraw();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      statusEl.textContent = /heic|heif/i.test(file.name + file.type)
        ? "This browser can't open HEIC photos. Save or convert the photo as JPG first, then try again."
        : "We couldn't read that image. Try saving it as JPG or PNG and choose it again.";
    };
    img.src = url;
  }

  /* File selection and drag-and-drop */
  fileInput.addEventListener("change", () => loadFile(fileInput.files[0]));
  ["dragenter", "dragover"].forEach((t) => dropZone.addEventListener(t, (e) => {
    e.preventDefault(); dropZone.classList.add("dragging");
  }));
  ["dragleave", "drop"].forEach((t) => dropZone.addEventListener(t, (e) => {
    e.preventDefault(); dropZone.classList.remove("dragging");
  }));
  dropZone.addEventListener("drop", (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) loadFile(f);
  });

  /* Controls */
  document.querySelectorAll('input[name="mode"]').forEach((el) =>
    el.addEventListener("change", () => { state.mode = selected("mode"); redraw(); }));
  document.querySelectorAll('input[name="size"]').forEach((el) =>
    el.addEventListener("change", () => { state.size = selected("size").split("x").map(Number); redraw(); }));
  document.querySelectorAll('input[name="format"]').forEach((el) =>
    el.addEventListener("change", () => { state.format = selected("format"); redraw(); }));
  bgColor.addEventListener("input", () => {
    state.color = bgColor.value;
    const r = document.querySelector('input[name="mode"][value="color"]');
    r.checked = true; state.mode = "color";
    redraw();
  });
  zoomInput.addEventListener("input", () => { state.zoom = Number(zoomInput.value) / 100; redraw(); });
  $("resetBtn").addEventListener("click", () => {
    state.zoom = 1; state.panX = 0; state.panY = 0; zoomInput.value = 100; redraw();
  });

  /* Drag to reposition (mouse, touch and pen) */
  let drag = null;
  editCanvas.addEventListener("pointerdown", (e) => {
    if (!state.image) return;
    drag = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY };
    editCanvas.setPointerCapture(e.pointerId);
  });
  editCanvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const rect = editCanvas.getBoundingClientRect();
    const k = EDIT_W / rect.width;
    const g = layout(EDIT_W, EDIT_H);
    if (g.slackX > 0) state.panX = Math.max(-1, Math.min(1, drag.panX + (e.clientX - drag.x) * k / g.slackX));
    if (g.slackY > 0) state.panY = Math.max(-1, Math.min(1, drag.panY + (e.clientY - drag.y) * k / g.slackY));
    redraw();
  });
  const endDrag = () => { drag = null; };
  editCanvas.addEventListener("pointerup", endDrag);
  editCanvas.addEventListener("pointercancel", endDrag);

  /* Keyboard: arrow keys move the image */
  editCanvas.tabIndex = 0;
  editCanvas.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 0.2 : 0.05;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m || !state.image) return;
    e.preventDefault();
    state.panX = Math.max(-1, Math.min(1, state.panX + m[0]));
    state.panY = Math.max(-1, Math.min(1, state.panY + m[1]));
    redraw();
  });

  /* Export */
  function exportBlob(W, H, format, quality = 0.92) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    render(c.getContext("2d"), W, H);
    const type = format === "png" ? "image/png" : "image/jpeg";
    return new Promise((resolve) => c.toBlob(resolve, type, format === "png" ? undefined : quality));
  }

  downloadBtn.addEventListener("click", async () => {
    if (!state.image) return;
    const [W, H] = state.size;
    downloadBtn.disabled = true;
    resultEl.textContent = "Preparing your file…";
    let format = state.format;
    let blob = await exportBlob(W, H, format);
    let note = "";
    if (blob && blob.size > MAX_BYTES && format === "png") {
      format = "jpeg";
      blob = await exportBlob(W, H, format);
      note = ` The PNG was over ${DEST}'s ${LIMIT_LABEL} limit, so a JPG was made instead.`;
    }
    // Step JPG quality down until the file fits the destination limit.
    for (let q = 0.85; blob && blob.size > MAX_BYTES && format === "jpeg" && q >= 0.5; q -= 0.07) {
      blob = await exportBlob(W, H, format, q);
      note = ` Quality was lowered to ${Math.round(q * 100)}% to stay under ${DEST}'s ${LIMIT_LABEL} limit.`;
    }
    downloadBtn.disabled = false;
    if (!blob) {
      resultEl.textContent = "Your browser couldn't create the file. Try the 1920 × 1080 size.";
      return;
    }
    const ext = format === "png" ? "png" : "jpg";
    const filename = `${state.name}-${SLUG}-${W}x${H}.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    resultEl.textContent = `Downloaded ${filename}: ${W} × ${H} px, ${ext.toUpperCase()}, ${formatBytes(blob.size)}.` +
      ` ${DONE_HINT}${note}`;
  });
})();
