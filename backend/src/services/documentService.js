const path = require("node:path");
const fs = require("node:fs/promises");
const { config } = require("../config/env");
const { HttpError } = require("../utils/httpError");
const { ocrMimeTypes } = require("../middleware/uploadMiddleware");
const { cleanupPdfConversionOutput, preparePdfForOcr } = require("./pdfConversionService");
const { extractExpenseDocumentFromImages } = require("./ocrService");
const { countCompanyContractsThisMonth } = require("./contractRepository");
const { addWarning, applyReviewRules } = require("./reviewService");
const {
  approveReviewedDocument,
  countCompanyDocumentsThisMonth,
  createUploadedDocument,
  findDocumentFileById,
  findDocumentById,
  findPotentialDuplicateDocument,
  getCompanyDashboardDocuments,
  listCompanyDocuments,
  updateDocumentStatus,
  updateExtractedDocument,
  updateReviewedDocument
} = require("./documentRepository");

let activeExtractionJobs = 0;
const automotiveDocumentTypes = new Set(["service_protocol", "handover_protocol", "warranty_card"]);
const constructionDocumentTypes = new Set(["construction_estimate", "construction_act", "construction_offer", "construction_protocol"]);
const structuredDocumentTypes = new Set([...automotiveDocumentTypes, ...constructionDocumentTypes]);

async function resolveDocumentType(documentType, file) {
  if (!documentType) return null;
  if (structuredDocumentTypes.has(documentType)) return documentType;
  if (file?.path) await fs.unlink(file.path).catch(() => {});
  throw new HttpError(400, "Невалиден специализиран тип документ.");
}

async function runWithExtractionSlot(work) {
  if (activeExtractionJobs >= config.ocrMaxConcurrentJobs) {
    const error = new HttpError(429, "Има твърде много активни OCR обработки. Опитай отново след малко.");
    error.code = "ocr_concurrency_limit";
    throw error;
  }

  activeExtractionJobs += 1;
  try {
    return await work();
  } finally {
    activeExtractionJobs -= 1;
  }
}

function buildFailureMetadata(error) {
  const code = error.code || (error.statusCode === 504 ? "processing_timeout" : "processing_failed");
  const isExpected = error instanceof HttpError || error.statusCode;

  return {
    failedAt: new Date(),
    processingCompletedAt: new Date(),
    failureCode: code,
    failureMessage: isExpected ? String(error.message).slice(0, 500) : "Обработката не успя. Опитай отново или качи по-ясен документ."
  };
}

function buildFilePayload(file, authContext) {
  const storedFile = path.basename(file.path);

  return {
    company_id: authContext.company._id,
    uploaded_by: authContext.user._id,
    original_file_name: file.originalname,
    stored_file: storedFile,
    mime_type: file.mimetype
  };
}

async function assertDocumentLimit(authContext) {
  const usedDocuments = await countCompanyDocumentsThisMonth(authContext.company._id);
  const documentLimit = authContext.company.documentLimit;

  if (usedDocuments >= documentLimit) {
    throw new HttpError(403, `Достигнат е лимитът от ${documentLimit} документа за текущия месец.`);
  }
}

async function uploadDocumentOnly(file, authContext, requestedDocumentType) {
  if (!file) {
    throw new HttpError(400, "Липсва файл. Изпрати multipart/form-data с поле document.");
  }

  const documentType = await resolveDocumentType(requestedDocumentType, file);
  await assertDocumentLimit(authContext);
  return createUploadedDocument({ ...buildFilePayload(file, authContext), document_type: documentType });
}

async function getOcrInput(file) {
  if (file.mimetype === "application/pdf") {
    return preparePdfForOcr(file.path);
  }

  if (ocrMimeTypes.has(file.mimetype)) {
    return { imagePaths: [file.path], pageTexts: [] };
  }

  throw new HttpError(400, "OCR обработката поддържа PDF, JPG и PNG.");
}

async function cleanupFiles(filePaths) {
  await Promise.all(
    [...new Set(filePaths.filter(Boolean))].map((filePath) => fs.unlink(filePath).catch(() => {}))
  );
}

async function extractDocument(file, authContext, requestedDocumentType) {
  if (!file) {
    throw new HttpError(400, "Липсва файл. Изпрати multipart/form-data с поле document.");
  }

  const documentType = await resolveDocumentType(requestedDocumentType, file);
  await assertDocumentLimit(authContext);
  const uploadedDocument = await createUploadedDocument({ ...buildFilePayload(file, authContext), document_type: documentType });

  try {
    await updateDocumentStatus(uploadedDocument.id, authContext.company._id, "processing", {
      processingStartedAt: new Date(),
      processingCompletedAt: null,
      failedAt: null,
      failureCode: null,
      failureMessage: null
    });

    const extracted = await runWithExtractionSlot(async () => {
      const { imagePaths, pageTexts } = await getOcrInput(file);
      const extracted = await extractExpenseDocumentFromImages(imagePaths, { pageTexts, documentType });
      if (documentType) extracted.documentType = documentType;
      return applyAutomaticChecks(
        extracted,
        authContext,
        uploadedDocument.id
      );
    });

    return updateExtractedDocument(uploadedDocument.id, authContext.company._id, {
      model: config.model,
      extracted_at: new Date().toISOString(),
      data: extracted
    });
  } catch (error) {
    await updateDocumentStatus(
      uploadedDocument.id,
      authContext.company._id,
      "failed",
      buildFailureMetadata(error)
    ).catch(() => {});
    throw error;
  } finally {
    if (file.mimetype === "application/pdf") {
      await cleanupPdfConversionOutput(file.path).catch(() => {});
    }
  }
}

async function extractPublicDemoDocument(file) {
  if (!file) {
    throw new HttpError(400, "Липсва файл. Изпрати multipart/form-data с поле document.");
  }

  const cleanupPaths = [file.path];

  try {
    const extracted = await runWithExtractionSlot(async () => {
      const { imagePaths, pageTexts } = await getOcrInput(file);
      cleanupPaths.push(...imagePaths);
      return applyReviewRules(await extractExpenseDocumentFromImages(imagePaths, { pageTexts }));
    });

    return {
      id: null,
      status: "demo",
      mime_type: file.mimetype,
      original_file_name: file.originalname,
      model: config.model,
      extracted_at: new Date().toISOString(),
      data: extracted
    };
  } finally {
    await cleanupFiles(cleanupPaths);
  }
}

async function getDocument(documentId, authContext) {
  return findDocumentById(documentId, authContext.company._id);
}

async function getDocumentFile(documentId, authContext) {
  const documentFile = await findDocumentFileById(documentId, authContext.company._id);
  const uploadRoot = path.resolve(config.uploadDir);
  const storedFile = path.basename(documentFile.storedFile || "");

  if (!storedFile) {
    throw new HttpError(404, "Файлът не е намерен.");
  }

  const filePath = path.resolve(uploadRoot, storedFile);
  const relativePath = path.relative(uploadRoot, filePath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new HttpError(400, "Невалиден файл.");
  }

  try {
    await fs.access(filePath);
  } catch (_error) {
    throw new HttpError(404, "Файлът не е намерен.");
  }

  return {
    filePath,
    filename: documentFile.originalName || storedFile,
    mimeType: documentFile.mimeType
  };
}

async function listDocuments(filters, authContext) {
  return listCompanyDocuments(authContext.company._id, filters || {});
}

async function applyAutomaticChecks(data, authContext, documentId) {
  const checkedData = applyReviewRules(data);
  const duplicate = await findPotentialDuplicateDocument(authContext.company._id, checkedData, documentId);

  if (duplicate) {
    addWarning(checkedData.warnings, "possible_duplicate");
    checkedData.duplicateDocumentId = duplicate._id.toString();
  } else {
    delete checkedData.duplicateDocumentId;
  }

  return checkedData;
}

function getCurrentMonthRange() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));

  return {
    month: start.toISOString().slice(0, 7),
    dateFrom: start.toISOString().slice(0, 10),
    dateTo: end.toISOString().slice(0, 10)
  };
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function addAmountToMap(map, key, amount) {
  const safeKey = key || "Без категория";
  map.set(safeKey, (map.get(safeKey) || 0) + amount);
}

function toSortedBreakdown(map, limit) {
  return [...map.entries()]
    .map(([name, totalAmount]) => ({ name, totalAmount }))
    .sort((first, second) => second.totalAmount - first.totalAmount)
    .slice(0, limit);
}

async function getDashboard(authContext) {
  const monthRange = getCurrentMonthRange();
  const [documents, usedExpenseDocuments, usedContracts] = await Promise.all([
    getCompanyDashboardDocuments(authContext.company._id, monthRange),
    countCompanyDocumentsThisMonth(authContext.company._id),
    countCompanyContractsThisMonth(authContext.company._id)
  ]);
  const suppliers = new Map();
  const categories = new Map();
  const currencies = new Set();
  let totalExpenses = 0;
  let totalVat = 0;
  const documentLimit = authContext.company.documentLimit;
  const usedDocuments = usedExpenseDocuments + usedContracts;

  for (const document of documents) {
    const data = document.data || {};
    const amount = toNumber(data.totalAmount);
    const vat = toNumber(data.vatAmount);

    totalExpenses += amount;
    totalVat += vat;
    if (data.currency) currencies.add(data.currency);
    addAmountToMap(suppliers, data.supplierName || "Без доставчик", amount);
    addAmountToMap(categories, data.category || "Без категория", amount);
  }

  return {
    month: monthRange.month,
    dateFrom: monthRange.dateFrom,
    dateTo: monthRange.dateTo,
    currency: currencies.size === 0 ? "BGN" : currencies.size === 1 ? [...currencies][0] : "mixed",
    totalExpenses,
    totalVat,
    documentCount: documents.length,
    usage: {
      usedDocuments,
      documentLimit,
      remainingDocuments: Math.max(documentLimit - usedDocuments, 0),
      limitReached: usedDocuments >= documentLimit,
      plan: authContext.company.plan
    },
    topSuppliers: toSortedBreakdown(suppliers, 5),
    expensesByCategory: toSortedBreakdown(categories)
  };
}

async function saveReviewedDocument(documentId, data, authContext) {
  if (!data) {
    throw new HttpError(400, "Липсват прегледани данни за документа.");
  }

  const existing = await findDocumentById(documentId, authContext.company._id);
  const submittedData = structuredDocumentTypes.has(existing.document_type)
    ? { ...data, documentType: existing.document_type }
    : data;
  const reviewedData = await applyAutomaticChecks(submittedData, authContext, documentId);
  return updateReviewedDocument(documentId, reviewedData, authContext.company._id);
}

async function approveDocument(documentId, data, authContext, confirmLowConfidence = false) {
  if (!data) {
    throw new HttpError(400, "Липсват данни за одобряване.");
  }
  if (typeof confirmLowConfidence !== "boolean") {
    throw new HttpError(400, "Потвърждението за ръчна проверка трябва да е true или false.");
  }

  const existing = await findDocumentById(documentId, authContext.company._id);
  const submittedData = structuredDocumentTypes.has(existing.document_type)
    ? { ...data, documentType: existing.document_type }
    : data;
  const reviewedData = await applyAutomaticChecks(submittedData, authContext, documentId);
  if (confirmLowConfidence) {
    reviewedData.reviewReasons = reviewedData.reviewReasons.filter((reason) => reason !== "low_confidence");
    reviewedData.needsReview = reviewedData.reviewReasons.length > 0;
  }
  if (reviewedData.needsReview) {
    if (reviewedData.reviewReasons.length === 1 && reviewedData.reviewReasons[0] === "low_confidence") {
      throw new HttpError(400, "OCR увереността е ниска. Провери данните по оригинала и отбележи потвърждението за ръчна проверка преди одобрение.");
    }
    throw new HttpError(400, "Документът все още има липсващи или рискови полета и не може да бъде одобрен.");
  }

  return approveReviewedDocument(documentId, reviewedData, authContext.company._id);
}

module.exports = {
  approveDocument,
  extractDocument,
  extractPublicDemoDocument,
  getDashboard,
  getDocument,
  getDocumentFile,
  listDocuments,
  saveReviewedDocument,
  uploadDocumentOnly
};
