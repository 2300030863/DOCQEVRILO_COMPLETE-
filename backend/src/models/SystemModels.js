const mongoose = require("mongoose");

const announcementSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "platform" },
    active: { type: Boolean, default: false },
    message: { type: String, default: "", maxlength: 300 },
    type: {
      type: String,
      enum: ["info", "warning", "success", "critical", "urgent"],
      default: "info",
    },
    updatedBy: { type: String, default: "Admin", maxlength: 255 },
  },
  { timestamps: true, collection: "announcements" }
);

const firewallRuleSchema = new mongoose.Schema(
  {
    ip: { type: String, required: true, unique: true, maxlength: 64 },
    reason: { type: String, required: true, maxlength: 500 },
    incidentId: { type: String, required: true, maxlength: 64 },
    bannedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "firewall_rules" }
);
firewallRuleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const securityEventSchema = new mongoose.Schema(
  {
    incidentId: { type: String, required: true, index: true, maxlength: 64 },
    type: { type: String, required: true, index: true, maxlength: 50 },
    ip: { type: String, required: true, index: true, maxlength: 64 },
    method: { type: String, default: "", maxlength: 16 },
    path: { type: String, default: "", maxlength: 300 },
    reason: { type: String, default: "", maxlength: 500 },
    blockedAt: { type: Date, default: Date.now },
  },
  { timestamps: false, collection: "security_events" }
);
// Bounded 30-day retention for WAF security events
securityEventSchema.index({ blockedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = {
  Announcement:
    mongoose.models.Announcement || mongoose.model("Announcement", announcementSchema),
  FirewallRule:
    mongoose.models.FirewallRule || mongoose.model("FirewallRule", firewallRuleSchema),
  SecurityEvent:
    mongoose.models.SecurityEvent || mongoose.model("SecurityEvent", securityEventSchema),
};
