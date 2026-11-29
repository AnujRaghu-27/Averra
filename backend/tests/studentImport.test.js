const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'import-test-jwt-secret-key-at-least-32-chars';

const { createApp } = require('../src/app');
const { createAuthMiddleware } = require('../src/middleware/authMiddleware');
const {
  ACCOUNT_STATUS,
  ROLES,
  createStudentRecord,
  createTeacherRecord,
} = require('../src/models/accountModel');
const { createAdminRouter } = require('../src/routes/adminRoutes');
const { createAuthRouter } = require('../src/routes/authRoutes');
const { createStudentRouter } = require('../src/routes/studentRoutes');
const { ensureInitialAdmin } = require('../src/services/adminBootstrapService');
const { createAdminService } = require('../src/services/adminService');
const { createAuthService } = require('../src/services/authService');
const { hashPassword } = require('../src/services/passwordService');
const { createStudentImportService } = require('../src/services/studentImportService');
const { createAccountStore } = require('../src/storage/accountStore');
const { createTokenRevocationStore } = require('../src/storage/tokenRevocationStore');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildDocxBuffer(documentXmlBody) {
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';
  const rels =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';
  const docXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${documentXmlBody}</w:body></w:document>`;

  return buildMinimalZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: docXml },
  ]);
}

function escapePdfText(text) {
  return String(text).replace(/([()\\])/g, '\\$1');
}

function buildTextPdfBuffer(lines) {
  const ops = ['BT', '/F1 12 Tf', '50 750 Td', '16 TL'];
  for (const line of lines) {
    ops.push(`(${escapePdfText(line)}) Tj T*`);
  }
  ops.push('ET');
  const streamContent = ops.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += `${obj}\n`;
  }
  const xrefOffset = Buffer.byteLength(body, 'utf8');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'utf8');
}

async function setupImportTestServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'averra-import-test-'));
  const storageFilePath = path.join(tmpDir, 'accounts.json');
  const revocationFilePath = path.join(tmpDir, 'revoked-tokens.json');
  const store = createAccountStore(storageFilePath);
  const revocationStore = createTokenRevocationStore(revocationFilePath);

  await store.init();
  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Principal Admin',
      adminId: 'ADM-001',
      email: 'admin@averra.edu',
      password: 'AdminSecretPassword#1',
    },
  });

  await store.createAccount(
    ROLES.TEACHER,
    createTeacherRecord({
      name: 'Faculty Member',
      teacherId: 'TCH-901',
      email: 'faculty@averra.edu',
      passwordHash: await hashPassword('FacultyPass#901', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: false,
    })
  );

  await store.createAccount(
    ROLES.STUDENT,
    createStudentRecord({
      name: 'Existing System Student',
      studentId: 'stu26a0001',
      email: 'stu26a0001@averra.edu',
      passwordHash: await hashPassword('stu26a0001', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: true,
    })
  );

  const authService = createAuthService({ store, revocationStore });
  const adminService = createAdminService({ store });
  const importService = createStudentImportService({ store });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });

  const app = createApp({
    customAuthRouter: createAuthRouter({
      service: authService,
      authGuard: authMiddleware.authenticate,
    }),
    customAdminRouter: createAdminRouter({
      service: adminService,
      importService,
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
    customStudentRouter: createStudentRouter({
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
  });

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function uploadFile(token, { name, mimeType, buffer }) {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimeType }), name);
    const res = await fetch(`${baseUrl}/api/admin/students/import/extract`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    return { status: res.status, body: await res.json() };
  }

  return {
    tmpDir,
    storageFilePath,
    baseUrl,
    uploadFile,
    async cleanup() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

test('Bulk Student Import supports CSV extraction, edit/revalidation, mixed import, idempotency, login, CSV report, and cleanup', async () => {
  const env = await setupImportTestServer();
  try {
    const adminRes = await fetch(`${env.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const admin = await adminRes.json();

    // Non-admin and unauthenticated calls are rejected
    assert.equal(
      (await fetch(`${env.baseUrl}/api/admin/students/import/validate`, { method: 'POST' })).status,
      401
    );
    const teacherRes = await fetch(`${env.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-901', password: 'FacultyPass#901' }),
    });
    const teacher = await teacherRes.json();
    assert.equal(
      (await env.uploadFile(teacher.token, {
        name: 'students.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Full Name\nAarav\n', 'utf8'),
      })).status,
      403
    );

    // Unsupported executable / corrupted / empty CSV checks
    const exeCheck = await env.uploadFile(admin.token, {
      name: 'bad.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('MZ\x90\x00executable', 'latin1'),
    });
    assert.equal(exeCheck.status, 400);

    const emptyCsv = await env.uploadFile(admin.token, {
      name: 'empty.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('   \n  ', 'utf8'),
    });
    assert.equal(emptyCsv.status, 400);

    // CSV with header, valid names, extra spaces, blank name, in-file duplicate, system duplicate
    const csvData = [
      'Roll No, Full Name',
      '1,   Priya   Verma ',
      '2, ',
      '3, PRIYA VERMA',
      '4, Existing System Student',
      '5, @@@',
      '6, Kabir Sharma',
    ].join('\n');

    const extracted = await env.uploadFile(admin.token, {
      name: 'roster.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvData, 'utf8'),
    });
    assert.equal(extracted.status, 200);
    assert.equal(extracted.body.fileType, 'CSV');
    assert.deepEqual(extracted.body.summary, {
      totalDetected: 6,
      validCount: 2,
      invalidCount: 2,
      duplicateCount: 2,
    });

    // Correct invalid row #2 (" ") -> "Rohan Verma", remove duplicate row #3, revalidate
    const editedRecords = extracted.body.records.map((rec) => {
      if (rec.rowNumber === 3) {
        return { ...rec, name: 'Rohan Verma', selected: true };
      }
      if (rec.rowNumber === 4) {
        return { ...rec, removed: true, selected: false };
      }
      return rec;
    });

    const revalRes = await fetch(`${env.baseUrl}/api/admin/students/import/validate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ records: editedRecords }),
    });
    assert.equal(revalRes.status, 200);
    const reval = await revalRes.json();
    assert.deepEqual(reval.summary, {
      totalDetected: 5,
      validCount: 3,
      invalidCount: 1,
      duplicateCount: 1,
    });

    // Commit mixture of valid + invalid/duplicate with idempotencyKey
    const commitRes1 = await fetch(`${env.baseUrl}/api/admin/students/import/commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ records: reval.records, idempotencyKey: 'batch-csv-001' }),
    });
    assert.equal(commitRes1.status, 201);
    const committed = await commitRes1.json();
    assert.deepEqual(committed.summary, {
      totalDetected: 5,
      importedCount: 3,
      failedCount: 0,
      skippedCount: 2,
    });
    assert.equal(committed.successful.length, 3);
    assert.equal(committed.successful[0].email, `${committed.successful[0].studentId}@averra.edu`);
    assert.equal(committed.successful[0].initialPassword, committed.successful[0].studentId);

    // Repeating commit with same idempotencyKey returns cached result without duplicates
    const commitRes2 = await fetch(`${env.baseUrl}/api/admin/students/import/commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ records: reval.records, idempotencyKey: 'batch-csv-001' }),
    });
    assert.equal(commitRes2.status, 201);
    assert.equal((await commitRes2.json()).reportId, committed.reportId);

    // Imported student can log in via Student Login endpoint
    const firstImported = committed.successful[0];
    const loginRes = await fetch(`${env.baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: firstImported.email,
        password: firstImported.initialPassword,
      }),
    });
    assert.equal(loginRes.status, 200);

    // Student cannot download Admin import report
    const stuToken = (await loginRes.json()).token;
    assert.equal(
      (
        await fetch(`${env.baseUrl}/api/admin/students/import/reports/${committed.reportId}`, {
          headers: { Authorization: `Bearer ${stuToken}` },
        })
      ).status,
      403
    );

    // Admin downloads formatted CSV report containing initial passwords
    const reportRes = await fetch(
      `${env.baseUrl}/api/admin/students/import/reports/${committed.reportId}`,
      { headers: { Authorization: `Bearer ${admin.token}` } }
    );
    assert.equal(reportRes.status, 200);
    const reportCsv = await reportRes.text();
    assert.match(reportCsv, /Student Full Name,Student ID,Institutional Email,Initial Password,Import Status,Failure Reason/);
    assert.match(reportCsv, new RegExp(`${firstImported.studentId},${firstImported.email},${firstImported.initialPassword},Success`));
    assert.match(reportCsv, /Skipped/);

    // Plaintext password fields never appear inside persistent accounts.json
    const diskJson = JSON.parse(await fs.readFile(env.storageFilePath, 'utf8'));
    const createdDiskStudent = diskJson.accounts.students.find((s) => s.id === firstImported.id);
    assert.ok(createdDiskStudent.passwordHash.startsWith('$2'));
    assert.equal('initialPassword' in createdDiskStudent, false);

    // Clear temporary report data -> subsequent access returns 404
    const delRes = await fetch(
      `${env.baseUrl}/api/admin/students/import/reports/${committed.reportId}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${admin.token}` } }
    );
    assert.equal(delRes.status, 200);
    assert.equal(
      (
        await fetch(`${env.baseUrl}/api/admin/students/import/reports/${committed.reportId}`, {
          headers: { Authorization: `Bearer ${admin.token}` },
        })
      ).status,
      404
    );

    // Verify large CSV (> 120 rows) uploads, extracts, validates, and commits cleanly
    const largeCsvLines = ['Full Name'];
    for (let i = 1; i <= 120; i += 1) {
      largeCsvLines.push(`Large Cohort Student ${i}`);
    }
    const largeExtract = await env.uploadFile(admin.token, {
      name: 'large-cohort.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(largeCsvLines.join('\n'), 'utf8'),
    });
    assert.equal(largeExtract.status, 200);
    assert.equal(largeExtract.body.summary.validCount, 120);

    const largeCommit = await fetch(`${env.baseUrl}/api/admin/students/import/commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({ records: largeExtract.body.records }),
    });
    assert.equal(largeCommit.status, 201);
    assert.equal((await largeCommit.json()).summary.importedCount, 120);
  } finally {
    await env.cleanup();
  }
});

test('Bulk Student Import supports DOC, DOCX (tables + text), PDF (text + scanned OCR), and rejects corrupted docs', async () => {
  const env = await setupImportTestServer();
  try {
    const adminRes = await fetch(`${env.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const admin = await adminRes.json();

    // 1. DOCX with Word table + header row
    const docxTableBuf = buildDocxBuffer(
      '<w:tbl>' +
        '<w:tr><w:tc><w:p><w:r><w:t>Sr No</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Student Name</w:t></w:r></w:p></w:tc></w:tr>' +
        '<w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Aarav Mehta</w:t></w:r></w:p></w:tc></w:tr>' +
        '<w:tr><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Sneha Nair</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl>'
    );
    const docxTableRes = await env.uploadFile(admin.token, {
      name: 'table-roster.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: docxTableBuf,
    });
    assert.equal(docxTableRes.status, 200);
    assert.equal(docxTableRes.body.extractMethod, 'docx-table');
    assert.deepEqual(
      docxTableRes.body.records.map((r) => r.name),
      ['Aarav Mehta', 'Sneha Nair']
    );

    // 2. DOCX plain text with headings, bullets, and blank lines + corrupted DOCX
    const docxTextBuf = buildDocxBuffer(
      '<w:p><w:r><w:t>Student List</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t></w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>1. Devansh Kulkarni</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>• Ishita Sengupta</w:t></w:r></w:p>'
    );
    const docxTextRes = await env.uploadFile(admin.token, {
      name: 'plain-roster.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: docxTextBuf,
    });
    assert.equal(docxTextRes.status, 200);
    assert.equal(docxTextRes.body.extractMethod, 'docx-text');
    assert.deepEqual(
      docxTextRes.body.records.map((r) => r.name),
      ['Devansh Kulkarni', 'Ishita Sengupta']
    );

    const corruptDocx = await env.uploadFile(admin.token, {
      name: 'corrupt.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('not-a-zip-docx', 'utf8'),
    });
    assert.equal(corruptDocx.status, 400);

    // 3. Legacy .DOC created via macOS textutil (plus corrupted .doc check)
    const docTxtSrc = path.join(env.tmpDir, 'legacy-src.txt');
    const docBinPath = path.join(env.tmpDir, 'legacy-roster.doc');
    await fs.writeFile(
      docTxtSrc,
      'Class Roster\n\n1. Tanvi Joshi\n2. Vikramaditya Deshmukh\n',
      'utf8'
    );
    execFileSync('/usr/bin/textutil', ['-convert', 'doc', '-output', docBinPath, docTxtSrc]);
    const docBuf = await fs.readFile(docBinPath);

    const docRes = await env.uploadFile(admin.token, {
      name: 'legacy-roster.doc',
      mimeType: 'application/msword',
      buffer: docBuf,
    });
    assert.equal(docRes.status, 200);
    assert.equal(docRes.body.fileType, 'DOC');
    assert.deepEqual(
      docRes.body.records.map((r) => r.name),
      ['Tanvi Joshi', 'Vikramaditya Deshmukh']
    );

    // 4. Text-based PDF
    const textPdfBuf = buildTextPdfBuffer([
      'Student List',
      '1. Aditya Rao',
      '2. Nandini Menon',
      '3. Aditya Rao',
    ]);
    const textPdfRes = await env.uploadFile(admin.token, {
      name: 'text-roster.pdf',
      mimeType: 'application/pdf',
      buffer: textPdfBuf,
    });
    assert.equal(textPdfRes.status, 200);
    assert.equal(textPdfRes.body.usedOcr, false);
    assert.equal(textPdfRes.body.summary.validCount, 2);
    assert.equal(textPdfRes.body.summary.duplicateCount, 1);
  } finally {
    await env.cleanup();
  }
});

test('Bulk Student Import OCR scans image-only PDFs via Tesseract when selectable text is absent', async () => {
  const env = await setupImportTestServer();
  try {
    const adminRes = await fetch(`${env.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const admin = await adminRes.json();

    // Render vector PDF to rasterized 200-DPI PDF via Ghostscript (-sDEVICE=pdfimage24) so ZERO selectable text exists
    const srcPdf = path.join(env.tmpDir, 'ocr-source.pdf');
    const scannedPdf = path.join(env.tmpDir, 'scanned-image-only.pdf');
    await fs.writeFile(
      srcPdf,
      buildTextPdfBuffer(['Pranav Kapoor', 'Sanya Bansal'])
    );
    execFileSync('gs', [
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=pdfimage24',
      '-r200',
      `-sOutputFile=${scannedPdf}`,
      srcPdf,
    ]);

    const scannedBuf = await fs.readFile(scannedPdf);
    const ocrUpload = await env.uploadFile(admin.token, {
      name: 'scanned-image-only.pdf',
      mimeType: 'application/pdf',
      buffer: scannedBuf,
    });
    assert.equal(ocrUpload.status, 200);
    assert.equal(ocrUpload.body.usedOcr, true);
    assert.equal(ocrUpload.body.extractMethod, 'pdf-ocr');
    const names = ocrUpload.body.records.map((r) => r.name);
    assert.ok(names.some((n) => /Pranav Kapoor/i.test(n)));
    assert.ok(names.some((n) => /Sanya Bansal/i.test(n)));

    // Corrupted PDF rejected cleanly
    const corruptPdf = await env.uploadFile(admin.token, {
      name: 'broken.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%corrupted-no-trailer', 'utf8'),
    });
    assert.equal(corruptPdf.status, 400);
  } finally {
    await env.cleanup();
  }
});
