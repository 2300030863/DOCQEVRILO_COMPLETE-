const mongoose = require("mongoose");
const {
  User,
  Document,
  Share,
  ActivityLog,
  OnlineShare,
  RefreshToken,
  AccountOtpToken,
  PasswordResetToken,
  Announcement,
  FirewallRule,
  SecurityEvent,
} = require("../models");
const authDb = require("./authDbService");

function ensureMongoConnected() {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error("Admin database (MongoDB) is not connected.");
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

const SENSITIVE_DETAIL_KEYS = new Set([
  "password",
  "passwordhash",
  "password_hash",
  "otp",
  "otphash",
  "otp_hash",
  "accesscode",
  "access_code",
  "jwt",
  "token",
  "refreshtoken",
  "refresh_token",
  "securitypin",
  "security_pin",
  "securitypinhash",
  "security_pin_hash",
  "mongodb_uri",
  "b2_application_key",
  "b2_key_id",
]);

function sanitizeAuditDetails(details) {
  if (!details || typeof details !== "object") return details ?? null;
  if (Array.isArray(details)) return details.map(sanitizeAuditDetails);
  const clean = {};
  for (const [k, v] of Object.entries(details)) {
    if (SENSITIVE_DETAIL_KEYS.has(String(k).toLowerCase())) continue;
    clean[k] = typeof v === "object" && v !== null ? sanitizeAuditDetails(v) : v;
  }
  return clean;
}

function formatAdminUser(u) {
  if (!u) return null;
  return {
    id: u._id.toString(),
    full_name: u.fullName,
    email: u.email,
    occupation: u.occupation ?? null,
    role: u.role || "user",
    status: u.status || "active",
    email_verified: u.emailVerified !== false,
    has_security_pin: Boolean(u.securityPinHash),
    created_at: u.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Admin Users & Overview
// ---------------------------------------------------------------------------

async function getAllUsersAdmin({ search = "", status = null, role = null, limit = 50, offset = 0 } = {}) {
  ensureMongoConnected();
  const filter = {};
  if (search && typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = { $regex: escaped, $options: "i" };
    filter.$or = [{ fullName: regex }, { email: regex }];
  }
  if (status) filter.status = status;
  if (role) filter.role = role;

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const users = await User.find(filter)
    .select("-passwordHash -securityPinHash")
    .sort({ createdAt: -1 })
    .skip(safeOffset)
    .limit(safeLimit)
    .lean();

  return users.map(formatAdminUser);
}

async function getUserDetailsAdmin(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  const user = await User.findById(oid).select("-passwordHash -securityPinHash").lean();
  if (!user) return null;
  const docCount = await Document.countDocuments({ owner: oid });
  return {
    ...formatAdminUser(user),
    document_count: docCount,
  };
}

async function updateUserStatus(id, status) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  await User.updateOne({ _id: oid }, { $set: { status } });
  return authDb.findUserById(oid.toString());
}

async function updateUserRole(id, role) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return null;
  await User.updateOne({ _id: oid }, { $set: { role } });
  return authDb.findUserById(oid.toString());
}

async function deleteUser(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;

  const user = await User.findById(oid).lean();
  if (!user) return false;
  if (user.role === "admin") {
    const err = new Error("Protected administrator accounts cannot be deleted.");
    err.statusCode = 403;
    throw err;
  }

  const userDocs = await Document.find({ owner: oid }).select("_id").lean();
  const docIds = userDocs.map((d) => d._id);
  if (docIds.length > 0) {
    await Share.deleteMany({ document: { $in: docIds } });
    await Document.deleteMany({ owner: oid });
  }
  await RefreshToken.deleteMany({ user: oid });
  await AccountOtpToken.deleteMany({ user: oid });
  await PasswordResetToken.deleteMany({ user: oid });
  await ActivityLog.updateMany({ resourceId: oid }, { $set: { resourceId: null } });

  const res = await User.deleteOne({ _id: oid });
  return res.deletedCount > 0;
}

// ---------------------------------------------------------------------------
// Admin Documents
// ---------------------------------------------------------------------------

async function getAllDocumentsAdmin({ search = "", storage_mode = null, limit = 50 } = {}) {
  ensureMongoConnected();
  const filter = {};
  if (search && typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.originalName = { $regex: escaped, $options: "i" };
  }
  if (storage_mode) filter.storageMode = storage_mode;

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const docs = await Document.find(filter)
    .populate("owner", "fullName email")
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  const now = new Date();
  return docs.map((d) => {
    const isExpired = Boolean(d.expiresAt && new Date(d.expiresAt) <= now);
    return {
      id: d._id.toString(),
      owner_id: d.owner?._id ? d.owner._id.toString() : null,
      owner_name: d.owner?.fullName || null,
      owner_email: d.owner?.email || null,
      original_name: d.originalName,
      mime_type: d.mimeType,
      storage_key: d.storageKey,
      file_size: Number(d.fileSize || 0),
      file_count: Number(d.fileCount || 1),
      storage_mode: d.storageMode || "online",
      view_count: Number(d.viewCount || 0),
      download_count: Number(d.downloadCount || 0),
      max_downloads: d.maxDownloads ?? null,
      active_downloads: Number(d.activeDownloads || 0),
      delete_after_download: d.deleteAfterDownload ? 1 : 0,
      expires_at: d.expiresAt || null,
      created_at: d.createdAt,
      status: isExpired ? "expired" : "active",
    };
  });
}

async function forceDeleteDocument(id) {
  ensureMongoConnected();
  const oid = toObjectIdOrNull(id);
  if (!oid) return false;
  const res = await Document.deleteOne({ _id: oid });
  if (res.deletedCount > 0) {
    await Share.deleteMany({ document: oid });
    return true;
  }
  return false;
}

async function getAdminOverview() {
  ensureMongoConnected();
  const now = new Date();
  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    verifiedUsers,
    totalDocs,
    storageAgg,
    activeOnlineShares,
    recentLogs,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ status: "active" }),
    User.countDocuments({ status: "suspended" }),
    User.countDocuments({ emailVerified: true }),
    Document.countDocuments({}),
    Document.aggregate([{ $group: { _id: null, totalBytes: { $sum: "$fileSize" } } }]),
    OnlineShare.countDocuments({ sessionStatus: "active", expiresAt: { $gt: now } }),
    getAuditLogs(10),
  ]);

  const totalStorageBytes = Number(storageAgg?.[0]?.totalBytes || 0);

  return {
    users: {
      total: totalUsers,
      active: activeUsers,
      suspended: suspendedUsers,
      verified: verifiedUsers,
    },
    documents: {
      total: totalDocs,
      totalStorageBytes,
      activeOnlineShares,
    },
    recentAuditLogs: recentLogs,
  };
}

// ---------------------------------------------------------------------------
// Activity / Audit Logs (ActivityLog)
// ---------------------------------------------------------------------------

async function recordAuditLog(adminId, action, targetUserId = null, details = null, ip = null) {
  if (mongoose.connection.readyState !== 1) {
    return null;
  }
  const adminOid = toObjectIdOrNull(adminId);
  const targetOid = toObjectIdOrNull(targetUserId);

  const created = await ActivityLog.create({
    user: adminOid,
    admin: adminOid,
    action: String(action || "unknown").slice(0, 100),
    resourceType: targetOid ? "user" : "system",
    resourceId: targetOid,
    details: sanitizeAuditDetails(details),
    ipAddress: ip ? String(ip).slice(0, 64) : null,
  });

  return created._id.toString();
}

async function getAuditLogs(limit = 50) {
  ensureMongoConnected();
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 50));
  const logs = await ActivityLog.find({})
    .populate("admin", "email fullName")
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  return logs.map((l) => ({
    id: l._id.toString(),
    admin_id: l.admin?._id ? l.admin._id.toString() : l.user ? l.user.toString() : null,
    admin_email: l.admin?.email || null,
    action: l.action,
    target_user_id: l.resourceId ? l.resourceId.toString() : null,
    details: l.details || null,
    ip_address: l.ipAddress || null,
    created_at: l.createdAt,
  }));
}

async function clearAuditLogs() {
  ensureMongoConnected();
  await ActivityLog.deleteMany({});
}

// ---------------------------------------------------------------------------
// Announcements (MongoDB)
// ---------------------------------------------------------------------------

async function getPlatformAnnouncement() {
  if (mongoose.connection.readyState !== 1) {
    return {
      active: false,
      message: "",
      type: "info",
      updatedAt: new Date().toISOString(),
      updatedBy: "Admin",
    };
  }
  const doc = await Announcement.findOne({ key: "platform" }).lean();
  if (!doc) {
    return {
      active: false,
      message: "",
      type: "info",
      updatedAt: new Date().toISOString(),
      updatedBy: "Admin",
    };
  }
  return {
    active: Boolean(doc.active),
    message: doc.message || "",
    type: doc.type || "info",
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
    updatedBy: doc.updatedBy || "Admin",
  };
}

async function updatePlatformAnnouncement({ active, message, type, updatedBy }) {
  ensureMongoConnected();
  const cleanType = ["info", "warning", "success", "critical", "urgent"].includes(type)
    ? type
    : "info";
  const cleanMsg = String(message || "").trim().slice(0, 300);
  const updated = await Announcement.findOneAndUpdate(
    { key: "platform" },
    {
      $set: {
        key: "platform",
        active: Boolean(active),
        message: cleanMsg,
        type: cleanType,
        updatedBy: String(updatedBy || "Admin").slice(0, 255),
      },
    },
    { upsert: true, new: true }
  ).lean();

  return {
    active: Boolean(updated.active),
    message: updated.message || "",
    type: updated.type || "info",
    updatedAt: updated.updatedAt ? new Date(updated.updatedAt).toISOString() : new Date().toISOString(),
    updatedBy: updated.updatedBy || "Admin",
  };
}

// ---------------------------------------------------------------------------
// Firewall & Security Events (MongoDB)
// ---------------------------------------------------------------------------

async function persistSecurityEvent({ incidentId, type, ip, method, path, reason, blockedAt }) {
  if (mongoose.connection.readyState !== 1) return;
  await SecurityEvent.create({
    incidentId: String(incidentId).slice(0, 64),
    type: String(type).slice(0, 50),
    ip: String(ip).slice(0, 64),
    method: String(method || "").slice(0, 16),
    path: String(path || "").slice(0, 300),
    reason: String(reason || "").slice(0, 500),
    blockedAt: blockedAt ? new Date(blockedAt) : new Date(),
  }).catch(() => {});
}

async function persistFirewallBan({ ip, reason, incidentId, bannedAt, expiresAt }) {
  if (mongoose.connection.readyState !== 1) return;
  await FirewallRule.updateOne(
    { ip: String(ip).slice(0, 64) },
    {
      $set: {
        ip: String(ip).slice(0, 64),
        reason: String(reason || "Security violation").slice(0, 500),
        incidentId: String(incidentId).slice(0, 64),
        bannedAt: bannedAt ? new Date(bannedAt) : new Date(),
        expiresAt: new Date(expiresAt),
      },
    },
    { upsert: true }
  ).catch(() => {});
}

async function removeFirewallBan(ip) {
  if (mongoose.connection.readyState !== 1) return;
  await FirewallRule.deleteOne({ ip: String(ip).slice(0, 64) }).catch(() => {});
}

async function getPersistedFirewallData(limit = 50) {
  if (mongoose.connection.readyState !== 1) return { bans: [], events: [] };
  const now = new Date();
  const [bans, events] = await Promise.all([
    FirewallRule.find({ expiresAt: { $gt: now } }).lean(),
    SecurityEvent.find({}).sort({ blockedAt: -1 }).limit(limit).lean(),
  ]);
  return { bans, events };
}

module.exports = {
  ensureMongoConnected,
  getAllUsersAdmin,
  getUserDetailsAdmin,
  updateUserStatus,
  updateUserRole,
  updateUserPassword: authDb.updateUserPassword,
  markUserEmailVerified: authDb.markUserEmailVerified,
  deleteUser,
  getAllDocumentsAdmin,
  forceDeleteDocument,
  getAdminOverview,
  recordAuditLog,
  getAuditLogs,
  clearAuditLogs,
  getPlatformAnnouncement,
  updatePlatformAnnouncement,
  persistSecurityEvent,
  persistFirewallBan,
  removeFirewallBan,
  getPersistedFirewallData,
};
