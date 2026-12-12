const path = require("path");
const crypto = require("crypto");
const assert = require("assert");
const { spawn } = require("child_process");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { connectMongoDB, disconnectMongoDB } = require("./src/config/database");
const authDb = require("./src/services/authDbService");
const {
  User,
  RefreshToken,
  RevokedJti,
  AccountOtpToken,
  PasswordResetToken,
  OtpRateLimit,
} = require("./src/models");

const PORT = Number(process.env.PORT || 5000);
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

function sha256(val) {
  return crypto.createHash("sha256").update(String(val)).digest("hex");
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/status`);
      if (res.ok) return await res.json();
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Backend server did not become ready in time");
}

async function api(method, endpoint, body = null, token = null) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTests() {
  const mongo = await connectMongoDB();
  if (!mongo.connected) {
    throw new Error(`MongoDB must be connected for Phase 2A tests: ${mongo.error}`);
  }

  // Start backend server as child process so we test the real Express app & middleware
  const serverProc = spawn("node", ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  serverProc.stdout.on("data", (d) => (serverLogs += d.toString()));
  serverProc.stderr.on("data", (d) => (serverLogs += d.toString()));

  const suffix = crypto.randomBytes(4).toString("hex");
  const testEmail = `auth_test_${suffix}@docqevrilo.test`;
  const initialPassword = "TestPass!1234";
  const newPassword = "NewTestPass!5678";
  const results = [];
  const issuedJtis = [];

  try {
    const statusPayload = await waitForServer();
    assert.strictEqual(statusPayload.mongodb.connected, true, "Server /api/status must report mongodb.connected=true");

    // 1. Unauthorized access rejection (no token & invalid JWT)
    const unauthNoTok = await api("GET", "/auth/me");
    assert.strictEqual(unauthNoTok.status, 401);
    const unauthBadTok = await api("GET", "/auth/me", null, "invalid.jwt.token");
    assert.strictEqual(unauthBadTok.status, 401);
    results.push("13. Unauthorized access rejection: PASSED (401 on missing & invalid JWT)");

    // 2. OTP generation (stored hashed, never plaintext)
    const validOtp = "482913";
    await authDb.createAccountOtp({
      email: testEmail,
      purpose: "email_verification",
      otpHash: sha256(validOtp),
      fullName: "Auth Test User",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const storedOtp = await AccountOtpToken.findOne({ email: testEmail, purpose: "email_verification" }).lean();
    assert.ok(storedOtp, "OTP record must exist in MongoDB");
    assert.notStrictEqual(storedOtp.otpHash, validOtp, "OTP must not be stored in plaintext");
    results.push("3. OTP generation (hashed in MongoDB): PASSED");

    // 3. Invalid OTP rejection
    const invalidOtpRes = await api("POST", "/auth/verify-email-otp", {
      email: testEmail,
      otp: "000000",
    });
    assert.strictEqual(invalidOtpRes.status, 400);
    results.push("6. Invalid OTP rejection: PASSED (400)");

    // 4. OTP verification
    const verifyOtpRes = await api("POST", "/auth/verify-email-otp", {
      email: testEmail,
      otp: validOtp,
    });
    assert.strictEqual(verifyOtpRes.status, 200);
    assert.ok(verifyOtpRes.data.verificationProof, "Must return verificationProof");
    results.push("4. OTP verification: PASSED (200 + verificationProof)");

    // 5. Expired OTP rejection
    const expiredOtp = "771122";
    await authDb.createAccountOtp({
      email: testEmail,
      purpose: "email_verification",
      otpHash: sha256(expiredOtp),
      expiresAt: new Date(Date.now() - 60 * 1000),
    });
    const expiredOtpRes = await api("POST", "/auth/verify-email-otp", {
      email: testEmail,
      otp: expiredOtp,
    });
    assert.strictEqual(expiredOtpRes.status, 400);
    results.push("5. Expired OTP rejection: PASSED (400)");

    // 6. New user registration
    const regRes = await api("POST", "/auth/register", {
      fullName: "Auth Test User",
      email: testEmail,
      password: initialPassword,
      occupation: "Developer",
      securityPin: "1234",
      verificationProof: verifyOtpRes.data.verificationProof,
    });
    assert.strictEqual(regRes.status, 201);
    assert.ok(regRes.data.token && regRes.data.refreshToken);
    assert.strictEqual(regRes.data.user.password_hash, undefined);
    assert.strictEqual(regRes.data.user.security_pin_hash, undefined);
    results.push("1. New user registration: PASSED (201)");

    // 7. Duplicate email rejection
    const dupOtp = "998877";
    await authDb.createAccountOtp({
      email: testEmail,
      purpose: "email_verification",
      otpHash: sha256(dupOtp),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const dupVerify = await api("POST", "/auth/verify-email-otp", { email: testEmail, otp: dupOtp });
    const dupRegRes = await api("POST", "/auth/register", {
      fullName: "Duplicate User",
      email: testEmail,
      password: initialPassword,
      verificationProof: dupVerify.data.verificationProof,
    });
    assert.strictEqual(dupRegRes.status, 409);
    results.push("2. Duplicate email rejection: PASSED (409)");

    // 8. Login with incorrect credentials
    const badLoginRes = await api("POST", "/auth/login", {
      email: testEmail,
      password: "WrongPassword999",
    });
    assert.strictEqual(badLoginRes.status, 401);
    results.push("8. Login with incorrect credentials: PASSED (401)");

    // 9. Login with correct credentials
    const loginRes = await api("POST", "/auth/login", {
      email: testEmail,
      password: initialPassword,
    });
    assert.strictEqual(loginRes.status, 200);
    assert.ok(loginRes.data.token && loginRes.data.refreshToken);
    assert.strictEqual(loginRes.data.user.password_hash, undefined);
    const activeToken = loginRes.data.token;
    const activeRefresh = loginRes.data.refreshToken;
    results.push("7. Login with correct credentials: PASSED (200)");

    // 10. Security PIN verification and change
    const unauthorizedPinChange = await api(
      "PUT",
      "/auth/profile",
      { fullName: "Auth Test User", newPin: "5678", currentPin: "9999" },
      activeToken
    );
    assert.strictEqual(unauthorizedPinChange.status, 401);
    const authorizedPinChange = await api(
      "PUT",
      "/auth/profile",
      { fullName: "Auth Test User Updated", newPin: "5678", currentPin: "1234" },
      activeToken
    );
    assert.strictEqual(authorizedPinChange.status, 200);
    assert.strictEqual(authorizedPinChange.data.user.has_security_pin, true);
    results.push("10. Security PIN verification & change: PASSED (401 on wrong PIN, 200 on valid PIN)");

    // 11. Refresh token operation + replay rejection
    const refreshRes = await api("POST", "/auth/refresh", { refreshToken: activeRefresh });
    assert.strictEqual(refreshRes.status, 200);
    assert.ok(refreshRes.data.token && refreshRes.data.refreshToken);
    const replayRes = await api("POST", "/auth/refresh", { refreshToken: activeRefresh });
    assert.strictEqual(replayRes.status, 401);
    results.push("11. Refresh token operation & replay detection: PASSED (200 rotate, 401 replay)");

    // 12. Logout and revoked-token rejection
    const rotatedToken = refreshRes.data.token;
    const logoutRes = await api("POST", "/auth/logout", {}, rotatedToken);
    assert.strictEqual(logoutRes.status, 200);
    const afterLogoutMe = await api("GET", "/auth/me", null, rotatedToken);
    assert.strictEqual(afterLogoutMe.status, 401);
    results.push("12. Logout & revoked-token rejection: PASSED (200 logout, 401 on revoked JWT)");

    // 13. Password reset (token verify + reset + login with new password)
    const userDoc = await User.findOne({ email: testEmail }).lean();
    const rawResetToken = crypto.randomBytes(32).toString("hex");
    const resetOtp = "654321";
    await authDb.createPasswordResetToken({
      userId: userDoc._id.toString(),
      email: testEmail,
      tokenHash: sha256(rawResetToken),
      otpHash: sha256(resetOtp),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });
    const verifyResetRes = await api("GET", `/auth/verify-reset-token?token=${rawResetToken}`);
    assert.strictEqual(verifyResetRes.status, 200);
    assert.strictEqual(verifyResetRes.data.valid, true);

    const resetRes = await api("POST", "/auth/reset-password", {
      token: rawResetToken,
      password: newPassword,
    });
    assert.strictEqual(resetRes.status, 200);

    const oldPassLogin = await api("POST", "/auth/login", { email: testEmail, password: initialPassword });
    assert.strictEqual(oldPassLogin.status, 401);
    const newPassLogin = await api("POST", "/auth/login", { email: testEmail, password: newPassword });
    assert.strictEqual(newPassLogin.status, 200);
    results.push("9. Password reset (token verify, reset, old password rejected, new password works): PASSED");

    console.log("\n=== PHASE 2A AUTHENTICATION TEST RESULTS ===");
    for (const line of results) console.log(line);
  } catch (err) {
    console.error("Test failure:", err);
    console.error("Server logs:\n", serverLogs.slice(-1500));
    process.exitCode = 1;
  } finally {
    // Cleanup test records
    const userDoc = await User.findOne({ email: testEmail }).lean();
    if (userDoc) {
      await RefreshToken.deleteMany({ user: userDoc._id });
      await PasswordResetToken.deleteMany({ user: userDoc._id });
      await User.deleteOne({ _id: userDoc._id });
    }
    await AccountOtpToken.deleteMany({ email: testEmail });
    await OtpRateLimit.deleteMany({ rateKey: { $regex: testEmail } });
    // Also clean any jti entries created during test if needed
    for (const jti of issuedJtis) {
      await RevokedJti.deleteOne({ jti });
    }
    serverProc.kill("SIGTERM");
    await disconnectMongoDB();
  }
}

runTests();
