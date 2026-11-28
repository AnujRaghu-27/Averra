const bcrypt = require('bcryptjs');
const { env } = require('../config/env');

async function hashPassword(plainPassword, saltRounds = env.bcryptSaltRounds) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  return bcrypt.hash(plainPassword, saltRounds);
}

async function verifyPassword(plainPassword, passwordHash) {
  if (
    typeof plainPassword !== 'string' ||
    plainPassword.length === 0 ||
    typeof passwordHash !== 'string' ||
    passwordHash.length === 0
  ) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}

module.exports = {
  hashPassword,
  verifyPassword,
};
