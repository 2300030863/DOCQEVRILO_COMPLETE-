const mongoose = require("mongoose");

let isConnected = false;
let lastError = null;

function isConfiguredUri(uri) {
  if (!uri || typeof uri !== "string") return false;
  const trimmed = uri.trim();
  if (!trimmed) return false;
  if (
    trimmed.includes("<username>") ||
    trimmed.includes("<password>") ||
    trimmed.includes("YOUR_USER") ||
    trimmed.includes("YOUR_PASSWORD") ||
    trimmed.includes("YOUR_CLUSTER")
  ) {
    return false;
  }
  return trimmed.startsWith("mongodb://") || trimmed.startsWith("mongodb+srv://");
}

/**
 * Connect to MongoDB Atlas using MONGODB_URI.
 * Non-fatal when MONGODB_URI is not configured yet so existing TiDB/local routes keep running.
 */
async function connectMongoDB() {
  const uri = process.env.MONGODB_URI;
  if (!isConfiguredUri(uri)) {
    lastError = "MONGODB_URI is not configured";
    console.warn("[MongoDB] MONGODB_URI not configured; skipping Atlas connection.");
    return { connected: false, configured: false, error: lastError };
  }

  if (isConnected && mongoose.connection.readyState === 1) {
    return {
      connected: true,
      configured: true,
      host: mongoose.connection.host,
      name: mongoose.connection.name,
    };
  }

  try {
    mongoose.set("strictQuery", true);

    mongoose.connection.on("connected", () => {
      isConnected = true;
      lastError = null;
    });

    mongoose.connection.on("disconnected", () => {
      isConnected = false;
      console.warn("[MongoDB] Disconnected from MongoDB Atlas.");
    });

    mongoose.connection.on("error", (err) => {
      isConnected = false;
      lastError = err.message;
      console.error("[MongoDB Error]", err.message);
    });

    await mongoose.connect(uri.trim(), {
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
    });

    isConnected = mongoose.connection.readyState === 1;
    lastError = null;
    console.log(
      `[MongoDB] Connected to Atlas database "${mongoose.connection.name}" at ${mongoose.connection.host}`
    );

    return {
      connected: true,
      configured: true,
      host: mongoose.connection.host,
      name: mongoose.connection.name,
    };
  } catch (err) {
    isConnected = false;
    lastError = err.message;
    console.error("[MongoDB] Connection failed:", err.message);
    return {
      connected: false,
      configured: true,
      error: err.message,
    };
  }
}

async function disconnectMongoDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

function getMongoStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    configured: isConfiguredUri(process.env.MONGODB_URI),
    connected: readyState === 1,
    readyState,
    database: readyState === 1 ? mongoose.connection.name : null,
    host: readyState === 1 ? mongoose.connection.host : null,
    lastError,
  };
}

module.exports = {
  connectMongoDB,
  disconnectMongoDB,
  getMongoStatus,
};
