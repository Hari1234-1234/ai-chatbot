const path = require("node:path");

// Keep one MCP client for the backend process. Routes reuse this connection
// instead of starting a new MCP server every time a user searches or imports.
let client;

const connectDriveMcp = async () => {
  // The app backend uses CommonJS, while the MCP SDK is an ES module.
  // Dynamic import lets both module styles work together.
  const { Client } = await import("@modelcontextprotocol/client");

  // The MCP server is a child process, so explicitly pass only the environment
  // values it needs. This avoids passing every backend environment variable.
  const childEnv = {};

  for (const name of [
    "DATABASE_URL",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
    "GOOGLE_TOKEN_ENCRYPTION_KEY",
  ]) {
    if (process.env[name] !== undefined) {
      childEnv[name] = process.env[name];
    }
  }
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/client/stdio");

  // This identifies our application in the MCP connection handshake.
  client = new Client({
    name: "document-app-backend",
    version: "1.0.0",
  });

  // Find the server file relative to this client file, regardless of the
  // terminal's current working directory.
  const serverPath = path.resolve(__dirname, "../mcp/driveServer.mjs");

  // Start driveServer.mjs as a separate Node process and communicate over
  // stdin/stdout. The MCP SDK handles the JSON-RPC 2.0 messages on this pipe.
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: childEnv,
  });

  // Connect and perform MCP initialization (the client/server handshake).
  // This establishes communication; it does not run a Drive tool yet.
  await client.connect(transport);

  // Discover the tools the server registered, such as search and import.
  const { tools } = await client.listTools();

  console.log(
    "Connected to Drive MCP server. Available tools:",
    tools.map((tool) => tool.name),
  );

  return client;
};

const searchDriveFiles = async (query, userId) => {
  // Fail with a clear message instead of trying to call a missing connection.
  if (!client) {
    throw new Error("Drive MCP client is not connected");
  }

  // Ask the MCP server to run its search tool. The SDK sends the MCP
  // tools/call request and returns the server's tool result.
  return client.callTool({
    name: "search_drive_files",
    arguments: { query, userId },
  });
};

const importDriveFile = async (fileId, userId) => {
  if (!client) {
    throw new Error("Drive MCP client is not connected");
  }

  // Ask the MCP server to download and ingest this Drive file for this user.
  return client.callTool({
    name: "import_drive_file",
    arguments: { fileId, userId },
  });
};

module.exports = {
  connectDriveMcp,
  searchDriveFiles,
  importDriveFile,
};
