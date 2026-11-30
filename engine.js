import { parseCellId, expandRange, toCellId, shiftFormulaReferences } from './coordinates.js';

export class SpreadsheetEngine {
  constructor(rows = 100, cols = 100) {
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
        const shiftedRaw = shiftFormulaReferences(raw, type, index, delta, this.rows, this.cols);
        newRaw.set(toCellId(row, col), shiftedRaw);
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
        for (const depId of deps) {
          visit(depId);
        }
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
      const num = Number(raw);
      const val = !isNaN(num) && raw !== '' ? num : raw;
      this.computedValues.set(cellId, val);
      return val;
    }

    if (callStack.has(cellId)) {
      this.computedValues.set(cellId, '#CIRC!');
      return '#CIRC!';
    }

    callStack.add(cellId);
    try {
      const expr = raw.slice(1).trim();
      const result = this._evalFormula(expr, cellId, callStack);
      this.computedValues.set(cellId, result);
      return result;
    } catch (err) {
      const code = err && typeof err.message === 'string' && err.message.startsWith('#')
        ? err.message
        : '#VALORE!';
      this.computedValues.set(cellId, code);
      return code;
    } finally {
      callStack.delete(cellId);
    }
  }

  _evalFormula(expr, currentCellId, callStack) {
    if (expr.includes('#RIF!')) throw new Error('#RIF!');

    let processed = expr;
    const funcRegex = /([A-ZÀ-Ü\.]+)\(([^()]*)\)/gi;

    let safety = 0;
    while (funcRegex.test(processed)) {
      if (++safety > 60) throw new Error('#VALORE!');
      processed = processed.replace(funcRegex, (_, funcName, argsStr) => {
        const val = this._executeFunction(funcName.toUpperCase(), argsStr, currentCellId, callStack);
        if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
        return typeof val === 'string' ? `"${val.replace(/"/g, '\"')}"` : val;
      });
    }

    processed = this._replaceCellRefs(processed, currentCellId, callStack);

    const withoutStrings = processed.replace(/"[^"]*"/g, '');
    if (/[A-Za-z_]/.test(withoutStrings)) {
      throw new Error('#NOME?');
    }

    if (/^"[^"]*"$/.test(processed.trim())) {
      return processed.trim().slice(1, -1);
    }

    if (!/^[0-9+\-*/().\s"<>=!&|]+$/.test(processed)) {
      throw new Error('#VALORE!');
    }

    const res = Function(`"use strict"; return (${processed});`)();
    if (typeof res === 'number') {
      if (!isFinite(res)) throw new Error('#DIV/0!');
      if (isNaN(res)) throw new Error('#VALORE!');
      return Math.round(res * 1e10) / 1e10;
    }
    return res;
  }

  _replaceCellRefs(expr, currentCellId, callStack) {
    const parts = expr.split(/("[^"]*")/g);
    return parts.map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(/([A-Za-z]+\d+)/g, (match) => {
        const parsed = parseCellId(match, this.rows, this.cols);
        if (!parsed) throw new Error('#RIF!');
        const targetId = match.toUpperCase();
        this._registerDependency(currentCellId, targetId);

        if (callStack.has(targetId) || targetId === currentCellId) {
          throw new Error('#CIRC!');
        }

        const val = this.getValue(targetId);
        if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
        if (val === '' || val === null || val === undefined) return 0;
        if (typeof val === 'string') return `"${val.replace(/"/g, '\"')}"`;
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
    if (!cells) {
      if (/^[A-Za-z]+\d+:[A-Za-z]+\d+$/.test(rangeArg.trim())) {
        throw new Error('#RIF!');
      }
      throw new Error('#VALORE!');
    }
    return cells.map((id) => {
      this._registerDependency(currentCellId, id);
      if (callStack.has(id) || id === currentCellId) {
        throw new Error('#CIRC!');
      }
      const val = this.getValue(id);
      if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
      return val;
    });
  }

  _matchesCriteria(val, criteriaRaw) {
    const clean = criteriaRaw.replace(/^"|"$/g, '').trim();
    const opMatch = /^(>=|<=|<>|!=|>|<|=)(.*)$/.exec(clean);

    if (opMatch) {
      const op = opMatch[1];
      const targetStr = opMatch[2].trim();
      const targetNum = Number(targetStr);
      const isTargetNum = !isNaN(targetNum) && targetStr !== '';

      if (typeof val === 'number' && isTargetNum) {
        switch (op) {
          case '>': return val > targetNum;
          case '<': return val < targetNum;
          case '>=': return val >= targetNum;
          case '<=': return val <= targetNum;
          case '=': return val === targetNum;
          case '<>':
          case '!=': return val !== targetNum;
        }
      } else {
        const valStr = String(val).toLowerCase();
        const cmpStr = targetStr.toLowerCase();
        if (op === '=') return valStr === cmpStr;
        if (op === '<>' || op === '!=') return valStr !== cmpStr;
        return false;
      }
    }

    const numCrit = Number(clean);
    if (!isNaN(numCrit) && clean !== '') {
      return val === numCrit;
    }
    return String(val).toLowerCase() === clean.toLowerCase();
  }

  _evalCondition(condStr, currentCellId, callStack) {
    const match = /^(.*?)(>=|<=|<>|!=|=|>|<)(.*)$/.exec(condStr);
    if (!match) {
      const v = this._evalFormula(condStr, currentCellId, callStack);
      return Boolean(v);
    }
    const left = this._evalFormula(match[1], currentCellId, callStack);
    const op = match[2];
    const right = this._evalFormula(match[3], currentCellId, callStack);

    switch (op) {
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
        let sum = 0;
        for (const arg of args) {
          if (arg.includes(':')) {
            const vals = this._resolveRangeValues(arg, currentCellId, callStack);
            for (const v of vals) if (typeof v === 'number') sum += v;
          } else {
            const v = this._evalFormula(arg, currentCellId, callStack);
            if (typeof v === 'number') sum += v;
          }
        }
        return sum;
      }

      case 'MEDIA': {
        let sum = 0;
        let count = 0;
        for (const arg of args) {
          const vals = arg.includes(':')
            ? this._resolveRangeValues(arg, currentCellId, callStack)
            : [this._evalFormula(arg, currentCellId, callStack)];
          for (const v of vals) {
            if (typeof v === 'number') {
              sum += v;
              count++;
            }
          }
        }
        if (count === 0) throw new Error('#DIV/0!');
        return sum / count;
      }

      case 'CONTA': {
        let count = 0;
        for (const arg of args) {
          const vals = arg.includes(':')
            ? this._resolveRangeValues(arg, currentCellId, callStack)
            : [this._evalFormula(arg, currentCellId, callStack)];
          for (const v of vals) if (typeof v === 'number') count++;
        }
        return count;
      }

      case 'CONTA.VALORI': {
        let count = 0;
        for (const arg of args) {
          const vals = arg.includes(':')
            ? this._resolveRangeValues(arg, currentCellId, callStack)
            : [this._evalFormula(arg, currentCellId, callStack)];
          for (const v of vals) if (v !== '' && v !== null && v !== undefined) count++;
        }
        return count;
      }

      case 'MAX': {
        let max = -Infinity;
        let found = false;
        for (const arg of args) {
          const vals = arg.includes(':')
            ? this._resolveRangeValues(arg, currentCellId, callStack)
            : [this._evalFormula(arg, currentCellId, callStack)];
          for (const v of vals) {
            if (typeof v === 'number') {
              if (v > max) max = v;
              found = true;
            }
          }
        }
        return found ? max : 0;
      }

      case 'MIN': {
        let min = Infinity;
        let found = false;
        for (const arg of args) {
          const vals = arg.includes(':')
            ? this._resolveRangeValues(arg, currentCellId, callStack)
            : [this._evalFormula(arg, currentCellId, callStack)];
          for (const v of vals) {
            if (typeof v === 'number') {
              if (v < min) min = v;
              found = true;
            }
          }
        }
        return found ? min : 0;
      }

      case 'CONTA.SE': {
        if (args.length !== 2) throw new Error('#VALORE!');
        const vals = this._resolveRangeValues(args[0], currentCellId, callStack);
        let count = 0;
        for (const v of vals) {
          if (v !== '' && this._matchesCriteria(v, args[1])) count++;
        }
        return count;
      }

      case 'SOMMA.SE': {
        if (args.length < 2 || args.length > 3) throw new Error('#VALORE!');
        const critVals = this._resolveRangeValues(args[0], currentCellId, callStack);
        const sumVals = args.length === 3
          ? this._resolveRangeValues(args[2], currentCellId, callStack)
          : critVals;
        let sum = 0;
        for (let i = 0; i < critVals.length; i++) {
          if (critVals[i] !== '' && this._matchesCriteria(critVals[i], args[1])) {
            if (typeof sumVals[i] === 'number') sum += sumVals[i];
          }
        }
        return sum;
      }

      case 'MEDIA.SE': {
        if (args.length < 2 || args.length > 3) throw new Error('#VALORE!');
        const critVals = this._resolveRangeValues(args[0], currentCellId, callStack);
        const avgVals = args.length === 3
          ? this._resolveRangeValues(args[2], currentCellId, callStack)
          : critVals;
        let sum = 0;
        let count = 0;
        for (let i = 0; i < critVals.length; i++) {
          if (critVals[i] !== '' && this._matchesCriteria(critVals[i], args[1])) {
            if (typeof avgVals[i] === 'number') {
              sum += avgVals[i];
              count++;
            }
          }
        }
        if (count === 0) throw new Error('#DIV/0!');
        return sum / count;
      }

      case 'SE': {
        if (args.length < 2 || args.length > 3) throw new Error('#VALORE!');
        const cond = this._evalCondition(args[0], currentCellId, callStack);
        if (cond) return this._evalFormula(args[1], currentCellId, callStack);
        return args.length === 3 ? this._evalFormula(args[2], currentCellId, callStack) : 'FALSO';
      }

      case 'ARROTONDA': {
        if (args.length < 1 || args.length > 2) throw new Error('#VALORE!');
        const num = Number(this._evalFormula(args[0], currentCellId, callStack));
        const digits = args.length === 2 ? Number(this._evalFormula(args[1], currentCellId, callStack)) : 0;
        if (isNaN(num) || isNaN(digits)) throw new Error('#VALORE!');
        const factor = Math.pow(10, digits);
        return Math.round(num * factor) / factor;
      }

      case 'ASS': {
        if (args.length !== 1) throw new Error('#VALORE!');
        const num = Number(this._evalFormula(args[0], currentCellId, callStack));
        if (isNaN(num)) throw new Error('#VALORE!');
        return Math.abs(num);
      }

      case 'RADQ': {
        if (args.length !== 1) throw new Error('#VALORE!');
        const num = Number(this._evalFormula(args[0], currentCellId, callStack));
        if (isNaN(num) || num < 0) throw new Error('#VALORE!');
        return Math.sqrt(num);
      }

      case 'POTENZA': {
        if (args.length !== 2) throw new Error('#VALORE!');
        const base = Number(this._evalFormula(args[0], currentCellId, callStack));
        const exp = Number(this._evalFormula(args[1], currentCellId, callStack));
        if (isNaN(base) || isNaN(exp)) throw new Error('#VALORE!');
        return Math.pow(base, exp);
      }

      case 'CONCAT': {
        return args.map((a) => String(this._evalFormula(a, currentCellId, callStack))).join('');
      }

      case 'MAIUSC': {
        if (args.length !== 1) throw new Error('#VALORE!');
        return String(this._evalFormula(args[0], currentCellId, callStack)).toUpperCase();
      }

      case 'MINUSC': {
        if (args.length !== 1) throw new Error('#VALORE!');
        return String(this._evalFormula(args[0], currentCellId, callStack)).toLowerCase();
      }

      case 'LUNGHEZZA': {
        if (args.length !== 1) throw new Error('#VALORE!');
        return String(this._evalFormula(args[0], currentCellId, callStack)).length;
      }

      default:
        throw new Error('#NOME?');
    }
  }
}
