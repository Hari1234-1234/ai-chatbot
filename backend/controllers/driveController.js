const prisma = require("../config/db");
const { encryptToken } = require("../utils/tokenEncryption");
const { importDriveFile } = require("../services/driveMcpClient");

const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const {
  DRIVE_READ_SCOPE,
  createGoogleOAuthClient,
} = require("../services/googleOAuthService");

const { searchDriveFiles } = require("../services/driveMcpClient");

const searchDriveFilesController = async (req, res) => {
  const { query } = req.body;

  if (typeof query !== "string" || !query.trim()) {
    return res.status(400).json({
      success: false,
      message: "A search query is required",
    });
  }

  try {
    const result = await searchDriveFiles(query.trim(), req.user.userId);

    if (result.isError) {
      //   console.error("Drive MCP tool error:", result.content);
      console.error("Drive MCP tool error:", result.content);
      return res.status(502).json({
        success: false,
        message: "The MCP tool could not search files",
      });
    }

    const textResult = result.content?.find(
      (item) => item.type === "text",
    )?.text;

    if (!textResult) {
      return res.status(502).json({
        success: false,
        message: "The MCP server returned no file data",
      });
    }

    const data = JSON.parse(textResult);

    return res.status(200).json({
      success: true,
      files: data.files ?? [],
    });
  } catch (error) {
    console.error("Drive MCP tool call failed:", error);

    return res.status(503).json({
      success: false,
      message: "The MCP server is unavailable",
    });
  }
};

const startGoogleDriveOAuth = async (req, res) => {
  try {
    const state = jwt.sign(
      {
        userId: req.user.userId,
        purpose: "connect-google-drive",
        nonce: randomUUID(),
      },
      process.env.JWT_SECRET,
      { expiresIn: "10m" },
    );

    const oauthClient = createGoogleOAuthClient();

    const authUrl = oauthClient.generateAuthUrl({
      access_type: "offline",
      scope: [DRIVE_READ_SCOPE],
      include_granted_scopes: true,
      prompt: "consent",
      state,
    });

    return res.status(200).json({
      success: true,
      authUrl,
    });
  } catch (error) {
    console.error("Start Google Drive OAuth error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to start Google Drive connection",
    });
  }
};

const googleDriveOAuthCallback = async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.status(400).json({
      success: false,
      message: "Google Drive permission was not granted",
    });
  }

  if (typeof code !== "string" || typeof state !== "string") {
    return res.status(400).json({
      success: false,
      message: "Google did not return the required authorization details",
    });
  }

  let stateData;

  try {
    stateData = jwt.verify(state, process.env.JWT_SECRET);
  } catch {
    return res.status(400).json({
      success: false,
      message: "Google authorization state is invalid or expired",
    });
  }

  if (
    stateData.purpose !== "connect-google-drive" ||
    !Number.isInteger(stateData.userId)
  ) {
    return res.status(400).json({
      success: false,
      message: "Google authorization state is invalid",
    });
  }

  try {
    const oauthClient = createGoogleOAuthClient();
    const { tokens } = await oauthClient.getToken(code);

    const existingConnection = await prisma.googleDriveConnection.findUnique({
      where: { userId: stateData.userId },
    });

    // Google may omit a refresh token if the account was already authorized.
    // Keep the existing one in that case.
    const encryptedRefreshToken = tokens.refresh_token
      ? encryptToken(tokens.refresh_token)
      : existingConnection?.encryptedRefreshToken;

    if (!encryptedRefreshToken) {
      return res.status(400).json({
        success: false,
        message:
          "Google did not return a refresh token. Revoke this app's Drive access in your Google Account and connect again.",
      });
    }

    await prisma.googleDriveConnection.upsert({
      where: { userId: stateData.userId },
      create: {
        userId: stateData.userId,
        encryptedRefreshToken,
      },
      update: {
        encryptedRefreshToken,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Google Drive connected successfully",
    });
  } catch (callbackError) {
    console.error("Google Drive callback error:", callbackError.message);

    return res.status(500).json({
      success: false,
      message: "Could not finish Google Drive connection",
    });
  }
};

const importDriveFileController = async (req, res) => {
  const { fileId } = req.body;

  if (typeof fileId !== "string" || !fileId.trim()) {
    return res.status(400).json({
      success: false,
      message: "A Google Drive file ID is required",
    });
  }

  try {
    const result = await importDriveFile(fileId.trim(), req.user.userId);

    if (result.isError) {
      console.error("Drive MCP import error:", result.content);

      return res.status(502).json({
        success: false,
        message: "The MCP tool could not import this file",
      });
    }

    const textResult = result.content?.find(
      (item) => item.type === "text",
    )?.text;

    if (!textResult) {
      return res.status(502).json({
        success: false,
        message: "The MCP server returned no import result",
      });
    }

    return res.status(201).json(JSON.parse(textResult));
  } catch (error) {
    console.error("Drive import request failed:", error);

    return res.status(503).json({
      success: false,
      message: "The MCP server is unavailable",
    });
  }
};
module.exports = {
  searchDriveFilesController,
  startGoogleDriveOAuth,
  googleDriveOAuthCallback,
  importDriveFileController,
};
