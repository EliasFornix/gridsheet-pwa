import {
  colIndexToLetter,
  toCellId,
  parseCellId,
  getSelectionBounds,
  formatSelectionLabel
} from './coordinates.js';
import { SpreadsheetEngine } from './engine.js';

const ROWS = 100;
const COLS = 52; // Colonne A..AZ
const STORAGE_KEY = 'mini_sheet_pwa_excel_v4';

const engine = new SpreadsheetEngine(ROWS, COLS);
const cellStyles = new Map(); // cellId -> { bold, italic, underline, bg, color, align, numFmt }

let anchorCell = { row: 0, col: 0 };
let focusCell = { row: 0, col: 0 };
let isDraggingSelection = false;
let isEditingInline = false;
let clipboard = null; // { mode: 'copy'|'cut', cells: [{ dRow, dCol, raw, style, srcId }] }

// Cronologia Undo / Redo
let historyStack = [];
let historyIndex = -1;

function serializeState() {
  return JSON.stringify({
    raw: Object.fromEntries(engine.rawValues),
    styles: Object.fromEntries(cellStyles)
  });
}

function saveHistoryState() {
  const snapshot = serializeState();
  if (historyIndex >= 0 && historyStack[historyIndex] === snapshot) return;
  if (historyIndex < historyStack.length - 1) {
    historyStack = historyStack.slice(0, historyIndex + 1);
  }
  historyStack.push(snapshot);
  if (historyStack.length > 50) historyStack.shift();
  else historyIndex++;
}

function restoreState(snapshot) {
  const parsed = JSON.parse(snapshot);
  engine.rawValues.clear();
  cellStyles.clear();
  for (const [k, v] of Object.entries(parsed.raw || {})) engine.rawValues.set(k, v);
  for (const [k, v] of Object.entries(parsed.styles || {})) cellStyles.set(k, v);
  engine.recalculateAll();
  saveToStorage();
  updateRibbonAndStats();
  renderViewport();
}

function performUndo() {
  if (historyIndex > 0) {
    historyIndex--;
    restoreState(historyStack[historyIndex]);
  }
}

function performRedo() {
  if (historyIndex < historyStack.length - 1) {
    historyIndex++;
    restoreState(historyStack[historyIndex]);
  }
}

// Elementi DOM
const viewport = document.getElementById('grid-viewport');
const spacer = document.getElementById('grid-spacer');
const canvas = document.getElementById('grid-canvas');
const formulaBar = document.getElementById('formula-bar');
const activeCellLabel = document.getElementById('active-cell-label');
const quickStats = document.getElementById('quick-stats');
const statusMsg = document.getElementById('status-msg');

function getDimensions() {
  const isMobile = window.innerWidth <= 576;
  return {
    cellW: isMobile ? 85 : 105,
    cellH: 26,
    headerW: isMobile ? 36 : 46,
    headerH: 26
  };
}

function updateSpacerSize() {
  const { cellW, cellH, headerW, headerH } = getDimensions();
  spacer.style.width = `${headerW + COLS * cellW}px`;
  spacer.style.height = `${headerH + ROWS * cellH}px`;
}

function saveToStorage() {
  localStorage.setItem(STORAGE_KEY, serializeState());
  statusMsg.textContent = `Salvato (${new Date().toLocaleTimeString('it-IT')})`;
}

function loadFromStorage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      for (const [k, v] of Object.entries(parsed.raw || {})) engine.rawValues.set(k, v);
      for (const [k, v] of Object.entries(parsed.styles || {})) cellStyles.set(k, v);
      engine.recalculateAll();
    }
  } catch (e) {
    console.warn('Errore caricamento storage:', e);
  }
  saveHistoryState();
}

function formatDisplayValue(val, style) {
  if (val === '' || val === null || val === undefined) return '';
  if (typeof val === 'number' && style?.numFmt) {
    if (style.numFmt === 'currency') {
      return val.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
    }
    if (style.numFmt === 'percent') {
      return `${(val * 100).toFixed(1)}%`;
    }
  }
  return String(val);
}

function updateRibbonAndStats() {
  const activeId = toCellId(anchorCell.row, anchorCell.col);
  const st = cellStyles.get(activeId) || {};
  document.getElementById('btn-bold').classList.toggle('active', Boolean(st.bold));
  document.getElementById('btn-italic').classList.toggle('active', Boolean(st.italic));
  document.getElementById('btn-underline').classList.toggle('active', Boolean(st.underline));

  const bounds = getSelectionBounds(anchorCell, focusCell);
  let numCount = 0;
  let totalCount = 0;
  let sum = 0;

  for (let r = bounds.minRow; r <= bounds.maxRow; r++) {
    for (let c = bounds.minCol; c <= bounds.maxCol; c++) {
      const v = engine.getValue(toCellId(r, c));
      if (v !== '' && v !== null && v !== undefined) {
        totalCount++;
        if (typeof v === 'number') {
          numCount++;
          sum += v;
        }
      }
    }
  }

  if (totalCount > 1 && numCount > 0) {
    const avg = sum / numCount;
    quickStats.textContent = `Media: ${avg.toLocaleString('it-IT', { maximumFractionDigits: 2 })} | Conteggio: ${totalCount} | Somma: ${sum.toLocaleString('it-IT', { maximumFractionDigits: 2 })}`;
  } else {
    quickStats.textContent = `Pronto | Celle compilate: ${engine.rawValues.size}`;
  }
}

function renderViewport() {
  const { cellW, cellH, headerW, headerH } = getDimensions();
  const scrollTop = viewport.scrollTop;
  const scrollLeft = viewport.scrollLeft;
  const viewW = Math.max(viewport.clientWidth, window.innerWidth);
  const viewH = Math.max(viewport.clientHeight, window.innerHeight - 130);

  const startRow = Math.max(0, Math.floor(scrollTop / cellH) - 2);
  const endRow = Math.min(ROWS - 1, Math.ceil((scrollTop + viewH) / cellH) + 4);
  const startCol = Math.max(0, Math.floor(scrollLeft / cellW) - 2);
  const endCol = Math.min(COLS - 1, Math.ceil((scrollLeft + viewW) / cellW) + 4);

  const bounds = getSelectionBounds(anchorCell, focusCell);
  const cutSet = new Set(clipboard?.mode === 'cut' ? clipboard.cells.map((c) => c.srcId) : []);

  const frag = document.createDocumentFragment();

  const corner = document.createElement('div');
  corner.className = 'grid-header-corner';
  corner.style.top = `${scrollTop}px`;
  corner.style.left = `${scrollLeft}px`;
  frag.appendChild(corner);

  for (let c = startCol; c <= endCol; c++) {
    const colHdr = document.createElement('div');
    const isHighlighted = c >= bounds.minCol && c <= bounds.maxCol;
    colHdr.className = 'grid-col-header' + (isHighlighted ? ' highlighted' : '');
    colHdr.textContent = colIndexToLetter(c);
    colHdr.style.top = `${scrollTop}px`;
    colHdr.style.left = `${headerW + c * cellW}px`;
    frag.appendChild(colHdr);
  }

  for (let r = startRow; r <= endRow; r++) {
    const rowHdr = document.createElement('div');
    const isHighlighted = r >= bounds.minRow && r <= bounds.maxRow;
    rowHdr.className = 'grid-row-header' + (isHighlighted ? ' highlighted' : '');
    rowHdr.textContent = r + 1;
    rowHdr.style.top = `${headerH + r * cellH}px`;
    rowHdr.style.left = `${scrollLeft}px`;
    frag.appendChild(rowHdr);
  }

  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const cellId = toCellId(r, c);
      const val = engine.getValue(cellId);
      const st = cellStyles.get(cellId) || {};
      const cell = document.createElement('div');

      const isAnchor = r === anchorCell.row && c === anchorCell.col;
      const inSel = r >= bounds.minRow && r <= bounds.maxRow && c >= bounds.minCol && c <= bounds.maxCol;

      let cls = 'grid-cell';
      if (isAnchor) cls += ' selected';
      else if (inSel) cls += ' in-selection';
      if (cutSet.has(cellId)) cls += ' cut-target';

      if (st.align) {
        cls += ` align-${st.align}`;
      } else if (typeof val === 'number') {
        cls += ' align-right';
      }

      if (typeof val === 'string' && val.startsWith('#')) {
        cls += ' cell-error';
      }

      cell.className = cls;
      cell.dataset.row = r;
      cell.dataset.col = c;
      cell.textContent = formatDisplayValue(val, st);
      cell.style.top = `${headerH + r * cellH}px`;
      cell.style.left = `${headerW + c * cellW}px`;

      if (st.bold) cell.style.fontWeight = '700';
      if (st.italic) cell.style.fontStyle = 'italic';
      if (st.underline) cell.style.textDecoration = 'underline';
      if (st.bg) cell.style.backgroundColor = st.bg;
      if (st.color) cell.style.color = st.color;

      frag.appendChild(cell);
    }
  }

  canvas.replaceChildren(frag);
}

function selectRange(newAnchor, newFocus = newAnchor, ensureVisible = true) {
  anchorCell = {
    row: Math.max(0, Math.min(ROWS - 1, newAnchor.row)),
    col: Math.max(0, Math.min(COLS - 1, newAnchor.col))
  };
  focusCell = {
    row: Math.max(0, Math.min(ROWS - 1, newFocus.row)),
    col: Math.max(0, Math.min(COLS - 1, newFocus.col))
  };

  const activeId = toCellId(anchorCell.row, anchorCell.col);
  activeCellLabel.textContent = formatSelectionLabel(anchorCell, focusCell);
  formulaBar.value = engine.getRaw(activeId);

  if (ensureVisible) {
    const { cellW, cellH, headerW, headerH } = getDimensions();
    const cellTop = headerH + focusCell.row * cellH;
    const cellLeft = headerW + focusCell.col * cellW;
    if (cellTop < viewport.scrollTop + headerH) {
      viewport.scrollTop = cellTop - headerH;
    } else if (cellTop + cellH > viewport.scrollTop + viewport.clientHeight) {
      viewport.scrollTop = cellTop + cellH - viewport.clientHeight;
    }
    if (cellLeft < viewport.scrollLeft + headerW) {
      viewport.scrollLeft = cellLeft - headerW;
    } else if (cellLeft + cellW > viewport.scrollLeft + viewport.clientWidth) {
      viewport.scrollLeft = cellLeft + cellW - viewport.clientWidth;
    }
  }

  updateRibbonAndStats();
  renderViewport();
}

function commitCellValue(row, col, rawValue) {
  const cellId = toCellId(row, col);
  engine.setCell(cellId, rawValue);
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  renderViewport();
}

function openInlineEditor(initialValue = null, selectInsideParens = false) {
  if (isEditingInline) return;
  isEditingInline = true;

  const { cellW, cellH, headerW, headerH } = getDimensions();
  const cellId = toCellId(anchorCell.row, anchorCell.col);
  const input = document.createElement('input');
  input.id = 'inline-editor';
  input.type = 'text';
  input.value = initialValue !== null ? initialValue : engine.getRaw(cellId);
  input.style.top = `${headerH + anchorCell.row * cellH}px`;
  input.style.left = `${headerW + anchorCell.col * cellW}px`;

  viewport.appendChild(input);
  formulaBar.value = input.value;
  input.focus();

  if (selectInsideParens) {
    const openIdx = input.value.indexOf('(');
    const closeIdx = input.value.lastIndexOf(')');
    if (openIdx !== -1 && closeIdx > openIdx + 1) {
      input.setSelectionRange(openIdx + 1, closeIdx);
    }
  } else if (initialValue === null) {
    input.select();
  }

  input.addEventListener('input', () => {
    formulaBar.value = input.value;
  });

  const finish = (save, moveRow = 0, moveCol = 0) => {
    if (!isEditingInline) return;
    isEditingInline = false;
    const val = input.value;
    input.remove();
    if (save) {
      commitCellValue(anchorCell.row, anchorCell.col, val);
    }
    selectRange({
      row: anchorCell.row + moveRow,
      col: anchorCell.col + moveCol
    });
    viewport.focus();
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true, 1, 0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      finish(true, 0, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false, 0, 0);
    }
  });

  input.addEventListener('blur', (e) => {
    // Se l'utente clicca sulla barra della formula, non chiudere ancora
    if (e.relatedTarget === formulaBar) {
      isEditingInline = false;
      input.remove();
      return;
    }
    finish(true, 0, 0);
  });
}

// ==========================================
// INSERIMENTO FORMULE DAL MENU A TENDINA
// ==========================================
document.querySelectorAll('.fn-insert-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const template = btn.dataset.template;
    // Aspetta 60ms che Bootstrap finisca di chiudere il dropdown e rilasciare il focus
    setTimeout(() => {
      openInlineEditor(template, true);
    }, 60);
  });
});

// ==========================================
// FUNZIONI GENERALI DEL RIBBON (EXCEL)
// ==========================================
document.getElementById('btn-undo').addEventListener('click', () => {
  performUndo();
  viewport.focus();
});

document.getElementById('btn-redo').addEventListener('click', () => {
  performRedo();
  viewport.focus();
});

function captureClipboard(mode) {
  const bounds = getSelectionBounds(anchorCell, focusCell);
  const cells = [];
  for (let r = bounds.minRow; r <= bounds.maxRow; r++) {
    for (let c = bounds.minCol; c <= bounds.maxCol; c++) {
      const srcId = toCellId(r, c);
      cells.push({
        dRow: r - bounds.minRow,
        dCol: c - bounds.minCol,
        raw: engine.getRaw(srcId),
        style: cellStyles.get(srcId) ? { ...cellStyles.get(srcId) } : null,
        srcId
      });
    }
  }
  clipboard = { mode, cells };
  statusMsg.textContent = `${mode === 'cut' ? 'Tagliate' : 'Copiate'} ${cells.length} celle`;
  renderViewport();
}

document.getElementById('btn-copy').addEventListener('click', () => {
  captureClipboard('copy');
  viewport.focus();
});

document.getElementById('btn-cut').addEventListener('click', () => {
  captureClipboard('cut');
  viewport.focus();
});

document.getElementById('btn-paste').addEventListener('click', () => {
  if (!clipboard || !clipboard.cells.length) return;
  if (clipboard.mode === 'cut') {
    for (const item of clipboard.cells) {
      engine.setCell(item.srcId, '');
      cellStyles.delete(item.srcId);
    }
  }
  for (const item of clipboard.cells) {
    const targetRow = anchorCell.row + item.dRow;
    const targetCol = anchorCell.col + item.dCol;
    if (targetRow < ROWS && targetCol < COLS) {
      const targetId = toCellId(targetRow, targetCol);
      engine.setCell(targetId, item.raw);
      if (item.style) cellStyles.set(targetId, { ...item.style });
      else cellStyles.delete(targetId);
    }
  }
  if (clipboard.mode === 'cut') clipboard = null;
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  renderViewport();
  viewport.focus();
});

function applyStyleToSelection(updater) {
  const bounds = getSelectionBounds(anchorCell, focusCell);
  for (let r = bounds.minRow; r <= bounds.maxRow; r++) {
    for (let c = bounds.minCol; c <= bounds.maxCol; c++) {
      const id = toCellId(r, c);
      const current = cellStyles.get(id) || {};
      const updated = updater({ ...current });
      cellStyles.set(id, updated);
    }
  }
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  renderViewport();
  viewport.focus();
}

document.getElementById('btn-bold').addEventListener('click', () => {
  const first = cellStyles.get(toCellId(anchorCell.row, anchorCell.col)) || {};
  const nextVal = !first.bold;
  applyStyleToSelection((s) => ({ ...s, bold: nextVal }));
});

document.getElementById('btn-italic').addEventListener('click', () => {
  const first = cellStyles.get(toCellId(anchorCell.row, anchorCell.col)) || {};
  const nextVal = !first.italic;
  applyStyleToSelection((s) => ({ ...s, italic: nextVal }));
});

document.getElementById('btn-underline').addEventListener('click', () => {
  const first = cellStyles.get(toCellId(anchorCell.row, anchorCell.col)) || {};
  const nextVal = !first.underline;
  applyStyleToSelection((s) => ({ ...s, underline: nextVal }));
});

document.getElementById('input-bg-color').addEventListener('input', (e) => {
  applyStyleToSelection((s) => ({ ...s, bg: e.target.value }));
});

document.getElementById('input-text-color').addEventListener('input', (e) => {
  applyStyleToSelection((s) => ({ ...s, color: e.target.value }));
});

document.getElementById('btn-align-left').addEventListener('click', () => {
  applyStyleToSelection((s) => ({ ...s, align: 'left' }));
});

document.getElementById('btn-align-center').addEventListener('click', () => {
  applyStyleToSelection((s) => ({ ...s, align: 'center' }));
});

document.getElementById('btn-align-right').addEventListener('click', () => {
  applyStyleToSelection((s) => ({ ...s, align: 'right' }));
});

document.getElementById('btn-fmt-currency').addEventListener('click', () => {
  const first = cellStyles.get(toCellId(anchorCell.row, anchorCell.col)) || {};
  const nextFmt = first.numFmt === 'currency' ? null : 'currency';
  applyStyleToSelection((s) => ({ ...s, numFmt: nextFmt }));
});

document.getElementById('btn-fmt-percent').addEventListener('click', () => {
  const first = cellStyles.get(toCellId(anchorCell.row, anchorCell.col)) || {};
  const nextFmt = first.numFmt === 'percent' ? null : 'percent';
  applyStyleToSelection((s) => ({ ...s, numFmt: nextFmt }));
});

// Ordinamento Colonna A-Z / Z-A
function sortActiveColumn(ascending = true) {
  const col = anchorCell.col;
  const rowsData = [];
  for (let r = 0; r < ROWS; r++) {
    const id = toCellId(r, col);
    const raw = engine.getRaw(id);
    const val = engine.getValue(id);
    if (raw !== '') {
      rowsData.push({ raw, val, style: cellStyles.get(id) || null });
    }
  }
  rowsData.sort((a, b) => {
    if (typeof a.val === 'number' && typeof b.val === 'number') {
      return ascending ? a.val - b.val : b.val - a.val;
    }
    const strA = String(a.val).toLowerCase();
    const strB = String(b.val).toLowerCase();
    return ascending ? strA.localeCompare(strB) : strB.localeCompare(strA);
  });

  for (let r = 0; r < ROWS; r++) {
    const id = toCellId(r, col);
    if (r < rowsData.length) {
      engine.setCell(id, rowsData[r].raw);
      if (rowsData[r].style) cellStyles.set(id, rowsData[r].style);
      else cellStyles.delete(id);
    } else {
      engine.setCell(id, '');
      cellStyles.delete(id);
    }
  }
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  renderViewport();
  viewport.focus();
}

document.getElementById('btn-sort-asc').addEventListener('click', () => sortActiveColumn(true));
document.getElementById('btn-sort-desc').addEventListener('click', () => sortActiveColumn(false));

// Trova (Ctrl+F)
const findBar = document.getElementById('find-bar');
const findInput = document.getElementById('find-input');
const findResultMsg = document.getElementById('find-result-msg');

function toggleFindBar(show) {
  findBar.classList.toggle('d-none', !show);
  findBar.classList.toggle('d-flex', show);
  if (show) {
    findInput.focus();
    findInput.select();
  } else {
    viewport.focus();
  }
}

document.getElementById('btn-toggle-find').addEventListener('click', () => {
  toggleFindBar(findBar.classList.contains('d-none'));
});
document.getElementById('btn-close-find').addEventListener('click', () => toggleFindBar(false));

document.getElementById('btn-find-next').addEventListener('click', () => {
  const query = findInput.value.trim().toLowerCase();
  if (!query) return;
  const startFlat = anchorCell.row * COLS + anchorCell.col + 1;
  const total = ROWS * COLS;
  for (let i = 0; i < total; i++) {
    const idx = (startFlat + i) % total;
    const r = Math.floor(idx / COLS);
    const c = idx % COLS;
    const id = toCellId(r, c);
    const disp = String(engine.getValue(id)).toLowerCase();
    const raw = engine.getRaw(id).toLowerCase();
    if (disp.includes(query) || raw.includes(query)) {
      selectRange({ row: r, col: c });
      findResultMsg.textContent = `Trovato in ${id}`;
      return;
    }
  }
  findResultMsg.textContent = 'Nessuna corrispondenza';
});

findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('btn-find-next').click();
  } else if (e.key === 'Escape') {
    toggleFindBar(false);
  }
});

// ==========================================
// INTERAZIONE CON LA GRIGLIA (SELEZIONE & FORMULA CLICK)
// ==========================================
canvas.addEventListener('mousedown', (e) => {
  const cellEl = e.target.closest('.grid-cell');
  if (!cellEl) return;

  const r = Number(cellEl.dataset.row);
  const c = Number(cellEl.dataset.col);

  // Se l'utente sta scrivendo una formula (es. =SOMMA( ) e clicca su una cella, inserisci il riferimento!
  const activeEditor = document.getElementById('inline-editor');
  const editingEl = activeEditor || (document.activeElement === formulaBar ? formulaBar : null);
  if (editingEl && editingEl.value.startsWith('=')) {
    const val = editingEl.value;
    const selStart = editingEl.selectionStart ?? val.length;
    const before = val.slice(0, selStart);
    if (/[=(;+\-*/<>]$/.test(before.trim())) {
      e.preventDefault();
      const refId = toCellId(r, c);
      const after = val.slice(editingEl.selectionEnd ?? selStart);
      editingEl.value = before + refId + after;
      const newPos = before.length + refId.length;
      editingEl.setSelectionRange(newPos, newPos);
      formulaBar.value = editingEl.value;
      return;
    }
  }

  if (e.shiftKey) {
    selectRange(anchorCell, { row: r, col: c }, false);
  } else {
    isDraggingSelection = true;
    selectRange({ row: r, col: c }, { row: r, col: c }, false);
  }
});

canvas.addEventListener('mousemove', (e) => {
  if (!isDraggingSelection) return;
  const cellEl = e.target.closest('.grid-cell');
  if (!cellEl) return;
  const r = Number(cellEl.dataset.row);
  const c = Number(cellEl.dataset.col);
  if (r !== focusCell.row || c !== focusCell.col) {
    selectRange(anchorCell, { row: r, col: c }, false);
  }
});

window.addEventListener('mouseup', () => {
  isDraggingSelection = false;
});

canvas.addEventListener('dblclick', (e) => {
  if (e.target.closest('.grid-cell')) {
    openInlineEditor();
  }
});

// Barra della formula
formulaBar.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitCellValue(anchorCell.row, anchorCell.col, formulaBar.value);
    selectRange({ row: anchorCell.row + 1, col: anchorCell.col });
    viewport.focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    formulaBar.value = engine.getRaw(toCellId(anchorCell.row, anchorCell.col));
    viewport.focus();
  }
});

document.getElementById('btn-formula-confirm').addEventListener('click', () => {
  commitCellValue(anchorCell.row, anchorCell.col, formulaBar.value);
  viewport.focus();
});

document.getElementById('btn-formula-cancel').addEventListener('click', () => {
  formulaBar.value = engine.getRaw(toCellId(anchorCell.row, anchorCell.col));
  viewport.focus();
});

// Navigazione da tastiera sulla griglia
viewport.addEventListener('keydown', (e) => {
  if (isEditingInline) return;

  if (e.ctrlKey || e.metaKey) {
    const key = e.key.toLowerCase();
    if (key === 'z') { e.preventDefault(); performUndo(); return; }
    if (key === 'y') { e.preventDefault(); performRedo(); return; }
    if (key === 'c') { e.preventDefault(); document.getElementById('btn-copy').click(); return; }
    if (key === 'x') { e.preventDefault(); document.getElementById('btn-cut').click(); return; }
    if (key === 'v') { e.preventDefault(); document.getElementById('btn-paste').click(); return; }
    if (key === 'b') { e.preventDefault(); document.getElementById('btn-bold').click(); return; }
    if (key === 'i') { e.preventDefault(); document.getElementById('btn-italic').click(); return; }
    if (key === 'u') { e.preventDefault(); document.getElementById('btn-underline').click(); return; }
    if (key === 'f') { e.preventDefault(); toggleFindBar(true); return; }
  }

  switch (e.key) {
    case 'ArrowUp':
      e.preventDefault();
      if (e.shiftKey) selectRange(anchorCell, { row: focusCell.row - 1, col: focusCell.col });
      else selectRange({ row: anchorCell.row - 1, col: anchorCell.col });
      break;
    case 'ArrowDown':
      e.preventDefault();
      if (e.shiftKey) selectRange(anchorCell, { row: focusCell.row + 1, col: focusCell.col });
      else selectRange({ row: anchorCell.row + 1, col: anchorCell.col });
      break;
    case 'ArrowLeft':
      e.preventDefault();
      if (e.shiftKey) selectRange(anchorCell, { row: focusCell.row, col: focusCell.col - 1 });
      else selectRange({ row: anchorCell.row, col: anchorCell.col - 1 });
      break;
    case 'ArrowRight':
      e.preventDefault();
      if (e.shiftKey) selectRange(anchorCell, { row: focusCell.row, col: focusCell.col + 1 });
      else selectRange({ row: anchorCell.row, col: anchorCell.col + 1 });
      break;
    case 'Tab':
      e.preventDefault();
      selectRange({ row: anchorCell.row, col: anchorCell.col + (e.shiftKey ? -1 : 1) });
      break;
    case 'Enter':
      e.preventDefault();
      openInlineEditor();
      break;
    case 'Delete':
    case 'Backspace': {
      e.preventDefault();
      const bounds = getSelectionBounds(anchorCell, focusCell);
      for (let r = bounds.minRow; r <= bounds.maxRow; r++) {
        for (let c = bounds.minCol; c <= bounds.maxCol; c++) {
          engine.setCell(toCellId(r, c), '');
        }
      }
      formulaBar.value = '';
      saveHistoryState();
      saveToStorage();
      updateRibbonAndStats();
      renderViewport();
      break;
    }
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openInlineEditor(e.key);
      }
  }
});

// Scroll & Resize Observer per riempire sempre tutta la pagina
let ticking = false;
viewport.addEventListener('scroll', () => {
  if (!ticking) {
    requestAnimationFrame(() => {
      renderViewport();
      ticking = false;
    });
    ticking = true;
  }
});

const ro = new ResizeObserver(() => {
  updateSpacerSize();
  renderViewport();
});
ro.observe(viewport);

// Struttura Righe / Colonne
document.getElementById('btn-add-row').addEventListener('click', () => {
  engine.mutateStructure('row', anchorCell.row, 1);
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  selectRange(anchorCell);
});
document.getElementById('btn-del-row').addEventListener('click', () => {
  engine.mutateStructure('row', anchorCell.row, -1);
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  selectRange(anchorCell);
});
document.getElementById('btn-add-col').addEventListener('click', () => {
  engine.mutateStructure('col', anchorCell.col, 1);
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  selectRange(anchorCell);
});
document.getElementById('btn-del-col').addEventListener('click', () => {
  engine.mutateStructure('col', anchorCell.col, -1);
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  selectRange(anchorCell);
});

// Demo Completa (mostra tutte le funzioni richieste in azione!)
document.getElementById('btn-load-demo').addEventListener('click', () => {
  engine.rawValues.clear();
  cellStyles.clear();

  const demoData = {
    A1: 'Reparto', B1: 'Trimestre 1', C1: 'Trimestre 2', D1: 'Totale', E1: 'Stato Obiettivo',
    A2: 'Vendite', B2: '12500', C2: '14800', D2: '=SOMMA(B2:C2)', E2: '=SE(D2>=25000;"Raggiunto";"In Corso")',
    A3: 'Marketing', B3: '4200', C3: '5100', D3: '=SOMMA(B3:C3)', E3: '=SE(D3>=25000;"Raggiunto";"In Corso")',
    A4: 'Sviluppo', B4: '18000', C4: '19500', D4: '=SOMMA(B4:C4)', E4: '=SE(D4>=25000;"Raggiunto";"In Corso")',
    A5: 'Logistica', B5: '6300', C5: '5900', D5: '=SOMMA(B5:C5)', E5: '=SE(D5>=25000;"Raggiunto";"In Corso")',
    A7: 'TOTALE GENERALE', B7: '=SOMMA(B2:B5)', C7: '=SOMMA(C2:C5)', D7: '=SOMMA(D2:D5)',
    A8: 'MEDIA SPESA', B8: '=MEDIA(B2:B5)', C8: '=MEDIA(C2:C5)', D8: '=MEDIA(D2:D5)',
    A9: 'VALORE MASSIMO', B9: '=MAX(B2:B5)', C9: '=MAX(C2:C5)', D9: '=MAX(D2:D5)',
    A10: 'VALORE MINIMO', B10: '=MIN(B2:B5)', C10: '=MIN(C2:C5)', D10: '=MIN(D2:D5)',
    A11: 'SOPRA 10.000€', D11: '=CONTA.SE(D2:D5;">10000")',
    A12: 'SOMMA > 20.000€', D12: '=SOMMA.SE(D2:D5;">20000")',
    A14: 'Riepilogo Testo:', B14: '=CONCAT(MAIUSC(A2);" - ";E2)'
  };

  for (const [k, v] of Object.entries(demoData)) {
    engine.rawValues.set(k, v);
  }

  // Formattazione intestazioni e totali
  ['A1', 'B1', 'C1', 'D1', 'E1'].forEach((id) => {
    cellStyles.set(id, { bold: true, bg: '#107c41', color: '#ffffff', align: 'center' });
  });
  ['A7', 'B7', 'C7', 'D7'].forEach((id) => {
    cellStyles.set(id, { bold: true, bg: '#e6f4ea' });
  });
  ['B2','C2','D2','B3','C3','D3','B4','C4','D4','B5','C5','D5','B7','C7','D7','B8','C8','D8','B9','C9','D9','B10','C10','D10','D12'].forEach((id) => {
    const prev = cellStyles.get(id) || {};
    cellStyles.set(id, { ...prev, numFmt: 'currency' });
  });

  engine.recalculateAll();
  saveHistoryState();
  saveToStorage();
  updateRibbonAndStats();
  selectRange({ row: 0, col: 0 });
  viewport.focus();
});

// Nuovo / Pulisci tutto
document.getElementById('btn-clear').addEventListener('click', () => {
  if (confirm('Vuoi creare un nuovo foglio vuoto cancellando tutti i dati attuali?')) {
    engine.rawValues.clear();
    cellStyles.clear();
    engine.recalculateAll();
    saveHistoryState();
    saveToStorage();
    updateRibbonAndStats();
    selectRange({ row: 0, col: 0 });
  }
});

// Esporta CSV
document.getElementById('btn-export-csv').addEventListener('click', () => {
  const lines = [];
  for (let r = 0; r < ROWS; r++) {
    const rowVals = [];
    let hasData = false;
    for (let c = 0; c < COLS; c++) {
      const val = engine.getValue(toCellId(r, c));
      if (val !== '') hasData = true;
      rowVals.push(`"${String(val).replace(/"/g, '""')}"`);
    }
    if (hasData) lines.push(rowVals.join(';'));
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }));
  link.download = 'mini_sheet_export.csv';
  link.click();
});

// Importa CSV
document.getElementById('input-import-csv').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    engine.rawValues.clear();
    cellStyles.clear();
    ev.target.result.split(/\r?\n/).slice(0, ROWS).forEach((line, r) => {
      if (!line.trim()) return;
      const sep = line.includes(';') ? ';' : ',';
      line.split(sep).slice(0, COLS).forEach((cellVal, c) => {
        const clean = cellVal.replace(/^"|"$/g, '').replace(/""/g, '"').trim();
        if (clean !== '') engine.rawValues.set(toCellId(r, c), clean);
      });
    });
    engine.recalculateAll();
    saveHistoryState();
    saveToStorage();
    updateRibbonAndStats();
    selectRange({ row: 0, col: 0 });
  };
  reader.readAsText(file);
  e.target.value = '';
});

// PWA Offline & Installazione
const offlineBadge = document.getElementById('offline-badge');
const updateOnlineStatus = () => offlineBadge.classList.toggle('d-none', navigator.onLine);
window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);
updateOnlineStatus();

let deferredPrompt;
const btnInstall = document.getElementById('btn-install');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  btnInstall.classList.remove('d-none');
});
btnInstall.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  btnInstall.classList.add('d-none');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
}

// Avvio iniziale
updateSpacerSize();
loadFromStorage();
selectRange({ row: 0, col: 0 });
requestAnimationFrame(() => renderViewport());
