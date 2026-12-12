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

module.exports =
  mongoose.models.OnlineShare || mongoose.model("OnlineShare", onlineShareSchema);
