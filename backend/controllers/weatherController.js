const prisma = require("../config/db");
const {
  getCurrentWeather,
  getForecast,
} = require("../services/weatherMcpClient");

const getWeather = async (req, res) => {
  try {
    const {
      city,
      type = "current",
      days = 3,
      conversationId,
      question,
    } = req.body;

    const userId = req.user.userId;

    if (!city || typeof city !== "string") {
      return res.status(400).json({
        success: false,
        message: "Please provide a city.",
      });
    }

    if (
      conversationId != null &&
      (!Number.isInteger(conversationId) || conversationId <= 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID.",
      });
    }

    let result;

    if (type === "forecast") {
      result = await getForecast(city.trim(), Number(days));
    } else if (type === "current") {
      result = await getCurrentWeather(city.trim());
    } else {
      return res.status(400).json({
        success: false,
        message: "Type must be 'current' or 'forecast'.",
      });
    }

    const answer =
      result.content
        ?.filter((item) => item.type === "text")
        .map((item) => item.text)
        .join("\n") || JSON.stringify(result);

    let conversation;

    if (conversationId == null) {
      conversation = await prisma.chatConversation.create({
        data: {
          title: `Weather in ${city.trim()}`.slice(0, 80),
          user: {
            connect: { id: userId },
          },
        },
      });
    } else {
      conversation = await prisma.chatConversation.findFirst({
        where: {
          id: conversationId,
          userId,
          documentId: null,
        },
      });

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Weather conversation not found.",
        });
      }
    }

    await prisma.chatMessage.createMany({
      data: [
        {
          role: "user",
          content: question?.trim() || `Weather in ${city.trim()}`,
          conversationId: conversation.id,
        },
        {
          role: "assistant",
          content: answer,
          conversationId: conversation.id,
        },
      ],
    });

    return res.status(200).json({
      success: true,
      conversationId: conversation.id,
      answer,
    });
  } catch (error) {
    console.error("Weather request failed:", error.message);

    return res.status(502).json({
      success: false,
      message: "Could not get weather data.",
    });
  }
};

module.exports = { getWeather };
