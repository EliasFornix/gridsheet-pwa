(function (global) {
  function colIndexToLetter(col) {
    let letter = '';
    let temp = col;
    while (temp >= 0) {
      letter = String.fromCharCode((temp % 26) + 65) + letter;
      temp = Math.floor(temp / 26) - 1;
    }
    return letter;
  }

  function letterToColIndex(letters) {
    let col = 0;
    const upper = letters.toUpperCase();
    for (let i = 0; i < upper.length; i++) {
      col = col * 26 + (upper.charCodeAt(i) - 64);
    }
    return col - 1;
  }

  function toCellId(row, col) {
    return `${colIndexToLetter(col)}${row + 1}`;
  }

  function parseCellId(cellId, maxRows = 50, maxCols = 26) {
    const match = /^([A-Za-z]+)(\d+)$/.exec(String(cellId).trim());
    if (!match) return null;
    const col = letterToColIndex(match[1]);
    const row = parseInt(match[2], 10) - 1;
    if (row < 0 || row >= maxRows || col < 0 || col >= maxCols) return null;
    return { row, col };
  }

  function expandRange(rangeStr, maxRows = 50, maxCols = 26) {
    const parts = rangeStr.split(':');
    if (parts.length !== 2) return null;
    const start = parseCellId(parts[0], maxRows, maxCols);
    const end = parseCellId(parts[1], maxRows, maxCols);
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

  function shiftFormulaReferences(formula, type, index, delta, maxRows, maxCols) {
    if (!formula || !formula.startsWith('=')) return formula;
    return formula.replace(/\b([A-Za-z]+)(\d+)\b/g, (match, colLetters, rowStr) => {
      let col = letterToColIndex(colLetters);
      let row = parseInt(rowStr, 10) - 1;
      if (type === 'row') {
        if (delta < 0 && row === index) return '#RIF!';
        if (row >= index) row += delta;
      } else if (type === 'col') {
        if (delta < 0 && col === index) return '#RIF!';
        if (col >= index) col += delta;
      }
      if (row < 0 || row >= maxRows || col < 0 || col >= maxCols) return '#RIF!';
      return toCellId(row, col);
    });
  }

  class SpreadsheetEngine {
    constructor(rows = 50, cols = 26) {
      this.rows = rows;
      this.cols = cols;
      this.rawValues = new Map();
      this.computedValues = new Map();
      this.dependencies = new Map();
      this.dependents = new Map();
    }

    getRaw(cellId) {
      return this.rawValues.get(cellId) ?? '';
    }

    getValue(cellId) {
      return this.computedValues.has(cellId) ? this.computedValues.get(cellId) : '';
    }

    setCell(cellId, rawInput) {
      const trimmed = String(rawInput ?? '').trim();
      const oldDeps = this.dependencies.get(cellId);
      if (oldDeps) {
        for (const dep of oldDeps) {
          this.dependents.get(dep)?.delete(cellId);
        }
        this.dependencies.delete(cellId);
      }

      if (trimmed === '') {
        this.rawValues.delete(cellId);
        this.computedValues.delete(cellId);
      } else {
        this.rawValues.set(cellId, trimmed);
      }

      const affected = this._getRecalculationOrder(cellId);
      for (const id of affected) {
        this._evaluateCell(id, new Set());
      }
      return affected;
    }

    recalculateAll() {
      this.dependencies.clear();
      this.dependents.clear();
      this.computedValues.clear();
      for (const cellId of this.rawValues.keys()) {
        this._evaluateCell(cellId, new Set());
      }
    }

    mutateStructure(type, index, delta) {
      const newRaw = new Map();
      for (const [cellId, raw] of this.rawValues.entries()) {
        const pos = parseCellId(cellId, this.rows, this.cols);
        if (!pos) continue;
        let { row, col } = pos;
        if (type === 'row') {
          if (delta < 0 && row === index) continue;
          if (row >= index) row += delta;
        } else {
          if (delta < 0 && col === index) continue;
          if (col >= index) col += delta;
        }
        if (row >= 0 && row < this.rows && col >= 0 && col < this.cols) {
          newRaw.set(toCellId(row, col), shiftFormulaReferences(raw, type, index, delta, this.rows, this.cols));
        }
      }
      this.rawValues = newRaw;
      this.recalculateAll();
    }

    _getRecalculationOrder(startCellId) {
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
      return order.reverse();
    }

    _registerDependency(cellId, targetId) {
      if (!this.dependencies.has(cellId)) this.dependencies.set(cellId, new Set());
      this.dependencies.get(cellId).add(targetId);
      if (!this.dependents.has(targetId)) this.dependents.set(targetId, new Set());
      this.dependents.get(targetId).add(cellId);
    }

    _evaluateCell(cellId, callStack) {
      const raw = this.rawValues.get(cellId);
      if (raw === undefined || raw === '') {
        this.computedValues.delete(cellId);
        return '';
      }

      if (!raw.startsWith('=')) {
        const num = Number(raw.replace(',', '.'));
        const val = !isNaN(num) && raw !== '' && !/^0\d+/.test(raw) ? num : raw;
        this.computedValues.set(cellId, val);
        return val;
      }

      if (callStack.has(cellId)) {
        this.computedValues.set(cellId, '#CIRC!');
        return '#CIRC!';
      }

      callStack.add(cellId);
      try {
        const result = this._evalFormula(raw.slice(1).trim(), cellId, callStack);
        this.computedValues.set(cellId, result);
        return result;
      } catch (err) {
        const code = err && typeof err.message === 'string' && err.message.startsWith('#') ? err.message : '#VALORE!';
        this.computedValues.set(cellId, code);
        return code;
      } finally {
        callStack.delete(cellId);
      }
    }

    _evalFormula(expr, currentCellId, callStack) {
      if (expr === '') return '';
      if (expr.includes('#RIF!')) throw new Error('#RIF!');

      let processed = expr;
      let safety = 0;
      const funcRegex = /([A-ZÀ-Ü\.]+)\(([^()]*)\)/gi;

      while (funcRegex.test(processed)) {
        if (++safety > 60) throw new Error('#VALORE!');
        processed = processed.replace(funcRegex, (_, funcName, argsStr) => {
          const val = this._executeFunction(funcName.toUpperCase(), argsStr, currentCellId, callStack);
          if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
          return typeof val === 'string' ? `"${val.replace(/"/g, '\\"')}"` : val;
        });
      }

      processed = this._replaceCellRefs(processed, currentCellId, callStack);
      const withoutStrings = processed.replace(/"[^"]*"/g, '');
      if (/[A-Za-z_]/.test(withoutStrings)) throw new Error('#NOME?');
      if (/^"[^"]*"$/.test(processed.trim())) return processed.trim().slice(1, -1);

      processed = processed.replace(/\^/g, '**');
      if (!/^[0-9+\-*/().\s"<>=!&|]+$/.test(processed)) throw new Error('#VALORE!');

      const res = Function(`"use strict"; return (${processed});`)();
      if (typeof res === 'number') {
        if (!isFinite(res)) throw new Error('#DIV/0!');
        if (isNaN(res)) throw new Error('#VALORE!');
        return Math.round(res * 1e10) / 1e10;
      }
      return res;
    }

    _replaceCellRefs(expr, currentCellId, callStack) {
      return expr.split(/("[^"]*")/g).map((part, idx) => {
        if (idx % 2 === 1) return part;
        return part.replace(/\b([A-Za-z]+\d+)\b/g, (match) => {
          const parsed = parseCellId(match, this.rows, this.cols);
          if (!parsed) throw new Error('#RIF!');
          const targetId = match.toUpperCase();
          this._registerDependency(currentCellId, targetId);
          if (callStack.has(targetId) || targetId === currentCellId) throw new Error('#CIRC!');
          const val = this.getValue(targetId);
          if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
          if (val === '' || val === null || val === undefined) return 0;
          if (typeof val === 'string') return `"${val.replace(/"/g, '\\"')}"`;
          return val;
        });
      }).join('');
    }

    _splitArgs(argsStr) {
      const args = [];
      let current = '';
      let inQuotes = false;
      for (const ch of argsStr) {
        if (ch === '"') inQuotes = !inQuotes;
        if (ch === ';' && !inQuotes) {
          args.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      if (current.trim() !== '') args.push(current.trim());
      return args;
    }

    _resolveRangeValues(rangeArg, currentCellId, callStack) {
      const cells = expandRange(rangeArg, this.rows, this.cols);
      if (!cells) throw new Error('#VALORE!');
      return cells.map((id) => {
        this._registerDependency(currentCellId, id);
        if (callStack.has(id) || id === currentCellId) throw new Error('#CIRC!');
        const val = this.getValue(id);
        if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
        return val;
      });
    }

    _collectNumericValues(args, currentCellId, callStack) {
      const nums = [];
      for (const arg of args) {
        if (arg.includes(':')) {
          const vals = this._resolveRangeValues(arg, currentCellId, callStack);
          for (const v of vals) {
            if (typeof v === 'number') nums.push(v);
          }
        } else {
          const v = this._evalFormula(arg, currentCellId, callStack);
          if (typeof v === 'number') nums.push(v);
        }
      }
      return nums;
    }

    _matchesCriteria(val, criteriaRaw) {
      const clean = criteriaRaw.replace(/^"|"$/g, '').trim();
      const opMatch = /^(>=|<=|<>|!=|>|<|=)(.*)$/.exec(clean);
      if (opMatch) {
        const op = opMatch[1];
        const targetNum = Number(opMatch[2]);
        if (typeof val === 'number' && !isNaN(targetNum)) {
          switch (op) {
            case '>': return val > targetNum;
            case '<': return val < targetNum;
            case '>=': return val >= targetNum;
            case '<=': return val <= targetNum;
            case '=': return val === targetNum;
            case '<>':
            case '!=': return val !== targetNum;
          }
        }
        return op === '=' ? String(val).toLowerCase() === opMatch[2].toLowerCase() : false;
      }
      const numCrit = Number(clean);
      return !isNaN(numCrit) && clean !== '' ? val === numCrit : String(val).toLowerCase() === clean.toLowerCase();
    }

    _evalCondition(condStr, currentCellId, callStack) {
      const match = /^(.*?)(>=|<=|<>|!=|=|>|<)(.*)$/.exec(condStr);
      if (!match) return Boolean(this._evalFormula(condStr, currentCellId, callStack));
      const left = this._evalFormula(match[1], currentCellId, callStack);
      const right = this._evalFormula(match[3], currentCellId, callStack);
      switch (match[2]) {
        case '=': return left === right;
        case '<>':
        case '!=': return left !== right;
        case '>': return left > right;
        case '<': return left < right;
        case '>=': return left >= right;
        case '<=': return left <= right;
        default: return false;
      }
    }

    _executeFunction(name, argsStr, currentCellId, callStack) {
      const args = this._splitArgs(argsStr);
      switch (name) {
        case 'SOMMA': {
          const nums = this._collectNumericValues(args, currentCellId, callStack);
          return nums.reduce((acc, n) => acc + n, 0);
        }
        case 'MEDIA': {
          const nums = this._collectNumericValues(args, currentCellId, callStack);
          if (nums.length === 0) throw new Error('#DIV/0!');
          return nums.reduce((acc, n) => acc + n, 0) / nums.length;
        }
        case 'CONTA': {
          return this._collectNumericValues(args, currentCellId, callStack).length;
        }
        case 'CONTA.VALORI': {
          let count = 0;
          for (const arg of args) {
            const vals = arg.includes(':')
              ? this._resolveRangeValues(arg, currentCellId, callStack)
              : [this._evalFormula(arg, currentCellId, callStack)];
            for (const v of vals) {
              if (v !== '' && v !== null && v !== undefined) count++;
            }
          }
          return count;
        }
        case 'MAX': {
          const nums = this._collectNumericValues(args, currentCellId, callStack);
          return nums.length ? Math.max(...nums) : 0;
        }
        case 'MIN': {
          const nums = this._collectNumericValues(args, currentCellId, callStack);
          return nums.length ? Math.min(...nums) : 0;
        }
        case 'ARROTONDA': {
          const num = Number(this._evalFormula(args[0], currentCellId, callStack));
          const dec = args.length > 1 ? Number(this._evalFormula(args[1], currentCellId, callStack)) : 0;
          if (isNaN(num) || isNaN(dec)) throw new Error('#VALORE!');
          const factor = Math.pow(10, dec);
          return Math.round(num * factor) / factor;
        }
        case 'ASS': {
          const num = Number(this._evalFormula(args[0], currentCellId, callStack));
          if (isNaN(num)) throw new Error('#VALORE!');
          return Math.abs(num);
        }
        case 'RADQ': {
          const num = Number(this._evalFormula(args[0], currentCellId, callStack));
          if (isNaN(num) || num < 0) throw new Error('#VALORE!');
          return Math.sqrt(num);
        }
        case 'SOMMA.SE': {
          if (args.length < 2) throw new Error('#VALORE!');
          const critVals = this._resolveRangeValues(args[0], currentCellId, callStack);
          const sumVals = args.length === 3 ? this._resolveRangeValues(args[2], currentCellId, callStack) : critVals;
          let sum = 0;
          for (let i = 0; i < critVals.length; i++) {
            if (critVals[i] !== '' && this._matchesCriteria(critVals[i], args[1]) && typeof sumVals[i] === 'number') {
              sum += sumVals[i];
            }
          }
          return sum;
        }
        case 'CONTA.SE': {
          if (args.length < 2) throw new Error('#VALORE!');
          const critVals = this._resolveRangeValues(args[0], currentCellId, callStack);
          let count = 0;
          for (let i = 0; i < critVals.length; i++) {
            if (critVals[i] !== '' && this._matchesCriteria(critVals[i], args[1])) count++;
          }
          return count;
        }
        case 'SE': {
          if (args.length < 2) throw new Error('#VALORE!');
          const cond = this._evalCondition(args[0], currentCellId, callStack);
          return cond
            ? this._evalFormula(args[1], currentCellId, callStack)
            : (args.length >= 3 ? this._evalFormula(args[2], currentCellId, callStack) : 'FALSO');
        }
        case 'E': {
          return args.every((a) => Boolean(this._evalCondition(a, currentCellId, callStack))) ? 'VERO' : 'FALSO';
        }
        case 'O': {
          return args.some((a) => Boolean(this._evalCondition(a, currentCellId, callStack))) ? 'VERO' : 'FALSO';
        }
        case 'CONCAT':
        case 'CONCATENA': {
          return args.map((a) => String(this._evalFormula(a, currentCellId, callStack))).join('');
        }
        case 'MAIUSC': {
          return String(this._evalFormula(args[0], currentCellId, callStack)).toUpperCase();
        }
        case 'MINUSC': {
          return String(this._evalFormula(args[0], currentCellId, callStack)).toLowerCase();
        }
        case 'LUNGHEZZA': {
          return String(this._evalFormula(args[0], currentCellId, callStack)).length;
        }
        case 'OGGI': {
          return new Date().toLocaleDateString('it-IT');
        }
        default:
          throw new Error('#NOME?');
      }
    }
  }

  global.SheetUtils = {
    colIndexToLetter,
    letterToColIndex,
    toCellId,
    parseCellId,
    expandRange,
    shiftFormulaReferences,
    SpreadsheetEngine
  };
})(window);
