const express = require("express");
const router = express.Router();

const { register, login } = require("../controllers/authController");
const {
  loginRateLimit,
  registrationRateLimit,
} = require("../middleware/authRateLimits");

router.post("/register", registrationRateLimit, register);
router.post("/login", loginRateLimit, login);

module.exports = router;