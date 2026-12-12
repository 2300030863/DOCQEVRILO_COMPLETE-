const mongoose = require("mongoose");
const {
  User,
  RefreshToken,
  RevokedJti,
  AccountOtpToken,
  PasswordResetToken,
  OtpRateLimit,
} = require("../models");

function ensureMongoConnected() {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error("Authentication database (MongoDB) is not connected.");
    err.code = "MONGO_NOT_CONNECTED";
    err.statusCode = 503;
    throw err;
  }
}

function toObjectIdOrNull(id) {
  if (!id) return null;
  if (id instanceof mongoose.Types.ObjectId) return id;
  if (typeof id === "string" && mongoose.Types.ObjectId.isValid(id)) {
    return new mongoose.Types.ObjectId(id);
  }
  return null;
}

function formatUserWithSecrets(doc) {
  if (!doc) return null;
  return {
    id: doc._id.toString(),
    full_name: doc.fullName,
    email: doc.email,
    password_hash: doc.passwordHash,
    occupation: doc.occupation ?? null,
    security_pin_hash: doc.securityPinHash ?? null,
    has_security_pin: Boolean(doc.securityPinHash),
    email_verified: doc.emailVerified !== false,
    role: doc.role || "user",
    status: doc.status || "active",
    token_version: Number(doc.tokenVersion || 1),
    created_at: doc.createdAt,
  };
}

function formatSafeUser(doc) {
  if (!doc) return null;
  return {
    id: doc._id.toString(),
    full_name: doc.fullName,
    email: doc.email,
    occupation: doc.occupation ?? null,
    has_security_pin: Boolean(doc.securityPinHash),
    email_verified: doc.emailVerified !== false,
    role: doc.role || "user",
    status: doc.status || "active",
    token_version: Number(doc.tokenVersion || 1),
    created_at: doc.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
async function findUserByEmail(email) {
  ensureMongoConnected();
  if (!email || typeof email !== "string") return null;
  const normalizedEmail = email.toLowerCase().trim();
  const doc = await User.findOne({ email: normalizedEmail }).lean();
  return formatUserWithSecrets(doc);
}

async function findUserById(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  const doc = await User.findById(oid).lean();
  return formatSafeUser(doc);
}

async function findUserWithSecretsById(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  const doc = await User.findById(oid).lean();
  return formatUserWithSecrets(doc);
}

async function createUser({
  full_name,
  email,
  password_hash,
  occupation = null,
  security_pin_hash = null,
  email_verified = false,
}) {
  ensureMongoConnected();
  const normalizedEmail = String(email).toLowerCase().trim();
  const cleanOccupation =
    occupation && typeof occupation === "string" && occupation.trim()
      ? occupation.trim()
      : null;

  try {
    const created = await User.create({
      fullName: String(full_name).trim(),
      email: normalizedEmail,
      passwordHash: password_hash,
      occupation: cleanOccupation,
      securityPinHash: security_pin_hash || null,
      emailVerified: Boolean(email_verified),
      role: "user",
      status: "active",
      tokenVersion: 1,
    });
    return formatSafeUser(created.toObject());
  } catch (err) {
    if (err && err.code === 11000) {
      const dupErr = new Error("Email already registered");
      dupErr.code = "ER_DUP_ENTRY";
      dupErr.statusCode = 409;
      throw dupErr;
    }
    throw err;
  }
}

async function updateUserProfile(id, { full_name, occupation, security_pin_hash }) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;

  const setFields = {};
  if (full_name && typeof full_name === "string" && full_name.trim()) {
    setFields.fullName = full_name.trim();
  }
  if (occupation !== undefined) {
    setFields.occupation =
      occupation && typeof occupation === "string" && occupation.trim()
        ? occupation.trim()
        : null;
  }
  if (security_pin_hash) {
    setFields.securityPinHash = security_pin_hash;
  }

  if (Object.keys(setFields).length > 0) {
    await User.updateOne({ _id: oid }, { $set: setFields });
  }
  return findUserById(oid);
}

async function markUserEmailVerified(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return;
  await User.updateOne({ _id: oid }, { $set: { emailVerified: true } });
}

async function updateUserPassword(id, passwordHash) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;
  const res = await User.updateOne(
    { _id: oid },
    { $set: { passwordHash }, $inc: { tokenVersion: 1 } }
  );
  return res.matchedCount === 1;
}

// ---------------------------------------------------------------------------
// Account OTP Tokens (Email Verification & PIN Recovery)
// ---------------------------------------------------------------------------
async function createAccountOtp({
  userId = null,
  email,
  purpose,
  otpHash,
  linkTokenHash = null,
  fullName = null,
  expiresAt,
}) {
  ensureMongoConnected();
  const normalizedEmail = String(email).toLowerCase().trim();
  const oid = toObjectIdOrNull(userId);

  if (oid) {
    await AccountOtpToken.deleteMany({ user: oid, purpose, usedAt: null });
  } else {
    await AccountOtpToken.deleteMany({ email: normalizedEmail, purpose, usedAt: null });
  }

  await AccountOtpToken.create({
    user: oid,
    email: normalizedEmail,
    purpose,
    otpHash,
    linkTokenHash: linkTokenHash || null,
    fullName: fullName || null,
    expiresAt: expiresAt instanceof Date ? expiresAt : new Date(expiresAt),
  });
}

async function consumeAccountOtpByUser(userId, purpose, otpHash) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(userId);
  if (!oid) return false;

  const now = new Date();
  const consumed = await AccountOtpToken.findOneAndUpdate(
    {
      user: oid,
      purpose,
      otpHash,
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { sort: { createdAt: -1 }, new: true }
  ).lean();

  return Boolean(consumed);
}

async function consumeAccountOtpByEmail(email, purpose, otpHash) {
  ensureMongoConnected();
  const normalizedEmail = String(email).toLowerCase().trim();
  const now = new Date();
  const consumed = await AccountOtpToken.findOneAndUpdate(
    {
      email: normalizedEmail,
      purpose,
      otpHash,
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { sort: { createdAt: -1 }, new: true }
  ).lean();

  if (!consumed) return null;
  return {
    email: consumed.email,
    fullName: consumed.fullName || "",
  };
}

async function consumeAccountOtpByLinkToken(linkTokenHash, purpose = "email_verification") {
  ensureMongoConnected();
  const now = new Date();
  const consumed = await AccountOtpToken.findOneAndUpdate(
    {
      purpose,
      linkTokenHash,
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { sort: { createdAt: -1 }, new: true }
  ).lean();

  if (!consumed) return null;
  return {
    email: consumed.email,
    fullName: consumed.fullName || "",
  };
}

// ---------------------------------------------------------------------------
// Password Reset Tokens
// ---------------------------------------------------------------------------
async function createPasswordResetToken({ userId, email, tokenHash, otpHash, expiresAt }) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(userId);
  if (!oid) throw new Error("Invalid userId for password reset token");

  await PasswordResetToken.deleteMany({ user: oid });
  await PasswordResetToken.create({
    user: oid,
    email: String(email).toLowerCase().trim(),
    tokenHash,
    otpHash,
    expiresAt: expiresAt instanceof Date ? expiresAt : new Date(expiresAt),
  });
}

async function findPasswordResetByTokenHash(tokenHash) {
  ensureMongoConnected();
  const rec = await PasswordResetToken.findOne({ tokenHash }).sort({ createdAt: -1 }).lean();
  if (!rec) return null;
  return {
    id: rec._id.toString(),
    user_id: rec.user.toString(),
    email: rec.email,
    expires_at: rec.expiresAt,
    used_at: rec.usedAt,
  };
}

async function deletePasswordResetTokenByHash(tokenHash) {
  ensureMongoConnected();
  await PasswordResetToken.deleteOne({ tokenHash });
}

async function consumePasswordResetRecord({ tokenHash = null, email = null, otpHash = null }) {
  ensureMongoConnected();
  const now = new Date();
  const filter = {
    usedAt: null,
    expiresAt: { $gt: now },
  };

  if (tokenHash) {
    filter.tokenHash = tokenHash;
  } else if (email && otpHash) {
    filter.email = String(email).toLowerCase().trim();
    filter.otpHash = otpHash;
  } else {
    return null;
  }

  const consumed = await PasswordResetToken.findOneAndUpdate(
    filter,
    { $set: { usedAt: now } },
    { sort: { createdAt: -1 }, new: true }
  ).lean();

  if (!consumed) return null;
  return {
    id: consumed._id.toString(),
    user_id: consumed.user.toString(),
    email: consumed.email,
  };
}

async function purgePasswordResetTokensForUser(userId) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(userId);
  if (!oid) return;
  await PasswordResetToken.deleteMany({ user: oid });
}

// ---------------------------------------------------------------------------
// Session Lifecycle: Revoked JTIs & Refresh Token Rotation
// ---------------------------------------------------------------------------
async function saveRevokedJti(jti, expiresAtMs) {
  ensureMongoConnected();
  const expiresAt = new Date(Number(expiresAtMs) || Date.now() + 24 * 60 * 60 * 1000);
  await RevokedJti.updateOne(
    { jti: String(jti) },
    { $set: { jti: String(jti), expiresAt } },
    { upsert: true }
  );
}

async function checkJtiRevoked(jti) {
  ensureMongoConnected();
  const doc = await RevokedJti.findOne({
    jti: String(jti),
    expiresAt: { $gt: new Date() },
  }).lean();
  return Boolean(doc);
}

async function insertRefreshToken({ tokenHash, userId, familyId, tokenVersion, expiresAt }) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(userId);
  if (!oid) throw new Error("Invalid userId for refresh token");

  await RefreshToken.create({
    tokenHash,
    user: oid,
    familyId,
    tokenVersion: Number(tokenVersion) || 1,
    expiresAt: expiresAt instanceof Date ? expiresAt : new Date(Number(expiresAt)),
    used: false,
    revoked: false,
  });
}

async function revokeRefreshFamilyDb(familyId) {
  ensureMongoConnected();
  if (!familyId) return;
  await RefreshToken.updateMany({ familyId }, { $set: { revoked: true } });
}

async function revokeUserRefreshTokensDb(userId) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(userId);
  if (!oid) return;
  await RefreshToken.updateMany({ user: oid }, { $set: { revoked: true } });
}

async function consumeAndRotateRefreshToken(oldHash, nextRecord) {
  ensureMongoConnected();
  const now = new Date();

  const existing = await RefreshToken.findOne({ tokenHash: oldHash }).lean();
  if (!existing) {
    return { valid: false, reason: "unknown_token" };
  }

  if (existing.revoked) {
    return { valid: false, reason: "family_revoked" };
  }

  if (existing.used) {
    await revokeRefreshFamilyDb(existing.familyId);
    return {
      valid: false,
      reason: "token_replay_detected",
      userId: existing.user.toString(),
      familyId: existing.familyId,
    };
  }

  if (new Date(existing.expiresAt).getTime() <= now.getTime()) {
    return { valid: false, reason: "expired" };
  }

  // Atomic single-use claim to prevent concurrent refresh races
  const claimed = await RefreshToken.findOneAndUpdate(
    {
      tokenHash: oldHash,
      used: false,
      revoked: false,
      expiresAt: { $gt: now },
    },
    { $set: { used: true } },
    { new: true }
  ).lean();

  if (!claimed) {
    await revokeRefreshFamilyDb(existing.familyId);
    return {
      valid: false,
      reason: "token_replay_detected",
      userId: existing.user.toString(),
      familyId: existing.familyId,
    };
  }

  await insertRefreshToken({
    tokenHash: nextRecord.tokenHash,
    userId: claimed.user.toString(),
    familyId: claimed.familyId,
    tokenVersion: claimed.tokenVersion,
    expiresAt: nextRecord.expiresAt,
  });

  return {
    valid: true,
    userId: claimed.user.toString(),
    familyId: claimed.familyId,
    tokenVersion: Number(claimed.tokenVersion) || 1,
  };
}

async function getSessionDbMetrics() {
  ensureMongoConnected();
  const now = new Date();
  const [revokedJtisCount, activeRefreshTokensCount] = await Promise.all([
    RevokedJti.countDocuments({ expiresAt: { $gt: now } }),
    RefreshToken.countDocuments({ used: false, revoked: false, expiresAt: { $gt: now } }),
  ]);
  return {
    persistentBackend: "mongodb",
    revokedJtisCount,
    activeRefreshTokensCount,
  };
}

// ---------------------------------------------------------------------------
// OTP Rate Limiting
// ---------------------------------------------------------------------------
async function getOtpRateLimitRecord(key) {
  ensureMongoConnected();
  const doc = await OtpRateLimit.findOne({ rateKey: key }).lean();
  if (!doc) return null;
  return {
    attempts: doc.attempts,
    firstAttemptAt: doc.firstAttemptAt,
    lockedUntil: doc.lockedUntil,
  };
}

async function saveOtpRateLimitRecord(key, attempts, firstAttemptAt, lockedUntil) {
  ensureMongoConnected();
  await OtpRateLimit.updateOne(
    { rateKey: key },
    {
      $set: {
        rateKey: key,
        attempts: Number(attempts) || 0,
        firstAttemptAt: Number(firstAttemptAt) || Date.now(),
        lockedUntil: Number(lockedUntil) || 0,
      },
    },
    { upsert: true }
  );
}

async function removeOtpRateLimitRecord(key) {
  ensureMongoConnected();
  await OtpRateLimit.deleteOne({ rateKey: key });
}

module.exports = {
  ensureMongoConnected,
  findUserByEmail,
  findUserById,
  findUserWithSecretsById,
  createUser,
  updateUserProfile,
  markUserEmailVerified,
  updateUserPassword,
  createAccountOtp,
  consumeAccountOtpByUser,
  consumeAccountOtpByEmail,
  consumeAccountOtpByLinkToken,
  createPasswordResetToken,
  findPasswordResetByTokenHash,
  deletePasswordResetTokenByHash,
  consumePasswordResetRecord,
  purgePasswordResetTokensForUser,
  saveRevokedJti,
  checkJtiRevoked,
  insertRefreshToken,
  consumeAndRotateRefreshToken,
  revokeRefreshFamilyDb,
  revokeUserRefreshTokensDb,
  getSessionDbMetrics,
  getOtpRateLimitRecord,
  saveOtpRateLimitRecord,
  removeOtpRateLimitRecord,
};
