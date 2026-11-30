(function () {
  const { colIndexToLetter, toCellId, SpreadsheetEngine } = window.SheetUtils;

  const ROWS = 50;
  const COLS = 26; // Colonne A..Z
  const STORAGE_KEY = 'mini_sheet_pwa_table_v5';

  const engine = new SpreadsheetEngine(ROWS, COLS);
  const cellStyles = new Map();
  const cellElements = new Map(); // cellId -> <td>
  const colHeaders = [];
  const rowHeaders = [];

  let anchor = { row: 0, col: 0 };
  let focus = { row: 0, col: 0 };
  let isDragging = false;
  let activeInlineInput = null;
  let clipboard = null;

  // Cronologia Undo / Redo
  let history = [];
  let historyPos = -1;

  function serializeState() {
    return JSON.stringify({
      raw: Object.fromEntries(engine.rawValues),
      styles: Object.fromEntries(cellStyles)
    });
  }

  function pushHistory() {
    const snap = serializeState();
    if (historyPos >= 0 && history[historyPos] === snap) return;
    history = history.slice(0, historyPos + 1);
    history.push(snap);
    if (history.length > 40) history.shift();
    else historyPos++;
  }

  function restoreHistory(snap) {
    const data = JSON.parse(snap);
    engine.rawValues.clear();
    cellStyles.clear();
    for (const [k, v] of Object.entries(data.raw || {})) engine.rawValues.set(k, v);
    for (const [k, v] of Object.entries(data.styles || {})) cellStyles.set(k, v);
    engine.recalculateAll();
    saveStorage();
    refreshAllCells();
    updateSelectionUI();
  }

  function undo() {
    if (historyPos > 0) {
      historyPos--;
      restoreHistory(history[historyPos]);
    }
  }

  function redo() {
    if (historyPos < history.length - 1) {
      historyPos++;
      restoreHistory(history[historyPos]);
    }
  }

  // Elementi DOM
  const sheetHead = document.getElementById('sheet-head');
  const sheetBody = document.getElementById('sheet-body');
  const cellAddressBox = document.getElementById('cell-address-box');
  const formulaInput = document.getElementById('formula-input');
  const statsBar = document.getElementById('stats-bar');
  const statusMsg = document.getElementById('status-msg');

  // 1. Costruisci fisicamente l'intera griglia HTML (50 righe x 26 colonne)
  function buildGridTable() {
    const headRow = document.createElement('tr');
    const corner = document.createElement('th');
    corner.className = 'corner-header';
    headRow.appendChild(corner);

    for (let c = 0; c < COLS; c++) {
      const th = document.createElement('th');
      th.className = 'col-header';
      th.textContent = colIndexToLetter(c);
      headRow.appendChild(th);
      colHeaders.push(th);
    }
    sheetHead.appendChild(headRow);

    const frag = document.createDocumentFragment();
    for (let r = 0; r < ROWS; r++) {
      const tr = document.createElement('tr');
      const rTh = document.createElement('th');
      rTh.className = 'row-header';
      rTh.textContent = String(r + 1);
      tr.appendChild(rTh);
      rowHeaders.push(rTh);

      for (let c = 0; c < COLS; c++) {
        const td = document.createElement('td');
        const id = toCellId(r, c);
        td.className = 'sheet-cell';
        td.dataset.row = r;
        td.dataset.col = c;
        td.dataset.id = id;
        tr.appendChild(td);
        cellElements.set(id, td);
      }
      frag.appendChild(tr);
    }
    sheetBody.appendChild(frag);
  }

  function formatDisplay(val, st) {
    if (val === '' || val === null || val === undefined) return '';
    if (typeof val === 'number' && st?.numFmt) {
      if (st.numFmt === 'currency') {
        return val.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
      }
      if (st.numFmt === 'percent') {
        return `${(val * 100).toFixed(1)}%`;
      }
    }
    return String(val);
  }

  function refreshCell(id) {
    const td = cellElements.get(id);
    if (!td || td.querySelector('input')) return;
    const val = engine.getValue(id);
    const st = cellStyles.get(id) || {};

    td.textContent = formatDisplay(val, st);
    td.classList.toggle('num-align', typeof val === 'number' && !st.align);
    td.classList.toggle('error-cell', typeof val === 'string' && val.startsWith('#'));

    td.style.fontWeight = st.bold ? '700' : '';
    td.style.fontStyle = st.italic ? 'italic' : '';
    td.style.textDecoration = st.underline ? 'underline' : '';
    td.style.backgroundColor = st.bg || '';
    td.style.color = st.color || '';
    td.style.textAlign = st.align || '';
  }

  function refreshAllCells() {
    for (const id of cellElements.keys()) {
      refreshCell(id);
    }
  }

  function getBounds() {
    return {
      minRow: Math.min(anchor.row, focus.row),
      maxRow: Math.max(anchor.row, focus.row),
      minCol: Math.min(anchor.col, focus.col),
      maxCol: Math.max(anchor.col, focus.col)
    };
  }

  function updateSelectionUI() {
    const b = getBounds();
    const anchorId = toCellId(anchor.row, anchor.col);
    const cutSet = new Set(clipboard?.mode === 'cut' ? clipboard.items.map((x) => x.srcId) : []);

    colHeaders.forEach((th, idx) => th.classList.toggle('active-header', idx >= b.minCol && idx <= b.maxCol));
    rowHeaders.forEach((th, idx) => th.classList.toggle('active-header', idx >= b.minRow && idx <= b.maxRow));

    for (const [id, td] of cellElements.entries()) {
      const r = Number(td.dataset.row);
      const c = Number(td.dataset.col);
      const isSelected = r === anchor.row && c === anchor.col;
      const inRange = r >= b.minRow && r <= b.maxRow && c >= b.minCol && c <= b.maxCol;
      td.classList.toggle('selected', isSelected);
      td.classList.toggle('in-range', !isSelected && inRange);
      td.classList.toggle('cut-cell', cutSet.has(id));
    }

    if (b.minRow === b.maxRow && b.minCol === b.maxCol) {
      cellAddressBox.textContent = anchorId;
    } else {
      cellAddressBox.textContent = `${toCellId(b.minRow, b.minCol)}:${toCellId(b.maxRow, b.maxCol)}`;
    }

    if (!activeInlineInput) {
      formulaInput.value = engine.getRaw(anchorId);
    }

    const st = cellStyles.get(anchorId) || {};
    document.getElementById('btn-bold').classList.toggle('active', Boolean(st.bold));
    document.getElementById('btn-italic').classList.toggle('active', Boolean(st.italic));
    document.getElementById('btn-underline').classList.toggle('active', Boolean(st.underline));

    // Statistiche live sulla selezione
    let nums = 0;
    let filled = 0;
    let sum = 0;
    for (let r = b.minRow; r <= b.maxRow; r++) {
      for (let c = b.minCol; c <= b.maxCol; c++) {
        const v = engine.getValue(toCellId(r, c));
        if (v !== '' && v !== null && v !== undefined) {
          filled++;
          if (typeof v === 'number') {
            nums++;
            sum += v;
          }
        }
      }
    }

    if (filled > 1 && nums > 0) {
      statsBar.textContent = `Media: ${(sum / nums).toLocaleString('it-IT', { maximumFractionDigits: 2 })} | Conteggio: ${filled} | Somma: ${sum.toLocaleString('it-IT', { maximumFractionDigits: 2 })}`;
    } else {
      statsBar.textContent = `Cella attiva: ${anchorId} | Celle compilate: ${engine.rawValues.size}`;
    }
  }

  function selectCells(newAnchor, newFocus = newAnchor) {
    anchor = {
      row: Math.max(0, Math.min(ROWS - 1, newAnchor.row)),
      col: Math.max(0, Math.min(COLS - 1, newAnchor.col))
    };
    focus = {
      row: Math.max(0, Math.min(ROWS - 1, newFocus.row)),
      col: Math.max(0, Math.min(COLS - 1, newFocus.col))
    };
    updateSelectionUI();
    const td = cellElements.get(toCellId(focus.row, focus.col));
    if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function commitValue(row, col, rawVal) {
    const id = toCellId(row, col);
    const affected = engine.setCell(id, rawVal);
    for (const affId of affected) refreshCell(affId);
    refreshCell(id);
    pushHistory();
    saveStorage();
    updateSelectionUI();
  }

  function startInlineEdit(initialText = null, selectInsideParens = false) {
    if (activeInlineInput) return;
    const id = toCellId(anchor.row, anchor.col);
    const td = cellElements.get(id);
    if (!td) return;

    const currentRaw = engine.getRaw(id);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cell-inline-input';
    input.value = initialText !== null ? initialText : currentRaw;

    td.textContent = '';
    td.appendChild(input);
    activeInlineInput = input;
    formulaInput.value = input.value;
    input.focus();

    if (selectInsideParens) {
      const open = input.value.indexOf('(');
      const close = input.value.lastIndexOf(')');
      if (open !== -1 && close > open + 1) {
        input.setSelectionRange(open + 1, close);
      }
    } else if (initialText === null) {
      input.select();
    }

    input.addEventListener('input', () => {
      formulaInput.value = input.value;
    });

    const endEdit = (save, dRow = 0, dCol = 0) => {
      if (!activeInlineInput) return;
      const val = input.value;
      activeInlineInput = null;
      input.remove();
      if (save) {
        commitValue(anchor.row, anchor.col, val);
      } else {
        refreshCell(id);
      }
      selectCells({ row: anchor.row + dRow, col: anchor.col + dCol });
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        endEdit(true, 1, 0);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        endEdit(true, 0, e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        endEdit(false, 0, 0);
      }
    });

    input.addEventListener('blur', (e) => {
      if (e.relatedTarget === formulaInput) {
        activeInlineInput = null;
        input.remove();
        refreshCell(id);
        return;
      }
      endEdit(true, 0, 0);
    });
  }

  // Salvataggio & Caricamento Locale
  function saveStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, serializeState());
      statusMsg.textContent = `Salvato (${new Date().toLocaleTimeString('it-IT')})`;
    } catch (e) {}
  }

  function loadStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        for (const [k, v] of Object.entries(parsed.raw || {})) engine.rawValues.set(k, v);
        for (const [k, v] of Object.entries(parsed.styles || {})) cellStyles.set(k, v);
        engine.recalculateAll();
      }
    } catch (e) {}
    pushHistory();
  }

  // Eventi Mouse sulla Griglia
  sheetBody.addEventListener('mousedown', (e) => {
    const td = e.target.closest('.sheet-cell');
    if (!td) return;
    const r = Number(td.dataset.row);
    const c = Number(td.dataset.col);

    // Se stai scrivendo una formula e clicchi su una cella, inserisci la coordinata!
    const editor = activeInlineInput || (document.activeElement === formulaInput ? formulaInput : null);
    if (editor && editor.value.startsWith('=')) {
      const pos = editor.selectionStart ?? editor.value.length;
      const before = editor.value.slice(0, pos);
      if (/[=(;+\-*/<>]$/.test(before.trim())) {
        e.preventDefault();
        const ref = toCellId(r, c);
        const after = editor.value.slice(editor.selectionEnd ?? pos);
        editor.value = before + ref + after;
        editor.setSelectionRange(before.length + ref.length, before.length + ref.length);
        formulaInput.value = editor.value;
        return;
      }
    }

    if (e.shiftKey) {
      selectCells(anchor, { row: r, col: c });
    } else {
      isDragging = true;
      selectCells({ row: r, col: c });
    }
  });

  sheetBody.addEventListener('mouseover', (e) => {
    if (!isDragging) return;
    const td = e.target.closest('.sheet-cell');
    if (!td) return;
    selectCells(anchor, { row: Number(td.dataset.row), col: Number(td.dataset.col) });
  });

  window.addEventListener('mouseup', () => {
    isDragging = false;
  });

  sheetBody.addEventListener('dblclick', (e) => {
    if (e.target.closest('.sheet-cell')) {
      startInlineEdit();
    }
  });

  // Barra della formula
  formulaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitValue(anchor.row, anchor.col, formulaInput.value);
      selectCells({ row: anchor.row + 1, col: anchor.col });
      formulaInput.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      formulaInput.value = engine.getRaw(toCellId(anchor.row, anchor.col));
      formulaInput.blur();
    }
  });

  document.getElementById('btn-confirm-edit').addEventListener('click', () => {
    commitValue(anchor.row, anchor.col, formulaInput.value);
  });

  document.getElementById('btn-cancel-edit').addEventListener('click', () => {
    formulaInput.value = engine.getRaw(toCellId(anchor.row, anchor.col));
  });

  // Menu Formule
  document.querySelectorAll('.fn-item').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const tpl = btn.dataset.formula;
      setTimeout(() => {
        startInlineEdit(tpl, true);
      }, 50);
    });
  });

  // Tastiera globale sul foglio
  document.addEventListener('keydown', (e) => {
    if (activeInlineInput || document.activeElement === formulaInput || document.activeElement.id === 'find-input') {
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); undo(); return; }
      if (k === 'y') { e.preventDefault(); redo(); return; }
      if (k === 'c') { e.preventDefault(); document.getElementById('btn-copy').click(); return; }
      if (k === 'x') { e.preventDefault(); document.getElementById('btn-cut').click(); return; }
      if (k === 'v') { e.preventDefault(); document.getElementById('btn-paste').click(); return; }
      if (k === 'b') { e.preventDefault(); document.getElementById('btn-bold').click(); return; }
      if (k === 'i') { e.preventDefault(); document.getElementById('btn-italic').click(); return; }
      if (k === 'u') { e.preventDefault(); document.getElementById('btn-underline').click(); return; }
      if (k === 'f') { e.preventDefault(); toggleFind(true); return; }
    }

    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        if (e.shiftKey) selectCells(anchor, { row: focus.row - 1, col: focus.col });
        else selectCells({ row: anchor.row - 1, col: anchor.col });
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (e.shiftKey) selectCells(anchor, { row: focus.row + 1, col: focus.col });
        else selectCells({ row: anchor.row + 1, col: anchor.col });
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (e.shiftKey) selectCells(anchor, { row: focus.row, col: focus.col - 1 });
        else selectCells({ row: anchor.row, col: anchor.col - 1 });
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (e.shiftKey) selectCells(anchor, { row: focus.row, col: focus.col + 1 });
        else selectCells({ row: anchor.row, col: anchor.col + 1 });
        break;
      case 'Tab':
        e.preventDefault();
        selectCells({ row: anchor.row, col: anchor.col + (e.shiftKey ? -1 : 1) });
        break;
      case 'Enter':
        e.preventDefault();
        startInlineEdit();
        break;
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        const b = getBounds();
        for (let r = b.minRow; r <= b.maxRow; r++) {
          for (let c = b.minCol; c <= b.maxCol; c++) {
            const id = toCellId(r, c);
            const aff = engine.setCell(id, '');
            aff.forEach(refreshCell);
            refreshCell(id);
          }
        }
        formulaInput.value = '';
        pushHistory();
        saveStorage();
        updateSelectionUI();
        break;
      }
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          startInlineEdit(e.key);
        }
    }
  });

  // Comandi Ribbon
  document.getElementById('btn-undo').addEventListener('click', undo);
  document.getElementById('btn-redo').addEventListener('click', redo);

  function copyOrCut(mode) {
    const b = getBounds();
    const items = [];
    for (let r = b.minRow; r <= b.maxRow; r++) {
      for (let c = b.minCol; c <= b.maxCol; c++) {
        const srcId = toCellId(r, c);
        items.push({
          dRow: r - b.minRow,
          dCol: c - b.minCol,
          raw: engine.getRaw(srcId),
          style: cellStyles.get(srcId) ? { ...cellStyles.get(srcId) } : null,
          srcId
        });
      }
    }
    clipboard = { mode, items };
    statusMsg.textContent = `${mode === 'cut' ? 'Tagliate' : 'Copiate'} ${items.length} celle`;
    updateSelectionUI();
  }

  document.getElementById('btn-copy').addEventListener('click', () => copyOrCut('copy'));
  document.getElementById('btn-cut').addEventListener('click', () => copyOrCut('cut'));

  document.getElementById('btn-paste').addEventListener('click', () => {
    if (!clipboard) return;
    if (clipboard.mode === 'cut') {
      for (const it of clipboard.items) {
        engine.setCell(it.srcId, '');
        cellStyles.delete(it.srcId);
      }
    }
    for (const it of clipboard.items) {
      const tr = anchor.row + it.dRow;
      const tc = anchor.col + it.dCol;
      if (tr < ROWS && tc < COLS) {
        const destId = toCellId(tr, tc);
        engine.setCell(destId, it.raw);
        if (it.style) cellStyles.set(destId, { ...it.style });
        else cellStyles.delete(destId);
      }
    }
    if (clipboard.mode === 'cut') clipboard = null;
    pushHistory();
    saveStorage();
    refreshAllCells();
    updateSelectionUI();
  });

  function updateStyleSelection(fn) {
    const b = getBounds();
    for (let r = b.minRow; r <= b.maxRow; r++) {
      for (let c = b.minCol; c <= b.maxCol; c++) {
        const id = toCellId(r, c);
        const cur = cellStyles.get(id) || {};
        cellStyles.set(id, fn({ ...cur }));
        refreshCell(id);
      }
    }
    pushHistory();
    saveStorage();
    updateSelectionUI();
  }

  document.getElementById('btn-bold').addEventListener('click', () => {
    const cur = cellStyles.get(toCellId(anchor.row, anchor.col))?.bold;
    updateStyleSelection((s) => ({ ...s, bold: !cur }));
  });
  document.getElementById('btn-italic').addEventListener('click', () => {
    const cur = cellStyles.get(toCellId(anchor.row, anchor.col))?.italic;
    updateStyleSelection((s) => ({ ...s, italic: !cur }));
  });
  document.getElementById('btn-underline').addEventListener('click', () => {
    const cur = cellStyles.get(toCellId(anchor.row, anchor.col))?.underline;
    updateStyleSelection((s) => ({ ...s, underline: !cur }));
  });
  document.getElementById('input-bg-color').addEventListener('input', (e) => {
    updateStyleSelection((s) => ({ ...s, bg: e.target.value }));
  });
  document.getElementById('input-text-color').addEventListener('input', (e) => {
    updateStyleSelection((s) => ({ ...s, color: e.target.value }));
  });
  document.getElementById('btn-align-left').addEventListener('click', () => updateStyleSelection((s) => ({ ...s, align: 'left' })));
  document.getElementById('btn-align-center').addEventListener('click', () => updateStyleSelection((s) => ({ ...s, align: 'center' })));
  document.getElementById('btn-align-right').addEventListener('click', () => updateStyleSelection((s) => ({ ...s, align: 'right' })));

  document.getElementById('btn-fmt-currency').addEventListener('click', () => {
    const cur = cellStyles.get(toCellId(anchor.row, anchor.col))?.numFmt;
    updateStyleSelection((s) => ({ ...s, numFmt: cur === 'currency' ? null : 'currency' }));
  });
  document.getElementById('btn-fmt-percent').addEventListener('click', () => {
    const cur = cellStyles.get(toCellId(anchor.row, anchor.col))?.numFmt;
    updateStyleSelection((s) => ({ ...s, numFmt: cur === 'percent' ? null : 'percent' }));
  });

  // Struttura righe/colonne
  document.getElementById('btn-add-row').addEventListener('click', () => {
    engine.mutateStructure('row', anchor.row, 1);
    pushHistory(); saveStorage(); refreshAllCells(); updateSelectionUI();
  });
  document.getElementById('btn-del-row').addEventListener('click', () => {
    engine.mutateStructure('row', anchor.row, -1);
    pushHistory(); saveStorage(); refreshAllCells(); updateSelectionUI();
  });
  document.getElementById('btn-add-col').addEventListener('click', () => {
    engine.mutateStructure('col', anchor.col, 1);
    pushHistory(); saveStorage(); refreshAllCells(); updateSelectionUI();
  });
  document.getElementById('btn-del-col').addEventListener('click', () => {
    engine.mutateStructure('col', anchor.col, -1);
    pushHistory(); saveStorage(); refreshAllCells(); updateSelectionUI();
  });

  // Ordinamento colonna
  function sortColumn(asc) {
    const col = anchor.col;
    const list = [];
    for (let r = 0; r < ROWS; r++) {
      const id = toCellId(r, col);
      const raw = engine.getRaw(id);
      if (raw !== '') list.push({ raw, val: engine.getValue(id), st: cellStyles.get(id) || null });
    }
    list.sort((a, b) => {
      if (typeof a.val === 'number' && typeof b.val === 'number') return asc ? a.val - b.val : b.val - a.val;
      return asc ? String(a.val).localeCompare(String(b.val)) : String(b.val).localeCompare(String(a.val));
    });
    for (let r = 0; r < ROWS; r++) {
      const id = toCellId(r, col);
      if (r < list.length) {
        engine.setCell(id, list[r].raw);
        if (list[r].st) cellStyles.set(id, list[r].st);
        else cellStyles.delete(id);
      } else {
        engine.setCell(id, '');
        cellStyles.delete(id);
      }
    }
    pushHistory(); saveStorage(); refreshAllCells(); updateSelectionUI();
  }
  document.getElementById('btn-sort-asc').addEventListener('click', () => sortColumn(true));
  document.getElementById('btn-sort-desc').addEventListener('click', () => sortColumn(false));

  // Trova
  const findBar = document.getElementById('find-bar');
  const findInput = document.getElementById('find-input');
  const findMsg = document.getElementById('find-msg');
  function toggleFind(show) {
    findBar.classList.toggle('d-none', !show);
    findBar.classList.toggle('d-flex', show);
    if (show) { findInput.focus(); findInput.select(); }
  }
  document.getElementById('btn-toggle-find').addEventListener('click', () => toggleFind(findBar.classList.contains('d-none')));
  document.getElementById('btn-close-find').addEventListener('click', () => toggleFind(false));
  document.getElementById('btn-find-next').addEventListener('click', () => {
    const q = findInput.value.trim().toLowerCase();
    if (!q) return;
    const start = anchor.row * COLS + anchor.col + 1;
    for (let i = 0; i < ROWS * COLS; i++) {
      const idx = (start + i) % (ROWS * COLS);
      const r = Math.floor(idx / COLS);
      const c = idx % COLS;
      const id = toCellId(r, c);
      if (String(engine.getValue(id)).toLowerCase().includes(q) || engine.getRaw(id).toLowerCase().includes(q)) {
        selectCells({ row: r, col: c });
        findMsg.textContent = `Trovato in ${id}`;
        return;
      }
    }
    findMsg.textContent = 'Nessun risultato';
  });

  // Nuovo / Importa / Esporta CSV / Demo
  document.getElementById('btn-clear').addEventListener('click', () => {
    if (confirm('Vuoi svuotare tutto il foglio di calcolo?')) {
      engine.rawValues.clear();
      cellStyles.clear();
      engine.recalculateAll();
      pushHistory(); saveStorage(); refreshAllCells(); selectCells({ row: 0, col: 0 });
    }
  });

  document.getElementById('btn-export-csv').addEventListener('click', () => {
    const lines = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      let hasData = false;
      for (let c = 0; c < COLS; c++) {
        const val = engine.getValue(toCellId(r, c));
        if (val !== '') hasData = true;
        row.push(`"${String(val).replace(/"/g, '""')}"`);
      }
      if (hasData) lines.push(row.join(';'));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }));
    a.download = 'mini_sheet_export.csv';
    a.click();
  });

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
      pushHistory(); saveStorage(); refreshAllCells(); selectCells({ row: 0, col: 0 });
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btn-demo').addEventListener('click', () => {
    engine.rawValues.clear();
    cellStyles.clear();
    const demo = {
      A1: 'Prodotto', B1: 'Q.tà', C1: 'Prezzo', D1: 'Totale', E1: 'Esito',
      A2: 'Notebook', B2: '4', C2: '850', D2: '=B2*C2', E2: '=SE(D2>1000;"Alto";"Standard")',
      A3: 'Monitor', B3: '6', C3: '220', D3: '=B3*C3', E3: '=SE(D3>1000;"Alto";"Standard")',
      A4: 'Tastiera', B4: '10', C4: '45', D4: '=B4*C4', E4: '=SE(D4>1000;"Alto";"Standard")',
      A6: 'TOTALE', B6: '=SOMMA(B2:B4)', D6: '=SOMMA(D2:D4)',
      A7: 'MEDIA', D7: '=MEDIA(D2:D4)',
      A8: 'MASSIMO', D8: '=MAX(D2:D4)',
      A9: 'SOMMA > 1000', D9: '=SOMMA.SE(D2:D4;">1000")',
      A10: 'NOTE', B10: '=CONCAT(MAIUSC(A2);" - ";E2)'
    };
    for (const [k, v] of Object.entries(demo)) engine.rawValues.set(k, v);
    ['A1', 'B1', 'C1', 'D1', 'E1'].forEach((id) => cellStyles.set(id, { bold: true, bg: '#107c41', color: '#ffffff', align: 'center' }));
    ['A6', 'B6', 'D6'].forEach((id) => cellStyles.set(id, { bold: true, bg: '#e6f4ea' }));
    ['C2', 'C3', 'C4', 'D2', 'D3', 'D4', 'D6', 'D7', 'D8', 'D9'].forEach((id) => {
      cellStyles.set(id, { ...(cellStyles.get(id) || {}), numFmt: 'currency' });
    });
    engine.recalculateAll();
    pushHistory(); saveStorage(); refreshAllCells(); selectCells({ row: 0, col: 0 });
  });

  // PWA Offline & Installazione
  const offlineBadge = document.getElementById('offline-badge');
  const syncOnline = () => offlineBadge.classList.toggle('d-none', navigator.onLine);
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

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

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
  }

  // Avvio immediato della griglia completa
  buildGridTable();
  loadStorage();
  refreshAllCells();
  selectCells({ row: 0, col: 0 });
})();
