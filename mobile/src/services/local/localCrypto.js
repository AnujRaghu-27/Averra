const HEX_DIGITS = '0123456789abcdef';
const UTF8_ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const HASH_ITERATIONS = 1500;
const TOKEN_ISSUER = 'averra-local';
const DEFAULT_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function encodeUtf8(value) {
  const str = String(value ?? '');
  if (UTF8_ENCODER) {
    return UTF8_ENCODER.encode(str);
  }
  const encoded = unescape(encodeURIComponent(str));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    out[i] = encoded.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    out += HEX_DIGITS[(b >> 4) & 0x0f] + HEX_DIGITS[b & 0x0f];
  }
  return out;
}

function rotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256Bytes(input) {
  const bytes = input instanceof Uint8Array ? input : encodeUtf8(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, h[i], false);
  }
  return out;
}

export function hmacSha256Hex(secret, message) {
  const blockSize = 64;
  let keyBytes = encodeUtf8(secret);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(keyBytes);

  const oPad = new Uint8Array(blockSize);
  const iPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    oPad[i] = paddedKey[i] ^ 0x5c;
    iPad[i] = paddedKey[i] ^ 0x36;
  }

  const msgBytes = encodeUtf8(message);
  const innerInput = new Uint8Array(blockSize + msgBytes.length);
  innerInput.set(iPad, 0);
  innerInput.set(msgBytes, blockSize);
  const innerHash = sha256Bytes(innerInput);

  const outerInput = new Uint8Array(blockSize + 32);
  outerInput.set(oPad, 0);
  outerInput.set(innerHash, blockSize);
  return bytesToHex(sha256Bytes(outerInput));
}

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function generateUuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function randomIntRange(minInclusive, maxExclusive) {
  const span = maxExclusive - minInclusive;
  const bytes = randomBytes(4);
  const num =
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return minInclusive + (num % span);
}

function constantTimeEquals(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < strA.length; i += 1) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function deriveDigestHex(password, saltHex, iterations) {
  const saltBytes = encodeUtf8(saltHex);
  const passBytes = encodeUtf8(password);
  let state = new Uint8Array(saltBytes.length + passBytes.length);
  state.set(saltBytes, 0);
  state.set(passBytes, saltBytes.length);
  state = sha256Bytes(state);

  for (let i = 1; i < iterations; i += 1) {
    const next = new Uint8Array(state.length + passBytes.length);
    next.set(state, 0);
    next.set(passBytes, state.length);
    state = sha256Bytes(next);
  }
  return bytesToHex(state);
}

export async function hashLocalPassword(plainText) {
  if (typeof plainText !== 'string' || plainText.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  const saltHex = bytesToHex(randomBytes(16));
  const digestHex = deriveDigestHex(plainText, saltHex, HASH_ITERATIONS);
  return `sha256i$${HASH_ITERATIONS}$${saltHex}$${digestHex}`;
}

export async function verifyLocalPassword(plainText, storedHash) {
  if (typeof plainText !== 'string' || typeof storedHash !== 'string' || !storedHash) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'sha256i') {
    return false;
  }
  const iterations = Number.parseInt(parts[1], 10);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations <= 0 || !saltHex || !expectedHex) {
    return false;
  }
  const actualHex = deriveDigestHex(plainText, saltHex, iterations);
  return constantTimeEquals(actualHex, expectedHex);
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64Url(str) {
  const bytes = encodeUtf8(str);
  let base64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    base64 += BASE64_CHARS[(triplet >> 18) & 0x3f];
    base64 += BASE64_CHARS[(triplet >> 12) & 0x3f];
    base64 += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '=';
    base64 += i + 2 < bytes.length ? BASE64_CHARS[triplet & 0x3f] : '=';
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(segment) {
  const normalized = String(segment || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);

  const bytes = [];
  for (let i = 0; i < padded.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(padded[i]);
    const c1 = BASE64_CHARS.indexOf(padded[i + 1]);
    const c2 = padded[i + 2] === '=' ? -1 : BASE64_CHARS.indexOf(padded[i + 2]);
    const c3 = padded[i + 3] === '=' ? -1 : BASE64_CHARS.indexOf(padded[i + 3]);
    if (c0 < 0 || c1 < 0) {
      throw new Error('Malformed base64url segment');
    }
    const triplet = (c0 << 18) | (c1 << 12) | ((c2 >= 0 ? c2 : 0) << 6) | (c3 >= 0 ? c3 : 0);
    bytes.push((triplet >> 16) & 0xff);
    if (c2 >= 0) bytes.push((triplet >> 8) & 0xff);
    if (c3 >= 0) bytes.push(triplet & 0xff);
  }
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(new Uint8Array(bytes));
  }
  return decodeURIComponent(escape(String.fromCharCode(...bytes)));
}

export function signLocalToken(account, secret, ttlSeconds = DEFAULT_TOKEN_TTL_SECONDS) {
  const nowSec = Math.floor(Date.now() / 1000);
  const roleSpecificId =
    account.adminId || account.teacherId || account.studentId || account.id;
  const headerB64 = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = encodeBase64Url(
    JSON.stringify({
      sub: account.id,
      jti: generateUuid(),
      role: account.role,
      accountId: roleSpecificId,
      email: account.email,
      iss: TOKEN_ISSUER,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    })
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = hmacSha256Hex(secret, signingInput);
  return `${signingInput}.${signature}`;
}

export function verifyLocalToken(token, secret) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('Missing token');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token format');
  }
  const [headerB64, payloadB64, signature] = parts;
  const expectedSig = hmacSha256Hex(secret, `${headerB64}.${payloadB64}`);
  if (!constantTimeEquals(signature, expectedSig)) {
    throw new Error('Invalid token signature');
  }
  const payload = JSON.parse(decodeBase64Url(payloadB64));
  if (payload?.iss !== TOKEN_ISSUER || !payload?.sub || !payload?.jti) {
    throw new Error('Invalid token claims');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSec >= payload.exp) {
    throw new Error('Token expired');
  }
  return payload;
}
