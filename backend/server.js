require("dotenv").config();
const weatherMcpClient = require("./services/weatherMcpClient");
const driveMcpClient = require("./services/driveMcpClient");

const app = require("./app");
const prisma = require("./config/db");

const PORT = process.env.PORT || 4200;

// Start the server only after connecting to PostgreSQL.
const startServer = async () => {
  try {
    await prisma.$connect();
    try {
      await driveMcpClient.connectDriveMcp();
    } catch (error) {
      console.error("Drive MCP connection failed:", error.message);
    }

    try {
      await weatherMcpClient.connectWeatherMcp();
    } catch (error) {
      console.error("Weather MCP connection failed:", error.message);
    }

    console.log("PostgreSQL database connected successfully");

    app.listen(PORT, () => {
      console.log(`AI Chatbot server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exit(1);
  }
};

startServer();
