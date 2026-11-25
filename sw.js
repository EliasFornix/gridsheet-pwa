<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#198754">
  <title>Mini-Sheet PWA</title>

  <!-- Bootstrap 5 CSS -->
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">

  <style>
    :root {
      --cell-width: 100px;
      --cell-height: 28px;
      --header-width: 48px;
      --header-height: 28px;
      --border-color: #dee2e6;
      --selected-border: #198754;
    }

    #grid-viewport {
      user-select: none;
      contain: strict;
    }

    .grid-row {
      display: flex;
      height: var(--cell-height);
    }

    .grid-header-row {
      display: flex;
      height: var(--header-height);
      position: sticky;
      top: 0;
      z-index: 20;
      background-color: #f8f9fa;
    }

    .corner-cell {
      width: var(--header-width);
      min-width: var(--header-width);
      height: var(--header-height);
      background-color: #e9ecef;
      border-right: 1px solid var(--border-color);
      border-bottom: 1px solid var(--border-color);
      position: sticky;
      left: 0;
      z-index: 30;
    }

    .col-header {
      width: var(--cell-width);
      min-width: var(--cell-width);
      height: var(--header-height);
      border-right: 1px solid var(--border-color);
      border-bottom: 1px solid var(--border-color);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 600;
      font-size: 0.8rem;
      color: #495057;
      background-color: #f8f9fa;
    }

    .row-header {
      width: var(--header-width);
      min-width: var(--header-width);
      height: var(--cell-height);
      border-right: 1px solid var(--border-color);
      border-bottom: 1px solid var(--border-color);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 600;
      font-size: 0.8rem;
      color: #495057;
      background-color: #f8f9fa;
      position: sticky;
      left: 0;
      z-index: 10;
    }

    .col-header.active-header,
    .row-header.active-header {
      background-color: #d1e7dd;
      color: #0f5132;
      font-weight: 700;
    }

    .grid-cell {
      width: var(--cell-width);
      min-width: var(--cell-width);
      height: var(--cell-height);
      border-right: 1px solid var(--border-color);
      border-bottom: 1px solid var(--border-color);
      padding: 0 6px;
      font-size: 0.85rem;
      line-height: var(--cell-height);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      background-color: #ffffff;
      cursor: cell;
      position: relative;
    }

    .grid-cell.align-right {
      text-align: right;
    }

    .grid-cell.cell-error {
      color: #dc3545;
      font-weight: 600;
      background-color: #fff5f5;
    }

    .grid-cell.selected {
      outline: 2px solid var(--selected-border);
      outline-offset: -2px;
      z-index: 5;
      background-color: #f8fffb;
    }

    .cell-inline-editor {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 2px solid var(--selected-border);
      padding: 0 4px;
      font-size: 0.85rem;
      font-family: monospace;
      outline: none;
      z-index: 15;
    }

    @media (max-width: 576px) {
      :root {
        --cell-width: 85px;
        --header-width: 38px;
      }
    }
  </style>
</head>
<body class="d-flex flex-column vh-100 overflow-hidden bg-light">

  <!-- Navbar / Toolbar -->
  <header class="navbar navbar-dark bg-success px-3 py-1 shadow-sm flex-shrink-0">
    <div class="d-flex align-items-center gap-2">
      <span class="navbar-brand mb-0 h6 fw-bold">📊 Mini-Sheet PWA</span>
      <span id="offline-badge" class="badge bg-warning text-dark d-none">Offline</span>
    </div>
    <div class="d-flex gap-2">
      <button id="btn-clear" class="btn btn-sm btn-outline-light" title="Svuota foglio">Nuovo</button>
      <button id="btn-export-csv" class="btn btn-sm btn-light text-success fw-semibold">Esporta CSV</button>
      <button id="btn-install" class="btn btn-sm btn-warning fw-semibold d-none">Installa App</button>
    </div>
  </header>

  <!-- Barra della Formula -->
  <div class="formula-bar bg-white border-bottom px-2 py-1 d-flex align-items-center gap-2 flex-shrink-0">
    <div id="active-cell-label" class="badge bg-secondary font-monospace fs-6 py-2 px-3" style="min-width: 65px;">
      A1
    </div>
    <span class="text-muted fw-bold font-monospace">fx</span>
    <input 
      type="text" 
      id="formula-input" 
      class="form-control form-control-sm font-monospace" 
      placeholder="Inserisci un valore o una formula (es. =SOMMA(A1:A5))"
      autocomplete="off"
    >
  </div>

  <!-- Contenitore Griglia Virtualizzata -->
  <main id="grid-viewport" class="flex-grow-1 position-relative overflow-auto bg-white">
    <div id="grid-spacer" class="position-relative">
      <div id="grid-canvas" class="position-sticky top-0 start-0"></div>
    </div>
  </main>

  <!-- Footer -->
  <footer class="bg-light border-top px-3 py-1 small text-muted d-flex justify-content-between flex-shrink-0">
    <span id="status-msg">Pronto (Griglia 100×100 - 10.000 celle)</span>
    <span>Frecce / Invio / Tab / Pag↑↓</span>
  </footer>

  <script>
    /* =========================================================================
       1. PWA MANIFEST & SERVICE WORKER INLINE (FUNZIONA ANCHE IN UN SOLO FILE)
       ========================================================================= */
    (function setupPWA() {
      // Genera icona PNG su canvas per il Manifest (192x192 e 512x512)
      function createIconDataURL(size) {
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#198754';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.floor(size * 0.45)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('fx', size / 2, size / 2);
        return c.toDataURL('image/png');
      }

      const manifest = {
        name: 'Mini-Sheet PWA',
        short_name: 'MiniSheet',
        start_url: location.href,
        scope: './',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#198754',
        icons: [
          { src: createIconDataURL(192), sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: createIconDataURL(512), sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      };

      const manifestBlob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
      const manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      manifestLink.href = URL.createObjectURL(manifestBlob);
      document.head.appendChild(manifestLink);

      // Service Worker inline tramite Blob URL
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        const swCode = `
          const CACHE_NAME = 'mini-sheet-singlefile-v1';
          const URLS = [
            '${location.href}',
            'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css'
          ];
          self.addEventListener('install', e => {
            e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(URLS)));
            self.skipWaiting();
          });
          self.addEventListener('activate', e => {
            e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))));
            self.clients.claim();
          });
          self.addEventListener('fetch', e => {
            if (e.request.method !== 'GET') return;
            e.respondWith(
              caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
                return caches.open(CACHE_NAME).then(c => { c.put(e.request, res.clone()); return res; });
              }))
            );
          });
        `;
        const swBlob = new Blob([swCode], { type: 'application/javascript' });
        navigator.serviceWorker.register(URL.createObjectURL(swBlob)).catch(() => {});
      }
    })();

    /* =========================================================================
       2. MODULO COORDINATE (A1 <-> {row, col})
       ========================================================================= */
    const Coordinates = (() => {
      const MAX_ROWS = 100;
      const MAX_COLS = 100;

      function colToLetter(colIndex) {
        let temp = colIndex;
        let letter = '';
        while (temp >= 0) {
          letter = String.fromCharCode((temp % 26) + 65) + letter;
          temp = Math.floor(temp / 26) - 1;
        }
        return letter;
      }

      function letterToCol(letters) {
        if (!/^[A-Z]+$/.test(letters)) return -1;
        let col = 0;
        for (let i = 0; i < letters.length; i++) {
          col = col * 26 + (letters.charCodeAt(i) - 64);
        }
        return col - 1;
      }

      function toCellId(row, col) {
        return `${colToLetter(col)}${row + 1}`;
      }

      function fromCellId(cellId) {
        if (typeof cellId !== 'string') return null;
        const match = cellId.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
        if (!match) return null;
        const col = letterToCol(match[1]);
        const row = parseInt(match[2], 10) - 1;
        if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null;
        return { row, col, id: `${match[1]}${match[2]}` };
      }

      function expandRange(rangeStr) {
        const parts = rangeStr.split(':');
        if (parts.length !== 2) return null;
        const start = fromCellId(parts[0]);
        const end = fromCellId(parts[1]);
        if (!start || !end) return null;

        const minRow = Math.min(start.row, end.row);
        const maxRow = Math.max(start.row, end.row);
        const minCol = Math.min(start.col, end.col);
        const maxCol = Math.max(start.col, end.col);

        const cells = [];
        for (let r = minRow; r <= maxRow; r++) {
          for (let c = minCol; c <= maxCol; c++) {
            cells.push(toCellId(r, c));
          }
        }
        return cells;
      }

      return { MAX_ROWS, MAX_COLS, colToLetter, letterToCol, toCellId, fromCellId, expandRange };
    })();

    /* =========================================================================
       3. MOTORE DI CALCOLO (FORMULE, DIPENDENZE, RIFERIMENTI CIRCOLARI)
       ========================================================================= */
    class SpreadsheetEngine {
      constructor() {
        this.cells = new Map();
        this.dependencies = new Map();
        this.dependents = new Map();
      }

      getCell(cellId) {
        return this.cells.get(cellId) || { raw: '', value: '', error: null };
      }

      setCell(cellId, rawInput) {
        const cleanRaw = rawInput === null || rawInput === undefined ? '' : String(rawInput);
        this._clearDependencies(cellId);

        if (cleanRaw.trim() === '') {
          this.cells.delete(cellId);
        } else {
          this.cells.set(cellId, { raw: cleanRaw, value: '', error: null });
        }

        if (cleanRaw.trim().startsWith('=')) {
          const refs = this._extractReferences(cleanRaw.slice(1));
          const depSet = new Set(refs);
          this.dependencies.set(cellId, depSet);

          for (const ref of depSet) {
            if (!this.dependents.has(ref)) this.dependents.set(ref, new Set());
            this.dependents.get(ref).add(cellId);
          }
        }

        return this._recalculateCascade(cellId);
      }

      _clearDependencies(cellId) {
        const oldDeps = this.dependencies.get(cellId);
        if (oldDeps) {
          for (const ref of oldDeps) {
            const rev = this.dependents.get(ref);
            if (rev) rev.delete(cellId);
          }
          this.dependencies.delete(cellId);
        }
      }

      _extractReferences(formulaBody) {
        const refs = [];
        const withoutStrings = formulaBody.replace(/"[^"]*"/g, '');
        const rangeRegex = /\b([A-Z]+\d+:[A-Z]+\d+)\b/gi;
        let match;
        while ((match = rangeRegex.exec(withoutStrings)) !== null) {
          const expanded = Coordinates.expandRange(match[1].toUpperCase());
          if (expanded) refs.push(...expanded);
        }
        const singleRegex = /\b([A-Z]+\d+)\b/gi;
        while ((match = singleRegex.exec(withoutStrings)) !== null) {
          const parsed = Coordinates.fromCellId(match[1]);
          if (parsed) refs.push(parsed.id);
        }
        return refs;
      }

      _recalculateCascade(startCellId) {
        const visited = new Set();
        const order = [];
        const visit = (id) => {
          if (visited.has(id)) return;
          visited.add(id);
          const deps = this.dependents.get(id);
          if (deps) {
            for (const depId of deps) visit(depId);
          }
          order.push(id);
        };
        visit(startCellId);
        order.reverse();
        for (const id of order) this._evaluateSingleCell(id);
        return order;
      }

      _evaluateSingleCell(cellId) {
        const cell = this.cells.get(cellId);
        if (!cell) return;
        const raw = cell.raw.trim();

        if (raw.startsWith('=')) {
          if (this._hasCircularDependency(cellId)) {
            cell.value = '#CIRC!';
            cell.error = 'Riferimento circolare';
            return;
          }
          try {
            const result = this._evaluateFormula(raw.slice(1));
            cell.value = result;
            cell.error = typeof result === 'string' && result.startsWith('#') ? result : null;
          } catch (err) {
            const msg = err.message || '#VALORE!';
            cell.value = msg.startsWith('#') ? msg : '#VALORE!';
            cell.error = cell.value;
          }
          return;
        }

        if (raw !== '' && !isNaN(Number(raw))) {
          cell.value = Number(raw);
          cell.error = null;
          return;
        }

        cell.value = cell.raw;
        cell.error = null;
      }

      _hasCircularDependency(startId) {
        const visited = new Set();
        const stack = [startId];
        while (stack.length > 0) {
          const curr = stack.pop();
          const deps = this.dependencies.get(curr);
          if (!deps) continue;
          for (const next of deps) {
            if (next === startId) return true;
            if (!visited.has(next)) {
              visited.add(next);
              stack.push(next);
            }
          }
        }
        return false;
      }

      _evaluateFormula(expr) {
        let processed = expr.trim();
        if (!processed) return 0;

        const funcRegex = /([A-Z.]+)\(([^()]*)\)/i;
        let guard = 0;
        while (funcRegex.test(processed)) {
          if (++guard > 100) throw new Error('#VALORE!');
          processed = processed.replace(funcRegex, (_, funcName, argsStr) => {
            const res = this._executeFunction(funcName.toUpperCase(), argsStr);
            if (typeof res === 'string' && res.startsWith('#')) throw new Error(res);
            return typeof res === 'string' ? `"${res}"` : res;
          });
        }

        if (/^"[^"]*"$/.test(processed.trim())) {
          return processed.trim().slice(1, -1);
        }

        processed = processed.replace(/\b([A-Z]+\d+)\b/gi, (match) => {
          const coords = Coordinates.fromCellId(match);
          if (!coords) throw new Error('#RIF!');
          const target = this.getCell(coords.id);
          if (target.error) throw new Error(target.value);
          if (target.value === '' || target.value === null) return 0;
          if (typeof target.value === 'number') return target.value;
          throw new Error('#VALORE!');
        });

        if (/[A-Z_]/i.test(processed)) throw new Error('#NOME?');
        return this._evalArithmetic(processed);
      }

      _executeFunction(name, argsStr) {
        const args = this._splitArgs(argsStr);
        switch (name) {
          case 'SOMMA':
            return this._getNumericValuesFromArgs(args).reduce((a, b) => a + b, 0);
          case 'MEDIA': {
            const nums = this._getNumericValuesFromArgs(args);
            return nums.length === 0 ? '#DIV/0!' : nums.reduce((a, b) => a + b, 0) / nums.length;
          }
          case 'CONTA':
            return this._getNumericValuesFromArgs(args).length;
          case 'CONTA.VALORI':
            return this._getAllValuesFromArgs(args).filter(v => v !== '' && v !== null && v !== undefined).length;
          case 'MAX': {
            const nums = this._getNumericValuesFromArgs(args);
            return nums.length === 0 ? 0 : Math.max(...nums);
          }
          case 'MIN': {
            const nums = this._getNumericValuesFromArgs(args);
            return nums.length === 0 ? 0 : Math.min(...nums);
          }
          case 'CONTA.SE': {
            if (args.length !== 2) return '#VALORE!';
            const cells = this._resolveRangeOrList(args[0]);
            const pred = this._parseCondition(args[1]);
            return cells.filter(val => pred(val)).length;
          }
          case 'SOMMA.SE': {
            if (args.length < 2 || args.length > 3) return '#VALORE!';
            const condCells = this._resolveRangeOrList(args[0]);
            const sumCells = args.length === 3 ? this._resolveRangeOrList(args[2]) : condCells;
            const pred = this._parseCondition(args[1]);
            let sum = 0;
            for (let i = 0; i < condCells.length; i++) {
              if (pred(condCells[i]) && typeof sumCells[i] === 'number') sum += sumCells[i];
            }
            return sum;
          }
          case 'MEDIA.SE': {
            if (args.length < 2 || args.length > 3) return '#VALORE!';
            const condCells = this._resolveRangeOrList(args[0]);
            const avgCells = args.length === 3 ? this._resolveRangeOrList(args[2]) : condCells;
            const pred = this._parseCondition(args[1]);
            let sum = 0, count = 0;
            for (let i = 0; i < condCells.length; i++) {
              if (pred(condCells[i]) && typeof avgCells[i] === 'number') {
                sum += avgCells[i];
                count++;
              }
            }
            return count === 0 ? '#DIV/0!' : sum / count;
          }
          case 'SE': {
            if (args.length !== 3) return '#VALORE!';
            const condResult = this._evaluateConditionExpression(args[0]);
            const chosen = condResult ? args[1].trim() : args[2].trim();
            if (/^"[^"]*"$/.test(chosen)) return chosen.slice(1, -1);
            return this._evaluateFormula(chosen);
          }
          default:
            return '#NOME?';
        }
      }

      _splitArgs(str) {
        if (!str.trim()) return [];
        const args = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < str.length; i++) {
          const ch = str[i];
          if (ch === '"') inQuotes = !inQuotes;
          if ((ch === ';' || ch === ',') && !inQuotes) {
            args.push(current.trim());
            current = '';
          } else {
            current += ch;
          }
        }
        args.push(current.trim());
        return args;
      }

      _resolveRangeOrList(token) {
        const clean = token.trim().toUpperCase();
        if (clean.includes(':')) {
          const cellIds = Coordinates.expandRange(clean);
          if (!cellIds) throw new Error('#RIF!');
          return cellIds.map(id => {
            const c = this.getCell(id);
            if (c.error) throw new Error(c.value);
            return c.value;
          });
        }
        const single = Coordinates.fromCellId(clean);
        if (single) {
          const c = this.getCell(single.id);
          if (c.error) throw new Error(c.value);
          return [c.value];
        }
        throw new Error('#RIF!');
      }

      _getNumericValuesFromArgs(args) {
        const numbers = [];
        for (const arg of args) {
          const clean = arg.trim();
          if (clean.includes(':') || Coordinates.fromCellId(clean)) {
            for (const v of this._resolveRangeOrList(clean)) {
              if (typeof v === 'number' && !isNaN(v)) numbers.push(v);
            }
          } else {
            const val = this._evaluateFormula(clean);
            if (typeof val === 'number' && !isNaN(val)) numbers.push(val);
          }
        }
        return numbers;
      }

      _getAllValuesFromArgs(args) {
        const all = [];
        for (const arg of args) {
          const clean = arg.trim();
          if (clean.includes(':') || Coordinates.fromCellId(clean)) {
            all.push(...this._resolveRangeOrList(clean));
          } else if (clean !== '') {
            all.push(clean);
          }
        }
        return all;
      }

      _parseCondition(condToken) {
        let raw = condToken.trim();
        if (raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1);
        const match = raw.match(/^(>=|<=|<>|!=|>|<|=)?(.*)$/);
        const op = match[1] || '=';
        const targetRaw = match[2].trim();
        const targetNum = Number(targetRaw);
        const isNum = targetRaw !== '' && !isNaN(targetNum);

        return (cellVal) => {
          if (cellVal === '' || cellVal === null || cellVal === undefined) return op === '=' && targetRaw === '';
          if (isNum && typeof cellVal === 'number') {
            if (op === '>') return cellVal > targetNum;
            if (op === '<') return cellVal < targetNum;
            if (op === '>=') return cellVal >= targetNum;
            if (op === '<=') return cellVal <= targetNum;
            if (op === '<>' || op === '!=') return cellVal !== targetNum;
            return cellVal === targetNum;
          }
          const strCell = String(cellVal).toLowerCase();
          const strTarget = targetRaw.toLowerCase();
          if (op === '=') return strCell === strTarget;
          if (op === '<>' || op === '!=') return strCell !== strTarget;
          return false;
        };
      }

      _evaluateConditionExpression(expr) {
        const match = expr.match(/^(.*?)(>=|<=|<>|!=|=|>|<)(.*)$/);
        if (!match) return Boolean(this._evaluateFormula(expr));
        const left = this._evaluateFormula(match[1]);
        const op = match[2];
        const rightRaw = match[3].trim();
        const right = /^"[^"]*"$/.test(rightRaw) ? rightRaw.slice(1, -1) : this._evaluateFormula(rightRaw);
        if (op === '>') return left > right;
        if (op === '<') return left < right;
        if (op === '>=') return left >= right;
        if (op === '<=') return left <= right;
        if (op === '=') return left === right;
        if (op === '<>' || op === '!=') return left !== right;
        return false;
      }

      _evalArithmetic(expr) {
        const tokens = expr.match(/(\d+\.?\d*|\.\d+|[+\-*/()])/g);
        if (!tokens || tokens.join('') !== expr.replace(/\s+/g, '')) throw new Error('#VALORE!');
        let pos = 0;

        const parseExpression = () => {
          let value = parseTerm();
          while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
            const op = tokens[pos++];
            const right = parseTerm();
            value = op === '+' ? value + right : value - right;
          }
          return value;
        };

        const parseTerm = () => {
          let value = parseFactor();
          while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
            const op = tokens[pos++];
            const right = parseFactor();
            if (op === '/') {
              if (right === 0) throw new Error('#DIV/0!');
              value = value / right;
            } else {
              value = value * right;
            }
          }
          return value;
        };

        const parseFactor = () => {
          const token = tokens[pos++];
          if (token === undefined) throw new Error('#VALORE!');
          if (token === '+') return parseFactor();
          if (token === '-') return -parseFactor();
          if (token === '(') {
            const inner = parseExpression();
            if (tokens[pos++] !== ')') throw new Error('#VALORE!');
            return inner;
          }
          const num = Number(token);
          if (isNaN(num)) throw new Error('#VALORE!');
          return num;
        };

        const result = parseExpression();
        if (pos !== tokens.length) throw new Error('#VALORE!');
        return Math.round(result * 1e10) / 1e10;
      }
    }

    /* =========================================================================
       4. UI & VIRTUALIZZAZIONE DELLA GRIGLIA 100x100
       ========================================================================= */
    document.addEventListener('DOMContentLoaded', () => {
      const engine = new SpreadsheetEngine();

      const viewport = document.getElementById('grid-viewport');
      const spacer = document.getElementById('grid-spacer');
      const canvas = document.getElementById('grid-canvas');
      const formulaInput = document.getElementById('formula-input');
      const activeCellLabel = document.getElementById('active-cell-label');
      const statusMsg = document.getElementById('status-msg');
      const btnClear = document.getElementById('btn-clear');
      const btnExportCsv = document.getElementById('btn-export-csv');
      const btnInstall = document.getElementById('btn-install');
      const offlineBadge = document.getElementById('offline-badge');

      const CELL_WIDTH = window.innerWidth <= 576 ? 85 : 100;
      const CELL_HEIGHT = 28;
      const HEADER_WIDTH = window.innerWidth <= 576 ? 38 : 48;
      const HEADER_HEIGHT = 28;
      const BUFFER = 3;

      let selectedRow = 0;
      let selectedCol = 0;
      let isEditingInline = false;

      spacer.style.width = `${HEADER_WIDTH + Coordinates.MAX_COLS * CELL_WIDTH}px`;
      spacer.style.height = `${HEADER_HEIGHT + Coordinates.MAX_ROWS * CELL_HEIGHT}px`;

      loadFromStorage();

      let renderScheduled = false;
      function requestRender() {
        if (renderScheduled) return;
        renderScheduled = true;
        requestAnimationFrame(() => {
          renderVisibleGrid();
          renderScheduled = false;
        });
      }

      function renderVisibleGrid() {
        const scrollTop = viewport.scrollTop;
        const scrollLeft = viewport.scrollLeft;
        const viewHeight = viewport.clientHeight;
        const viewWidth = viewport.clientWidth;

        const startRow = Math.max(0, Math.floor(scrollTop / CELL_HEIGHT) - BUFFER);
        const endRow = Math.min(Coordinates.MAX_ROWS - 1, Math.ceil((scrollTop + viewHeight) / CELL_HEIGHT) + BUFFER);
        const startCol = Math.max(0, Math.floor(scrollLeft / CELL_WIDTH) - BUFFER);
        const endCol = Math.min(Coordinates.MAX_COLS - 1, Math.ceil((scrollLeft + viewWidth) / CELL_WIDTH) + BUFFER);

        const offsetX = startCol * CELL_WIDTH;
        const offsetY = startRow * CELL_HEIGHT;
        const fragment = document.createDocumentFragment();

        // Intestazioni Colonne
        const headerRow = document.createElement('div');
        headerRow.className = 'grid-header-row';
        headerRow.style.paddingLeft = `${offsetX}px`;

        const corner = document.createElement('div');
        corner.className = 'corner-cell';
        corner.style.marginLeft = `-${offsetX}px`;
        headerRow.appendChild(corner);

        for (let c = startCol; c <= endCol; c++) {
          const colHeader = document.createElement('div');
          colHeader.className = 'col-header' + (c === selectedCol ? ' active-header' : '');
          colHeader.textContent = Coordinates.colToLetter(c);
          headerRow.appendChild(colHeader);
        }
        fragment.appendChild(headerRow);

        // Righe visibili
        const rowsContainer = document.createElement('div');
        rowsContainer.style.transform = `translate(${offsetX}px, ${offsetY}px)`;

        for (let r = startRow; r <= endRow; r++) {
          const rowDiv = document.createElement('div');
          rowDiv.className = 'grid-row';

          const rowHeader = document.createElement('div');
          rowHeader.className = 'row-header' + (r === selectedRow ? ' active-header' : '');
          rowHeader.style.marginLeft = `-${offsetX}px`;
          rowHeader.textContent = r + 1;
          rowDiv.appendChild(rowHeader);

          for (let c = startCol; c <= endCol; c++) {
            const cellId = Coordinates.toCellId(r, c);
            const cellData = engine.getCell(cellId);
            const isSelected = r === selectedRow && c === selectedCol;

            const cellDiv = document.createElement('div');
            cellDiv.className = 'grid-cell';
            cellDiv.dataset.row = r;
            cellDiv.dataset.col = c;
            cellDiv.dataset.id = cellId;

            if (isSelected) cellDiv.classList.add('selected');
            if (cellData.error) cellDiv.classList.add('cell-error');
            if (typeof cellData.value === 'number') cellDiv.classList.add('align-right');

            cellDiv.textContent = cellData.value !== undefined ? cellData.value : '';
            cellDiv.addEventListener('dblclick', () => startInlineEdit(cellDiv, r, c));
            rowDiv.appendChild(cellDiv);
          }
          rowsContainer.appendChild(rowDiv);
        }

        fragment.appendChild(rowsContainer);
        canvas.innerHTML = '';
        canvas.appendChild(fragment);
      }

      function selectCell(row, col, ensureVisible = true) {
        if (isEditingInline) commitInlineEdit();
        selectedRow = Math.max(0, Math.min(Coordinates.MAX_ROWS - 1, row));
        selectedCol = Math.max(0, Math.min(Coordinates.MAX_COLS - 1, col));

        const cellId = Coordinates.toCellId(selectedRow, selectedCol);
        const cellData = engine.getCell(cellId);
        activeCellLabel.textContent = cellId;
        formulaInput.value = cellData.raw || '';

        if (ensureVisible) scrollIntoViewIfNeeded(selectedRow, selectedCol);
        requestRender();
      }

      function scrollIntoViewIfNeeded(row, col) {
        const cellTop = row * CELL_HEIGHT;
        const cellBottom = cellTop + CELL_HEIGHT;
        const cellLeft = col * CELL_WIDTH;
        const cellRight = cellLeft + CELL_WIDTH;

        const viewTop = viewport.scrollTop;
        const viewBottom = viewTop + viewport.clientHeight - HEADER_HEIGHT;
        const viewLeft = viewport.scrollLeft;
        const viewRight = viewLeft + viewport.clientWidth - HEADER_WIDTH;

        if (cellTop < viewTop) viewport.scrollTop = cellTop;
        else if (cellBottom > viewBottom) viewport.scrollTop = cellBottom - (viewport.clientHeight - HEADER_HEIGHT);

        if (cellLeft < viewLeft) viewport.scrollLeft = cellLeft;
        else if (cellRight > viewRight) viewport.scrollLeft = cellRight - (viewport.clientWidth - HEADER_WIDTH);
      }

      function commitCellValue(row, col, rawValue) {
        const t0 = performance.now();
        const cellId = Coordinates.toCellId(row, col);
        const updated = engine.setCell(cellId, rawValue);
        const elapsed = (performance.now() - t0).toFixed(1);

        saveToStorage();
        statusMsg.textContent = `Aggiornate ${updated.length} celle in ${elapsed} ms`;
        requestRender();
      }

      let activeInlineInput = null;
      function startInlineEdit(cellDiv, row, col, initialChar = null) {
        if (isEditingInline) return;
        isEditingInline = true;

        const cellId = Coordinates.toCellId(row, col);
        const cellData = engine.getCell(cellId);

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'cell-inline-editor';
        input.value = initialChar !== null ? initialChar : (cellData.raw || '');
        activeInlineInput = input;

        cellDiv.appendChild(input);
        input.focus();

        input.addEventListener('input', () => { formulaInput.value = input.value; });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitInlineEdit();
            selectCell(row + 1, col);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            commitInlineEdit();
            selectCell(row, col + (e.shiftKey ? -1 : 1));
          } else if (e.key === 'Escape') {
            e.preventDefault();
            isEditingInline = false;
            activeInlineInput = null;
            formulaInput.value = cellData.raw || '';
            requestRender();
          }
        });
        input.addEventListener('blur', () => { if (isEditingInline) commitInlineEdit(); });
      }

      function commitInlineEdit() {
        if (!isEditingInline || !activeInlineInput) return;
        const val = activeInlineInput.value;
        isEditingInline = false;
        activeInlineInput = null;
        commitCellValue(selectedRow, selectedCol, val);
      }

      viewport.addEventListener('scroll', requestRender, { passive: true });
      window.addEventListener('resize', requestRender);

      canvas.addEventListener('mousedown', (e) => {
        const cell = e.target.closest('.grid-cell');
        if (!cell) return;
        selectCell(parseInt(cell.dataset.row, 10), parseInt(cell.dataset.col, 10), false);
      });

      formulaInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitCellValue(selectedRow, selectedCol, formulaInput.value);
          selectCell(selectedRow + 1, selectedCol);
          formulaInput.blur();
        } else if (e.key === 'Escape') {
          const cellData = engine.getCell(Coordinates.toCellId(selectedRow, selectedCol));
          formulaInput.value = cellData.raw || '';
          formulaInput.blur();
        }
      });

      document.addEventListener('keydown', (e) => {
        if (isEditingInline || document.activeElement === formulaInput) return;
        switch (e.key) {
          case 'ArrowUp': e.preventDefault(); selectCell(selectedRow - 1, selectedCol); break;
          case 'ArrowDown': e.preventDefault(); selectCell(selectedRow + 1, selectedCol); break;
          case 'ArrowLeft': e.preventDefault(); selectCell(selectedRow, selectedCol - 1); break;
          case 'ArrowRight': e.preventDefault(); selectCell(selectedRow, selectedCol + 1); break;
          case 'Tab': e.preventDefault(); selectCell(selectedRow, selectedCol + (e.shiftKey ? -1 : 1)); break;
          case 'Enter': {
            e.preventDefault();
            const el = canvas.querySelector('.grid-cell.selected');
            if (el) startInlineEdit(el, selectedRow, selectedCol);
            break;
          }
          case 'PageDown': e.preventDefault(); selectCell(selectedRow + 20, selectedCol); break;
          case 'PageUp': e.preventDefault(); selectCell(selectedRow - 20, selectedCol); break;
          case 'Delete':
          case 'Backspace':
            e.preventDefault();
            commitCellValue(selectedRow, selectedCol, '');
            formulaInput.value = '';
            break;
          default:
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              const el = canvas.querySelector('.grid-cell.selected');
              if (el) {
                formulaInput.value = e.key;
                startInlineEdit(el, selectedRow, selectedCol, e.key);
              }
            }
        }
      });

      function saveToStorage() {
        const dump = {};
        for (const [id, data] of engine.cells.entries()) {
          if (data.raw !== '') dump[id] = data.raw;
        }
        localStorage.setItem('mini_sheet_data_v1', JSON.stringify(dump));
      }

      function loadFromStorage() {
        try {
          const raw = localStorage.getItem('mini_sheet_data_v1');
          if (!raw) return;
          const dump = JSON.parse(raw);
          for (const [id, val] of Object.entries(dump)) engine.setCell(id, val);
        } catch (e) {}
      }

      btnClear.addEventListener('click', () => {
        if (!confirm('Vuoi cancellare tutti i dati del foglio?')) return;
        engine.cells.clear();
        engine.dependencies.clear();
        engine.dependents.clear();
        localStorage.removeItem('mini_sheet_data_v1');
        selectCell(0, 0);
        statusMsg.textContent = 'Foglio svuotato';
      });

      btnExportCsv.addEventListener('click', () => {
        let maxR = 0, maxC = 0;
        for (const id of engine.cells.keys()) {
          const pos = Coordinates.fromCellId(id);
          if (pos) {
            if (pos.row > maxR) maxR = pos.row;
            if (pos.col > maxC) maxC = pos.col;
          }
        }
        const lines = [];
        for (let r = 0; r <= maxR; r++) {
          const rowVals = [];
          for (let c = 0; c <= maxC; c++) {
            const val = engine.getCell(Coordinates.toCellId(r, c)).value;
            const str = val === undefined || val === null ? '' : String(val);
            rowVals.push(`"${str.replace(/"/g, '""')}"`);
          }
          lines.push(rowVals.join(';'));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mini-sheet-export.csv';
        a.click();
        URL.revokeObjectURL(url);
      });

      let deferredPrompt;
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

      function updateOnlineStatus() {
        offlineBadge.classList.toggle('d-none', navigator.onLine);
      }
      window.addEventListener('online', updateOnlineStatus);
      window.addEventListener('offline', updateOnlineStatus);
      updateOnlineStatus();

      selectCell(0, 0);
    });
  </script>
</body>
</html>
