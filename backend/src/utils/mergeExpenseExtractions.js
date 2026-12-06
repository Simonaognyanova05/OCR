const headerFields = [
  "documentType", "documentNumber", "issueDate", "supplierName", "supplierVatNumber",
  "recipientName", "recipientVatNumber", "personalName", "egn", "category", "vin", "registrationNumber", "customerName", "odometerKm",
  "startDate", "endDate", "durationDays", "scheduleDescription"
];

function mergeExpenseExtractions(parts, documentSummary) {
  if (!parts.length) throw new Error("No expense extraction batches to merge.");
  const merged = {};
  const identitySources = documentSummary ? [documentSummary] : parts;
  for (const field of headerFields) {
    merged[field] = identitySources.find((part) => part[field] !== null && part[field] !== undefined && part[field] !== "")?.[field] ?? null;
  }
  // Totals must come from the same final summary, never from sums or a mix of
  // intermediate subtotals/line VAT values extracted in different page groups.
  const summary = documentSummary || [...parts].reverse().find((part) => typeof part.totalAmount === "number" && part.totalAmount > 0);
  for (const field of ["totalAmount", "netAmount", "vatAmount"]) merged[field] = summary?.[field] ?? null;
  const currencies = [...new Set(identitySources.map((part) => part.currency).filter(Boolean))];
  merged.currency = currencies.length === 1 ? currencies[0] : null;
  const paymentMethods = [...new Set(identitySources.map((part) => part.paymentMethod).filter((value) => value && value !== "unknown"))];
  merged.paymentMethod = paymentMethods.length === 1 ? paymentMethods[0] : "unknown";
  merged.items = parts.flatMap((part) => Array.isArray(part.items) ? part.items : []);
  merged.repairs = parts.flatMap((part) => Array.isArray(part.repairs) ? part.repairs : []);
  merged.parts = parts.flatMap((part) => Array.isArray(part.parts) ? part.parts : []);
  merged.materials = parts.flatMap((part) => Array.isArray(part.materials) ? part.materials : []);
  merged.deadlines = parts.flatMap((part) => Array.isArray(part.deadlines) ? part.deadlines : []);
  const confidenceSources = documentSummary ? [...parts, documentSummary] : parts;
  const confidence = confidenceSources.map((part) => part.confidence).filter((value) => typeof value === "number" && Number.isFinite(value));
  merged.confidence = confidence.length === confidenceSources.length ? Math.min(...confidence) : 0;
  return merged;
}

module.exports = { mergeExpenseExtractions };
