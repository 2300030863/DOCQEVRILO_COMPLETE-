const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      default: "application/octet-stream",
      maxlength: 100,
    },
    storageKey: {
      type: String,
      required: true,
      maxlength: 500,
    },
    accessCodeHash: {
      type: String,
      required: true,
      unique: true,
      length: 64,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 0,
    },
    fileCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    storageMode: {
      type: String,
      enum: ["online", "temporary", "long_term", "b2", "p2p"],
      default: "online",
      index: true,
    },
    storageProvider: {
      type: String,
      enum: ["b2", "local"],
      default: "b2",
    },
    isEncrypted: {
      type: Boolean,
      default: true,
    },
    fileHash: {
      type: String,
      default: null,
      maxlength: 128,
    },
    description: {
      type: String,
      default: "",
      maxlength: 1000,
    },
    viewCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    downloadCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxDownloads: {
      type: Number,
      default: null,
      min: 1,
    },
    activeDownloads: {
      type: Number,
      default: 0,
      min: 0,
    },
    deleteAfterDownload: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "documents",
  }
);

documentSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.models.Document || mongoose.model("Document", documentSchema);
