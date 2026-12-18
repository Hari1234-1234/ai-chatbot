const express = require("express");
const { getWeather } = require("../controllers/weatherController");
const authenticateUser = require("../middleware/authMiddleware");

const router = express.Router();

// Require login before accessing the weather endpoint.
router.use(authenticateUser);

// POST /api/weather
router.post("/", getWeather);

module.exports = router;
