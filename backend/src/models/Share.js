const mongoose = require("mongoose");

const shareSchema = new mongoose.Schema(
  {
    document: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Document",
      required: true,
      index: true,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    recipientEmail: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
      maxlength: 255,
    },
    accessCodeHash: {
      type: String,
      required: true,
      unique: true,
      length: 64,
    },
    maxDownloads: {
      type: Number,
      default: null,
      min: 1,
    },
    downloadCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    revoked: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "shares",
  }
);

shareSchema.index({ owner: 1, revoked: 1, createdAt: -1 });

module.exports = mongoose.models.Share || mongoose.model("Share", shareSchema);
