const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const authDb = require("./src/services/authDbService");
const { sendResetEmail, isEmailConfigured } = require("./mailer");
const { checkOtpRateLimit, resetOtpRateLimit } = require("./otpRateLimiter");

const router = express.Router();

// Rate limiters for protection against brute force and email spamming
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    message: "Too many reset requests from this IP. Please try again in 15 minutes.",
  },
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    message: "Too many password attempts. Please try again later.",
  },
});

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function validEmail(email) {
  return (
    typeof email === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    email.length <= 254
  );
}

// POST /api/auth/forgot-password
router.post("/forgot-password", forgotLimiter, async (req, res) => {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

  if (!validEmail(email)) {
    return res.status(400).json({
      message: "Please enter a valid email address.",
    });
  }

  // 3-Attempt OTP limit with 20-minute hold on 4th attempt
  const rateLimitCheck = await checkOtpRateLimit(email, "forgot_password", 3, 20);
  if (!rateLimitCheck.allowed) {
    return res.status(429).json({
      message: rateLimitCheck.message,
      locked: true,
      minutesRemaining: rateLimitCheck.minutesRemaining,
    });
  }

  const genericMessage = "If an account exists for that email, a password reset link and 6-digit OTP code will be sent.";

  try {
    const user = await authDb.findUserByEmail(email);

    if (!user) {
      return res.json({
        success: true,
        emailSent: true,
        message: `If an account exists for ${email}, a password reset link and 6-digit verification code have been dispatched.`,
        email: email,
        expiresInMinutes: 15,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        expiresTimestamp: Date.now() + 15 * 60 * 1000,
        isEmailConfigured: isEmailConfigured(),
      });
    }

    // Cryptographically secure 6-digit OTP Code (e.g. "849201")
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = hashToken(otpCode);

    // Cryptographically secure 32 random bytes -> 64-character hex token
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);

    // Token & OTP expire strictly in 15 minutes
    const expiresTimestamp = Date.now() + 15 * 60 * 1000;
    const expiresAt = new Date(expiresTimestamp);

    // Invalidate any older unused reset tokens and save new token/OTP hash in MongoDB
    await authDb.createPasswordResetToken({
      userId: user.id,
      email: user.email,
      tokenHash,
      otpHash,
      expiresAt,
    });

    // Automatically detect frontend URL from incoming request header
    let callerOrigin = null;
    if (req.headers.origin) {
      callerOrigin = req.headers.origin;
    } else if (req.headers.referer) {
      try {
        callerOrigin = new URL(req.headers.referer).origin;
      } catch (_) {}
    }

    const frontendUrl =
      callerOrigin ||
      process.env.FRONTEND_URL ||
      process.env.FRONTEND_ORIGIN ||
      "http://localhost:5173";

    const resetUrl = new URL("/reset-password", frontendUrl);
    resetUrl.searchParams.set("token", token);
    resetUrl.searchParams.set("email", user.email);
    resetUrl.searchParams.set("otp", otpCode);
    resetUrl.searchParams.set("exp", String(expiresTimestamp));

    console.log(`[Forgot Password OTP] Reset OTP dispatched for ${user.email} (Expires in 15m)`);

    let mailResult;
    let emailSent = false;
    let mailErrorMsg = "";

    try {
      mailResult = await sendResetEmail(user.email, resetUrl.toString(), otpCode);
      emailSent = true;
    } catch (mailError) {
      console.error("[Mail Delivery Error]:", mailError.message);
      mailErrorMsg = mailError.message || "";
    }

    if (!emailSent) {
      const isBrevoIpBlocked = mailErrorMsg.includes("authorised_ips");
      const isLocalDev = process.env.NODE_ENV !== "production" && !process.env.RENDER;

      if (isLocalDev) {
        console.log(`ℹ️ [DEV FALLBACK] Allowing password reset OTP in dev mode even though Brevo email delivery failed.`);
        return res.json({
          success: true,
          emailSent: false,
          devOtp: otpCode,
          email: user.email,
          expiresInMinutes: 15,
          expiresTimestamp,
          message: isBrevoIpBlocked
            ? `Brevo IP authorization needed (IP blocked). For testing, your OTP code is: ${otpCode} (also check backend terminal).`
            : `Email delivery issue. For testing, your OTP code is: ${otpCode} (also check backend terminal).`,
        });
      }

      await authDb.deletePasswordResetTokenByHash(tokenHash);
      return res.status(502).json({
        message: isBrevoIpBlocked
          ? "Brevo IP authorization needed: add your server IP in https://app.brevo.com/security/authorised_ips"
          : "Failed to deliver reset email. Please try again later.",
      });
    }

    console.log(`[Forgot Password OTP] Reset code issued for ${user.email} (Expires in 15m)`);

    return res.json({
      success: true,
      emailSent: true,
      message: `A 6-digit OTP verification code and reset link have been dispatched to ${user.email}. Please check your email inbox.`,
      email: user.email,
      expiresInMinutes: 15,
      expiresAt: expiresAt.toISOString(),
      expiresTimestamp,
    });
  } catch (error) {
    console.error("[Forgot Password Error]:", error.message);
    return res.status(500).json({
      message: "Unable to process the request right now. Please try again later.",
    });
  }
});

// GET /api/auth/verify-reset-token
// Validates whether an email reset token is still active (< 15 mins and unused)
router.get("/verify-reset-token", async (req, res) => {
  const token = typeof req.query.token === "string" ? req.query.token.trim() : "";

  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(400).json({
      valid: false,
      expired: true,
      message: "A valid email reset verification link is required.",
    });
  }

  try {
    const tokenHash = hashToken(token);
    const rec = await authDb.findPasswordResetByTokenHash(tokenHash);

    if (!rec) {
      return res.status(404).json({
        valid: false,
        expired: true,
        message: "This password reset link is invalid or has already been used.",
      });
    }
    const isUsed = Boolean(rec.used_at);
    const isTimeExpired = new Date(rec.expires_at).getTime() <= Date.now();

    if (isUsed || isTimeExpired) {
      return res.status(410).json({
        valid: false,
        expired: true,
        isUsed,
        message: isUsed
          ? "This reset link has already been used and cannot be reused. Please request a new link if needed."
          : "This password reset link has expired after 15 minutes. Please request a new link.",
      });
    }

    const remainingMs = Math.max(0, new Date(rec.expires_at).getTime() - Date.now());

    return res.json({
      valid: true,
      email: rec.email,
      expiresAt: rec.expires_at,
      remainingSeconds: Math.floor(remainingMs / 1000),
    });
  } catch (error) {
    console.error("[Verify Reset Token Error]:", error.message);
    return res.status(500).json({
      valid: false,
      error: "Unable to verify reset link.",
    });
  }
});

// POST /api/auth/reset-password
// Requires valid token verification from email link
router.post("/reset-password", resetLimiter, async (req, res) => {
  const { token, email, otp, password } = req.body;

  // Validation: Must provide a 64-char hex token from the email verification link (or email + 6-digit OTP from email)
  const hasToken = typeof token === "string" && /^[a-f0-9]{64}$/i.test(token.trim());
  const hasOtp =
    typeof email === "string" &&
    validEmail(email.trim().toLowerCase()) &&
    typeof otp === "string" &&
    /^\d{6}$/.test(otp.trim());

  if (!hasToken && !hasOtp) {
    return res.status(400).json({
      message: "Please open the direct reset link sent to your email to choose a new password.",
      expired: true,
    });
  }

  // Password validation: minimum 8 characters, maximum 72 bytes
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return res.status(400).json({
      message: "Password must be at least 8 characters and no more than 72 bytes.",
    });
  }

  try {
    let resetRecord = null;

    if (hasToken) {
      const tokenHash = hashToken(token.trim());
      resetRecord = await authDb.consumePasswordResetRecord({ tokenHash });
    } else {
      const cleanEmail = email.trim().toLowerCase();
      const cleanOtpHash = hashToken(otp.trim());
      resetRecord = await authDb.consumePasswordResetRecord({
        email: cleanEmail,
        otpHash: cleanOtpHash,
      });
    }

    if (!resetRecord) {
      return res.status(400).json({
        message: "Invalid or expired reset link. Reset links expire strictly after 15 minutes or after being used. Please request a new one.",
        expired: true,
      });
    }

    // Securely hash the new password using bcrypt (12 salt rounds)
    const passwordHash = await bcrypt.hash(password, 12);

    // Update password and bump tokenVersion in MongoDB
    const updated = await authDb.updateUserPassword(resetRecord.user_id, passwordHash);
    if (!updated) {
      throw new Error("User account could not be updated");
    }

    // Revoke active refresh tokens and purge all remaining reset tokens for this user
    await authDb.revokeUserRefreshTokensDb(resetRecord.user_id);
    await authDb.purgePasswordResetTokensForUser(resetRecord.user_id);

    if (resetRecord.email) {
      await resetOtpRateLimit(resetRecord.email, "forgot_password");
    }

    return res.json({
      success: true,
      message: "Password reset successfully! You can now sign in with your new password.",
    });
  } catch (error) {
    await connection.rollback();
    console.error("[Reset Password Error]:", error.message);
    return res.status(500).json({
      message: "Unable to reset the password right now. Please try again.",
    });
  } finally {
    connection.release();
  }
});

module.exports = router;
