const fs = require("fs/promises");
const prisma = require("../config/db");
const { ingestDocument } = require("../services/documentIngestionService");

// ===================================
// UPLOAD DOCUMENT
// ===================================
const uploadDocument = async (req, res) => {
  let savedSuccessfully = false;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a document",
      });
    }

    const result = await ingestDocument(req.file, req.user.userId);
    savedSuccessfully = true;

    return res.status(201).json({
      success: true,
      message: result.embeddingsGenerated
        ? "Document uploaded and processed successfully"
        : "Document uploaded, but embedding generation failed",
      document: {
        id: result.document.id,
        originalName: result.document.originalName,
        mimeType: result.document.mimeType,
        fileSize: result.document.fileSize,
        createdAt: result.document.createdAt,
        totalChunks: result.totalChunks,
      },
      embeddingsGenerated: result.embeddingsGenerated,
      totalEmbeddings: result.totalEmbeddings,
    });
  } catch (error) {
    console.error("Document upload error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message:
        error.statusCode === 400 ? error.message : "Failed to upload document",
    });
  } finally {
    if (req.file && !savedSuccessfully) {
      await fs.unlink(req.file.path).catch((error) => {
        console.error("File cleanup error:", error);
      });
    }
  }
};

// ===================================
// GET LOGGED-IN USER DOCUMENTS
// ===================================
const getMyDocuments = async (req, res) => {
  try {
    const documents = await prisma.document.findMany({
      where: {
        userId: req.user.userId,
      },

      select: {
        id: true,
        originalName: true,
        mimeType: true,
        fileSize: true,
        createdAt: true,
      },

      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      documents,
    });
  } catch (error) {
    console.error("Get documents error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch documents",
    });
  }
};

module.exports = {
  uploadDocument,
  getMyDocuments,
};
