import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import { ApiError } from './localModels.js';

export const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = new Set(['.csv', '.doc', '.docx', '.pdf']);

const REJECTED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const REJECTED_MIME_TYPES = new Set([
  'application/x-msdownload',
  'application/x-executable',
  'application/x-sh',
  'application/x-shellscript',
  'text/javascript',
  'application/javascript',
  'text/html',
  'application/json',
]);

const HEADER_KEYWORDS = new Set([
  'name',
  'full name',
  'student name',
  'student full name',
  'student',
  'fullname',
  'studentname',
]);

const NON_NAME_HEADER_ONLY =
  /^(sr\.?\s*no\.?|s\.?\s*no\.?|no\.?|id|roll(\s*no\.?)?|student\s*id|email|institutional\s*email|class|section|department|status|phone|contact|remarks?)$/i;

const HEADING_LINE_PATTERN =
  /^(student\s*(list|roster|directory|records|import)|list\s+of\s+students|class\s+roster|enrolled\s+students|averra(\s+academy|\s+university)?|page\s+\d+(\s+of\s+\d+)?)$/i;

function getBaseName(filePath) {
  const normalized = String(filePath || '').trim().replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx !== -1 ? normalized.slice(idx + 1) : normalized;
}

function getExtension(fileName) {
  const base = getBaseName(fileName).toLowerCase();
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx) : '';
}

function bytesToLatin1(bytes, start = 0, end = bytes.length) {
  const slice = bytes.subarray(start, Math.min(end, bytes.length));
  let out = '';
  const chunkSize = 8192;
  for (let i = 0; i < slice.length; i += chunkSize) {
    const chunk = slice.subarray(i, i + chunkSize);
    out += String.fromCharCode(...chunk);
  }
  return out;
}

function latin1ToBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number.parseInt(code, 10) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16) || 32));
}

function normalizeHeaderCell(cell) {
  return String(cell || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function isLikelyHeaderRow(cells) {
  const normalized = cells.map(normalizeHeaderCell).filter(Boolean);
  return normalized.some((cell) => HEADER_KEYWORDS.has(cell));
}

function findNameColumnIndex(headerCells) {
  const normalized = headerCells.map(normalizeHeaderCell);
  const exactOrder = [
    'student full name',
    'full name',
    'student name',
    'name',
    'fullname',
    'studentname',
    'student',
  ];
  for (const target of exactOrder) {
    const idx = normalized.indexOf(target);
    if (idx !== -1) {
      return idx;
    }
  }
  return normalized.findIndex((cell) => cell.includes('name'));
}

export function cleanCandidateLineText(line) {
  const cleaned = String(line || '').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) {
    return '';
  }
  return cleaned.replace(/^(?:\d{1,4}[.)]\s+|[-*•·]\s+)/, '').trim();
}

function splitRowIntoCells(line) {
  if (line.includes('\t')) {
    return line.split(/\t+/).map((cell) => cell.trim());
  }
  if (line.includes('|')) {
    return line
      .split('|')
      .map((cell) => cell.trim())
      .filter((cell, idx, arr) => !(idx === 0 && !cell) && !(idx === arr.length - 1 && !cell));
  }
  if (/\s{2,}/.test(line)) {
    return line.split(/\s{2,}/).map((cell) => cell.trim());
  }
  if (line.includes(',') && !line.endsWith(',')) {
    const parts = line.split(',').map((cell) => cell.trim());
    if (parts.length >= 2) {
      return parts;
    }
  }
  return [line.trim()];
}

export function extractRowsFromTabularMatrix(
  matrix,
  { startingRowNumber = 1, preserveInteriorBlankRows = false } = {}
) {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return [];
  }

  const normalizedRows = matrix.map((rawRow, idx) => {
    const cells = (Array.isArray(rawRow) ? rawRow : [rawRow]).map((cell) =>
      String(cell ?? '').replace(/\s+/g, ' ').trim()
    );
    return {
      rowNumber: startingRowNumber + idx,
      cells,
      hasContent: cells.some((c) => c.length > 0),
    };
  });

  const firstContentIdx = normalizedRows.findIndex((entry) => entry.hasContent);
  if (firstContentIdx === -1) {
    return [];
  }

  let lastContentIdx = normalizedRows.length - 1;
  while (lastContentIdx > firstContentIdx && !normalizedRows[lastContentIdx].hasContent) {
    lastContentIdx -= 1;
  }

  const nonEmptyEntries = [];
  for (let idx = firstContentIdx; idx <= lastContentIdx; idx += 1) {
    const entry = normalizedRows[idx];
    if (entry.hasContent || preserveInteriorBlankRows) {
      nonEmptyEntries.push({
        rowNumber: entry.rowNumber,
        cells: entry.cells,
      });
    }
  }

  if (nonEmptyEntries.length === 0) {
    return [];
  }

  let dataStartIndex = 0;
  let nameColumnIndex = 0;

  const firstCells = nonEmptyEntries[0].cells;
  if (isLikelyHeaderRow(firstCells)) {
    nameColumnIndex = findNameColumnIndex(firstCells);
    if (nameColumnIndex < 0) {
      nameColumnIndex = 0;
    }
    dataStartIndex = 1;
  } else {
    const allHeaderLike = firstCells.every(
      (cell) => !cell || NON_NAME_HEADER_ONLY.test(normalizeHeaderCell(cell))
    );
    if (allHeaderLike) {
      dataStartIndex = 1;
    }
    if (firstCells.length >= 2 && dataStartIndex === 0) {
      const firstRowCol0Numeric = /^\d+$/.test(firstCells[0]);
      if (firstRowCol0Numeric && firstCells[1]) {
        nameColumnIndex = 1;
      }
    }
  }

  const extracted = [];
  for (let i = dataStartIndex; i < nonEmptyEntries.length; i += 1) {
    const entry = nonEmptyEntries[i];
    if (isLikelyHeaderRow(entry.cells)) {
      continue;
    }

    let extractedName = entry.cells[nameColumnIndex] ?? '';
    if (!extractedName && dataStartIndex === 0 && entry.cells.length > 1) {
      extractedName = '';
    }
    extractedName = cleanCandidateLineText(extractedName);
    extracted.push({
      rowNumber: entry.rowNumber,
      name: extractedName,
      rawText: entry.cells.join(' | '),
    });
  }

  return extracted;
}

export function parsePlainLinesToRecords(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const matrix = [];
  let rowCounter = 0;

  for (const rawLine of lines) {
    rowCounter += 1;
    const trimmed = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!trimmed || HEADING_LINE_PATTERN.test(trimmed)) {
      continue;
    }
    const cells = splitRowIntoCells(trimmed);
    const cleanedCells = cells.map((cell) => cleanCandidateLineText(cell));
    if (
      cleanedCells.length === 1 &&
      NON_NAME_HEADER_ONLY.test(normalizeHeaderCell(cleanedCells[0]))
    ) {
      continue;
    }
    matrix.push({
      rowNumber: rowCounter,
      cells: cleanedCells,
    });
  }

  if (matrix.length === 0) {
    return [];
  }

  let startIndex = 0;
  let nameColIndex = 0;
  if (isLikelyHeaderRow(matrix[0].cells)) {
    nameColIndex = findNameColumnIndex(matrix[0].cells);
    if (nameColIndex < 0) {
      nameColIndex = 0;
    }
    startIndex = 1;
  } else if (
    matrix[0].cells.length >= 2 &&
    /^\d{1,4}$/.test(matrix[0].cells[0]) &&
    matrix[0].cells[1]
  ) {
    nameColIndex = 1;
  }

  const results = [];
  for (let i = startIndex; i < matrix.length; i += 1) {
    const entry = matrix[i];
    if (isLikelyHeaderRow(entry.cells)) {
      continue;
    }
    const col0 = entry.cells[0] || '';
    let candidateName = entry.cells[nameColIndex] ?? '';
    if (nameColIndex === 0 && entry.cells.length === 1) {
      candidateName = col0.replace(/^\d{1,4}\s+(?=[A-Za-z])/, '').trim();
    }
    if (
      candidateName &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateName) &&
      entry.cells.length === 1
    ) {
      candidateName = '';
    }
    results.push({
      rowNumber: entry.rowNumber,
      name: candidateName,
      rawText: entry.cells.join(' | '),
    });
  }

  return results;
}

export function validateUploadedFile({ originalName, mimeType, bytes }) {
  const safeName = getBaseName(originalName);
  const ext = getExtension(safeName);

  if (!ext || !SUPPORTED_EXTENSIONS.has(ext)) {
    throw new ApiError(
      'Unsupported file type. Please upload a CSV, DOC, DOCX, or PDF file.',
      { status: 400, code: 'UNSUPPORTED_FILE_TYPE' }
    );
  }

  const normalizedMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : '';
  if (normalizedMime && normalizedMime !== 'application/octet-stream') {
    if (
      REJECTED_MIME_TYPES.has(normalizedMime) ||
      REJECTED_MIME_PREFIXES.some((prefix) => normalizedMime.startsWith(prefix))
    ) {
      throw new ApiError('Unsupported MIME type for Student import.', {
        status: 400,
        code: 'UNSUPPORTED_FILE_TYPE',
      });
    }
  }

  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new ApiError('The uploaded file is empty.', {
      status: 400,
      code: 'EMPTY_FILE',
    });
  }

  if (bytes.length > MAX_IMPORT_FILE_SIZE_BYTES) {
    throw new ApiError('Uploaded file exceeds the 10 MB limit.', {
      status: 400,
      code: 'FILE_TOO_LARGE',
    });
  }

  const isExe = bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a;
  const isElf =
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46;
  if (isExe || isElf) {
    throw new ApiError('Executable files are not permitted.', {
      status: 400,
      code: 'UNSUPPORTED_FILE_TYPE',
    });
  }

  if (ext === '.pdf') {
    const header = bytesToLatin1(bytes, 0, 16);
    if (!header.includes('%PDF-')) {
      throw new ApiError('Invalid or corrupted PDF file.', {
        status: 400,
        code: 'CORRUPTED_FILE',
      });
    }
  } else if (ext === '.docx') {
    const isZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
    if (!isZip) {
      throw new ApiError('Invalid or corrupted DOCX file.', {
        status: 400,
        code: 'CORRUPTED_FILE',
      });
    }
  } else if (ext === '.csv') {
    for (let i = 0; i < bytes.length; i += 1) {
      if (bytes[i] === 0x00) {
        throw new ApiError('Invalid CSV file: binary content detected.', {
          status: 400,
          code: 'CORRUPTED_FILE',
        });
      }
    }
  }

  return { ext, fileName: safeName };
}

function parseCsvText(csvText) {
  const input = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted string in CSV');
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

function parseCsvBytes(bytes) {
  const utf8Text = strFromU8(bytes).replace(/^\uFEFF/, '');
  if (!utf8Text.trim()) {
    throw new ApiError('The uploaded CSV file is empty.', {
      status: 400,
      code: 'EMPTY_FILE',
    });
  }

  let rawRows;
  try {
    rawRows = parseCsvText(utf8Text);
  } catch (error) {
    throw new ApiError(`Unable to parse CSV file: ${error.message}`, {
      status: 400,
      code: 'CORRUPTED_FILE',
    });
  }

  const records = extractRowsFromTabularMatrix(rawRows, {
    startingRowNumber: 1,
    preserveInteriorBlankRows: true,
  });
  if (records.length === 0) {
    throw new ApiError('No student records could be detected in this CSV file.', {
      status: 400,
      code: 'NO_RECORDS_FOUND',
    });
  }

  return { extractMethod: 'csv', usedOcr: false, records };
}

function extractTextRunsFromWordXml(xmlFragment) {
  const tokens = [];
  const textRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
  let match;
  while ((match = textRegex.exec(xmlFragment)) !== null) {
    if (match[1] !== undefined) {
      tokens.push(decodeXmlEntities(match[1]));
    } else if (match[0].startsWith('<w:tab')) {
      tokens.push('\t');
    } else {
      tokens.push('\n');
    }
  }
  return tokens.join('').replace(/\s+/g, ' ').trim();
}

function parseDocxBytes(bytes) {
  let archive;
  try {
    archive = unzipSync(bytes);
  } catch {
    throw new ApiError('Unable to read DOCX file. The file may be corrupted or encrypted.', {
      status: 400,
      code: 'CORRUPTED_FILE',
    });
  }

  const docBytes = archive['word/document.xml'];
  if (!docBytes) {
    throw new ApiError('Invalid DOCX structure: missing document body.', {
      status: 400,
      code: 'CORRUPTED_FILE',
    });
  }

  const xml = strFromU8(docBytes);
  const tableRecords = [];
  let rowOffset = 1;
  const tableRegex = /<w:tbl\b[\s\S]*?>([\s\S]*?)<\/w:tbl>/g;
  let tableMatch;

  while ((tableMatch = tableRegex.exec(xml)) !== null) {
    const tableMatrix = [];
    const rowRegex = /<w:tr\b[\s\S]*?>([\s\S]*?)<\/w:tr>/g;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableMatch[1])) !== null) {
      const cells = [];
      const cellRegex = /<w:tc\b[\s\S]*?>([\s\S]*?)<\/w:tc>/g;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        cells.push(extractTextRunsFromWordXml(cellMatch[1]));
      }
      if (cells.length > 0) {
        tableMatrix.push(cells);
      }
    }
    if (tableMatrix.length > 0) {
      tableRecords.push(
        ...extractRowsFromTabularMatrix(tableMatrix, { startingRowNumber: rowOffset })
      );
      rowOffset += tableMatrix.length;
    }
  }

  if (tableRecords.length > 0) {
    return { extractMethod: 'docx-table', usedOcr: false, records: tableRecords };
  }

  const paragraphs = [];
  const pRegex = /<w:p\b[\s\S]*?>([\s\S]*?)<\/w:p>/g;
  let pMatch;
  while ((pMatch = pRegex.exec(xml)) !== null) {
    const line = extractTextRunsFromWordXml(pMatch[1]);
    if (line) {
      paragraphs.push(line);
    }
  }

  const plainText = paragraphs.join('\n').trim();
  if (!plainText) {
    throw new ApiError('The uploaded DOCX document is empty.', {
      status: 400,
      code: 'EMPTY_FILE',
    });
  }

  const records = parsePlainLinesToRecords(plainText);
  if (records.length === 0) {
    throw new ApiError('No student records could be detected in this DOCX document.', {
      status: 400,
      code: 'NO_RECORDS_FOUND',
    });
  }

  return { extractMethod: 'docx-text', usedOcr: false, records };
}

function unescapePdfLiteral(literal) {
  return String(literal || '')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(Number.parseInt(oct, 8)));
}

function extractTextFromPdfContentStream(contentStr) {
  const lines = [];
  let currentParts = [];

  const flushLine = () => {
    const joined = currentParts.join('').replace(/\s+/g, ' ').trim();
    if (joined) {
      lines.push(joined);
    }
    currentParts = [];
  };

  // Match PDF text operators: (text) Tj, [(t1) -20 (t2)] TJ, T*, Td, TD
  const opRegex =
    /\(((?:\\.|[^\\()])*)\)\s*Tj|\[([\s\S]*?)\]\s*TJ|\bT\*|\b0\s+-\d+(?:\.\d+)?\s+Td|\bET\b/g;
  let match;
  while ((match = opRegex.exec(contentStr)) !== null) {
    if (match[1] !== undefined) {
      currentParts.push(unescapePdfLiteral(match[1]));
    } else if (match[2] !== undefined) {
      const innerRegex = /\(((?:\\.|[^\\()])*)\)/g;
      let innerMatch;
      while ((innerMatch = innerRegex.exec(match[2])) !== null) {
        currentParts.push(unescapePdfLiteral(innerMatch[1]));
      }
      flushLine();
    } else {
      flushLine();
    }
  }
  flushLine();
  return lines.join('\n');
}

function parsePdfBytes(bytes) {
  const rawLatin1 = bytesToLatin1(bytes);
  if (/\/Encrypt\b/.test(rawLatin1)) {
    throw new ApiError(
      'Unable to read PDF file. Encrypted PDFs are not supported.',
      { status: 400, code: 'CORRUPTED_FILE' }
    );
  }

  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  const extractedSegments = [];
  let streamMatch;

  while ((streamMatch = streamRegex.exec(rawLatin1)) !== null) {
    const dict = streamMatch[1];
    let contentStr = streamMatch[2];
    if (/\/Subtype\s*\/Image\b/.test(dict)) {
      continue;
    }

    if (/\/FlateDecode\b/.test(dict)) {
      try {
        const compressed = latin1ToBytes(contentStr);
        const decompressed = unzlibSync(compressed);
        contentStr = strFromU8(decompressed);
      } catch {
        continue;
      }
    }

    if (/\bBT\b/.test(contentStr) && /\bT[jJ]\b/.test(contentStr)) {
      const text = extractTextFromPdfContentStream(contentStr);
      if (text) {
        extractedSegments.push(text);
      }
    }
  }

  // Fallback for uncompressed top-level text operators outside FlateDecode streams
  if (extractedSegments.length === 0 && /\bBT\b/.test(rawLatin1)) {
    const fallbackText = extractTextFromPdfContentStream(rawLatin1);
    if (fallbackText) {
      extractedSegments.push(fallbackText);
    }
  }

  const combinedText = extractedSegments.join('\n').trim();
  if (!combinedText) {
    throw new ApiError(
      'No selectable text was found in this PDF. Offline device import cannot OCR image-only scanned PDFs; please export as text-based PDF, DOCX, or CSV.',
      { status: 422, code: 'OCR_UNAVAILABLE_ON_DEVICE' }
    );
  }

  const records = parsePlainLinesToRecords(combinedText);
  if (records.length === 0) {
    throw new ApiError('No student records could be detected in this PDF document.', {
      status: 400,
      code: 'NO_RECORDS_FOUND',
    });
  }

  return { extractMethod: 'pdf-text', usedOcr: false, records };
}

function parseDocBytes(bytes) {
  const raw = strFromU8(bytes);
  if (raw.startsWith('{\\rtf')) {
    const stripped = raw
      .replace(/\\par[d]?\b/gi, '\n')
      .replace(/\\line\b/gi, '\n')
      .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)))
      .replace(/\\[a-z]+-?\d*\s?/gi, '')
      .replace(/[{}]/g, '')
      .trim();
    const records = parsePlainLinesToRecords(stripped);
    if (records.length > 0) {
      return { extractMethod: 'doc-rtf', usedOcr: false, records };
    }
  }

  const printableRuns = bytesToLatin1(bytes)
    .replace(/[^\x20-\x7E\r\n\t]+/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && /[a-zA-Z]{2,}/.test(l))
    .filter(
      (l) =>
        !/^(Microsoft|Word\.Document|Root Entry|SummaryInformation|Normal\.dotm?|Times New Roman|Calibri|Cambria|Arial)/i.test(
          l
        )
    );

  if (printableRuns.length > 0) {
    const records = parsePlainLinesToRecords(printableRuns.join('\n'));
    if (records.length > 0) {
      return { extractMethod: 'doc-text', usedOcr: false, records };
    }
  }

  throw new ApiError(
    'Unable to extract readable text from this legacy DOC file locally. Please re-save it as DOCX or CSV.',
    { status: 400, code: 'CORRUPTED_FILE' }
  );
}

export async function extractStudentsFromFile({ originalName, mimeType, bytes }) {
  const { ext, fileName } = validateUploadedFile({ originalName, mimeType, bytes });

  let parsed;
  if (ext === '.csv') {
    parsed = parseCsvBytes(bytes);
  } else if (ext === '.docx') {
    parsed = parseDocxBytes(bytes);
  } else if (ext === '.pdf') {
    parsed = parsePdfBytes(bytes);
  } else {
    parsed = parseDocBytes(bytes);
  }

  return {
    fileName,
    fileType: ext.slice(1).toUpperCase(),
    extractMethod: parsed.extractMethod,
    usedOcr: Boolean(parsed.usedOcr),
    records: parsed.records,
  };
}
