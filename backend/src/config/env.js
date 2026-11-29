const path = require('path');
const dotenv = require('dotenv');

const BACKEND_ROOT = path.resolve(__dirname, '../..');

dotenv.config({
  path: path.join(BACKEND_ROOT, '.env'),
  quiet: true,
});

function parsePositiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

const rawStoragePath = process.env.STORAGE_FILE_PATH || './data/accounts.json';
const resolvedStoragePath = path.isAbsolute(rawStoragePath)
  ? rawStoragePath
  : path.resolve(BACKEND_ROOT, rawStoragePath);

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parsePositiveInt(process.env.PORT, 4000, { min: 1, max: 65535 }),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptSaltRounds: parsePositiveInt(process.env.BCRYPT_SALT_ROUNDS, 12, {
    min: 10,
    max: 15,
  }),
  storageFilePath: resolvedStoragePath,
  initialAdmin: {
    name: (process.env.INITIAL_ADMIN_NAME || '').trim(),
    adminId: (process.env.INITIAL_ADMIN_ID || '').trim(),
    email: (process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase(),
    password: process.env.INITIAL_ADMIN_PASSWORD || '',
  },
  demo: {
    enabled: String(process.env.ENABLE_DEMO_SEED || 'false').trim().toLowerCase() === 'true',
    teacher: {
      name: (process.env.DEMO_TEACHER_NAME || 'Demo Teacher').trim(),
      teacherId: (process.env.DEMO_TEACHER_ID || 'DEMO-TCH-001').trim(),
      email: (process.env.DEMO_TEACHER_EMAIL || '').trim().toLowerCase(),
      password: process.env.DEMO_TEACHER_PASSWORD || '',
    },
    student: {
      name: (process.env.DEMO_STUDENT_NAME || 'Demo Student').trim(),
      studentId: (process.env.DEMO_STUDENT_ID || '').trim(),
      email: (process.env.DEMO_STUDENT_EMAIL || '').trim().toLowerCase(),
      password: process.env.DEMO_STUDENT_PASSWORD || '',
    },
  },
};

function validateEnvConfig() {
  if (!env.jwtSecret || env.jwtSecret === 'replace-with-a-long-random-secret-key') {
    throw new Error(
      'JWT_SECRET must be configured in backend/.env with a strong secret key.'
    );
  }

  const normalizedSegments = env.storageFilePath.split(path.sep).map((s) => s.toLowerCase());
  if (normalizedSegments.includes('public')) {
    throw new Error('STORAGE_FILE_PATH must not be placed inside a public directory.');
  }
}

module.exports = {
  BACKEND_ROOT,
  env,
  validateEnvConfig,
};
