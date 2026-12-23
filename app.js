const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const resultsList = document.getElementById("resultsList");
const resultCount = document.getElementById("resultCount");
const summaryStats = document.getElementById("summaryStats");
const totalOriginalEl = document.getElementById("totalOriginal");
const totalOutputEl = document.getElementById("totalOutput");
const totalSavedEl = document.getElementById("totalSaved");
const formatSelect = document.getElementById("format");
const targetSizeInput = document.getElementById("targetSize");
const targetUnitSelect = document.getElementById("targetUnit");
const maxWidthInput = document.getElementById("maxWidth");
const maxHeightInput = document.getElementById("maxHeight");
const compressAllBtn = document.getElementById("compressAll");
const clearAllBtn = document.getElementById("clearAll");
const downloadZipBtn = document.getElementById("downloadZip");

const densityToggle = document.getElementById("densityToggle");
const densityLabel = document.getElementById("densityLabel");
const compressAllBtnMobile = document.getElementById("compressAllMobile");
const clearAllBtnMobile = document.getElementById("clearAllMobile");
const downloadZipBtnMobile = document.getElementById("downloadZipMobile");

const resultsActions = document.getElementById("resultsActions");
const compressAllBtnResults = document.getElementById("compressAllResults");
const downloadAllBtnResults = document.getElementById("downloadAllResults");

const state = {
  items: [],
  isCompressing: false,
  pendingRecompress: false,
};

let recompressTimer = null;
const AUTO_MAX_QUALITY = 0.92;

// Pages can opt into their own behaviour through data attributes on <body>.
const PRESERVE_QUALITY = "preserveQuality" in document.body.dataset;
const SETTINGS_KEY = document.body.dataset.settingsKey || "img-compressor-settings";
const DENSITY_KEY = "img-compressor-density";

const formatBytes = (bytes) => {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
};

const parseTargetSize = (value, unit) => {
  if (!value) return 0;
  const amount = parseFloat(value);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  switch (unit) {
    case "MB":
      return amount * 1000 * 1000;
    case "MiB":
      return amount * 1024 * 1024;
    case "KiB":
      return amount * 1024;
    case "KB":
    default:
      return amount * 1000;
  }
};

const updateCount = () => {
  if (resultsActions) resultsActions.hidden = state.items.length === 0;
  // "Download all" only appears once every file has finished compressing.
  if (downloadAllBtnResults) {
    const finished = state.items.every((item) => item.status === "done" || item.status === "error");
    downloadAllBtnResults.hidden = !finished || !state.items.some((item) => item.outputBlob);
  }
  resultCount.textContent = `${state.items.length} file${state.items.length === 1 ? "" : "s"}`;
  const totalOriginal = state.items.reduce((sum, item) => sum + item.originalSize, 0);
  const totalOutput = state.items.reduce((sum, item) => sum + (item.outputSize || 0), 0);
  totalOriginalEl.textContent = formatBytes(totalOriginal);
  totalOutputEl.textContent = totalOutput ? formatBytes(totalOutput) : "0 KB";
  if (totalOriginal > 0 && totalOutput > 0) {
    const saved = totalOriginal - totalOutput;
    const savedPercent = ((saved / totalOriginal) * 100).toFixed(1);
    summaryStats.textContent = `${formatBytes(saved)} saved (${savedPercent}%)`;
    totalSavedEl.textContent = formatBytes(saved);
  } else {
    summaryStats.textContent = "0 KB saved";
    totalSavedEl.textContent = "0 KB";
  }
};

const renderEmpty = () => {
  if (state.items.length === 0) {
    resultsList.innerHTML = `
      <div class="empty">
        <div class="empty-icon">⬆</div>
        <div class="empty-title">No images yet</div>
        <div class="empty-sub">Drop files above or click to browse.</div>
      </div>
    `;
  }
};

const createCard = (item) => {
  const card = document.createElement("div");
  card.className = "result-card";
  card.dataset.id = item.id;
  card.innerHTML = `
    <div class="result-thumb">
      <img src="${item.originalUrl}" alt="${item.file.name}" decoding="async" />
    </div>
    <div class="result-info">
      <div class="result-name">${item.file.name}</div>
      <div class="result-meta">Original: ${formatBytes(item.originalSize)} | Output: --</div>
      <div class="result-status">
        <span class="status-pill status-pill--ready">Ready</span>
        <span class="status-note">Waiting to compress</span>
      </div>
      <div class="result-actions">
        <button class="btn btn-ghost" data-action="compress" type="button">Compress</button>
        <button class="btn" data-action="download" type="button" disabled>Download</button>
        <button class="btn btn-ghost" data-action="remove" type="button">Remove</button>
      </div>
    </div>
  `;
  return card;
};

const updateCard = (item) => {
  const card = resultsList.querySelector(`[data-id="${item.id}"]`);
  if (!card) return;
  const meta = card.querySelector(".result-meta");
  const img = card.querySelector("img");
  const downloadBtn = card.querySelector('[data-action="download"]');
  const compressBtn = card.querySelector('[data-action="compress"]');
  const statusPill = card.querySelector(".status-pill");
  const statusNote = card.querySelector(".status-note");

  const setStatus = (label, tone, note = "") => {
    if (statusPill) {
      statusPill.textContent = label;
      statusPill.className = `status-pill status-pill--${tone}`;
    }
    if (statusNote) {
      statusNote.textContent = note;
    }
  };

  if (item.status === "working") {
    meta.textContent = `Original: ${formatBytes(item.originalSize)} | Compressing...`;
    compressBtn.disabled = true;
    setStatus("Compressing", "working", "Optimizing size");
    updateCount();
    return;
  }

  compressBtn.disabled = false;
  if (item.outputSize) {
    const savings = ((1 - item.outputSize / item.originalSize) * 100).toFixed(1);
    meta.textContent = `Original: ${formatBytes(item.originalSize)} | Output: ${formatBytes(item.outputSize)} | Saved: ${savings}%`;
    downloadBtn.disabled = false;
    img.src = item.outputUrl;

    const targetNote = item.targetBytes
      ? item.outputSize <= item.targetBytes
        ? "Target met"
        : "Target close"
      : "Done";
    const note = item.note ? `${targetNote} · ${item.note}` : targetNote;
    setStatus("Done", item.targetBytes && item.outputSize > item.targetBytes ? "warning" : "success", note);
  } else {
    meta.textContent = `Original: ${formatBytes(item.originalSize)} | Output: --`;
    downloadBtn.disabled = true;
    if (item.status === "error") setStatus("Failed", "warning", "Couldn't compress this image");
    else setStatus("Ready", "ready", "Waiting to compress");
  }
  updateCount();
};

const addFiles = (files) => {
  const incoming = Array.from(files).filter((file) => file.type.startsWith("image/"));
  if (!incoming.length) return;

  if (state.items.length === 0) {
    resultsList.innerHTML = "";
  }

  incoming.forEach((file) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const item = {
      id,
      file,
      originalUrl: URL.createObjectURL(file),
      outputUrl: "",
      outputBlob: null,
      originalSize: file.size,
      outputSize: 0,
      status: "ready",
      note: "",
      targetBytes: 0,
    };

    state.items.push(item);
    const card = createCard(item);
    resultsList.appendChild(card);
  });

  updateCount();
  if (PRESERVE_QUALITY) compressAll();
};

// The compression engine. It is self-contained (no references to anything outside
// this function) because its source is also injected into Web Workers below.
const createCompressor = () => {
  const LOSSLESS_SOURCES = ["image/png", "image/bmp"];
  const PRESERVE_QUALITY_STEPS = [0.9, 0.85, 0.8];
  const MIN_QUALITY = 0.1;

  const makeCanvas = (width, height) => {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  };

  const encode = (canvas, type, quality) =>
    canvas.convertToBlob
      ? canvas.convertToBlob({ type, quality }).catch(() => null)
      : new Promise((resolve) => canvas.toBlob(resolve, type, quality));

  const decode = async (file) => {
    if (typeof createImageBitmap === "function") {
      try {
        return await createImageBitmap(file);
      } catch (error) {
        // Some formats (SVG) only decode through an <img>, handled below.
      }
    }
    if (typeof Image === "undefined") throw new Error("Cannot decode image");
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const draw = (source, width, height) => {
    const canvas = makeCanvas(width, height);
    canvas.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, width, height);
    return canvas;
  };

  // Find the highest quality that fits the target, with as few encodes as possible.
  const encodeToTarget = async (canvas, type, maxQuality, targetBytes) => {
    const top = await encode(canvas, type, maxQuality);
    if (!top || !targetBytes || type === "image/png" || top.size <= targetBytes) {
      return { blob: top, reached: Boolean(top) && (!targetBytes || top.size <= targetBytes) };
    }

    const floor = await encode(canvas, type, MIN_QUALITY);
    if (!floor) return { blob: top, reached: false };
    // Even the lowest quality is too big: the caller has to shrink the image.
    if (floor.size > targetBytes) return { blob: floor, reached: false };

    let low = { quality: MIN_QUALITY, size: floor.size };
    let high = { quality: maxQuality, size: top.size };
    let best = floor;

    for (let i = 0; i < 6; i += 1) {
      if (best.size >= targetBytes * 0.93 || high.quality - low.quality < 0.01) break;
      // File size grows roughly exponentially with quality, so interpolate on log(size).
      const guess =
        (Math.log(targetBytes * 0.97) - Math.log(low.size)) / (Math.log(high.size) - Math.log(low.size));
      const step = Number.isFinite(guess) ? Math.min(0.9, Math.max(0.1, guess)) : 0.5;
      const quality = low.quality + (high.quality - low.quality) * step;
      const attempt = await encode(canvas, type, quality);
      if (!attempt) break;
      if (attempt.size > targetBytes) {
        high = { quality, size: attempt.size };
      } else {
        low = { quality, size: attempt.size };
        best = attempt;
      }
    }

    return { blob: best, reached: true };
  };

  const fourCC = (bytes, offset) => String.fromCharCode(...bytes.slice(offset, offset + 4));

  // Walk the WebP container: lossless image data lives in a "VP8L" chunk.
  const isLosslessWebp = async (blob) => {
    if (blob.type !== "image/webp") return false;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const chunk = fourCC(bytes, offset);
      if (chunk === "VP8L") return true;
      if (chunk === "VP8 " || chunk === "ALPH") return false;
      const size = view.getUint32(offset + 4, true);
      offset += 8 + size + (size % 2);
    }
    return false;
  };

  // A canvas only keeps the first frame, so animations are never re-encoded.
  const animationReason = async (file) => {
    if (file.type === "image/gif") return "GIF kept as original";
    if (file.type !== "image/webp") return "";
    const bytes = new Uint8Array(await file.slice(0, 21).arrayBuffer());
    const animated = fourCC(bytes, 12) === "VP8X" && (bytes[20] & 0x02) !== 0;
    return animated ? "Animated image, kept original" : "";
  };

  // Compress without visible quality loss: lossless for lossless sources, otherwise
  // high quality only. If nothing is smaller than the original, keep the original.
  const compressPreservingQuality = async (file, canvas, type, resized) => {
    const qualities = LOSSLESS_SOURCES.includes(file.type) ? [1, ...PRESERVE_QUALITY_STEPS] : PRESERVE_QUALITY_STEPS;
    let smallest = null;

    for (const quality of qualities) {
      const blob = await encode(canvas, type, quality);
      if (!blob) continue;
      const lossless = await isLosslessWebp(blob);
      const candidate = { blob, note: lossless ? "Lossless" : `Quality ${Math.round(quality * 100)}%` };
      if (blob.size < file.size) return candidate;
      if (!smallest || blob.size < smallest.blob.size) smallest = candidate;
    }

    if (resized && smallest) return smallest;
    return { keepOriginal: true, note: "Already optimized, kept original" };
  };

  return async (file, options) => {
    const { maxWidth, maxHeight, outputType, targetBytes, maxQuality, preserve } = options;

    if (preserve) {
      const reason = await animationReason(file);
      if (reason) return { keepOriginal: true, note: reason };
    }

    const source = await decode(file);
    try {
      const ratio = Math.min(1, (maxWidth || source.width) / source.width, (maxHeight || source.height) / source.height);
      let width = Math.max(1, Math.round(source.width * ratio));
      let height = Math.max(1, Math.round(source.height * ratio));

      if (preserve) {
        const resized = width !== source.width || height !== source.height;
        return await compressPreservingQuality(file, draw(source, width, height), outputType, resized);
      }

      let blob = null;
      let resizedNote = "";

      for (let attempts = 0; attempts < 6; attempts += 1) {
        const result = await encodeToTarget(draw(source, width, height), outputType, maxQuality, targetBytes);
        blob = result.blob;

        if (!blob) break;
        if (!targetBytes || result.reached) break;
        if (width <= 32 || height <= 32) break;

        const scale = Math.max(0.35, Math.min(0.85, Math.sqrt(targetBytes / blob.size)));
        const nextWidth = Math.max(32, Math.floor(width * scale));
        const nextHeight = Math.max(32, Math.floor(height * scale));
        if (nextWidth === width && nextHeight === height) break;

        width = nextWidth;
        height = nextHeight;
        resizedNote = `Resized to ${width}×${height}`;
      }

      return { blob, resizedNote };
    } finally {
      if (source.close) source.close();
    }
  };
};

const compressOnMainThread = createCompressor();

// Images are decoded and encoded in a pool of Web Workers so several compress at
// once and the page stays responsive. Anything a worker can't handle falls back to
// the main thread.
const pool = {
  size: Math.max(1, Math.min(navigator.hardwareConcurrency || 4, navigator.deviceMemory <= 4 ? 3 : 6)),
  workers: [],
  idle: [],
  queue: [],
  url: "",
  broken: typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined",
};

const WORKER_SOURCE = `
  const compress = (${createCompressor.toString()})();
  self.onmessage = async ({ data }) => {
    try {
      self.postMessage({ result: await compress(data.file, data.options) });
    } catch (error) {
      self.postMessage({ error: String((error && error.message) || error) });
    }
  };
`;

const failPool = () => {
  pool.broken = true;
  pool.queue.splice(0).forEach((job) => job.reject(new Error("Worker unavailable")));
};

const spawnWorker = () => {
  if (!pool.url) pool.url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
  const worker = new Worker(pool.url);
  worker.onmessage = ({ data }) => {
    const job = worker.job;
    worker.job = null;
    pool.idle.push(worker);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
    pumpPool();
  };
  worker.onerror = () => {
    const job = worker.job;
    worker.job = null;
    worker.terminate();
    pool.workers = pool.workers.filter((entry) => entry !== worker);
    if (job) job.reject(new Error("Worker failed"));
    failPool();
  };
  pool.workers.push(worker);
  return worker;
};

const pumpPool = () => {
  while (pool.queue.length && !pool.broken) {
    let worker = pool.idle.pop();
    if (!worker && pool.workers.length < pool.size) {
      try {
        worker = spawnWorker();
      } catch (error) {
        failPool();
        return;
      }
    }
    if (!worker) return;
    const job = pool.queue.shift();
    worker.job = job;
    worker.postMessage({ file: job.file, options: job.options });
  }
};

// Main-thread work runs one image at a time to keep memory in check.
let mainThreadChain = Promise.resolve();

const runCompression = async (file, options) => {
  if (!pool.broken) {
    try {
      return await new Promise((resolve, reject) => {
        pool.queue.push({ file, options, resolve, reject });
        pumpPool();
      });
    } catch (error) {
      // fall through to the main thread
    }
  }
  const run = mainThreadChain.then(() => compressOnMainThread(file, options));
  mainThreadChain = run.catch(() => {});
  return run;
};

const compressItem = async (item) => {
  if (item.status === "working") return;
  item.status = "working";
  item.note = "";
  updateCard(item);

  const selectedFormat = formatSelect.value;
  const targetBytes = targetSizeInput ? parseTargetSize(targetSizeInput.value, targetUnitSelect.value) : 0;
  const outputType = selectedFormat === "original" ? item.file.type || "image/jpeg" : selectedFormat;
  item.targetBytes = targetBytes;

  try {
    const result = await runCompression(item.file, {
      maxWidth: parseInt(maxWidthInput.value, 10) || 0,
      maxHeight: parseInt(maxHeightInput.value, 10) || 0,
      outputType,
      targetBytes,
      maxQuality: AUTO_MAX_QUALITY,
      preserve: PRESERVE_QUALITY,
    });
    // The file may have been removed while it was compressing.
    if (!state.items.includes(item)) return;

    const blob = result.keepOriginal ? item.file : result.blob;
    if (!blob) throw new Error("Compression failed");

    item.note = result.note || "";
    if (targetBytes > 0 && outputType === "image/png") {
      item.note = "PNG ignores quality";
    }
    if (result.resizedNote) {
      item.note = item.note ? `${item.note}, ${result.resizedNote}` : result.resizedNote;
    }

    if (item.outputUrl) {
      URL.revokeObjectURL(item.outputUrl);
    }

    item.outputBlob = blob;
    item.outputUrl = URL.createObjectURL(blob);
    item.outputSize = blob.size;
    if (targetBytes > 0 && item.outputSize > targetBytes) {
      item.note = item.note ? `${item.note}, target not reached` : "Target not reached";
    }
    item.status = "done";
    updateCard(item);
  } catch (error) {
    if (!state.items.includes(item)) return;
    item.status = "error";
    updateCard(item);
  }
};

const compressAll = async () => {
  if (state.isCompressing) {
    state.pendingRecompress = true;
    return;
  }
  state.isCompressing = true;
  await Promise.all(state.items.map((item) => compressItem(item)));
  state.isCompressing = false;
  if (state.pendingRecompress) {
    state.pendingRecompress = false;
    compressAll();
  }
};

const waitForIdle = () =>
  new Promise((resolve) => {
    const check = () => {
      if (!state.isCompressing) {
        resolve();
        return;
      }
      setTimeout(check, 120);
    };
    check();
  });

const downloadItem = (item) => {
  if (!item.outputBlob) return;
  const link = document.createElement("a");
  const extension = item.outputBlob.type.split("/")[1] || "jpg";
  const safeName = item.file.name.replace(/\.[^/.]+$/, "");
  link.href = item.outputUrl;
  link.download = `${safeName}-compressed.${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

const downloadZip = async () => {
  if (!window.JSZip) {
    alert("ZIP library failed to load.");
    return;
  }
  if (!state.items.length) return;
  await compressAll();
  await waitForIdle();
  const zip = new JSZip();
  state.items.forEach((item) => {
    if (!item.outputBlob) return;
    const extension = item.outputBlob.type.split("/")[1] || "jpg";
    const safeName = item.file.name.replace(/\.[^/.]+$/, "");
    zip.file(`${safeName}-compressed.${extension}`, item.outputBlob);
  });
  const blob = await zip.generateAsync({ type: "blob" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "compressed-images.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
};

// One file downloads directly; several are bundled into a ZIP.
const downloadAll = async () => {
  if (state.items.length !== 1) {
    await downloadZip();
    return;
  }
  const [item] = state.items;
  if (!item.outputBlob) {
    await compressAll();
    await waitForIdle();
  }
  downloadItem(item);
};

const removeItem = (item) => {
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
  state.items = state.items.filter((entry) => entry.id !== item.id);
  const card = resultsList.querySelector(`[data-id="${item.id}"]`);
  if (card) card.remove();
  updateCount();
  renderEmpty();
};

const clearAll = () => {
  if (recompressTimer) {
    clearTimeout(recompressTimer);
    recompressTimer = null;
  }
  state.items.forEach((item) => {
    if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
    if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
  });
  state.items = [];
  updateCount();
  renderEmpty();
};

const scheduleRecompress = () => {
  if (!state.items.length) return;
  if (recompressTimer) clearTimeout(recompressTimer);
  recompressTimer = setTimeout(() => {
    compressAll();
  }, 350);
};

const saveSettings = () => {
  const settings = {
    format: formatSelect.value,
    targetSize: targetSizeInput ? targetSizeInput.value : "",
    targetUnit: targetUnitSelect ? targetUnitSelect.value : "",
    maxWidth: maxWidthInput.value,
    maxHeight: maxHeightInput.value,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
};

const applyDensity = (density) => {
  const mode = density === "compact" ? "compact" : "comfort";
  resultsList.classList.toggle("is-compact", mode === "compact");
  if (densityToggle) {
    densityToggle.setAttribute("aria-pressed", mode === "compact");
  }
  if (densityLabel) {
    densityLabel.textContent = mode === "compact" ? "Compact" : "Comfort";
  }
  localStorage.setItem(DENSITY_KEY, mode);
};

const loadDensity = () => {
  const saved = localStorage.getItem(DENSITY_KEY) || "comfort";
  applyDensity(saved);
};

const loadSettings = () => {
  const raw = localStorage.getItem(SETTINGS_KEY);
  if (!raw) return;
  try {
    const settings = JSON.parse(raw);
    if (settings.format && !formatSelect.disabled) formatSelect.value = settings.format;
    if (settings.targetSize && targetSizeInput) targetSizeInput.value = settings.targetSize;
    if (settings.targetUnit && targetUnitSelect) targetUnitSelect.value = settings.targetUnit;
    if (settings.maxWidth) maxWidthInput.value = settings.maxWidth;
    if (settings.maxHeight) maxHeightInput.value = settings.maxHeight;
  } catch (error) {
    // ignore invalid settings
  }
};

formatSelect.addEventListener("change", () => {
  scheduleRecompress();
  saveSettings();
});

if (targetSizeInput) {
  targetSizeInput.addEventListener("input", () => {
    scheduleRecompress();
    saveSettings();
  });
}

if (targetUnitSelect) {
  targetUnitSelect.addEventListener("change", () => {
    scheduleRecompress();
    saveSettings();
  });
}

maxWidthInput.addEventListener("input", () => {
  scheduleRecompress();
  saveSettings();
});

maxHeightInput.addEventListener("input", () => {
  scheduleRecompress();
  saveSettings();
});

fileInput.addEventListener("change", (event) => {
  addFiles(event.target.files);
  event.target.value = "";
});

dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("is-dragging");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("is-dragging");
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("is-dragging");
  if (event.dataTransfer?.files) {
    addFiles(event.dataTransfer.files);
  }
});

if (densityToggle) {
  densityToggle.addEventListener("click", () => {
    const isCompact = resultsList.classList.contains("is-compact");
    applyDensity(isCompact ? "comfort" : "compact");
  });
}

resultsList.addEventListener("click", (event) => {
  const emptyBtn = event.target.closest(".empty-upload");
  if (emptyBtn) {
    fileInput.click();
    return;
  }
  const actionButton = event.target.closest("button");
  if (!actionButton) return;
  const card = actionButton.closest(".result-card");
  if (!card) return;
  const item = state.items.find((entry) => entry.id === card.dataset.id);
  if (!item) return;

  const action = actionButton.dataset.action;
  if (action === "compress") {
    compressItem(item);
  }
  if (action === "download") {
    downloadItem(item);
  }
  if (action === "remove") {
    removeItem(item);
  }
});

compressAllBtn.addEventListener("click", () => {
  compressAll();
});

if (compressAllBtnMobile) {
  compressAllBtnMobile.addEventListener("click", () => {
    compressAll();
  });
}

if (compressAllBtnResults) {
  compressAllBtnResults.addEventListener("click", () => {
    compressAll();
  });
}

if (downloadAllBtnResults) {
  downloadAllBtnResults.addEventListener("click", () => {
    downloadAll();
  });
}

downloadZipBtn.addEventListener("click", () => {
  downloadZip();
});

if (downloadZipBtnMobile) {
  downloadZipBtnMobile.addEventListener("click", () => {
    downloadZip();
  });
}

clearAllBtn.addEventListener("click", () => {
  clearAll();
});

if (clearAllBtnMobile) {
  clearAllBtnMobile.addEventListener("click", () => {
    clearAll();
  });
}

const warnIfFormatUnsupported = () => {
  if (!formatSelect.disabled) return;
  const type = formatSelect.value;
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  if (probe.toDataURL(type).startsWith(`data:${type}`)) return;
  const notice = document.createElement("div");
  notice.className = "hint";
  notice.textContent = "This browser can't create WebP files, so images will be saved in another format. Try a current version of Chrome, Edge, Firefox, or Safari.";
  dropzone.insertAdjacentElement("afterend", notice);
};

loadSettings();
loadDensity();
warnIfFormatUnsupported();
updateCount();
renderEmpty();
