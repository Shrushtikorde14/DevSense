const PLACEHOLDER_SECRET =
  /(?:change[\s_-]?me|replace[\s_-]?with|your[\s_-]?(?:secret|key)|example|sample|placeholder|insecure|devsecret|password)/i;

const validateJwtSecret = (env = process.env) => {
  const secret = env.JWT_SECRET;
  if (typeof secret !== "string" || !secret.trim()) {
    throw new Error("JWT_SECRET must be configured before the API can start");
  }
  if (
    env.NODE_ENV === "production" &&
    (secret.trim().length < 32 ||
      new Set(secret).size < 12 ||
      PLACEHOLDER_SECRET.test(secret))
  ) {
    throw new Error(
      "Production JWT_SECRET must be a non-placeholder value of at least 32 characters"
    );
  }
  return secret;
};

const parseFrontendOrigins = (env = process.env) => {
  const configured = env.FRONTEND_ORIGINS;
  if (typeof configured !== "string" || !configured.trim()) {
    if (env.NODE_ENV === "production") {
      throw new Error("FRONTEND_ORIGINS must be configured in production");
    }
    return ["http://localhost:8443"];
  }

  const origins = configured.split(",").map((value) => value.trim());
  if (origins.some((origin) => !origin || origin === "*")) {
    throw new Error("FRONTEND_ORIGINS must contain explicit trusted origins");
  }

  const normalized = origins.map((origin) => {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error("FRONTEND_ORIGINS contains an invalid origin");
    }
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.origin !== origin.replace(/\/$/, "") ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error("FRONTEND_ORIGINS entries must be plain HTTP(S) origins");
    }
    return parsed.origin;
  });

  return [...new Set(normalized)];
};

const validateSecurityConfig = (env = process.env) => ({
  jwtSecret: validateJwtSecret(env),
  frontendOrigins: parseFrontendOrigins(env),
});

module.exports = {
  parseFrontendOrigins,
  validateJwtSecret,
  validateSecurityConfig,
};
