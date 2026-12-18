const express = require("express");
const authenticateUser = require("../middleware/authMiddleware");

const {
  searchDriveFilesController,
  startGoogleDriveOAuth,
  googleDriveOAuthCallback,
  importDriveFileController,
} = require("../controllers/driveController");

const router = express.Router();

router.post("/search", authenticateUser, searchDriveFilesController);
router.post("/oauth/connect", authenticateUser, startGoogleDriveOAuth);
router.get("/oauth/callback", googleDriveOAuthCallback);
router.post("/import", authenticateUser, importDriveFileController);

module.exports = router;
