const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 255,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    occupation: {
      type: String,
      default: null,
      trim: true,
      maxlength: 100,
    },
    securityPinHash: {
      type: String,
      default: null,
    },
    emailVerified: {
      type: Boolean,
      default: true,
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    status: {
      type: String,
      enum: ["active", "suspended", "disabled"],
      default: "active",
    },
    tokenVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
    collection: "users",
  }
);

userSchema.index({ role: 1, status: 1 });

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
