let weatherClient;

const connectWeatherMcp = async () => {
  const apiKey = process.env.WEATHERAPI_KEY;

  if (!apiKey) {
    throw new Error("WEATHERAPI_KEY is missing");
  }

  const { Client } = await import("@modelcontextprotocol/client");
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/client/stdio");

  weatherClient = new Client({
    name: "document-rag-weather-client",
    version: "1.0.0",
  });

  const transport = new StdioClientTransport({
    command: "npx",
    args: ["-y", "weatherapi-mcp"],
    env: { WEATHERAPI_KEY: apiKey },
  });

  await weatherClient.connect(transport);

  const { tools } = await weatherClient.listTools();

  console.log(
    "Connected to WeatherAPI MCP server. Available tools:",
    tools.map((tool) => tool.name),
  );
};

const getConnectedClient = () => {
  if (!weatherClient) {
    throw new Error("WeatherAPI MCP client is not connected");
  }

  return weatherClient;
};

const getCurrentWeather = (city) =>
  getConnectedClient().callTool({
    name: "get_current_weather",
    arguments: { q: city },
  });

const getForecast = (city, days = 3) =>
  getConnectedClient().callTool({
    name: "get_forecast",
    arguments: { q: city, days },
  });

module.exports = {
  connectWeatherMcp,
  getCurrentWeather,
  getForecast,
};
