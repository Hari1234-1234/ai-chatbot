import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createWriteStream } from "node:fs";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createRequire } from "node:module";
import * as z from "zod/v4";

// This MCP server is an ES module, but the existing database and app services
// use CommonJS. createRequire lets this file load those existing modules.
const require = createRequire(import.meta.url);
const { google } = require("googleapis");
const prisma = require("../config/db.js");
const { decryptToken } = require("../utils/tokenEncryption.js");
const {
  createGoogleOAuthClient,
} = require("../services/googleOAuthService.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Drive downloads are temporarily saved here so the existing ingestion service
// can process them like files uploaded through the app.
const uploadsDirectory = path.resolve(__dirname, "../uploads");

const { ingestDocument } = require("../services/documentIngestionService.js");

const getDriveForUser = async (userId) => {
  // Each app user has their own saved Google Drive connection.
  const connection = await prisma.googleDriveConnection.findUnique({
    where: { userId },
  });

  if (!connection) {
    throw new Error("Google Drive is not connected");
  }

  // Decrypt the saved refresh token on the backend and let Google's OAuth
  // client use it to obtain valid Drive API access tokens.
  const refreshToken = decryptToken(connection.encryptedRefreshToken);
  const oauthClient = createGoogleOAuthClient();

  oauthClient.setCredentials({ refresh_token: refreshToken });

  return google.drive({
    version: "v3",
    auth: oauthClient,
  });
};

// serveStdio exposes this MCP server over stdin/stdout. The MCP client starts
// this process and the SDK handles initialization and JSON-RPC communication.
serveStdio(() => {
  // Name and version identify this MCP server during initialization.
  const server = new McpServer({
    name: "document-app-drive",
    version: "1.0.0",
  });

  // Register a tool the MCP client can discover and invoke by this exact name.
  server.registerTool(
    "search_drive_files",
    {
      description:
        "Search the logged-in user's Google Drive for PDF or DOCX files",
      // The input schema documents and validates the arguments before the tool
      // handler runs. Invalid inputs are rejected at the MCP boundary.
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        userId: z.number().int().positive(),
      }),
    },
    async ({ query, userId }) => {
      try {
        // Look up the Google connection belonging to the app user supplied by
        // the authenticated Express controller.
        const connection = await prisma.googleDriveConnection.findUnique({
          where: { userId },
        });

        if (!connection) {
          return {
            isError: true,
            content: [{ type: "text", text: "Google Drive is not connected." }],
          };
        }

        // Unlock this user's saved refresh token so Drive search is performed
        // against their Google account, not a shared service account.
        const refreshToken = decryptToken(connection.encryptedRefreshToken);

        const oauthClient = createGoogleOAuthClient();
        oauthClient.setCredentials({ refresh_token: refreshToken });

        const drive = google.drive({
          version: "v3",
          auth: oauthClient,
        });

        // Escape characters that have special meaning in the Drive query syntax.
        const safeQuery = query.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

        // Search by filename, limit results to supported document types, and
        // request only the metadata the UI needs to display/import a result.
        const response = await drive.files.list({
          q:
            `trashed = false and name contains '${safeQuery}' and ` +
            "(mimeType = 'application/pdf' or " +
            "mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')",
          pageSize: 20,
          orderBy: "modifiedTime desc",
          fields: "files(id,name,mimeType,size,modifiedTime,webViewLink)",
        });

        // MCP tool results are returned as content blocks. JSON text keeps the
        // file metadata easy for the Express controller to parse and return.
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ files: response.data.files ?? [] }),
            },
          ],
        };
      } catch (error) {
        // Mark tool failures as MCP errors so the controller can return an HTTP
        // error instead of treating the message as successful search data.
        const message = error.response?.data?.error?.message || error.message;

        console.error("Google Drive search failed:", message);

        return {
          isError: true,
          content: [{ type: "text", text: message }],
        };
      }
    },
  );

  // Register the second tool. The browser sends a selected Drive file ID to
  // Express; Express calls this MCP tool with that ID and the verified user ID.
  server.registerTool(
    "import_drive_file",
    {
      description:
        "Download a selected PDF or DOCX from the user's Google Drive and add it to the document library",
      // Validate both values before using them to access user data or Drive.
      inputSchema: z.object({
        fileId: z.string().min(1),
        userId: z.number().int().positive(),
      }),
    },
    async ({ fileId, userId }) => {
      let savedPath;

      try {
        // Build an authorized Drive API client for this particular user.
        const drive = await getDriveForUser(userId);

        // Read metadata first so we can reject unsupported file types and keep
        // the original filename when saving it locally.
        const metadataResponse = await drive.files.get({
          fileId,
          fields: "id,name,mimeType,size",
        });

        const metadata = metadataResponse.data;
        const extensionByMimeType = {
          "application/pdf": ".pdf",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
            ".docx",
        };

        // Only permit the formats supported by this project's text extractors.
        const extension = extensionByMimeType[metadata.mimeType];

        if (!extension) {
          throw new Error("Only PDF and DOCX files can be imported");
        }

        const originalname = path.basename(
          metadata.name || `drive-file${extension}`,
        );
        const nameWithExtension = path.extname(originalname)
          ? originalname
          : `${originalname}${extension}`;

        // Use a random local filename to avoid collisions between files with
        // the same name; preserve the human-readable name as metadata.
        const storedName = `${crypto.randomUUID()}${extension}`;
        savedPath = path.join(uploadsDirectory, storedName);

        await fs.mkdir(uploadsDirectory, { recursive: true });

        // Download as a stream so the whole file does not need to sit in memory.
        const downloadResponse = await drive.files.get(
          { fileId, alt: "media" },
          { responseType: "stream" },
        );

        await pipeline(downloadResponse.data, createWriteStream(savedPath));

        // Enforce the app's upload size limit for Drive imports too.
        const stats = await fs.stat(savedPath);
        const maxFileSize = 10 * 1024 * 1024;

        if (stats.size > maxFileSize) {
          throw new Error("File size cannot exceed 10 MB");
        }

        // Reuse the same extraction, chunking, database, and embedding pipeline
        // as regular uploads. This makes the imported file usable by RAG chat.
        const result = await ingestDocument(
          {
            path: savedPath,
            filename: storedName,
            originalname: nameWithExtension,
            mimetype: metadata.mimeType,
            size: stats.size,
          },
          userId,
        );

        // Ingestion succeeded, so leave the stored file in place. The cleanup
        // in the catch block should only run when this operation fails.
        savedPath = undefined;

        // Return useful import metadata to the MCP client as a text content
        // block. The Express controller parses this JSON for the React UI.
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                success: true,
                document: {
                  id: result.document.id,
                  originalName: result.document.originalName,
                  totalChunks: result.totalChunks,
                  embeddingsGenerated: result.embeddingsGenerated,
                  totalEmbeddings: result.totalEmbeddings,
                },
              }),
            },
          ],
        };
      } catch (error) {
        // Remove a partial/failed download so abandoned files do not accumulate.
        if (savedPath) {
          await fs.unlink(savedPath).catch(() => {});
        }

        console.error("Google Drive import failed:", error.message);

        return {
          isError: true,
          content: [{ type: "text", text: error.message }],
        };
      }
    },
  );

  // The MCP SDK needs the server instance returned to serveStdio.
  return server;
});
