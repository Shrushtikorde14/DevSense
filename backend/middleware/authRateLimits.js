const { rateLimit } = require("express-rate-limit");

const createAuthRateLimit = ({ windowMs, limit, message }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message },
  });

const registrationRateLimit = createAuthRateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: "Too many registration attempts; try again later",
});

const loginRateLimit = createAuthRateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: "Too many login attempts; try again later",
});

module.exports = {
  createAuthRateLimit,
  loginRateLimit,
  registrationRateLimit,
};
