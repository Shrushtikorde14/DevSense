const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Project = require("../models/Project");
const User = require("../models/user");

const DEMO_USER = {
  name: "DevSense Demo",
  email: "devsense-demo@example.test",
};

const DEMO_PROJECT = {
  name: "DevSense Demo Repository",
  description:
    "Seeded demo project. Upload a repository to create a real analysis.",
};

const seedDemoData = async () => {
  if (process.env.SEED_DEMO_DATA !== "true") {
    throw new Error("Set SEED_DEMO_DATA=true to enable the demo seed");
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo seeding is disabled when NODE_ENV=production");
  }

  const password = process.env.DEMO_USER_PASSWORD;
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new Error(
      "Set DEMO_USER_PASSWORD to a password between 8 and 72 UTF-8 bytes"
    );
  }

  await connectDB();

  let user = await User.findOne({ email: DEMO_USER.email }).select("+password");
  if (!user) {
    user = await User.create({
      ...DEMO_USER,
      password,
    });
  } else {
    if (user.name !== DEMO_USER.name) {
      throw new Error(
        "The demo email already belongs to a non-demo user; no data was changed"
      );
    }

    if (!(await bcrypt.compare(password, user.password))) {
      user.password = password;
      await user.save();
    }
  }

  let project = await Project.findOne({
    ownerId: user._id,
    name: DEMO_PROJECT.name,
  });

  if (!project) {
    project = await Project.create({
      ownerId: user._id,
      ...DEMO_PROJECT,
    });
  }

  return { user, project };
};

if (require.main === module) {
  seedDemoData()
    .then(({ user, project }) => {
      console.log("Demo data is ready.");
      console.log(`Email: ${user.email}`);
      console.log(`Project: ${project.name} (${project._id})`);
      console.log(`Upload status: ${project.uploadStatus}`);
      console.log(`Analysis status: ${project.analysisStatus}`);
    })
    .catch((error) => {
      console.error("Demo data seeding failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect();
    });
}

module.exports = { seedDemoData };
