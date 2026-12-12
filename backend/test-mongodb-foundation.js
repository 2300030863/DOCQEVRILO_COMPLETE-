const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { connectMongoDB, disconnectMongoDB, getMongoStatus } = require("./src/config/database");
const { User, Document, Share, ActivityLog } = require("./src/models");

async function runVerification() {
  const status = await connectMongoDB();
  console.log("[Verify] Connection result:", status);

  if (!status.connected) {
    console.log(
      "[Verify] Skipping live CRUD checks because MONGODB_URI is not configured or unreachable."
    );
    process.exit(status.configured ? 1 : 0);
  }

  const suffix = crypto.randomBytes(4).toString("hex");
  const testEmail = `verify_${suffix}@docqevrilo.test`;
  let createdUser = null;
  let createdDoc = null;
  let createdShare = null;
  let createdLog = null;

  try {
    // 1. User CRUD + unique email constraint
    createdUser = await User.create({
      fullName: "MongoDB Verification User",
      email: testEmail,
      passwordHash: "hashed_placeholder_for_test",
      role: "user",
      status: "active",
    });
    console.log("[Verify] Created User:", createdUser._id.toString());

    let duplicateRejected = false;
    try {
      await User.create({
        fullName: "Duplicate Email User",
        email: testEmail,
        passwordHash: "hashed_placeholder_for_test",
      });
    } catch (err) {
      if (err && err.code === 11000) duplicateRejected = true;
    }
    if (!duplicateRejected) {
      throw new Error("Expected duplicate email to be rejected by unique index");
    }
    console.log("[Verify] Unique email index enforced.");

    // 2. Document CRUD
    const codeHash = crypto.createHash("sha256").update(`code_${suffix}`).digest("hex");
    createdDoc = await Document.create({
      owner: createdUser._id,
      originalName: "verification-test.pdf",
      mimeType: "application/pdf",
      storageKey: `test/${suffix}/verification-test.pdf`,
      accessCodeHash: codeHash,
      fileSize: 1024,
      storageMode: "b2",
    });
    const fetchedDoc = await Document.findById(createdDoc._id).lean();
    if (!fetchedDoc || fetchedDoc.originalName !== "verification-test.pdf") {
      throw new Error("Failed to read back created Document");
    }
    console.log("[Verify] Document CRUD passed:", createdDoc._id.toString());

    // 3. Share CRUD
    const shareHash = crypto.createHash("sha256").update(`share_${suffix}`).digest("hex");
    createdShare = await Share.create({
      document: createdDoc._id,
      owner: createdUser._id,
      accessCodeHash: shareHash,
      expiresAt: new Date(Date.now() + 3600 * 1000),
      revoked: false,
    });
    await Share.updateOne({ _id: createdShare._id }, { $set: { revoked: true } });
    const updatedShare = await Share.findById(createdShare._id).lean();
    if (!updatedShare || !updatedShare.revoked) {
      throw new Error("Failed to update Share revocation state");
    }
    console.log("[Verify] Share CRUD passed:", createdShare._id.toString());

    // 4. ActivityLog CRUD
    createdLog = await ActivityLog.create({
      user: createdUser._id,
      action: "VERIFY_MONGODB_FOUNDATION",
      resourceType: "document",
      resourceId: createdDoc._id,
      details: { source: "test-mongodb-foundation.js" },
    });
    console.log("[Verify] ActivityLog CRUD passed:", createdLog._id.toString());

    console.log("[Verify] Status snapshot:", getMongoStatus());
    console.log("[Verify] ALL PROMPT 1B MONGODB CHECKS PASSED.");
  } finally {
    // Clean up temporary test documents
    if (createdLog) await ActivityLog.deleteOne({ _id: createdLog._id }).catch(() => {});
    if (createdShare) await Share.deleteOne({ _id: createdShare._id }).catch(() => {});
    if (createdDoc) await Document.deleteOne({ _id: createdDoc._id }).catch(() => {});
    if (createdUser) await User.deleteOne({ _id: createdUser._id }).catch(() => {});
    await disconnectMongoDB();
  }
}

runVerification().catch(async (err) => {
  console.error("[Verify Failed]", err);
  await disconnectMongoDB().catch(() => {});
  process.exit(1);
});
