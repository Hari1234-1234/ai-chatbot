const prisma = require("../config/db");
const chunkText = require("../utils/chunkText");
const { extractDocumentText } = require("./documentservice");
const { generateDocumentEmbeddings } = require("./embeddingService");

const ingestDocument = async (file, userId) => {
  let extractedText;

  try {
    extractedText = await extractDocumentText(file);
  } catch (error) {
    error.statusCode = 400;
    throw error;
  }

  if (!extractedText || !extractedText.trim()) {
    const error = new Error("No readable text found in this document");
    error.statusCode = 400;
    throw error;
  }

  const chunks = chunkText(extractedText, 1000, 150);

  if (chunks.length === 0) {
    const error = new Error("No readable text found in this document");
    error.statusCode = 400;
    throw error;
  }

  const document = await prisma.$transaction(async (tx) => {
    const newDocument = await tx.document.create({
      data: {
        originalName: file.originalname,
        storedName: file.filename,
        mimeType: file.mimetype,
        fileSize: file.size,
        extractedText,
        userId,
      },
    });

    await tx.documentChunk.createMany({
      data: chunks.map((content, index) => ({
        content,
        chunkIndex: index,
        documentId: newDocument.id,
      })),
    });

    return newDocument;
  });

  let embeddingsGenerated = true;
  let totalEmbeddings = 0;

  try {
    const result = await generateDocumentEmbeddings(document.id, userId);
    totalEmbeddings = result.processedChunks;
  } catch (error) {
    console.error("Document embedding error:", error);
    embeddingsGenerated = false;
  }

  return {
    document,
    totalChunks: chunks.length,
    embeddingsGenerated,
    totalEmbeddings,
  };
};

module.exports = { ingestDocument };
