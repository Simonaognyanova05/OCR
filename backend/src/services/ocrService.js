const OpenAI = require("openai");
const { config, assertConfig } = require("../config/env");
const { contractDocumentSchema } = require("../models/contractDocumentSchema");
const { expenseDocumentSchema } = require("../models/expenseDocumentSchema");
const { imageToDataUrl } = require("../utils/fileUtils");
const { HttpError } = require("../utils/httpError");
const { mergeExpenseExtractions } = require("../utils/mergeExpenseExtractions");
const { reconcileExpenseAmounts } = require("../utils/reconcileExpenseAmounts");
const {
  buildExpenseSystemPrompt,
  buildExpenseUserPrompt,
  buildEmbeddedPagePrompt,
  buildContractSystemPrompt,
  buildContractImagePrompt,
  buildContractTextPrompt
} = require("../prompts");

function normalizeResponse(response) {
  const text = response.output_text;

  if (!text) {
    throw new Error("Моделът не върна структуриран резултат.");
  }

  return JSON.parse(text);
}

async function buildImageInputs(imagePaths) {
  const images = [];

  for (const imagePath of imagePaths) {
    images.push({
      type: "input_image",
      image_url: await imageToDataUrl(imagePath)
    });
  }

  return images;
}

const automotiveDocumentTypes = new Set(["service_protocol", "handover_protocol", "warranty_card"]);
const constructionDocumentTypes = new Set(["construction_estimate", "construction_act", "construction_offer", "construction_protocol"]);

async function extractExpenseDocumentBatch(imagePaths, batch = { number: 1, total: 1 }, pageTexts = []) {
  assertConfig();

  if (!imagePaths.length) {
    throw new Error("Няма изображения за OCR обработка.");
  }

  const client = new OpenAI({
    apiKey: config.apiKey,
    timeout: config.ocrRequestTimeoutMs
  });
  const imageInputs = await buildImageInputs(imagePaths);

  let response;

  try {
    response = await client.responses.create({
      model: config.model,
      temperature: 0,
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text: buildExpenseSystemPrompt(batch.documentType)
            }
          ]
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: buildExpenseUserPrompt(batch)
            },
            ...pageTexts.flatMap((text, index) => typeof text === "string" && text.trim() ? [{
              type: "input_text",
              text: buildEmbeddedPagePrompt(text, index)
            }] : []),
            ...imageInputs
          ]
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "expense_document",
          strict: true,
          schema: expenseDocumentSchema
        }
      }
    });
  } catch (error) {
    if (error.name === "APIConnectionTimeoutError" || error.code === "ETIMEDOUT" || /timeout/i.test(error.message || "")) {
      const timeoutError = new HttpError(504, "OCR обработката отне твърде дълго. Опитай отново или качи по-ясен документ.");
      timeoutError.code = "ocr_request_timeout";
      throw timeoutError;
    }

    throw error;
  }

  return normalizeResponse(response);
}

async function extractExpenseDocumentFromImages(imagePaths, { pageTexts = [], documentType = null } = {}) {
  let result;
  if (imagePaths.length <= 5) {
    result = await extractExpenseDocumentBatch(imagePaths, { number: 1, total: 1, documentType }, pageTexts);
  } else {
    const results = [];
    const total = Math.ceil(imagePaths.length / 5);
    const summary = await extractExpenseDocumentBatch([imagePaths[0], imagePaths[imagePaths.length - 1]],
      { summaryOnly: true, number: 1, total, documentType }, [pageTexts[0] || "", pageTexts[imagePaths.length - 1] || ""]);
    // Sequential bounded batches preserve table rows on long invoices without
    // multiplying the existing document-level OCR concurrency allowance.
    for (let index = 0; index < imagePaths.length; index += 5) {
      results.push(await extractExpenseDocumentBatch(imagePaths.slice(index, index + 5),
        { number: results.length + 1, total, documentType }, pageTexts.slice(index, index + 5)));
    }
    result = mergeExpenseExtractions(results, summary);
  }
  if (automotiveDocumentTypes.has(documentType) || constructionDocumentTypes.has(documentType)) return result;
  // When complete embedded text is available, a bare dollar sign is not enough
  // evidence to silently label Australian/Canadian/etc. invoices as USD.
  if (pageTexts.length === imagePaths.length && pageTexts.every((text) => typeof text === "string" && text.trim())) {
    const text = pageTexts.join("\n");
    if (text.includes("$") && !/\b(?:USD|AUD|CAD|NZD|SGD|HKD|EUR|BGN|US dollars?|Australian dollars?|Canadian dollars?)\b|US\$/i.test(text)) {
      result.currency = null;
      result.currencySymbol = "$";
    }
    result = reconcileExpenseAmounts(result, pageTexts);
  }
  return result;
}

async function extractExpenseDocument(filePath) {
  return extractExpenseDocumentFromImages([filePath]);
}

function buildOpenAiClient() {
  return new OpenAI({
    apiKey: config.apiKey,
    timeout: config.ocrRequestTimeoutMs
  });
}

function rethrowWithOcrTimeout(error) {
  if (error.name === "APIConnectionTimeoutError" || error.code === "ETIMEDOUT" || /timeout/i.test(error.message || "")) {
    const timeoutError = new HttpError(504, "Contract extraction timed out. Try again or upload a clearer document.");
    timeoutError.code = "ocr_request_timeout";
    throw timeoutError;
  }

  throw error;
}

async function extractContractDocumentFromImages(imagePaths) {
  assertConfig();

  if (!imagePaths.length) {
    throw new Error("No images for contract extraction.");
  }

  const imageInputs = await buildImageInputs(imagePaths);
  let response;

  try {
    response = await buildOpenAiClient().responses.create({
      model: config.model,
      temperature: 0,
      input: [
        {
          role: "system",
          content: [{ type: "input_text", text: buildContractSystemPrompt() }]
        },
        {
          role: "user",
          content: [
            { type: "input_text", text: buildContractImagePrompt() },
            ...imageInputs
          ]
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "contract_document",
          strict: true,
          schema: contractDocumentSchema
        }
      }
    });
  } catch (error) {
    rethrowWithOcrTimeout(error);
  }

  return normalizeResponse(response);
}

async function extractContractDocumentFromText(text) {
  assertConfig();

  if (!text || !text.trim()) {
    throw new Error("No readable text for contract extraction.");
  }

  let response;

  try {
    response = await buildOpenAiClient().responses.create({
      model: config.model,
      temperature: 0,
      input: [
        {
          role: "system",
          content: [{ type: "input_text", text: buildContractSystemPrompt() }]
        },
        {
          role: "user",
          content: [{ type: "input_text", text: buildContractTextPrompt(text) }]
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "contract_document",
          strict: true,
          schema: contractDocumentSchema
        }
      }
    });
  } catch (error) {
    rethrowWithOcrTimeout(error);
  }

  return normalizeResponse(response);
}

module.exports = {
  extractExpenseDocument,
  extractExpenseDocumentFromImages,
  extractContractDocumentFromImages,
  extractContractDocumentFromText
};
