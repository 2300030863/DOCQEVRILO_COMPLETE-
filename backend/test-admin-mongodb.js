const path = require("path");
const crypto = require("crypto");
const assert = require("assert");
const bcrypt = require("bcryptjs");
const { spawn } = require("child_process");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { connectMongoDB, disconnectMongoDB } = require("./src/config/database");
const authDb = require("./src/services/authDbService");
const adminDb = require("./src/services/adminDbService");
const { User, ActivityLog, Announcement } = require("./src/models");

const PORT = Number(process.env.PORT || 5000);
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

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
    throw new Error(`MongoDB must be connected for Phase 4 admin tests: ${mongo.error}`);
  }

  const serverProc = spawn("node", ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  serverProc.stdout.on("data", (d) => (serverLogs += d.toString()));
  serverProc.stderr.on("data", (d) => (serverLogs += d.toString()));

  const suffix = crypto.randomBytes(4).toString("hex");
  const adminEmail = `admin_test_${suffix}@docqevrilo.test`;
  const userEmail = `user_test_${suffix}@docqevrilo.test`;
  const pass = "AdminTest!1234";
  const results = [];

  let adminUser = null;
  let regularUser = null;
  let prevAnnouncement = null;

  try {
    await waitForServer();
    prevAnnouncement = await Announcement.findOne({ key: "platform" }).lean();

    const passHash = await bcrypt.hash(pass, 10);
    adminUser = await authDb.createUser({
      full_name: "Test Admin",
      email: adminEmail,
      password_hash: passHash,
      email_verified: true,
    });
    await adminDb.updateUserRole(adminUser.id, "admin");

    regularUser = await authDb.createUser({
      full_name: "Test Regular User",
      email: userEmail,
      password_hash: passHash,
      email_verified: true,
    });

    // 1. Admin authentication
    const adminLogin = await api("POST", "/admin/login", { email: adminEmail, password: pass });
    assert.strictEqual(adminLogin.status, 200, `Admin login failed: ${JSON.stringify(adminLogin.data)}`);
    assert.ok(adminLogin.data.token);
    const adminToken = adminLogin.data.token;
    results.push("1. Admin authentication: PASSED (200)");

    // 2. Reject non-admin access
    const noTokenOverview = await api("GET", "/admin/overview");
    assert.strictEqual(noTokenOverview.status, 401);
    const userLogin = await api("POST", "/auth/login", { email: userEmail, password: pass });
    const nonAdminOverview = await api("GET", "/admin/overview", null, userLogin.data.token);
    assert.strictEqual(nonAdminOverview.status, 403);
    results.push("2. Reject non-admin access: PASSED (401 no token, 403 regular user)");

    // 3. List users
    const listRes = await api("GET", `/admin/users?search=${encodeURIComponent(userEmail)}`, null, adminToken);
    assert.strictEqual(listRes.status, 200);
    assert.ok(listRes.data.users.some((u) => u.id === regularUser.id));
    results.push("3. List users: PASSED (200)");

    // 4. Retrieve user details
    const detailRes = await api("GET", `/admin/users/${regularUser.id}`, null, adminToken);
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.user.email, userEmail);
    results.push("4. Retrieve user details: PASSED (200)");

    // 9. Verify sensitive fields excluded
    const uObj = detailRes.data.user;
    assert.strictEqual(uObj.password_hash, undefined);
    assert.strictEqual(uObj.passwordHash, undefined);
    assert.strictEqual(uObj.security_pin_hash, undefined);
    assert.strictEqual(uObj.securityPinHash, undefined);
    results.push("9. Sensitive fields excluded from admin responses: PASSED");

    // 5. Change user status
    const suspendRes = await api(
      "PATCH",
      `/admin/users/${regularUser.id}/status`,
      { status: "suspended" },
      adminToken
    );
    assert.strictEqual(suspendRes.status, 200);
    assert.strictEqual(suspendRes.data.status, "suspended");
    await api("PATCH", `/admin/users/${regularUser.id}/status`, { status: "active" }, adminToken);
    results.push("5. Change user status: PASSED (200)");

    // 6. Retrieve dashboard statistics
    const overviewRes = await api("GET", "/admin/overview", null, adminToken);
    assert.strictEqual(overviewRes.status, 200);
    assert.ok(typeof overviewRes.data.users?.total === "number");
    assert.ok(typeof overviewRes.data.documents?.total === "number");
    assert.strictEqual(overviewRes.data.system?.isMongoConnected, true);
    results.push("6. Retrieve dashboard statistics: PASSED (200)");

    // 7. Query audit logs
    const logsRes = await api("GET", "/admin/audit-logs?limit=20", null, adminToken);
    assert.strictEqual(logsRes.status, 200);
    assert.ok(Array.isArray(logsRes.data.logs) && logsRes.data.logs.length > 0);
    results.push("7. Query audit logs: PASSED (200)");

    // 8. Create and retrieve announcements
    const annMsg = `Phase 4 Test Announcement ${suffix}`;
    const postAnn = await api(
      "POST",
      "/admin/announcement",
      { active: true, message: annMsg, type: "info" },
      adminToken
    );
    assert.strictEqual(postAnn.status, 200);
    const getAnn = await api("GET", "/announcement");
    assert.strictEqual(getAnn.status, 200);
    assert.strictEqual(getAnn.data.message, annMsg);
    results.push("8. Create and retrieve announcements: PASSED (200)");

    // 10. Unauthorized / protected admin actions rejected
    const selfDel = await api("DELETE", `/admin/users/${adminUser.id}`, null, adminToken);
    assert.strictEqual(selfDel.status, 400);
    const selfSuspend = await api(
      "PATCH",
      `/admin/users/${adminUser.id}/status`,
      { status: "suspended" },
      adminToken
    );
    assert.strictEqual(selfSuspend.status, 400);
    results.push("10. Protected admin self-modification/deletion rejected: PASSED (400)");

    console.log("\n=== PHASE 4 ADMIN INTEGRATION TEST RESULTS ===");
    for (const line of results) console.log(line);
  } catch (err) {
    console.error("Admin test failure:", err);
    console.error("Server logs:\n", serverLogs.slice(-1500));
    process.exitCode = 1;
  } finally {
    if (prevAnnouncement) {
      await Announcement.updateOne(
        { key: "platform" },
        {
          $set: {
            active: prevAnnouncement.active,
            message: prevAnnouncement.message,
            type: prevAnnouncement.type,
            updatedBy: prevAnnouncement.updatedBy,
          },
        }
      ).catch(() => {});
    } else {
      await Announcement.deleteOne({ key: "platform" }).catch(() => {});
    }
    if (adminUser) {
      await ActivityLog.deleteMany({ admin: adminUser.id }).catch(() => {});
      await User.deleteOne({ _id: adminUser.id }).catch(() => {});
    }
    if (regularUser) {
      await ActivityLog.deleteMany({ resourceId: regularUser.id }).catch(() => {});
      await User.deleteOne({ _id: regularUser.id }).catch(() => {});
    }
    serverProc.kill("SIGTERM");
    await disconnectMongoDB();
  }
}

runTests();
