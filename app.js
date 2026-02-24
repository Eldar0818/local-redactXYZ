/**
 * LocalRedact-XYZ — app.js  v2.1
 * 100% client-side PDF redaction engine.
 * Dependencies: PDF.js (rendering) · pdf-lib (modification)
 *
 * Coordinate model
 * ─────────────────
 * Redactions stored in PDF user-space points (origin = bottom-left).
 * PDF.js renders origin = top-left → Y must be flipped on conversion.
 *
 *   pdfH  = unscaled page height in PDF points
 *   pdfY  = pdfH - (canvasY / scale) - (canvasH_pts)
 *   canvasY = (pdfH - pdfY - pdfH_box) * scale
 */

'use strict';

/* ── PDF.js worker ── */
pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/* ════════════════════════════════════════════════════════════
   STATE
════════════════════════════════════════════════════════════ */
const state = {
  pdfJsDoc:      null,    // PDF.js document (rendering)
  originalBytes: null,    // Uint8Array — pristine copy, never mutated
  totalPages:    0,
  currentPage:   1,
  scale:         1.5,     // canvas render scale

  // Per-page cache: Map<pageNum, { pdfW, pdfH }> (unscaled PDF points)
  viewports: new Map(),

  // Redactions in PDF points (origin bottom-left)
  // Map<pageNum, Array<{x, y, w, h}>>
  redactions: new Map(),

  // Drawing
  isDrawing: false,
  startX:    0,
  startY:    0,
};

/* ════════════════════════════════════════════════════════════
   DOM REFS
════════════════════════════════════════════════════════════ */
const $ = id => document.getElementById(id);

const uploadSection    = $('uploadSection');
const editorSection    = $('editorSection');
const uploadArea       = $('uploadArea');
const fileInput        = $('fileInput');
const pdfCanvas        = $('pdfCanvas');
const overlayCanvas    = $('overlayCanvas');
const pageThumbs       = $('pageThumbs');
const pageCountEl      = $('pageCount');
const currentPageLbl   = $('currentPageLabel');
const totalPageLbl     = $('totalPageLabel');
const redactCountBadge = $('redactCountBadge');
const btnUndo          = $('btnUndo');
const btnClearPage     = $('btnClearPage');
const btnPrevPage      = $('btnPrevPage');
const btnNextPage      = $('btnNextPage');
const btnExport        = $('btnExport');
const btnUploadNew     = $('btnUploadNew');
const btnRemoveFile    = $('btnRemoveFile');
const progressWrap     = $('progressWrap');
const progressBar      = $('progressBar');
const progressLabel    = $('progressLabel');
const toast            = $('toast');

/* Download modal */
const modalOverlay  = $('modalOverlay');
const btnDownload   = $('btnDownload');
const btnModalClose = $('btnModalClose');

/* Introduction modal */
const introOverlay  = $('introOverlay');
const btnIntro      = $('btnIntro');
const btnIntroClose = $('btnIntroClose');
const btnIntroStart = $('btnIntroStart');

/* Remove-file confirm modal */
const removeOverlay    = $('removeOverlay');
const btnRemoveCancel  = $('btnRemoveCancel');
const btnRemoveConfirm = $('btnRemoveConfirm');

/* Canvas contexts */
const overlayCtx = overlayCanvas.getContext('2d');
const pdfCtx     = pdfCanvas.getContext('2d');

/* ════════════════════════════════════════════════════════════
   FOOTER YEAR
════════════════════════════════════════════════════════════ */
const footerYear = $('footerYear');
if (footerYear) footerYear.textContent = new Date().getFullYear();

/* ════════════════════════════════════════════════════════════
   TOAST
════════════════════════════════════════════════════════════ */
let toastTimer;
function showToast(msg, type = '') {
  clearTimeout(toastTimer);
  toast.textContent = msg;
  toast.className   = 'toast show' + (type ? ' ' + type : '');
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3200);
}

/* ════════════════════════════════════════════════════════════
   INTRODUCTION MODAL
════════════════════════════════════════════════════════════ */
function openIntro() {
  introOverlay.hidden = false;
  btnIntroClose.focus();
}

function closeIntro() {
  introOverlay.hidden = true;
}

btnIntro.addEventListener('click', openIntro);
btnIntroClose.addEventListener('click', closeIntro);
btnIntroStart.addEventListener('click', closeIntro);
introOverlay.addEventListener('click', e => { if (e.target === introOverlay) closeIntro(); });

/* ════════════════════════════════════════════════════════════
   REMOVE FILE MODAL
════════════════════════════════════════════════════════════ */
function openRemoveModal() {
  removeOverlay.hidden = false;
  btnRemoveCancel.focus();
}

function closeRemoveModal() {
  removeOverlay.hidden = true;
}

function doRemoveFile() {
  closeRemoveModal();

  /* Reset all state */
  state.pdfJsDoc      = null;
  state.originalBytes = null;
  state.totalPages    = 0;
  state.currentPage   = 1;
  state.viewports.clear();
  state.redactions.clear();
  state.isDrawing = false;

  /* Revoke any lingering blob URL */
  if (btnDownload._prevUrl) {
    URL.revokeObjectURL(btnDownload._prevUrl);
    btnDownload._prevUrl = null;
    btnDownload.href     = '#';
  }

  /* Clear canvases */
  pdfCtx.clearRect(0, 0, pdfCanvas.width, pdfCanvas.height);
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  /* Switch back to upload view */
  editorSection.hidden = true;
  uploadSection.style.display = '';
  uploadSection.hidden = false;

  /* Reset file input so same file can be re-uploaded */
  fileInput.value = '';

  /* Reset progress / modals */
  progressWrap.hidden = true;
  setProgress(0, '');
  modalOverlay.hidden = true;

  showToast('File removed. Upload a new PDF to start over.');
}

btnRemoveFile.addEventListener('click', openRemoveModal);
btnRemoveCancel.addEventListener('click', closeRemoveModal);
btnRemoveConfirm.addEventListener('click', doRemoveFile);
removeOverlay.addEventListener('click', e => { if (e.target === removeOverlay) closeRemoveModal(); });

/* ════════════════════════════════════════════════════════════
   FILE LOADING
════════════════════════════════════════════════════════════ */
uploadArea.addEventListener('click', () => fileInput.click());

uploadArea.addEventListener('dragover', e => {
  e.preventDefault();
  uploadArea.classList.add('drag-over');
});

uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('drag-over'));

uploadArea.addEventListener('drop', e => {
  e.preventDefault();
  uploadArea.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) loadFile(file);
});

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
  fileInput.value = '';
});

/* "New File" button in sidebar — just triggers a new upload (no confirm needed,
   it replaces the current file but redactions are reset by loadFile) */
btnUploadNew.addEventListener('click', () => fileInput.click());

async function loadFile(file) {
  if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
    showToast('Please upload a valid PDF file.', 'error');
    return;
  }

  try {
    const arrayBuffer = await file.arrayBuffer();

    /* Keep a pristine, owned copy — slice(0) owns the buffer */
    state.originalBytes = new Uint8Array(arrayBuffer.slice(0));
    state.redactions.clear();
    state.viewports.clear();
    state.currentPage = 1;

    /* Give PDF.js its own copy so it doesn't detach state.originalBytes */
    state.pdfJsDoc = await pdfjsLib.getDocument({
      data: state.originalBytes.slice(0),
    }).promise;

    state.totalPages = state.pdfJsDoc.numPages;

    /* Pre-cache all page dimensions at scale=1 (raw PDF points) */
    for (let i = 1; i <= state.totalPages; i++) {
      const page = await state.pdfJsDoc.getPage(i);
      const vp   = page.getViewport({ scale: 1 });
      state.viewports.set(i, { pdfW: vp.width, pdfH: vp.height });
    }

    /* Switch UI to editor */
    uploadSection.style.display = 'none';
    editorSection.hidden = false;

    pageCountEl.textContent  = state.totalPages;
    totalPageLbl.textContent = state.totalPages;

    buildThumbnails();
    await renderPage(state.currentPage);
    updateUI();

  } catch (err) {
    console.error('[LocalRedact-XYZ] loadFile error:', err);
    showToast('Could not open PDF: ' + (err.message || 'Unknown error'), 'error');
  }
}

/* ════════════════════════════════════════════════════════════
   THUMBNAILS
════════════════════════════════════════════════════════════ */
async function buildThumbnails() {
  pageThumbs.innerHTML = '';
  for (let i = 1; i <= state.totalPages; i++) {
    const item = document.createElement('div');
    item.className    = 'thumb-item' + (i === 1 ? ' active' : '');
    item.dataset.page = i;
    item.setAttribute('role', 'listitem');

    const tc = document.createElement('canvas');
    item.appendChild(tc);

    const lbl = document.createElement('span');
    lbl.className   = 'thumb-label';
    lbl.textContent = i;
    item.appendChild(lbl);

    item.addEventListener('click', () => goToPage(i));
    pageThumbs.appendChild(item);

    renderThumbnail(i, tc); // fire-and-forget
  }
}

async function renderThumbnail(pageNum, canvas) {
  try {
    const page = await state.pdfJsDoc.getPage(pageNum);
    const vp   = page.getViewport({ scale: 0.25 });
    canvas.width  = vp.width;
    canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  } catch (_) { /* silent */ }
}

function updateThumbBadges() {
  pageThumbs.querySelectorAll('.thumb-item').forEach(item => {
    const p   = parseInt(item.dataset.page, 10);
    const old = item.querySelector('.thumb-badge');
    if (old) old.remove();
    const rects = state.redactions.get(p);
    if (rects && rects.length > 0) {
      const badge       = document.createElement('span');
      badge.className   = 'thumb-badge';
      badge.textContent = rects.length;
      item.appendChild(badge);
    }
  });
}

/* ════════════════════════════════════════════════════════════
   PAGE RENDERING
════════════════════════════════════════════════════════════ */
let activeRenderTask = null;

async function renderPage(pageNum) {
  if (activeRenderTask) {
    try { activeRenderTask.cancel(); } catch (_) {}
    activeRenderTask = null;
  }

  const page = await state.pdfJsDoc.getPage(pageNum);
  const vp   = page.getViewport({ scale: state.scale });

  pdfCanvas.width      = vp.width;
  pdfCanvas.height     = vp.height;
  overlayCanvas.width  = vp.width;
  overlayCanvas.height = vp.height;

  activeRenderTask = page.render({ canvasContext: pdfCtx, viewport: vp });
  try {
    await activeRenderTask.promise;
  } catch (e) {
    if (e.name !== 'RenderingCancelledException') console.error(e);
    return;
  }
  activeRenderTask = null;
  redrawOverlay();
}

/* ════════════════════════════════════════════════════════════
   COORDINATE CONVERSION
   PDF origin = bottom-left · Canvas origin = top-left
════════════════════════════════════════════════════════════ */
function getPagePdfH(pageNum) {
  const vp = state.viewports.get(pageNum);
  return vp ? vp.pdfH : (overlayCanvas.height / state.scale);
}

function canvasToPdf(cx, cy, cw, ch, pageNum) {
  const s    = state.scale;
  const pdfH = getPagePdfH(pageNum);
  const ph   = ch / s;
  return { x: cx / s, y: pdfH - (cy / s) - ph, w: cw / s, h: ph };
}

function pdfToCanvas(px, py, pw, ph, pageNum) {
  const s    = state.scale;
  const pdfH = getPagePdfH(pageNum);
  return { cx: px * s, cy: (pdfH - py - ph) * s, cw: pw * s, ch: ph * s };
}

/* ════════════════════════════════════════════════════════════
   OVERLAY DRAWING
════════════════════════════════════════════════════════════ */
function redrawOverlay() {
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  const rects = state.redactions.get(state.currentPage) || [];
  overlayCtx.fillStyle = '#000000';
  rects.forEach(r => {
    const { cx, cy, cw, ch } = pdfToCanvas(r.x, r.y, r.w, r.h, state.currentPage);
    overlayCtx.fillRect(cx, cy, cw, ch);
  });
}

/* ════════════════════════════════════════════════════════════
   MOUSE / TOUCH INPUT
════════════════════════════════════════════════════════════ */
function getEventCanvasPos(e) {
  const rect   = overlayCanvas.getBoundingClientRect();
  const scaleX = overlayCanvas.width  / rect.width;
  const scaleY = overlayCanvas.height / rect.height;
  const clientX = (e.clientX !== undefined) ? e.clientX : (e.touches?.[0]?.clientX ?? 0);
  const clientY = (e.clientY !== undefined) ? e.clientY : (e.touches?.[0]?.clientY ?? 0);
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top)  * scaleY,
  };
}

function drawLiveBox(x, y, w, h) {
  overlayCtx.save();
  overlayCtx.strokeStyle = '#FFD700';
  overlayCtx.lineWidth   = 2;
  overlayCtx.setLineDash([6, 3]);
  overlayCtx.strokeRect(x, y, w, h);
  overlayCtx.fillStyle = 'rgba(255,215,0,0.08)';
  overlayCtx.fillRect(x, y, w, h);
  overlayCtx.restore();
}

function commitBox(canvasX, canvasY, canvasW, canvasH) {
  if (canvasW < 4 || canvasH < 4) { redrawOverlay(); return; }
  const rect = canvasToPdf(canvasX, canvasY, canvasW, canvasH, state.currentPage);
  if (!state.redactions.has(state.currentPage)) state.redactions.set(state.currentPage, []);
  state.redactions.get(state.currentPage).push(rect);
  redrawOverlay();
  updateUI();
  updateThumbBadges();
  showToast(`Redaction added — page ${state.currentPage}`);
  $('canvasHint').classList.add('hidden');
}

/* Mouse */
overlayCanvas.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  const pos = getEventCanvasPos(e);
  state.isDrawing = true;
  state.startX    = pos.x;
  state.startY    = pos.y;
});

overlayCanvas.addEventListener('mousemove', e => {
  if (!state.isDrawing) return;
  const pos = getEventCanvasPos(e);
  redrawOverlay();
  drawLiveBox(
    Math.min(state.startX, pos.x), Math.min(state.startY, pos.y),
    Math.abs(pos.x - state.startX), Math.abs(pos.y - state.startY),
  );
});

overlayCanvas.addEventListener('mouseup', e => {
  if (!state.isDrawing) return;
  state.isDrawing = false;
  const pos = getEventCanvasPos(e);
  commitBox(
    Math.min(state.startX, pos.x), Math.min(state.startY, pos.y),
    Math.abs(pos.x - state.startX), Math.abs(pos.y - state.startY),
  );
});

overlayCanvas.addEventListener('mouseleave', () => {
  if (state.isDrawing) { state.isDrawing = false; redrawOverlay(); }
});

/* Touch */
overlayCanvas.addEventListener('touchstart', e => {
  e.preventDefault();
  const pos = getEventCanvasPos(e);
  state.isDrawing = true;
  state.startX    = pos.x;
  state.startY    = pos.y;
}, { passive: false });

overlayCanvas.addEventListener('touchmove', e => {
  e.preventDefault();
  if (!state.isDrawing) return;
  const pos = getEventCanvasPos(e);
  redrawOverlay();
  drawLiveBox(
    Math.min(state.startX, pos.x), Math.min(state.startY, pos.y),
    Math.abs(pos.x - state.startX), Math.abs(pos.y - state.startY),
  );
}, { passive: false });

overlayCanvas.addEventListener('touchend', e => {
  if (!state.isDrawing) return;
  state.isDrawing = false;
  const touch  = e.changedTouches[0];
  const rect   = overlayCanvas.getBoundingClientRect();
  const scaleX = overlayCanvas.width  / rect.width;
  const scaleY = overlayCanvas.height / rect.height;
  const posX   = (touch.clientX - rect.left) * scaleX;
  const posY   = (touch.clientY - rect.top)  * scaleY;
  commitBox(
    Math.min(state.startX, posX), Math.min(state.startY, posY),
    Math.abs(posX - state.startX), Math.abs(posY - state.startY),
  );
}, { passive: false });

/* ════════════════════════════════════════════════════════════
   NAVIGATION
════════════════════════════════════════════════════════════ */
async function goToPage(pageNum) {
  if (pageNum < 1 || pageNum > state.totalPages) return;
  state.currentPage = pageNum;
  await renderPage(pageNum);
  updateUI();

  pageThumbs.querySelectorAll('.thumb-item').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.page, 10) === pageNum);
  });

  const activeThumb = pageThumbs.querySelector('.thumb-item.active');
  if (activeThumb) activeThumb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

btnPrevPage.addEventListener('click', () => goToPage(state.currentPage - 1));
btnNextPage.addEventListener('click', () => goToPage(state.currentPage + 1));

document.addEventListener('keydown', e => {
  if (editorSection.hidden) return;

  /* Don't intercept when typing in an input or textarea */
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

  /* Don't intercept when a modal is open */
  if (!introOverlay.hidden || !removeOverlay.hidden || !modalOverlay.hidden) {
    if (e.key === 'Escape') {
      closeIntro();
      closeRemoveModal();
    }
    return;
  }

  if (e.key === 'ArrowLeft'  || e.key === 'PageUp')    goToPage(state.currentPage - 1);
  if (e.key === 'ArrowRight' || e.key === 'PageDown')   goToPage(state.currentPage + 1);
  if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undoLast(); }
  if (e.key === 'Escape') { /* nothing to close */ }
});

/* ════════════════════════════════════════════════════════════
   TOOL BUTTONS
════════════════════════════════════════════════════════════ */
function undoLast() {
  const rects = state.redactions.get(state.currentPage);
  if (!rects || rects.length === 0) { showToast('Nothing to undo.', 'error'); return; }
  rects.pop();
  redrawOverlay();
  updateUI();
  updateThumbBadges();
  showToast('Undo: last redaction removed.');
}

btnUndo.addEventListener('click', undoLast);

btnClearPage.addEventListener('click', () => {
  const rects = state.redactions.get(state.currentPage);
  if (!rects || rects.length === 0) { showToast('No redactions on this page.', 'error'); return; }
  if (!confirm(`Clear all ${rects.length} redaction(s) on page ${state.currentPage}?`)) return;
  state.redactions.set(state.currentPage, []);
  redrawOverlay();
  updateUI();
  updateThumbBadges();
  showToast(`Page ${state.currentPage} cleared.`);
});

/* ════════════════════════════════════════════════════════════
   UI STATE
════════════════════════════════════════════════════════════ */
function getTotalRedactions() {
  let n = 0;
  state.redactions.forEach(arr => { n += arr.length; });
  return n;
}

function updateUI() {
  currentPageLbl.textContent = state.currentPage;
  totalPageLbl.textContent   = state.totalPages;
  btnPrevPage.disabled = state.currentPage <= 1;
  btnNextPage.disabled = state.currentPage >= state.totalPages;
  const n = getTotalRedactions();
  redactCountBadge.textContent = `${n} redaction${n !== 1 ? 's' : ''}`;
  btnExport.disabled = n === 0;
}

function setProgress(pct, label) {
  progressBar.style.width   = Math.min(100, pct) + '%';
  progressLabel.textContent = label;
}

/* ════════════════════════════════════════════════════════════
   EXPORT — apply redactions with pdf-lib and download
════════════════════════════════════════════════════════════ */
btnExport.addEventListener('click', applyAndExport);

async function applyAndExport() {
  if (getTotalRedactions() === 0) {
    showToast('Add at least one redaction box first.', 'error');
    return;
  }

  btnExport.disabled  = true;
  progressWrap.hidden = false;
  setProgress(5, 'Loading PDF…');

  try {
    /* Always slice originalBytes — gives pdf-lib an un-detached buffer */
    const freshBytes = state.originalBytes.slice(0);

    /* ignoreEncryption:true avoids false-positive parse errors */
    const pdfDoc = await PDFLib.PDFDocument.load(freshBytes, {
      ignoreEncryption: true,
    });

    const pages     = pdfDoc.getPages();
    const pageCount = pages.length;

    setProgress(15, 'Applying redactions…');

    let processed = 0;
    for (const [pageNum, rects] of state.redactions) {
      if (!rects || rects.length === 0) continue;

      const page = pages[pageNum - 1];
      if (!page) continue;

      /* Use cached viewport for this specific page */
      const cached = state.viewports.get(pageNum);
      const pdfH   = cached ? cached.pdfH : page.getHeight();
      const pdfW   = cached ? cached.pdfW : page.getWidth();

      rects.forEach(r => {
        /* Clamp to page bounds to avoid malformed rectangles */
        const x = Math.max(0, r.x);
        const y = Math.max(0, r.y);
        const w = Math.min(r.w, pdfW - x);
        const h = Math.min(r.h, pdfH - y);
        if (w <= 0 || h <= 0) return;

        page.drawRectangle({
          x, y, width: w, height: h,
          color:   PDFLib.rgb(0, 0, 0),
          opacity: 1,
        });
      });

      processed++;
      setProgress(15 + (processed / pageCount) * 65,
        `Redacting page ${pageNum} of ${pageCount}…`);
    }

    setProgress(82, 'Saving PDF…');

    const pdfBytes = await pdfDoc.save({ objectsPerTick: 50 });

    setProgress(97, 'Creating download link…');

    if (btnDownload._prevUrl) {
      URL.revokeObjectURL(btnDownload._prevUrl);
    }
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url  = URL.createObjectURL(blob);
    btnDownload._prevUrl = url;
    btnDownload.href     = url;
    btnDownload.download = 'redacted.pdf';

    setProgress(100, 'Done!');

    setTimeout(() => {
      progressWrap.hidden = true;
      setProgress(0, '');
      modalOverlay.hidden = false;
    }, 400);

  } catch (err) {
    console.error('[LocalRedact-XYZ] Export error:', err);
    showToast('Export failed: ' + (err.message || 'Unknown error'), 'error');
    progressWrap.hidden = true;
    btnExport.disabled  = false;
  }
}

/* ════════════════════════════════════════════════════════════
   DOWNLOAD MODAL
════════════════════════════════════════════════════════════ */
function closeDownloadModal() {
  modalOverlay.hidden = true;
  btnExport.disabled  = getTotalRedactions() === 0;
}

btnModalClose.addEventListener('click', closeDownloadModal);
modalOverlay.addEventListener('click', e => {
  if (e.target === modalOverlay) closeDownloadModal();
});

/* ════════════════════════════════════════════════════════════
   UNLOAD GUARD
════════════════════════════════════════════════════════════ */
window.addEventListener('beforeunload', e => {
  if (getTotalRedactions() > 0 && !editorSection.hidden) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ════════════════════════════════════════════════════════════
   INIT
════════════════════════════════════════════════════════════ */
console.log(
  '%c🔒 LocalRedact-XYZ v2 — 100% client-side. Nothing leaves your device.',
  'color:#FFD700;font-weight:700;font-size:13px;background:#111;padding:4px 10px;border-radius:4px;'
);
