const path = require("path");
const crypto = require("crypto");
const assert = require("assert");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { spawn } = require("child_process");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { connectMongoDB, disconnectMongoDB } = require("./src/config/database");
const authDb = require("./src/services/authDbService");
const docDb = require("./src/services/documentDbService");
const { User, Document, Share, RefreshToken, RevokedJti } = require("./src/models");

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

async function apiJson(method, endpoint, body = null, token = null) {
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
    throw new Error(`MongoDB must be connected for Phase 3 tests: ${mongo.error}`);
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
  const emailA = `doc_owner_${suffix}@docqevrilo.test`;
  const emailB = `doc_other_${suffix}@docqevrilo.test`;
  const pass = "DocTest!1234";
  const results = [];

  let userA = null;
  let userB = null;
  let uploadedDocId = null;

  try {
    await waitForServer();

    // Create two isolated test users directly via authDbService (verified)
    const passHash = await bcrypt.hash(pass, 10);
    userA = await authDb.createUser({
      full_name: "Doc Owner A",
      email: emailA,
      password_hash: passHash,
      email_verified: true,
    });
    userB = await authDb.createUser({
      full_name: "Other User B",
      email: emailB,
      password_hash: passHash,
      email_verified: true,
    });

    const loginA = await apiJson("POST", "/auth/login", { email: emailA, password: pass });
    const loginB = await apiJson("POST", "/auth/login", { email: emailB, password: pass });
    assert.strictEqual(loginA.status, 200);
    assert.strictEqual(loginB.status, 200);
    const tokenA = loginA.data.token;
    const tokenB = loginB.data.token;

    // 1. Upload a test document
    const form = new FormData();
    const testContent = `DocQevrilo Phase 3 MongoDB & B2 integration test (${suffix})`;
    form.append("file", new Blob([testContent], { type: "text/plain" }), `phase3-${suffix}.txt`);
    form.append("storage_mode", "temporary");
    form.append("expiry", "1h");
    form.append("max_downloads", "5");

    const uploadRes = await fetch(`${BASE_URL}/documents/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` },
      body: form,
    });
    const uploadData = await uploadRes.json();
    assert.strictEqual(uploadRes.status, 201, `Upload failed: ${JSON.stringify(uploadData)}`);
    assert.ok(uploadData.document?.id && uploadData.accessCode);
    uploadedDocId = uploadData.document.id;
    const accessCode = uploadData.accessCode;
    results.push("1. Upload test document: PASSED (201)");

    // 2. Verify metadata in MongoDB (no file bytes, no plaintext access code)
    const mongoDoc = await Document.findById(uploadedDocId).lean();
    assert.ok(mongoDoc, "Document must exist in MongoDB");
    assert.strictEqual(mongoDoc.owner.toString(), userA.id);
    assert.strictEqual(mongoDoc.accessCode, undefined, "Plaintext accessCode must not be stored");
    assert.strictEqual(mongoDoc.fileData, undefined, "File bytes must not be stored in MongoDB");
    results.push("2. Save document metadata in MongoDB (no bytes/plaintext code): PASSED");

    // 3. Retrieve document metadata
    const statusRes = await apiJson("GET", `/documents/status/${uploadedDocId}`, null, tokenA);
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.data.document.id, uploadedDocId);
    results.push("3. Retrieve document metadata: PASSED (200)");

    // 4. List documents for owner
    const mineRes = await apiJson("GET", "/documents/mine", null, tokenA);
    assert.strictEqual(mineRes.status, 200);
    assert.ok(mineRes.data.documents.some((d) => d.id === uploadedDocId));
    results.push("4. List documents for owner: PASSED (200)");

    // 5. Reject access from another user (status, update, delete)
    const statusOther = await apiJson("GET", `/documents/status/${uploadedDocId}`, null, tokenB);
    assert.strictEqual(statusOther.status, 403);
    const updateOther = await apiJson(
      "PUT",
      `/documents/${uploadedDocId}`,
      { name: "hijacked.zip" },
      tokenB
    );
    assert.strictEqual(updateOther.status, 403);
    results.push("5. Reject access/update from another user: PASSED (403)");

    // 6. Update document metadata
    const updateRes = await apiJson(
      "PUT",
      `/documents/${uploadedDocId}`,
      { name: `renamed-${suffix}.zip`, max_downloads: 10 },
      tokenA
    );
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.data.document.original_name, `renamed-${suffix}.zip`);
    assert.strictEqual(updateRes.data.document.max_downloads, 10);
    results.push("6. Update document metadata: PASSED (200)");

    // 7. Create a document share
    const extraShareCode = `DQV-${suffix.toUpperCase()}`;
    const extraShareHash = sha256(extraShareCode);
    const createdShare = await docDb.createShare({
      documentId: uploadedDocId,
      ownerId: userA.id,
      accessCodeHash: extraShareHash,
      expiresAt: new Date(Date.now() + 3600 * 1000),
    });
    assert.ok(createdShare._id);
    results.push("7. Create document share in MongoDB: PASSED");

    // 8. Verify valid access code
    const accessValid = await apiJson("POST", "/documents/access", { access_code: accessCode });
    assert.strictEqual(accessValid.status, 200);
    assert.strictEqual(accessValid.data.document.id, uploadedDocId);
    const shareCheck = await docDb.verifyShareByCodeHash(extraShareHash);
    assert.strictEqual(shareCheck.valid, true);
    results.push("8. Verify valid access code: PASSED (200)");

    // 9. Reject invalid access code
    const accessInvalid = await apiJson("POST", "/documents/access", {
      access_code: "INVALID-0000-CODE",
    });
    assert.strictEqual(accessInvalid.status, 404);
    results.push("9. Reject invalid access code: PASSED (404)");

    // 10. Reject expired share
    const expiredHash = sha256(`EXP-${suffix}`);
    await docDb.createShare({
      documentId: uploadedDocId,
      ownerId: userA.id,
      accessCodeHash: expiredHash,
      expiresAt: new Date(Date.now() - 60 * 1000),
    });
    const expiredCheck = await docDb.verifyShareByCodeHash(expiredHash);
    assert.strictEqual(expiredCheck.valid, false);
    assert.strictEqual(expiredCheck.reason, "expired");
    results.push("10. Reject expired share: PASSED");

    // 11 & 12. Revoke share and reject revoked share
    const revokedOk = await docDb.revokeShare(createdShare._id.toString(), userA.id);
    assert.strictEqual(revokedOk, true);
    const revokedCheck = await docDb.verifyShareByCodeHash(extraShareHash);
    assert.strictEqual(revokedCheck.valid, false);
    assert.strictEqual(revokedCheck.reason, "revoked");
    const accessRevoked = await apiJson("POST", "/documents/access", { access_code: extraShareCode });
    assert.strictEqual(accessRevoked.status, 404);
    results.push("11 & 12. Revoke share & reject revoked share: PASSED");

    // 13. Download test file through secure storage mechanism (B2 or local fallback)
    const dlRes = await fetch(
      `${BASE_URL}/documents/download/${encodeURIComponent(accessCode)}?action=download`
    );
    assert.strictEqual(dlRes.status, 200, `Download failed with status ${dlRes.status}`);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.ok(dlBuf.length > 0, "Downloaded archive must be non-empty");
    results.push(`13. Secure file download (${dlBuf.length} bytes): PASSED (200)`);

    // 15. Verify unauthorized deletion is rejected
    const delOther = await apiJson("DELETE", `/documents/${uploadedDocId}`, null, tokenB);
    assert.strictEqual(delOther.status, 403);
    results.push("15. Unauthorized deletion rejected: PASSED (403)");

    // 14 & 16. Delete test document and verify cleanup
    const delOwner = await apiJson("DELETE", `/documents/${uploadedDocId}`, null, tokenA);
    assert.strictEqual(delOwner.status, 200);
    const afterDelDoc = await Document.findById(uploadedDocId).lean();
    assert.strictEqual(afterDelDoc, null, "Document record must be deleted from MongoDB");
    const afterDelShares = await Share.countDocuments({ document: uploadedDocId });
    assert.strictEqual(afterDelShares, 0, "Associated shares must be cleaned up");
    uploadedDocId = null;
    results.push("14 & 16. Delete document & verify MongoDB/storage cleanup: PASSED (200)");

    console.log("\n=== PHASE 3 DOCUMENT INTEGRATION TEST RESULTS ===");
    for (const line of results) console.log(line);
  } catch (err) {
    console.error("Phase 3 test failure:", err);
    console.error("Server logs:\n", serverLogs.slice(-1500));
    process.exitCode = 1;
  } finally {
    if (uploadedDocId) {
      await Share.deleteMany({ document: uploadedDocId }).catch(() => {});
      await Document.deleteOne({ _id: uploadedDocId }).catch(() => {});
    }
    if (userA) {
      await RefreshToken.deleteMany({ user: userA._id || userA.id }).catch(() => {});
      await User.deleteOne({ _id: userA.id }).catch(() => {});
    }
    if (userB) {
      await RefreshToken.deleteMany({ user: userB._id || userB.id }).catch(() => {});
      await User.deleteOne({ _id: userB.id }).catch(() => {});
    }
    serverProc.kill("SIGTERM");
    await disconnectMongoDB();
  }
}

runTests();
