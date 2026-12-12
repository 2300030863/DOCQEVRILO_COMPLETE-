const path = require("path");
const crypto = require("crypto");
const assert = require("assert");
const { spawn } = require("child_process");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { connectMongoDB, disconnectMongoDB } = require("./src/config/database");
const onlineShareDb = require("./src/services/onlineShareDbService");
const { OnlineShare, OnlineShareRecipient, OnlineShareTicket } = require("./src/models");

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

async function api(method, endpoint, body = null) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTests() {
  const mongo = await connectMongoDB();
  if (!mongo.connected) {
    throw new Error(`MongoDB must be connected for Phase 4 online-share tests: ${mongo.error}`);
  }

  const serverProc = spawn("node", ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  serverProc.stdout.on("data", (d) => (serverLogs += d.toString()));
  serverProc.stderr.on("data", (d) => (serverLogs += d.toString()));

  const createdSessionIds = [];
  const results = [];

  try {
    await waitForServer();

    // 1. Create an online-share session
    const createRes = await api("POST", "/online-share/create", {
      fileName: "p2p-test-notes.pdf",
      fileSize: 204800,
      mimeType: "application/pdf",
      durationMinutes: 15,
      maxDownloads: 1,
      deleteAfterDownload: false,
    });
    assert.strictEqual(createRes.status, 201, `Create failed: ${JSON.stringify(createRes.data)}`);
    assert.ok(createRes.data.sessionId && createRes.data.accessCode && createRes.data.ownerToken);
    const { sessionId, accessCode, ownerToken } = createRes.data;
    createdSessionIds.push(sessionId);
    results.push("1. Create online-share session: PASSED (200)");

    // 2 & 10. Verify metadata saved in MongoDB & no file bytes stored
    const mongoShare = await OnlineShare.findById(sessionId).lean();
    assert.ok(mongoShare, "OnlineShare must exist in MongoDB");
    assert.strictEqual(mongoShare.fileName, "p2p-test-notes.pdf");
    assert.strictEqual(mongoShare.fileData, undefined);
    assert.strictEqual(mongoShare.buffer, undefined);
    results.push("2 & 10. Metadata saved in MongoDB without file bytes: PASSED");

    // 3. Join using valid session credential
    const join1 = await api("POST", "/online-share/connect", { accessCode });
    assert.strictEqual(join1.status, 200);
    assert.ok(join1.data.recipientId && join1.data.recipientToken);
    results.push("3. Join using valid session credential: PASSED (200)");

    // 4. Reject invalid credentials
    const badJoin = await api("POST", "/online-share/connect", { accessCode: "INVALID-CODE-999" });
    assert.ok([404, 410].includes(badJoin.status), `Expected 404/410 for invalid code, got ${badJoin.status}`);
    results.push(`4. Reject invalid credentials: PASSED (${badJoin.status})`);

    // 7. Enforce recipient download slot limits (maxDownloads: 1)
    const join2 = await api("POST", "/online-share/connect", { accessCode });
    assert.strictEqual(join2.status, 200);

    const resSlot1 = await api("POST", "/online-share/reserve-slot", {
      sessionId,
      recipientId: join1.data.recipientId,
      recipientToken: join1.data.recipientToken,
    });
    assert.strictEqual(resSlot1.status, 200);

    const resSlot2 = await api("POST", "/online-share/reserve-slot", {
      sessionId,
      recipientId: join2.data.recipientId,
      recipientToken: join2.data.recipientToken,
    });
    assert.strictEqual(resSlot2.status, 409);
    results.push("7. Enforce recipient slot limit: PASSED (200 first, 409 second)");

    // 8. Unauthorized session access rejected
    const unauthEnd = await api("POST", "/online-share/end", {
      sessionId,
      ownerToken: "wrong_owner_token",
    });
    assert.strictEqual(unauthEnd.status, 403);
    results.push("8. Reject unauthorized session end: PASSED (403)");

    // 6. End/revoke session and reject subsequent join
    const authEnd = await api("POST", "/online-share/end", { sessionId, ownerToken });
    assert.strictEqual(authEnd.status, 200);
    const joinAfterEnd = await api("POST", "/online-share/connect", { accessCode });
    assert.ok([404, 410].includes(joinAfterEnd.status), `Expected 404/410 after end, got ${joinAfterEnd.status}`);
    results.push(`6. End/revoke session & reject join: PASSED (${joinAfterEnd.status})`);

    // 5. Reject expired session
    const expCode = `EXP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const expHash = crypto.createHash("sha256").update(expCode).digest("hex");
    const expShare = await onlineShareDb.createOnlineShare({
      codeHash: expHash,
      fileName: "expired.pdf",
      fileSize: 1024,
      expiresAt: new Date(Date.now() - 60 * 1000),
    });
    createdSessionIds.push(expShare.id);
    const joinExpired = await api("POST", "/online-share/connect", { accessCode: expCode });
    assert.strictEqual(joinExpired.status, 410);
    results.push("5. Reject expired session: PASSED (410)");

    // 9. Cleanup verification
    await OnlineShareRecipient.deleteMany({ session: { $in: createdSessionIds } });
    await OnlineShareTicket.deleteMany({ session: { $in: createdSessionIds } });
    await OnlineShare.deleteMany({ _id: { $in: createdSessionIds } });
    const remaining = await OnlineShare.countDocuments({ _id: { $in: createdSessionIds } });
    assert.strictEqual(remaining, 0);
    results.push("9. Session cleanup verified: PASSED");

    console.log("\n=== PHASE 4 ONLINE-SHARE INTEGRATION TEST RESULTS ===");
    for (const line of results) console.log(line);
  } catch (err) {
    console.error("Online-share test failure:", err);
    console.error("Server logs:\n", serverLogs.slice(-1500));
    process.exitCode = 1;
  } finally {
    if (createdSessionIds.length > 0) {
      await OnlineShareRecipient.deleteMany({ session: { $in: createdSessionIds } }).catch(() => {});
      await OnlineShareTicket.deleteMany({ session: { $in: createdSessionIds } }).catch(() => {});
      await OnlineShare.deleteMany({ _id: { $in: createdSessionIds } }).catch(() => {});
    }
    serverProc.kill("SIGTERM");
    await disconnectMongoDB();
  }
}

runTests();
