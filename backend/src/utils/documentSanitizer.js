const { sanitizeTextForStorage } = require("./textQuality");

const documentTypes = new Set(["invoice", "receipt", "service_protocol", "handover_protocol", "warranty_card", "construction_estimate", "construction_act", "construction_offer", "construction_protocol"]);
const currencies = new Set(["BGN", "EUR", "USD"]);
const paymentMethods = new Set(["cash", "card", "bank_transfer", "unknown"]);

function sanitizeNullableText(value, options = {}) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    return null;
  }

  return sanitizeTextForStorage(value, options);
}

function sanitizeEnum(value, allowedValues) {
  const sanitized = sanitizeNullableText(value);

  return allowedValues.has(sanitized) ? sanitized : null;
}

function sanitizeNullableNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sanitizeBoolean(value) {
  return value === true;
}

function sanitizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => sanitizeNullableText(item))
    .filter((item) => typeof item === "string" && item.length > 0);
}

function sanitizeItems(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => {
    const source = item && typeof item === "object" ? item : {};

    return {
      name: sanitizeNullableText(source.name, { nullIfGarbled: true }) || "",
      quantity: sanitizeNullableNumber(source.quantity),
      unitPrice: sanitizeNullableNumber(source.unitPrice),
      totalPrice: sanitizeNullableNumber(source.totalPrice),
      unit: sanitizeNullableText(source.unit, { nullIfGarbled: true }),
      priceBasis: ["net", "gross"].includes(source.priceBasis) ? source.priceBasis : "unknown",
      vatRate: (() => {
        const rate = sanitizeNullableNumber(source.vatRate);
        return rate !== null && rate >= 0 && rate <= 100 ? rate : null;
      })()
    };
  });
}

function sanitizeAutomotiveParts(value) {
  if (!Array.isArray(value)) return [];
  return value.map((part) => {
    const source = part && typeof part === "object" ? part : {};
    return {
      name: sanitizeNullableText(source.name, { nullIfGarbled: true }) || "",
      partNumber: sanitizeNullableText(source.partNumber),
      quantity: sanitizeNullableNumber(source.quantity),
      unit: sanitizeNullableText(source.unit),
      unitPrice: sanitizeNullableNumber(source.unitPrice),
      totalPrice: sanitizeNullableNumber(source.totalPrice)
    };
  });
}

function sanitizeConstructionMaterials(value) {
  if (!Array.isArray(value)) return [];
  return value.map((material) => {
    const source = material && typeof material === "object" ? material : {};
    return {
      name: sanitizeNullableText(source.name, { nullIfGarbled: true }) || "",
      quantity: sanitizeNullableNumber(source.quantity),
      unit: sanitizeNullableText(source.unit),
      unitPrice: sanitizeNullableNumber(source.unitPrice),
      totalPrice: sanitizeNullableNumber(source.totalPrice)
    };
  });
}

function sanitizeDeadlines(value) {
  if (!Array.isArray(value)) return [];
  return value.map((deadline) => {
    const source = deadline && typeof deadline === "object" ? deadline : {};
    return {
      name: sanitizeNullableText(source.name, { nullIfGarbled: true }) || "",
      date: sanitizeNullableText(source.date),
      description: sanitizeNullableText(source.description, { nullIfGarbled: true })
    };
  });
}

function sanitizeDocumentDataForStorage(documentData) {
  const sanitized = {
    documentType: sanitizeEnum(documentData?.documentType, documentTypes),
    documentNumber: sanitizeNullableText(documentData?.documentNumber),
    issueDate: sanitizeNullableText(documentData?.issueDate),
    supplierName: sanitizeNullableText(documentData?.supplierName, { nullIfGarbled: true }),
    supplierVatNumber: sanitizeNullableText(documentData?.supplierVatNumber),
    recipientName: sanitizeNullableText(documentData?.recipientName, { nullIfGarbled: true }),
    recipientVatNumber: sanitizeNullableText(documentData?.recipientVatNumber),
    personalName: sanitizeNullableText(documentData?.personalName, { nullIfGarbled: true }),
    egn: sanitizeNullableText(documentData?.egn),
    totalAmount: sanitizeNullableNumber(documentData?.totalAmount),
    vatAmount: sanitizeNullableNumber(documentData?.vatAmount),
    netAmount: sanitizeNullableNumber(documentData?.netAmount),
    currency: sanitizeEnum(documentData?.currency, currencies),
    currencySymbol: ["$", "€", "£"].includes(documentData?.currencySymbol) ? documentData.currencySymbol : null,
    paymentMethod: sanitizeEnum(documentData?.paymentMethod, paymentMethods),
    category: sanitizeNullableText(documentData?.category, { nullIfGarbled: true }),
    items: sanitizeItems(documentData?.items),
    vin: sanitizeNullableText(documentData?.vin)?.toUpperCase() || null,
    registrationNumber: sanitizeNullableText(documentData?.registrationNumber)?.toUpperCase() || null,
    customerName: sanitizeNullableText(documentData?.customerName, { nullIfGarbled: true }),
    odometerKm: (() => {
      const value = sanitizeNullableNumber(documentData?.odometerKm);
      return value !== null && value >= 0 ? value : null;
    })(),
    repairs: sanitizeStringArray(documentData?.repairs),
    parts: sanitizeAutomotiveParts(documentData?.parts),
    materials: sanitizeConstructionMaterials(documentData?.materials),
    startDate: sanitizeNullableText(documentData?.startDate),
    endDate: sanitizeNullableText(documentData?.endDate),
    durationDays: (() => {
      const value = sanitizeNullableNumber(documentData?.durationDays);
      return value !== null && value >= 0 ? value : null;
    })(),
    scheduleDescription: sanitizeNullableText(documentData?.scheduleDescription, { nullIfGarbled: true }),
    deadlines: sanitizeDeadlines(documentData?.deadlines),
    confidence: sanitizeNullableNumber(documentData?.confidence),
    needsReview: sanitizeBoolean(documentData?.needsReview),
    reviewReasons: sanitizeStringArray(documentData?.reviewReasons),
    warnings: sanitizeStringArray(documentData?.warnings)
  };
  const evidence = documentData?.amountReconciliation;
  const subtotal = sanitizeNullableNumber(evidence?.subtotalAmount);
  const shipping = sanitizeNullableNumber(evidence?.shippingAmount);
  const total = sanitizeNullableNumber(evidence?.totalAmount);
  const rows = evidence?.sourceRowCount;
  sanitized.amountReconciliation = evidence?.method === "zero_vat_subtotal_shipping"
    && subtotal !== null && subtotal >= 0 && shipping !== null && shipping >= 0 && total !== null && total > 0
    && Math.abs(subtotal + shipping - total) < 0.005 && sanitized.vatAmount === 0
    && sanitized.netAmount === total && sanitized.totalAmount === total
    && Number.isSafeInteger(rows) && rows > 0 && rows <= 50000
    && rows === sanitized.items.length && sanitized.items.every((item) => item.vatRate === 0
      && item.quantity > 0 && item.unitPrice > 0 && item.totalPrice > 0
      && Math.abs(item.quantity * item.unitPrice - item.totalPrice) <= 0.02)
    && Math.abs(sanitized.items.reduce((sum, item) => sum + item.totalPrice, 0) - subtotal) < 0.005
    ? { method: evidence.method, subtotalAmount: subtotal, shippingAmount: shipping, totalAmount: total, sourceRowCount: rows }
    : null;
  return sanitized;
}

module.exports = {
  sanitizeDocumentDataForStorage
};
