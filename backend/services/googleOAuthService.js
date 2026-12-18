const { google } = require("googleapis");

const DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";

const createGoogleOAuthClient = () => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } =
    process.env;

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    throw new Error("Google OAuth settings are missing from backend/.env");
  }

  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
  );
};

module.exports = {
  DRIVE_READ_SCOPE,
  createGoogleOAuthClient,
};
