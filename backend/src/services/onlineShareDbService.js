const mongoose = require("mongoose");
const crypto = require("crypto");
const { OnlineShare, OnlineShareRecipient, OnlineShareTicket } = require("../models");

function ensureMongoConnected() {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error("Online share database (MongoDB) is not connected.");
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

function formatShare(doc) {
  if (!doc) return null;
  return {
    id: doc._id.toString(),
    owner_id: doc.owner ? doc.owner.toString() : null,
    access_code_hash: doc.accessCodeHash,
    owner_token_hash: doc.ownerTokenHash || null,
    file_name: doc.fileName,
    file_size: Number(doc.fileSize || 0),
    mime_type: doc.mimeType || "application/octet-stream",
    session_status: doc.sessionStatus || "active",
    view_count: Number(doc.viewCount || 0),
    download_count: Number(doc.downloadCount || 0),
    max_downloads: doc.maxDownloads || "unlimited",
    delete_after_download: Boolean(doc.deleteAfterDownload),
    reserved_slots: Number(doc.reservedSlots || 0),
    last_heartbeat: doc.lastHeartbeat,
    expires_at: doc.expiresAt,
    ended_at: doc.endedAt || null,
    created_at: doc.createdAt,
  };
}

function formatRecipient(r) {
  if (!r) return null;
  return {
    id: r._id.toString(),
    session_id: r.session.toString(),
    recipient_id: r.recipientId,
    recipient_token_hash: r.recipientTokenHash,
    status: r.status,
    bytes_transferred: Number(r.bytesTransferred || 0),
    download_completed: Boolean(r.downloadCompleted),
    reservation_id: r.reservationId || null,
    lease_version: Number(r.leaseVersion || 0),
    lease_expires_at: Number(r.leaseExpiresAt || 0),
    connected_at: r.connectedAt,
    last_seen: r.lastSeen,
    completed_at: r.completedAt || null,
  };
}

async function createOnlineShare(params) {
  ensureMongoConnected();
  const ownerId = params.ownerId ?? params.owner_id ?? null;
  const codeHash = params.codeHash ?? params.access_code_hash;
  const ownerTokenHash = params.ownerTokenHash ?? params.owner_token_hash ?? null;
  const fileName = params.fileName ?? params.file_name;
  const fileSize = params.fileSize ?? params.file_size;
  const mimeType = params.mimeType ?? params.mime_type ?? "application/octet-stream";
  const maxDownloads = params.maxDownloads ?? params.max_downloads ?? "unlimited";
  const deleteAfterDownload = params.deleteAfterDownload ?? params.delete_after_download ?? false;
  const expiresAt = params.expiresAt ?? params.expires_at;

  const ownerOid = toObjectIdOrNull(ownerId);
  const created = await OnlineShare.create({
    owner: ownerOid,
    accessCodeHash: codeHash,
    ownerTokenHash: ownerTokenHash || null,
    fileName: String(fileName).slice(0, 255),
    fileSize: Number(fileSize || 0),
    mimeType: String(mimeType || "application/octet-stream").slice(0, 120),
    sessionStatus: "active",
    maxDownloads: String(maxDownloads || "unlimited"),
    deleteAfterDownload: Boolean(deleteAfterDownload),
    lastHeartbeat: new Date(),
    expiresAt: expiresAt instanceof Date ? expiresAt : new Date(expiresAt),
  });
  return formatShare(created.toObject());
}

async function findOnlineShareByHash(codeHash) {
  ensureMongoConnected();
  if (!codeHash) return null;
  const doc = await OnlineShare.findOne({ accessCodeHash: codeHash }).lean();
  return formatShare(doc);
}

async function findOnlineShareById(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  const doc = await OnlineShare.findById(oid).lean();
  return formatShare(doc);
}

async function updateOnlineShareHeartbeat(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return;
  await OnlineShare.updateOne({ _id: oid }, { $set: { lastHeartbeat: new Date() } });
}

async function endOnlineShare(id, ownerId = null) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;
  const filter = { _id: oid };
  if (ownerId) {
    const ownerOid = toObjectIdOrNull(ownerId);
    if (!ownerOid) return false;
    filter.owner = ownerOid;
  }
  const res = await OnlineShare.updateOne(filter, {
    $set: { sessionStatus: "ended", endedAt: new Date() },
  });
  return res.modifiedCount > 0;
}

async function markExpiredOnlineShares() {
  ensureMongoConnected();
  const now = new Date();
  const res = await OnlineShare.updateMany(
    { sessionStatus: "active", expiresAt: { $lte: now } },
    { $set: { sessionStatus: "expired", endedAt: now } }
  );
  return res.modifiedCount || 0;
}

async function listActiveOnlineSharesByOwner(ownerId) {
  ensureMongoConnected();
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!ownerOid) return [];
  const now = new Date();
  const docs = await OnlineShare.find({
    owner: ownerOid,
    sessionStatus: "active",
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .lean();
  return docs.map(formatShare);
}

async function incrementOnlineShareViewCount(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return;
  await OnlineShare.updateOne({ _id: oid }, { $inc: { viewCount: 1 } });
}

async function incrementOnlineShareDownloadCount(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return;
  await OnlineShare.updateOne({ _id: oid }, { $inc: { downloadCount: 1 } });
}

async function registerOnlineShareRecipient({
  sessionId,
  recipientId,
  recipientTokenHash,
  status = "connected",
}) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) throw new Error("Invalid sessionId");
  const now = new Date();
  await OnlineShareRecipient.updateOne(
    { session: sOid, recipientId: String(recipientId) },
    {
      $set: {
        recipientTokenHash,
        status,
        lastSeen: now,
      },
      $setOnInsert: {
        session: sOid,
        recipientId: String(recipientId),
        bytesTransferred: 0,
        downloadCompleted: false,
        connectedAt: now,
      },
    },
    { upsert: true }
  );
}

async function getOnlineShareRecipients(sessionId) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return [];
  const rows = await OnlineShareRecipient.find({ session: sOid })
    .sort({ connectedAt: 1 })
    .lean();
  return rows.map(formatRecipient);
}

async function updateOnlineShareRecipient({ sessionId, recipientId, status, bytesTransferred }) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return;
  const setFields = { lastSeen: new Date() };
  if (status !== undefined) setFields.status = status;
  if (bytesTransferred !== undefined) setFields.bytesTransferred = Number(bytesTransferred);
  await OnlineShareRecipient.updateOne(
    { session: sOid, recipientId: String(recipientId) },
    { $set: setFields }
  );
}

async function recordOnlineShareDownloadAtomic(sessionId, recipientId) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return { success: false, newDownloadCount: 0 };

  const now = new Date();
  const recip = await OnlineShareRecipient.findOneAndUpdate(
    { session: sOid, recipientId: String(recipientId), downloadCompleted: false },
    {
      $set: {
        downloadCompleted: true,
        status: "completed",
        completedAt: now,
        lastSeen: now,
        reservationId: null,
      },
    },
    { new: true }
  ).lean();

  let updatedSession;
  if (recip) {
    updatedSession = await OnlineShare.findOneAndUpdate(
      { _id: sOid },
      {
        $inc: { downloadCount: 1, reservedSlots: recip.reservationId ? -1 : 0 },
      },
      { new: true }
    ).lean();
    if (updatedSession && updatedSession.reservedSlots < 0) {
      await OnlineShare.updateOne({ _id: sOid }, { $set: { reservedSlots: 0 } });
    }
  } else {
    updatedSession = await OnlineShare.findById(sOid).lean();
  }

  return {
    success: true,
    alreadyCounted: !recip,
    newDownloadCount: Number(updatedSession?.downloadCount || 0),
  };
}

async function reserveOnlineShareSlot(sessionId, recipientId, reservationId = null) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return { success: false, reason: "invalid_session" };

  const session = await OnlineShare.findById(sOid).lean();
  if (!session || session.sessionStatus !== "active") {
    return { success: false, reason: "session_inactive" };
  }
  if (new Date(session.expiresAt) <= new Date()) {
    return { success: false, reason: "expired" };
  }

  const maxDl =
    session.maxDownloads && session.maxDownloads !== "unlimited"
      ? Number(session.maxDownloads)
      : null;

  if (maxDl !== null && session.downloadCount + session.reservedSlots >= maxDl) {
    return { success: false, reason: "limit_reached" };
  }

  const newResId = reservationId || crypto.randomBytes(12).toString("hex");
  const leaseExpiresAt = Date.now() + 45000;

  const updatedSession = await OnlineShare.findOneAndUpdate(
    {
      _id: sOid,
      sessionStatus: "active",
      ...(maxDl !== null
        ? {
            $expr: {
              $lt: [{ $add: ["$downloadCount", "$reservedSlots"] }, maxDl],
            },
          }
        : {}),
    },
    { $inc: { reservedSlots: 1 } },
    { new: true }
  ).lean();

  if (!updatedSession) {
    return { success: false, reason: "limit_reached" };
  }

  const updatedRecip = await OnlineShareRecipient.findOneAndUpdate(
    { session: sOid, recipientId: String(recipientId) },
    {
      $set: {
        reservationId: newResId,
        leaseExpiresAt,
        status: "transferring",
        lastSeen: new Date(),
      },
      $inc: { leaseVersion: 1 },
    },
    { new: true }
  ).lean();

  return {
    success: true,
    reservationId: newResId,
    leaseVersion: Number(updatedRecip?.leaseVersion || 1),
    leaseExpiresAt,
    downloadCount: Number(updatedSession.downloadCount || 0),
    reservedSlots: Number(updatedSession.reservedSlots || 0),
    maxDownloads: updatedSession.maxDownloads,
  };
}

async function renewOnlineShareLease(sessionId, recipientId, reservationId, currentLeaseVersion) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return { success: false, reason: "invalid_session" };

  const leaseExpiresAt = Date.now() + 45000;
  const updated = await OnlineShareRecipient.findOneAndUpdate(
    {
      session: sOid,
      recipientId: String(recipientId),
      reservationId,
      ...(currentLeaseVersion !== undefined ? { leaseVersion: Number(currentLeaseVersion) } : {}),
    },
    {
      $set: { leaseExpiresAt, lastSeen: new Date() },
      $inc: { leaseVersion: 1 },
    },
    { new: true }
  ).lean();

  if (!updated) return { success: false, reason: "lease_mismatch" };
  return {
    success: true,
    leaseVersion: Number(updated.leaseVersion),
    leaseExpiresAt,
  };
}

async function releaseOnlineShareSlot(
  sessionId,
  recipientId,
  expectedReservationId = null,
  expectedLeaseVersion = null
) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) return { released: false };

  const filter = {
    session: sOid,
    recipientId: String(recipientId),
    reservationId: { $ne: null },
  };
  if (expectedReservationId) filter.reservationId = expectedReservationId;
  if (expectedLeaseVersion !== null && expectedLeaseVersion !== undefined) {
    filter.leaseVersion = Number(expectedLeaseVersion);
  }

  const releasedRecip = await OnlineShareRecipient.findOneAndUpdate(
    filter,
    { $set: { reservationId: null, leaseExpiresAt: 0 } },
    { new: true }
  ).lean();

  if (releasedRecip) {
    await OnlineShare.updateOne(
      { _id: sOid, reservedSlots: { $gt: 0 } },
      { $inc: { reservedSlots: -1 } }
    );
    return { released: true };
  }
  return { released: false };
}

async function saveOnlineShareTicket({
  ticket,
  sessionId,
  token,
  role,
  recipientId = null,
  ttlSeconds = 60,
}) {
  ensureMongoConnected();
  const sOid = toObjectIdOrNull(sessionId);
  if (!sOid) throw new Error("Invalid sessionId for ticket");
  const expiresAt = new Date(Date.now() + Math.max(10, Number(ttlSeconds) || 60) * 1000);
  await OnlineShareTicket.create({
    ticket,
    session: sOid,
    token,
    role,
    recipientId: recipientId || null,
    expiresAt,
  });
}

async function consumeOnlineShareTicket(
  ticket,
  requestedSessionId = null,
  requestedRecipientId = null
) {
  ensureMongoConnected();
  const now = new Date();
  const filter = { ticket, expiresAt: { $gt: now } };
  if (requestedSessionId) {
    const sOid = toObjectIdOrNull(requestedSessionId);
    if (!sOid) return null;
    filter.session = sOid;
  }
  if (requestedRecipientId) {
    filter.recipientId = String(requestedRecipientId);
  }

  const consumed = await OnlineShareTicket.findOneAndDelete(filter).lean();
  if (!consumed) return null;

  return {
    ticket: consumed.ticket,
    sessionId: consumed.session.toString(),
    token: consumed.token,
    role: consumed.role,
    recipientId: consumed.recipientId,
  };
}

module.exports = {
  ensureMongoConnected,
  createOnlineShare,
  findOnlineShareByHash,
  findOnlineShareByCodeHash: findOnlineShareByHash,
  findOnlineShareById,
  updateOnlineShareHeartbeat,
  endOnlineShare,
  markExpiredOnlineShares,
  listActiveOnlineSharesByOwner,
  incrementOnlineShareViewCount,
  incrementOnlineShareDownloadCount,
  registerOnlineShareRecipient,
  getOnlineShareRecipients,
  updateOnlineShareRecipient,
  recordOnlineShareDownloadAtomic,
  reserveOnlineShareSlot,
  renewOnlineShareLease,
  releaseOnlineShareSlot,
  saveOnlineShareTicket,
  consumeOnlineShareTicket,
};
