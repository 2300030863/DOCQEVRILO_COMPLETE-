const mongoose = require("mongoose");

const onlineShareSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    accessCodeHash: {
      type: String,
      required: true,
      unique: true,
      length: 64,
    },
    ownerTokenHash: {
      type: String,
      default: null,
    },
    fileName: {
      type: String,
      required: true,
      maxlength: 255,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 0,
    },
    mimeType: {
      type: String,
      default: "application/octet-stream",
      maxlength: 120,
    },
    sessionStatus: {
      type: String,
      enum: ["active", "ended", "expired"],
      default: "active",
      index: true,
    },
    viewCount: { type: Number, default: 0, min: 0 },
    downloadCount: { type: Number, default: 0, min: 0 },
    maxDownloads: { type: String, default: "unlimited" },
    deleteAfterDownload: { type: Boolean, default: false },
    reservedSlots: { type: Number, default: 0, min: 0 },
    lastHeartbeat: { type: Date, default: Date.now, index: true },
    expiresAt: { type: Date, required: true, index: true },
    endedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "online_shares",
  }
);

onlineShareSchema.index({ owner: 1, sessionStatus: 1 });

const onlineShareRecipientSchema = new mongoose.Schema(
  {
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "OnlineShare",
      required: true,
      index: true,
    },
    recipientId: { type: String, required: true, maxlength: 64, index: true },
    recipientTokenHash: { type: String, required: true, length: 64 },
    status: { type: String, default: "connected", maxlength: 30, index: true },
    bytesTransferred: { type: Number, default: 0, min: 0 },
    downloadCompleted: { type: Boolean, default: false },
    reservationId: { type: String, default: null, maxlength: 64 },
    leaseVersion: { type: Number, default: 0, min: 0 },
    leaseExpiresAt: { type: Number, default: 0, min: 0 },
    connectedAt: { type: Date, default: Date.now },
    lastSeen: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: false, collection: "online_share_recipients" }
);

onlineShareRecipientSchema.index({ session: 1, recipientId: 1 }, { unique: true });

const onlineShareTicketSchema = new mongoose.Schema(
  {
    ticket: { type: String, required: true, unique: true, maxlength: 128 },
    session: { type: mongoose.Schema.Types.ObjectId, ref: "OnlineShare", required: true },
    token: { type: String, required: true, maxlength: 256 },
    role: { type: String, required: true, maxlength: 32 },
    recipientId: { type: String, default: null, maxlength: 128 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "online_share_tickets" }
);

onlineShareTicketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OnlineShare =
  mongoose.models.OnlineShare || mongoose.model("OnlineShare", onlineShareSchema);
const OnlineShareRecipient =
  mongoose.models.OnlineShareRecipient ||
  mongoose.model("OnlineShareRecipient", onlineShareRecipientSchema);
const OnlineShareTicket =
  mongoose.models.OnlineShareTicket ||
  mongoose.model("OnlineShareTicket", onlineShareTicketSchema);

module.exports = {
  OnlineShare,
  OnlineShareRecipient,
  OnlineShareTicket,
};
