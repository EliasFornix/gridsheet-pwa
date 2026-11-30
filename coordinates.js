export function colIndexToLetter(col) {
  let letter = '';
  let temp = col;
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter;
}

export function letterToColIndex(letters) {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function toCellId(row, col) {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function parseCellId(cellId, maxRows = 100, maxCols = 100) {
  const match = /^([A-Za-z]+)(\d+)$/.exec(cellId.trim());
  if (!match) return null;
  const col = letterToColIndex(match[1]);
  const row = parseInt(match[2], 10) - 1;
  if (row < 0 || row >= maxRows || col < 0 || col >= maxCols) return null;
  return { row, col };
}

export function expandRange(rangeStr, maxRows = 100, maxCols = 100) {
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

export function shiftFormulaReferences(formula, type, index, delta, maxRows, maxCols) {
  if (!formula || !formula.startsWith('=')) return formula;
  return formula.replace(/([A-Za-z]+)(\d+)/g, (match, colLetters, rowStr) => {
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
