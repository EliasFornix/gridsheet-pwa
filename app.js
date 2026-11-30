import { colIndexToLetter, toCellId } from './coordinates.js';
import { SpreadsheetEngine } from './engine.js';

const ROWS = 100;
const COLS = 100;
const STORAGE_KEY = 'mini_sheet_pwa_data_v1';

const engine = new SpreadsheetEngine(ROWS, COLS);
let selectedRow = 0;
let selectedCol = 0;
let isEditingInline = false;

const viewport = document.getElementById('grid-viewport');
const spacer = document.getElementById('grid-spacer');
const canvas = document.getElementById('grid-canvas');
const formulaBar = document.getElementById('formula-bar');
const activeCellLabel = document.getElementById('active-cell-label');
const statusMsg = document.getElementById('status-msg');
const quickStats = document.getElementById('quick-stats');

function getDimensions() {
  const isMobile = window.innerWidth <= 576;
  return {
    cellW: isMobile ? 85 : 100,
    cellH: 28,
    headerW: isMobile ? 40 : 50,
    headerH: 28
  };
}

function updateSpacerSize() {
  const { cellW, cellH, headerW, headerH } = getDimensions();
  spacer.style.width = `${headerW + COLS * cellW}px`;
  spacer.style.height = `${headerH + ROWS * cellH}px`;
}

function loadFromStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const [cellId, raw] of Object.entries(saved)) {
      engine.rawValues.set(cellId, raw);
    }
    engine.recalculateAll();
  } catch (e) {
    console.warn('Errore caricamento localStorage:', e);
  }
}

function saveToStorage() {
  const obj = Object.fromEntries(engine.rawValues);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
}

function updateQuickStats() {
  let numCount = 0;
  let sum = 0;
  for (const val of engine.computedValues.values()) {
    if (typeof val === 'number') {
      numCount++;
      sum += val;
    }
  }
  quickStats.textContent = numCount > 0
    ? `Celle popolate: ${engine.rawValues.size} | Numeri: ${numCount} | Somma foglio: ${Math.round(sum * 100) / 100}`
    : `Celle popolate: ${engine.rawValues.size}`;
}

function renderViewport() {
  const { cellW, cellH, headerW, headerH } = getDimensions();
  const scrollTop = viewport.scrollTop;
  const scrollLeft = viewport.scrollLeft;
  const viewW = viewport.clientWidth;
  const viewH = viewport.clientHeight;

  const startRow = Math.max(0, Math.floor(scrollTop / cellH) - 2);
  const endRow = Math.min(ROWS - 1, Math.ceil((scrollTop + viewH) / cellH) + 2);
  const startCol = Math.max(0, Math.floor(scrollLeft / cellW) - 2);
  const endCol = Math.min(COLS - 1, Math.ceil((scrollLeft + viewW) / cellW) + 2);

  const frag = document.createDocumentFragment();

  const corner = document.createElement('div');
  corner.className = 'grid-header-corner';
  corner.style.top = `${scrollTop}px`;
  corner.style.left = `${scrollLeft}px`;
  frag.appendChild(corner);

  for (let c = startCol; c <= endCol; c++) {
    const colHdr = document.createElement('div');
    colHdr.className = 'grid-col-header' + (c === selectedCol ? ' highlighted' : '');
    colHdr.textContent = colIndexToLetter(c);
    colHdr.style.top = `${scrollTop}px`;
    colHdr.style.left = `${headerW + c * cellW}px`;
    frag.appendChild(colHdr);
  }

  for (let r = startRow; r <= endRow; r++) {
    const rowHdr = document.createElement('div');
    rowHdr.className = 'grid-row-header' + (r === selectedRow ? ' highlighted' : '');
    rowHdr.textContent = r + 1;
    rowHdr.style.top = `${headerH + r * cellH}px`;
    rowHdr.style.left = `${scrollLeft}px`;
    frag.appendChild(rowHdr);
  }

  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const cellId = toCellId(r, c);
      const val = engine.getValue(cellId);
      const cell = document.createElement('div');

      let cls = 'grid-cell';
      if (r === selectedRow && c === selectedCol) cls += ' selected';
      else if (r === selectedRow || c === selectedCol) cls += ' in-active-crosshair';

      if (typeof val === 'number') cls += ' align-right';
      if (typeof val === 'string' && val.startsWith('#')) cls += ' cell-error';

      cell.className = cls;
      cell.dataset.row = r;
      cell.dataset.col = c;
      cell.textContent = val;
      cell.style.top = `${headerH + r * cellH}px`;
      cell.style.left = `${headerW + c * cellW}px`;
      frag.appendChild(cell);
    }
  }

  canvas.replaceChildren(frag);
}

function selectCell(row, col, ensureVisible = true) {
  const { cellW, cellH, headerW, headerH } = getDimensions();
  selectedRow = Math.max(0, Math.min(ROWS - 1, row));
  selectedCol = Math.max(0, Math.min(COLS - 1, col));
  const cellId = toCellId(selectedRow, selectedCol);

  activeCellLabel.textContent = cellId;
  formulaBar.value = engine.getRaw(cellId);

  if (ensureVisible) {
    const cellTop = headerH + selectedRow * cellH;
    const cellLeft = headerW + selectedCol * cellW;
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

  renderViewport();
}

function commitCellValue(row, col, rawValue) {
  const cellId = toCellId(row, col);
  const t0 = performance.now();
  const updated = engine.setCell(cellId, rawValue);
  const elapsed = (performance.now() - t0).toFixed(1);
  saveToStorage();
  updateQuickStats();
  statusMsg.textContent = `Cella ${cellId}: aggiornate ${updated.length} celle in ${elapsed} ms`;
  renderViewport();
}

function openInlineEditor(initialChar = null) {
  if (isEditingInline) return;
  isEditingInline = true;

  const { cellW, cellH, headerW, headerH } = getDimensions();
  const cellId = toCellId(selectedRow, selectedCol);
  const input = document.createElement('input');
  input.id = 'inline-editor';
  input.type = 'text';
  input.value = initialChar !== null ? initialChar : engine.getRaw(cellId);
  input.style.top = `${headerH + selectedRow * cellH}px`;
  input.style.left = `${headerW + selectedCol * cellW}px`;

  viewport.appendChild(input);
  input.focus();
  if (initialChar === null) input.select();

  const finish = (save, moveRow = 0, moveCol = 0) => {
    if (!isEditingInline) return;
    isEditingInline = false;
    const val = input.value;
    input.remove();
    if (save) {
      commitCellValue(selectedRow, selectedCol, val);
    }
    selectCell(selectedRow + moveRow, selectedCol + moveCol);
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

  input.addEventListener('blur', () => finish(true, 0, 0));
}

// Inserimento rapido di una funzione dal menu o dalla barra superiore
document.querySelectorAll('.fn-insert-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const template = btn.dataset.template;
    formulaBar.value = template;
    formulaBar.focus();
    // Seleziona automaticamente l'argomento interno (es. A1:A5) per modificarlo subito
    const openIdx = template.indexOf('(');
    const closeIdx = template.lastIndexOf(')');
    if (openIdx !== -1 && closeIdx > openIdx + 1) {
      formulaBar.setSelectionRange(openIdx + 1, closeIdx);
    }
    statusMsg.textContent = `Template ${template} inserito nella barra formula: modifica gli argomenti e premi Invio`;
  });
});

// Pulsante spunta conferma formula
document.getElementById('btn-apply-formula').addEventListener('click', () => {
  commitCellValue(selectedRow, selectedCol, formulaBar.value);
  selectCell(selectedRow + 1, selectedCol);
  viewport.focus();
});

canvas.addEventListener('mousedown', (e) => {
  const cell = e.target.closest('.grid-cell');
  if (!cell) return;
  selectCell(Number(cell.dataset.row), Number(cell.dataset.col), false);
});

canvas.addEventListener('dblclick', (e) => {
  if (e.target.closest('.grid-cell')) openInlineEditor();
});

formulaBar.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitCellValue(selectedRow, selectedCol, formulaBar.value);
    selectCell(selectedRow + 1, selectedCol);
    viewport.focus();
  }
});

viewport.setAttribute('tabindex', '0');
viewport.addEventListener('keydown', (e) => {
  if (isEditingInline) return;

  switch (e.key) {
    case 'ArrowUp':
      e.preventDefault();
      selectCell(selectedRow - 1, selectedCol);
      break;
    case 'ArrowDown':
      e.preventDefault();
      selectCell(selectedRow + 1, selectedCol);
      break;
    case 'ArrowLeft':
      e.preventDefault();
      selectCell(selectedRow, selectedCol - 1);
      break;
    case 'ArrowRight':
      e.preventDefault();
      selectCell(selectedRow, selectedCol + 1);
      break;
    case 'Tab':
      e.preventDefault();
      selectCell(selectedRow, selectedCol + (e.shiftKey ? -1 : 1));
      break;
    case 'Enter':
      e.preventDefault();
      openInlineEditor();
      break;
    case 'PageDown':
      e.preventDefault();
      selectCell(selectedRow + 15, selectedCol);
      break;
    case 'PageUp':
      e.preventDefault();
      selectCell(selectedRow - 15, selectedCol);
      break;
    case 'Delete':
    case 'Backspace':
      e.preventDefault();
      commitCellValue(selectedRow, selectedCol, '');
      formulaBar.value = '';
      break;
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openInlineEditor(e.key);
      }
  }
});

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

window.addEventListener('resize', () => {
  updateSpacerSize();
  renderViewport();
});

document.getElementById('btn-add-row').addEventListener('click', () => {
  engine.mutateStructure('row', selectedRow, 1);
  saveToStorage();
  updateQuickStats();
  selectCell(selectedRow, selectedCol);
});

document.getElementById('btn-del-row').addEventListener('click', () => {
  engine.mutateStructure('row', selectedRow, -1);
  saveToStorage();
  updateQuickStats();
  selectCell(selectedRow, selectedCol);
});

document.getElementById('btn-add-col').addEventListener('click', () => {
  engine.mutateStructure('col', selectedCol, 1);
  saveToStorage();
  updateQuickStats();
  selectCell(selectedRow, selectedCol);
});

document.getElementById('btn-del-col').addEventListener('click', () => {
  engine.mutateStructure('col', selectedCol, -1);
  saveToStorage();
  updateQuickStats();
  selectCell(selectedRow, selectedCol);
});

document.getElementById('btn-load-demo').addEventListener('click', () => {
  engine.rawValues.clear();
  const demoData = {
    A1: 'Prodotto', B1: 'Prezzo', C1: 'Quantità', D1: 'Totale', E1: 'Esito',
    A2: 'Monitor',  B2: '200',    C2: '2',        D2: '=B2*C2', E2: '=SE(D2>300;"Alto";"Standard")',
    A3: 'Tastiera', B3: '50',     C3: '4',        D3: '=B3*C3', E3: '=SE(D3>300;"Alto";"Standard")',
    A4: 'Mouse',    B4: '25',     C4: '10',       D4: '=B4*C4', E4: '=SE(D4>300;"Alto";"Standard")',
    A5: 'Webcam',   B5: '80',     C5: '1',        D5: '=B5*C5', E5: '=SE(D5>300;"Alto";"Standard")',
    A7: 'SOMMA:',   B7: '=SOMMA(D2:D5)',
    A8: 'MEDIA:',   B8: '=MEDIA(D2:D5)',
    A9: 'MAX / MIN:', B9: '=MAX(D2:D5)', C9: '=MIN(D2:D5)',
    A10: 'CONTA / VALORI:', B10: '=CONTA(D2:D5)', C10: '=CONTA.VALORI(A2:A5)',
    A11: 'SOMMA.SE (>200):', B11: '=SOMMA.SE(D2:D5;">200")',
    A12: 'CONTA.SE (>200):', B12: '=CONTA.SE(D2:D5;">200")',
    A13: 'MEDIA.SE (>200):', B13: '=MEDIA.SE(D2:D5;">200")',
    A15: 'Test Errori:', B15: '=10/0', C15: '=C15', D15: '=FUNZ_INESISTENTE(A1)'
  };
  for (const [k, v] of Object.entries(demoData)) {
    engine.rawValues.set(k, v);
  }
  engine.recalculateAll();
  saveToStorage();
  updateQuickStats();
  selectCell(0, 0);
  statusMsg.textContent = 'Foglio Demo caricato con formule e test errori';
});

document.getElementById('btn-clear').addEventListener('click', () => {
  if (confirm('Vuoi cancellare tutte le celle del foglio?')) {
    localStorage.removeItem(STORAGE_KEY);
    engine.rawValues.clear();
    engine.computedValues.clear();
    engine.dependencies.clear();
    engine.dependents.clear();
    updateQuickStats();
    selectCell(0, 0);
  }
});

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
  const blob = new Blob([lines.join('
')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'mini-sheet.csv';
  link.click();
});

document.getElementById('input-import-csv').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const text = ev.target.result;
    const rows = text.split(/?
/);
    engine.rawValues.clear();
    rows.slice(0, ROWS).forEach((line, r) => {
      if (!line.trim()) return;
      const sep = line.includes(';') ? ';' : ',';
      const cols = line.split(sep);
      cols.slice(0, COLS).forEach((cellVal, c) => {
        const clean = cellVal.replace(/^"|"$/g, '').replace(/""/g, '"').trim();
        if (clean !== '') engine.rawValues.set(toCellId(r, c), clean);
      });
    });
    engine.recalculateAll();
    saveToStorage();
    updateQuickStats();
    selectCell(0, 0);
    statusMsg.textContent = `Importato CSV (${file.name})`;
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('btn-help').addEventListener('click', () => {
  const modal = new bootstrap.Modal(document.getElementById('help-modal'));
  modal.show();
});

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
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.error('Registrazione Service Worker fallita:', err);
    });
  });
}

updateSpacerSize();
loadFromStorage();
updateQuickStats();
selectCell(0, 0);
