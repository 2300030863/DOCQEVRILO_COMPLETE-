const mongoose = require("mongoose");

const refreshTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true, length: 64 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenVersion: { type: Number, default: 1 },
    expiresAt: { type: Date, required: true },
    used: { type: Boolean, default: false },
    revoked: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "refresh_tokens" }
);
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const revokedJtiSchema = new mongoose.Schema(
  {
    jti: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "revoked_jtis" }
);
revokedJtiSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const accountOtpTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    purpose: { type: String, required: true, maxlength: 40 },
    otpHash: { type: String, required: true, length: 64 },
    linkTokenHash: { type: String, default: null, index: true },
    fullName: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "account_otp_tokens" }
);
accountOtpTokenSchema.index({ user: 1, purpose: 1, usedAt: 1 });
accountOtpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const passwordResetTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    email: { type: String, default: null, lowercase: true, trim: true },
    tokenHash: { type: String, required: true, unique: true, length: 64 },
    otpHash: { type: String, default: null },
    attemptCount: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "password_reset_tokens" }
);
passwordResetTokenSchema.index({ email: 1, otpHash: 1 });
passwordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const otpRateLimitSchema = new mongoose.Schema(
  {
    rateKey: { type: String, required: true, unique: true },
    attempts: { type: Number, default: 0, min: 0 },
    firstAttemptAt: { type: Number, required: true },
    lockedUntil: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "otp_rate_limits" }
);

module.exports = {
  RefreshToken: mongoose.models.RefreshToken || mongoose.model("RefreshToken", refreshTokenSchema),
  RevokedJti: mongoose.models.RevokedJti || mongoose.model("RevokedJti", revokedJtiSchema),
  AccountOtpToken:
    mongoose.models.AccountOtpToken || mongoose.model("AccountOtpToken", accountOtpTokenSchema),
  PasswordResetToken:
    mongoose.models.PasswordResetToken ||
    mongoose.model("PasswordResetToken", passwordResetTokenSchema),
  OtpRateLimit: mongoose.models.OtpRateLimit || mongoose.model("OtpRateLimit", otpRateLimitSchema),
};
