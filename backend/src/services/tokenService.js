const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const { ROLES } = require('../models/accountModel');

function getRoleSpecificId(account) {
  if (account.role === ROLES.ADMIN) {
    return account.adminId;
  }
  if (account.role === ROLES.TEACHER) {
    return account.teacherId;
  }
  return account.studentId;
}

function signAccessToken(account) {
  const payload = {
    jti: crypto.randomUUID(),
    sub: account.id,
    role: account.role,
    accountId: getRoleSpecificId(account),
    mustChangePassword: Boolean(account.mustChangePassword),
  };

  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    issuer: 'averra-backend',
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    issuer: 'averra-backend',
  });
}

module.exports = {
  signAccessToken,
  verifyAccessToken,
};
