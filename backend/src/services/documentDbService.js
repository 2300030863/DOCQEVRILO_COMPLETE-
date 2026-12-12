const mongoose = require("mongoose");
const { Document, Share } = require("../models");

function ensureMongoConnected() {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error("Document database (MongoDB) is not connected.");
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

function enrichDocumentStatus(doc, now = new Date()) {
  if (!doc) return null;
  const isExpired = Boolean(doc.expires_at && new Date(doc.expires_at) <= now);
  const isLimitReached = Boolean(
    doc.max_downloads != null &&
      doc.max_downloads > 0 &&
      (doc.download_count || 0) >= doc.max_downloads
  );
  const isDownloadedAndPendingDelete = Boolean(
    doc.delete_after_download && (doc.download_count || 0) >= 1
  );

  let status = "active";
  if (isExpired) {
    status = "expired";
  } else if (isLimitReached) {
    status = "limit_reached";
  } else if (isDownloadedAndPendingDelete) {
    status = "deleted_after_download";
  }

  return {
    ...doc,
    access_code: null,
    status,
    is_expired: isExpired,
    is_limit_reached: isLimitReached,
    is_downloaded_and_pending_delete: isDownloadedAndPendingDelete,
  };
}

function formatDocument(doc) {
  if (!doc) return null;
  return {
    id: doc._id.toString(),
    owner_id: doc.owner ? doc.owner.toString() : null,
    original_name: doc.originalName,
    mime_type: doc.mimeType || "application/octet-stream",
    storage_key: doc.storageKey,
    access_code_hash: doc.accessCodeHash,
    access_code: null,
    file_size: Number(doc.fileSize || 0),
    file_count: Number(doc.fileCount || 1),
    storage_mode: doc.storageMode || "online",
    storage_provider: doc.storageProvider || "b2",
    is_encrypted: doc.isEncrypted !== false,
    file_hash: doc.fileHash || null,
    description: doc.description || "",
    view_count: Number(doc.viewCount || 0),
    download_count: Number(doc.downloadCount || 0),
    max_downloads: doc.maxDownloads ?? null,
    active_downloads: Number(doc.activeDownloads || 0),
    delete_after_download: doc.deleteAfterDownload ? 1 : 0,
    expires_at: doc.expiresAt || null,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Document CRUD
// ---------------------------------------------------------------------------

async function saveDocument({
  owner_id = null,
  original_name,
  mime_type,
  storage_key,
  access_code_hash,
  file_size,
  expires_at = null,
  file_count = 1,
  storage_mode = "online",
  storage_provider = "b2",
  is_encrypted = true,
  file_hash = null,
  description = "",
  max_downloads = null,
  delete_after_download = 0,
}) {
  ensureMongoConnected();
  const ownerOid = toObjectIdOrNull(owner_id);
  const normStorageMode = storage_mode || "online";
  const normMaxDownloads =
    max_downloads && Number(max_downloads) > 0 ? Number(max_downloads) : null;
  const normDeleteAfter = Boolean(delete_after_download);
  const normExpiresAt = expires_at ? new Date(expires_at) : null;

  try {
    const created = await Document.create({
      owner: ownerOid,
      originalName: String(original_name).trim(),
      mimeType: mime_type || "application/zip",
      storageKey: storage_key,
      accessCodeHash: access_code_hash,
      fileSize: Number(file_size || 0),
      fileCount: Number(file_count || 1),
      storageMode: normStorageMode,
      storageProvider: storage_provider || "b2",
      isEncrypted: Boolean(is_encrypted),
      fileHash: file_hash || null,
      description: description || "",
      maxDownloads: normMaxDownloads,
      activeDownloads: 0,
      deleteAfterDownload: normDeleteAfter,
      expiresAt: normExpiresAt,
    });

    if (ownerOid && access_code_hash) {
      await Share.create({
        document: created._id,
        owner: ownerOid,
        accessCodeHash: access_code_hash,
        maxDownloads: normMaxDownloads,
        downloadCount: 0,
        expiresAt: normExpiresAt,
        revoked: false,
      });
    }

    return enrichDocumentStatus(formatDocument(created.toObject()));
  } catch (err) {
    if (err && err.code === 11000) {
      const dupErr = new Error("Duplicate access code hash");
      dupErr.code = "ER_DUP_ENTRY";
      throw dupErr;
    }
    throw err;
  }
}

async function findDocumentByHash(accessCodeHash) {
  ensureMongoConnected();
  if (!accessCodeHash) return null;

  // Check Share record first if one exists for this accessCodeHash
  const share = await Share.findOne({ accessCodeHash }).lean();
  if (share) {
    if (share.revoked) return null;
    if (share.expiresAt && new Date(share.expiresAt) <= new Date()) {
      // Still return document so caller can return the proper 410 expired response
    }
    const doc = await Document.findById(share.document).lean();
    return doc ? enrichDocumentStatus(formatDocument(doc)) : null;
  }

  const doc = await Document.findOne({ accessCodeHash }).lean();
  return doc ? enrichDocumentStatus(formatDocument(doc)) : null;
}

async function findDocumentById(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  const doc = await Document.findById(oid).lean();
  return doc ? enrichDocumentStatus(formatDocument(doc)) : null;
}

// ---------------------------------------------------------------------------
// Atomic Download Protection & Reservation
// ---------------------------------------------------------------------------

async function reserveDownload(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;

  const now = new Date();
  const updated = await Document.findOneAndUpdate(
    {
      _id: oid,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      $and: [
        {
          $or: [
            { maxDownloads: null },
            {
              $expr: {
                $lt: [{ $add: ["$downloadCount", "$activeDownloads"] }, "$maxDownloads"],
              },
            },
          ],
        },
        {
          $or: [{ deleteAfterDownload: false }, { downloadCount: 0 }],
        },
      ],
    },
    { $inc: { activeDownloads: 1 } },
    { new: true }
  ).lean();

  return Boolean(updated);
}

async function releaseDownloadReservation(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;

  const res = await Document.updateOne(
    { _id: oid, activeDownloads: { $gt: 0 } },
    { $inc: { activeDownloads: -1 } }
  );
  return res.modifiedCount > 0;
}

async function finalizeDownload(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) {
    throw new Error("Document ID is required to finalize download.");
  }

  const updated = await Document.findOneAndUpdate(
    { _id: oid, activeDownloads: { $gt: 0 } },
    { $inc: { downloadCount: 1, activeDownloads: -1 } },
    { new: true }
  ).lean();

  if (!updated) {
    throw new Error(
      `[Download Finalize Error] No active reservation found to finalize for document ${id}.`
    );
  }
  return true;
}

// ---------------------------------------------------------------------------
// Expiration, Cleanup & Backblaze B2 Coordination
// ---------------------------------------------------------------------------

async function findCleanableDocuments() {
  ensureMongoConnected();
  const now = new Date();
  const docs = await Document.find({
    activeDownloads: 0,
    $or: [
      { expiresAt: { $ne: null, $lte: now } },
      {
        $and: [
          { maxDownloads: { $ne: null, $gt: 0 } },
          { $expr: { $gte: ["$downloadCount", "$maxDownloads"] } },
        ],
      },
      { deleteAfterDownload: true, downloadCount: { $gte: 1 } },
    ],
  }).lean();

  return docs.map((d) => formatDocument(d));
}

async function findExpiredDocuments() {
  return findCleanableDocuments();
}

async function deleteExpiredDocumentRecords(ids) {
  ensureMongoConnected();
  if (!ids || ids.length === 0) return 0;
  const oids = ids.map(toObjectIdOrNull).filter(Boolean);
  if (oids.length === 0) return 0;

  const res = await Document.deleteMany({ _id: { $in: oids }, activeDownloads: 0 });
  await Share.deleteMany({ document: { $in: oids } });
  return res.deletedCount || 0;
}

// ---------------------------------------------------------------------------
// Document Querying & User Listings
// ---------------------------------------------------------------------------

async function listUserDocuments(ownerId, limit = 50, { search = "", storageMode = null } = {}) {
  ensureMongoConnected();
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!ownerOid) return [];

  const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
  const filter = { owner: ownerOid };

  if (search && typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.originalName = { $regex: escaped, $options: "i" };
  }
  if (storageMode && typeof storageMode === "string") {
    filter.storageMode = storageMode;
  }

  const now = new Date();
  const docs = await Document.find(filter)
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  return docs.map((d) => enrichDocumentStatus(formatDocument(d), now));
}

async function listRecentDocuments(limit = 10, ownerId = null) {
  ensureMongoConnected();
  if (ownerId) {
    return listUserDocuments(ownerId, limit);
  }
  const now = new Date();
  const safeLimit = Math.max(1, Math.min(50, parseInt(limit, 10) || 10));
  const docs = await Document.find({
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  return docs.map((d) => enrichDocumentStatus(formatDocument(d), now));
}

async function incrementViewCount(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return;
  await Document.updateOne({ _id: oid }, { $inc: { viewCount: 1 } });
}

async function incrementDownloadCount(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;
  const res = await Document.updateOne({ _id: oid }, { $inc: { downloadCount: 1 } });
  return res.modifiedCount > 0;
}

async function updateDocument(
  id,
  ownerId,
  { original_name, expires_at, file_size, storage_mode, max_downloads, delete_after_download }
) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!oid || !ownerOid) return null;

  const setFields = {};
  if (original_name !== undefined) setFields.originalName = String(original_name).trim();
  if (expires_at !== undefined) setFields.expiresAt = expires_at ? new Date(expires_at) : null;
  if (file_size !== undefined) setFields.fileSize = Number(file_size);
  if (storage_mode !== undefined) setFields.storageMode = storage_mode;
  if (max_downloads !== undefined) {
    setFields.maxDownloads =
      max_downloads === "unlimited" || max_downloads === "" || max_downloads === null
        ? null
        : Number(max_downloads);
  }
  if (delete_after_download !== undefined) {
    setFields.deleteAfterDownload = Boolean(delete_after_download);
  }

  if (Object.keys(setFields).length === 0) {
    const existing = await Document.findOne({ _id: oid, owner: ownerOid }).lean();
    return existing ? enrichDocumentStatus(formatDocument(existing)) : null;
  }

  const updated = await Document.findOneAndUpdate(
    { _id: oid, owner: ownerOid },
    { $set: setFields },
    { new: true }
  ).lean();

  if (!updated) return null;

  // Keep active Share expiry/maxDownloads aligned if updated
  const shareSync = {};
  if (expires_at !== undefined) shareSync.expiresAt = setFields.expiresAt;
  if (max_downloads !== undefined) shareSync.maxDownloads = setFields.maxDownloads;
  if (Object.keys(shareSync).length > 0) {
    await Share.updateMany({ document: oid, owner: ownerOid, revoked: false }, { $set: shareSync });
  }

  return enrichDocumentStatus(formatDocument(updated));
}

async function updateDocumentAccessCode(id, ownerId, newHash) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!oid || !ownerOid) return false;

  const doc = await Document.findOneAndUpdate(
    { _id: oid, owner: ownerOid },
    { $set: { accessCodeHash: newHash } },
    { new: true }
  ).lean();

  if (!doc) return false;

  // Revoke previous active shares for this document and create a new active Share
  await Share.updateMany({ document: oid, owner: ownerOid, revoked: false }, { $set: { revoked: true } });
  await Share.create({
    document: oid,
    owner: ownerOid,
    accessCodeHash: newHash,
    maxDownloads: doc.maxDownloads ?? null,
    downloadCount: 0,
    expiresAt: doc.expiresAt || null,
    revoked: false,
  });

  return true;
}

async function deleteDocument(id, ownerId) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!oid || !ownerOid) return false;

  const res = await Document.deleteOne({
    _id: oid,
    owner: ownerOid,
    activeDownloads: 0,
  });
  if (res.deletedCount > 0) {
    await Share.deleteMany({ document: oid });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Explicit Share Operations (Access Code, Expiry & Revocation)
// ---------------------------------------------------------------------------

async function createShare({
  documentId,
  ownerId,
  accessCodeHash,
  expiresAt = null,
  maxDownloads = null,
  recipientEmail = null,
}) {
  ensureMongoConnected();
  const docOid = toObjectIdOrNull(documentId);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!docOid || !ownerOid) throw new Error("Invalid documentId or ownerId");

  const doc = await Document.findOne({ _id: docOid, owner: ownerOid }).lean();
  if (!doc) {
    const err = new Error("Document not found or unauthorized");
    err.statusCode = 403;
    throw err;
  }

  const share = await Share.create({
    document: docOid,
    owner: ownerOid,
    recipientEmail: recipientEmail ? String(recipientEmail).toLowerCase().trim() : null,
    accessCodeHash,
    maxDownloads: maxDownloads && Number(maxDownloads) > 0 ? Number(maxDownloads) : null,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    revoked: false,
  });

  return share.toObject();
}

async function verifyShareByCodeHash(accessCodeHash) {
  ensureMongoConnected();
  const share = await Share.findOne({ accessCodeHash }).lean();
  if (!share) return { valid: false, reason: "not_found" };
  if (share.revoked) return { valid: false, reason: "revoked" };
  if (share.expiresAt && new Date(share.expiresAt) <= new Date()) {
    return { valid: false, reason: "expired" };
  }
  if (share.maxDownloads != null && share.downloadCount >= share.maxDownloads) {
    return { valid: false, reason: "limit_reached" };
  }
  return { valid: true, share };
}

async function revokeShare(shareId, ownerId) {
  ensureMongoConnected();
  const shareOid = toObjectIdOrNull(shareId);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!shareOid || !ownerOid) return false;

  const res = await Share.updateOne(
    { _id: shareOid, owner: ownerOid },
    { $set: { revoked: true } }
  );
  return res.modifiedCount > 0;
}

async function listDocumentShares(documentId, ownerId) {
  ensureMongoConnected();
  const docOid = toObjectIdOrNull(documentId);
  const ownerOid = toObjectIdOrNull(ownerId);
  if (!docOid || !ownerOid) return [];

  return Share.find({ document: docOid, owner: ownerOid })
    .sort({ createdAt: -1 })
    .lean();
}

module.exports = {
  ensureMongoConnected,
  saveDocument,
  findDocumentByHash,
  findDocumentById,
  reserveDownload,
  releaseDownloadReservation,
  finalizeDownload,
  findCleanableDocuments,
  findExpiredDocuments,
  deleteExpiredDocumentRecords,
  listUserDocuments,
  listRecentDocuments,
  incrementViewCount,
  incrementDownloadCount,
  updateDocument,
  updateDocumentAccessCode,
  deleteDocument,
  createShare,
  verifyShareByCodeHash,
  revokeShare,
  listDocumentShares,
};
