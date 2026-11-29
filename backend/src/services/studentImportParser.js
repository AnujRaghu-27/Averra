const { execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { parse: parseCsv } = require('csv-parse/sync');
const mammoth = require('mammoth');
const { PDFParse } = require('pdf-parse');
const WordExtractor = require('word-extractor');
const { AppError } = require('../middleware/errorHandler');

const execFileAsync = promisify(execFile);

const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_OCR_PAGES = 20;

const SUPPORTED_EXTENSIONS = new Set(['.csv', '.doc', '.docx', '.pdf']);

const REJECTED_MIME_PREFIXES = [
  'image/',
  'video/',
  'audio/',
];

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

function stripPdfPageMarkers(text) {
  return String(text || '')
    .replace(/(?:^|\r?\n)\s*--\s*\d+\s+of\s+\d+\s*--\s*(?=\r?\n|$)/gi, '\n')
    .trim();
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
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
  if (normalized.length === 0) {
    return false;
  }
  return normalized.some((cell) => HEADER_KEYWORDS.has(cell));
}

function findNameColumnIndex(headerCells) {
  const normalized = headerCells.map(normalizeHeaderCell);
  const exactOrder = ['student full name', 'full name', 'student name', 'name', 'fullname', 'studentname', 'student'];
  for (const target of exactOrder) {
    const idx = normalized.indexOf(target);
    if (idx !== -1) {
      return idx;
    }
  }
  return normalized.findIndex((cell) => cell.includes('name'));
}

function validateUploadedFile({ originalName, mimeType, buffer }) {
  const safeName = typeof originalName === 'string' ? path.basename(originalName.trim()) : '';
  const ext = path.extname(safeName).toLowerCase();

  if (!ext || !SUPPORTED_EXTENSIONS.has(ext)) {
    throw new AppError(
      'Unsupported file type. Please upload a CSV, DOC, DOCX, or PDF file.',
      400,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  const normalizedMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : '';
  if (normalizedMime && normalizedMime !== 'application/octet-stream') {
    if (
      REJECTED_MIME_TYPES.has(normalizedMime) ||
      REJECTED_MIME_PREFIXES.some((prefix) => normalizedMime.startsWith(prefix))
    ) {
      throw new AppError(
        'Unsupported MIME type for Student import.',
        400,
        'UNSUPPORTED_FILE_TYPE'
      );
    }
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('The uploaded file is empty.', 400, 'EMPTY_FILE');
  }

  if (buffer.length > MAX_IMPORT_FILE_SIZE_BYTES) {
    throw new AppError(
      'Uploaded file exceeds the 10 MB limit.',
      400,
      'FILE_TOO_LARGE'
    );
  }

  // Verify binary/file signatures so renamed executables or corrupted blobs fail cleanly
  const isExe = buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a; // MZ executable
  const isElf =
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46;
  if (isExe || isElf) {
    throw new AppError(
      'Executable files are not permitted.',
      400,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  if (ext === '.pdf') {
    const header = buffer.subarray(0, 8).toString('latin1');
    if (!header.includes('%PDF-')) {
      throw new AppError(
        'Invalid or corrupted PDF file.',
        400,
        'CORRUPTED_FILE'
      );
    }
  } else if (ext === '.docx') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    if (!isZip) {
      throw new AppError(
        'Invalid or corrupted DOCX file.',
        400,
        'CORRUPTED_FILE'
      );
    }
  } else if (ext === '.csv') {
    if (buffer.includes(0x00)) {
      throw new AppError(
        'Invalid CSV file: binary content detected.',
        400,
        'CORRUPTED_FILE'
      );
    }
  }

  return { ext, fileName: safeName };
}

function cleanCandidateLineText(line) {
  let cleaned = String(line || '').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) {
    return '';
  }
  // Remove leading list bullets or serial index prefixes like "1. ", "2) ", "• ", "- "
  cleaned = cleaned
    .replace(/^(?:\d{1,4}[.)]\s+|[-*•·]\s+)/, '')
    .trim();
  return cleaned;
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

function extractRowsFromTabularMatrix(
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
    // Check if first row looks like pure header labels without the word "name"
    const allHeaderLike = firstCells.every(
      (cell) => !cell || NON_NAME_HEADER_ONLY.test(normalizeHeaderCell(cell))
    );
    if (allHeaderLike) {
      dataStartIndex = 1;
    }

    // If two+ columns and column 0 looks numeric serial numbers, pick first text column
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
    // Skip repeated table headers across multi-page PDF tables
    if (isLikelyHeaderRow(entry.cells)) {
      continue;
    }

    let extractedName = entry.cells[nameColumnIndex] ?? '';
    if (!extractedName && dataStartIndex === 0 && entry.cells.length > 1) {
      // Single-column fallback when rows omit a column without an explicit header
      extractedName = '';
    }

    // Strip leading index only if column 0 merged index + name
    extractedName = cleanCandidateLineText(extractedName);
    extracted.push({
      rowNumber: entry.rowNumber,
      name: extractedName,
      rawText: entry.cells.join(' | '),
    });
  }

  return extracted;
}

function parsePlainLinesToRecords(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const matrix = [];
  let rowCounter = 0;

  for (const rawLine of lines) {
    rowCounter += 1;
    const trimmed = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!trimmed) {
      continue;
    }
    if (HEADING_LINE_PATTERN.test(trimmed)) {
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

  // Convert sparse line entries to a uniform extractor matrix preserving original line numbers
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
    // Handle case where name sits directly behind numeric token with single space: "1 Aarav Patel"
    let candidateName = entry.cells[nameColIndex] ?? '';
    if (nameColIndex === 0 && entry.cells.length === 1) {
      candidateName = col0.replace(/^\d{1,4}\s+(?=[A-Za-z])/, '').trim();
    }
    // Avoid picking email column if table shifted
    if (candidateName && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateName) && entry.cells.length === 1) {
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

function parseCsvBuffer(buffer) {
  const utf8Text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (!utf8Text.trim()) {
    throw new AppError('The uploaded CSV file is empty.', 400, 'EMPTY_FILE');
  }

  let rawRows;
  try {
    rawRows = parseCsv(utf8Text, {
      bom: true,
      skip_empty_lines: false,
      relax_column_count: true,
      trim: true,
    });
  } catch (error) {
    throw new AppError(
      `Unable to parse CSV file: ${error.message}`,
      400,
      'CORRUPTED_FILE'
    );
  }

  const records = extractRowsFromTabularMatrix(rawRows, {
    startingRowNumber: 1,
    preserveInteriorBlankRows: true,
  });
  if (records.length === 0) {
    throw new AppError(
      'No student records could be detected in this CSV file.',
      400,
      'NO_RECORDS_FOUND'
    );
  }

  return {
    extractMethod: 'csv',
    usedOcr: false,
    records,
  };
}

function extractHtmlTables(html) {
  const tables = [];
  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch;
  while ((tableMatch = tableRegex.exec(html)) !== null) {
    const rows = [];
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableMatch[1])) !== null) {
      const cells = [];
      const cellRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        cells.push(stripTags(cellMatch[1]));
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }
    if (rows.length > 0) {
      tables.push(rows);
    }
  }
  return tables;
}

async function parseDocxBuffer(buffer) {
  let htmlResult;
  let rawResult;
  try {
    [htmlResult, rawResult] = await Promise.all([
      mammoth.convertToHtml({ buffer }),
      mammoth.extractRawText({ buffer }),
    ]);
  } catch {
    throw new AppError(
      'Unable to read DOCX file. The file may be corrupted or encrypted.',
      400,
      'CORRUPTED_FILE'
    );
  }

  const tables = extractHtmlTables(htmlResult?.value || '');
  const tableRecords = [];
  let rowOffset = 1;
  for (const table of tables) {
    const rows = extractRowsFromTabularMatrix(table, { startingRowNumber: rowOffset });
    tableRecords.push(...rows);
    rowOffset += table.length;
  }

  // Remove table text duplicates from plain lines or prefer table extraction when tables have rows
  if (tableRecords.length > 0) {
    return {
      extractMethod: 'docx-table',
      usedOcr: false,
      records: tableRecords,
    };
  }

  const plainText = (rawResult?.value || '').trim();
  if (!plainText) {
    throw new AppError('The uploaded DOCX document is empty.', 400, 'EMPTY_FILE');
  }

  const records = parsePlainLinesToRecords(plainText);
  if (records.length === 0) {
    throw new AppError(
      'No student records could be detected in this DOCX document.',
      400,
      'NO_RECORDS_FOUND'
    );
  }

  return {
    extractMethod: 'docx-text',
    usedOcr: false,
    records,
  };
}

async function parseDocBuffer(buffer, tempFilePath) {
  let bodyText = '';
  try {
    const extractor = new WordExtractor();
    const extracted = await extractor.extract(buffer);
    bodyText = [
      extracted?.getBody?.() || '',
    ]
      .filter(Boolean)
      .join('\n')
      .trim();
  } catch {
    // Fallback for RTF/HTML-wrapped .doc files on macOS when textutil is available
    if (tempFilePath) {
      try {
        const { stdout } = await execFileAsync('/usr/bin/textutil', [
          '-convert',
          'txt',
          '-stdout',
          tempFilePath,
        ]);
        bodyText = String(stdout || '').trim();
      } catch {
        throw new AppError(
          'Unable to read legacy DOC file. Please verify the file is not corrupted or re-save it as DOCX or CSV.',
          400,
          'CORRUPTED_FILE'
        );
      }
    } else {
      throw new AppError(
        'Unable to read legacy DOC file. The file may be corrupted or unsupported.',
        400,
        'CORRUPTED_FILE'
      );
    }
  }

  if (!bodyText) {
    throw new AppError('The uploaded DOC document is empty.', 400, 'EMPTY_FILE');
  }

  const records = parsePlainLinesToRecords(bodyText);
  if (records.length === 0) {
    throw new AppError(
      'No student records could be detected in this DOC document.',
      400,
      'NO_RECORDS_FOUND'
    );
  }

  return {
    extractMethod: 'doc',
    usedOcr: false,
    records,
  };
}

async function runOcrOnPdfFile(pdfFilePath) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'averra-pdf-ocr-'));
  try {
    const outputPattern = path.join(workDir, 'page-%03d.png');
    await execFileAsync(
      'gs',
      [
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=png16m',
        '-r200',
        `-dLastPage=${MAX_OCR_PAGES}`,
        `-sOutputFile=${outputPattern}`,
        pdfFilePath,
      ],
      { timeout: 30000 }
    );

    const files = (await fs.readdir(workDir))
      .filter((f) => f.endsWith('.png'))
      .sort();

    if (files.length === 0) {
      return '';
    }

    const pageTexts = [];
    for (const file of files) {
      const imagePath = path.join(workDir, file);
      const { stdout } = await execFileAsync(
        'tesseract',
        [imagePath, 'stdout', '-l', 'eng', '--psm', '6'],
        { timeout: 25000 }
      );
      if (stdout && stdout.trim()) {
        pageTexts.push(stdout.trim());
      }
    }

    return pageTexts.join('\n').trim();
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function parsePdfBuffer(buffer, tempFilePath) {
  const parser = new PDFParse({ data: buffer });
  let textResult;
  let tableResult = null;

  try {
    textResult = await parser.getText();
    tableResult = await parser.getTable().catch(() => null);
  } catch (error) {
    await parser.destroy().catch(() => {});
    throw new AppError(
      'Unable to read PDF file. The document may be encrypted or corrupted.',
      400,
      'CORRUPTED_FILE'
    );
  } finally {
    await parser.destroy().catch(() => {});
  }

  const rawSelectableText = stripPdfPageMarkers(textResult?.text);
  const nonSpaceChars = rawSelectableText.replace(/\s+/g, '');

  // Prefer structured PDF tables when available
  const tableRows = [];
  if (Array.isArray(tableResult?.pages)) {
    let rowCursor = 1;
    for (const page of tableResult.pages) {
      if (!Array.isArray(page?.tables)) {
        continue;
      }
      for (const tbl of page.tables) {
        if (Array.isArray(tbl) && tbl.length > 0) {
          const parsed = extractRowsFromTabularMatrix(tbl, {
            startingRowNumber: rowCursor,
          });
          tableRows.push(...parsed);
          rowCursor += tbl.length;
        }
      }
    }
  }

  if (tableRows.length > 0) {
    return {
      extractMethod: 'pdf-table',
      usedOcr: false,
      records: tableRows,
    };
  }

  if (nonSpaceChars.length >= 4) {
    const records = parsePlainLinesToRecords(rawSelectableText);
    if (records.length > 0) {
      return {
        extractMethod: 'pdf-text',
        usedOcr: false,
        records,
      };
    }
  }

  // Fallback to OCR for scanned image PDFs
  let writtenTempPdf = null;
  const pdfPathForOcr =
    tempFilePath ||
    (await (async () => {
      writtenTempPdf = path.join(
        os.tmpdir(),
        `averra-ocr-src-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`
      );
      await fs.writeFile(writtenTempPdf, buffer);
      return writtenTempPdf;
    })());

  let ocrText = '';
  try {
    ocrText = await runOcrOnPdfFile(pdfPathForOcr);
  } catch {
    throw new AppError(
      'This PDF appears to be scanned, and OCR processing failed or is unavailable on this server.',
      422,
      'OCR_UNAVAILABLE_OR_FAILED'
    );
  } finally {
    if (writtenTempPdf) {
      await fs.unlink(writtenTempPdf).catch(() => {});
    }
  }

  if (!ocrText) {
    throw new AppError(
      'No selectable text was found in this PDF and OCR could not detect readable student records.',
      422,
      'OCR_EXTRACTION_EMPTY'
    );
  }

  const ocrRecords = parsePlainLinesToRecords(ocrText);
  if (ocrRecords.length === 0) {
    throw new AppError(
      'OCR completed, but no valid student records could be identified in the scanned PDF.',
      422,
      'NO_RECORDS_FOUND'
    );
  }

  return {
    extractMethod: 'pdf-ocr',
    usedOcr: true,
    records: ocrRecords,
  };
}

async function extractStudentsFromFile({
  originalName,
  mimeType,
  buffer,
  tempFilePath = null,
}) {
  const { ext, fileName } = validateUploadedFile({ originalName, mimeType, buffer });

  let parsed;
  if (ext === '.csv') {
    parsed = parseCsvBuffer(buffer);
  } else if (ext === '.docx') {
    parsed = await parseDocxBuffer(buffer);
  } else if (ext === '.doc') {
    parsed = await parseDocBuffer(buffer, tempFilePath);
  } else {
    parsed = await parsePdfBuffer(buffer, tempFilePath);
  }

  return {
    fileName,
    fileType: ext.slice(1).toUpperCase(),
    extractMethod: parsed.extractMethod,
    usedOcr: Boolean(parsed.usedOcr),
    records: parsed.records,
  };
}

module.exports = {
  MAX_IMPORT_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  validateUploadedFile,
  extractStudentsFromFile,
  parsePlainLinesToRecords,
  extractRowsFromTabularMatrix,
};
