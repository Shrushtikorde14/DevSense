const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const express = require("express");

const User = require("../models/user");
const createApp = require("../app");
const authRoutes = require("../routes/authRoutes");
const { validateSecurityConfig } = require("../config/securityConfig");

const requestServer = async (testRequest) => {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await testRequest(`http://127.0.0.1:${port}/api/auth`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
};

test("JWT and CORS configuration reject missing and unsafe production values", () => {
  assert.throws(
    () => validateSecurityConfig({ NODE_ENV: "development" }),
    /JWT_SECRET must be configured/
  );
  assert.throws(
    () =>
      validateSecurityConfig({
        NODE_ENV: "production",
        JWT_SECRET: "replace-with-a-long-random-secret",
        FRONTEND_ORIGINS: "https://app.example.com",
      }),
    /non-placeholder/
  );
  assert.throws(
    () =>
      validateSecurityConfig({
        NODE_ENV: "production",
        JWT_SECRET: randomBytes(48).toString("base64url"),
      }),
    /FRONTEND_ORIGINS must be configured/
  );
  assert.throws(
    () =>
      validateSecurityConfig({
        NODE_ENV: "production",
        JWT_SECRET: randomBytes(48).toString("base64url"),
        FRONTEND_ORIGINS: "*",
      }),
    /explicit trusted origins/
  );
});

test("Security configuration accepts strong secrets and explicit trusted origins", () => {
  const config = validateSecurityConfig({
    NODE_ENV: "production",
    JWT_SECRET: randomBytes(48).toString("base64url"),
    FRONTEND_ORIGINS:
      "https://app.example.com,https://admin.example.com,https://app.example.com",
  });

  assert.deepEqual(config.frontendOrigins, [
    "https://app.example.com",
    "https://admin.example.com",
  ]);
  assert.ok(config.jwtSecret.length >= 32);
});

test("Local CORS default matches Vite and rejects other frontend ports", async () => {
  const { frontendOrigins } = validateSecurityConfig({
    JWT_SECRET: randomBytes(48).toString("base64url"),
  });
  assert.deepEqual(frontendOrigins, ["http://localhost:8443"]);
  const app = createApp(frontendOrigins);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();

  try {
    const trusted = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { Origin: "http://localhost:8443" },
    });
    const untrusted = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { Origin: "http://localhost:5173" },
    });

    assert.equal(
      trusted.headers.get("access-control-allow-origin"),
      "http://localhost:8443"
    );
    assert.equal(untrusted.headers.get("access-control-allow-origin"), null);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});

test("Registration and login routes enforce their configured rate limits", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  User.findOne = (query) => {
    if (query.email === "login@example.com") {
      return { select: async () => null };
    }
    return Promise.resolve(null);
  };
  User.create = async (input) => ({
    _id: "65a000000000000000000001",
    name: input.name,
    email: input.email,
  });

  try {
    await requestServer(async (baseUrl) => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const response = await fetch(`${baseUrl}/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: "login@example.com",
            password: "not-the-password",
          }),
        });
        assert.equal(response.status, 401);
      }
      const limitedLogin = await fetch(`${baseUrl}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "login@example.com",
          password: "not-the-password",
        }),
      });
      assert.equal(limitedLogin.status, 429);

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await fetch(`${baseUrl}/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Test User",
            email: `test-${attempt}@example.com`,
            password: "long-test-password",
          }),
        });
        assert.equal(response.status, 201);
      }
      const limitedRegistration = await fetch(`${baseUrl}/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Test User",
          email: "sixth@example.com",
          password: "long-test-password",
        }),
      });
      assert.equal(limitedRegistration.status, 429);
    });
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});
