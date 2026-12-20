
const mongoose = require("mongoose");

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    throw new Error("MONGO_URI is not configured");
  }

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
    });

    console.log("MongoDB connected successfully");
    mongoose.connection.on("error", (error) => {
      console.error("MongoDB connection error:", error.name || "DatabaseError");
    });
    mongoose.connection.on("disconnected", () => {
      console.warn("MongoDB disconnected");
    });
  } catch (error) {
    console.error("MongoDB connection failed:", error.name || "DatabaseError");
    throw new Error("MongoDB connection failed");
  }
};

module.exports = connectDB;
