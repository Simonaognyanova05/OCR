const expenseDocumentSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "documentType",
    "documentNumber",
    "issueDate",
    "supplierName",
    "supplierVatNumber",
    "recipientName",
    "recipientVatNumber",
    "personalName",
    "egn",
    "totalAmount",
    "vatAmount",
    "netAmount",
    "currency",
    "paymentMethod",
    "category",
    "items",
    "confidence"
  ],
  properties: {
    documentType: {
      type: ["string", "null"],
      enum: ["invoice", "receipt", null]
    },
    documentNumber: { type: ["string", "null"] },
    issueDate: {
      type: ["string", "null"],
      description: "Date in YYYY-MM-DD format when visible."
    },
    supplierName: { type: ["string", "null"] },
    supplierVatNumber: { type: ["string", "null"] },
    recipientName: { type: ["string", "null"] },
    recipientVatNumber: { type: ["string", "null"] },
    personalName: {
      type: ["string", "null"],
      description: "Natural person full name when clearly visible. Use null when absent."
    },
    egn: {
      type: ["string", "null"],
      description: "Bulgarian EGN when clearly visible. Use null when absent."
    },
    totalAmount: { type: ["number", "null"] },
    vatAmount: { type: ["number", "null"] },
    netAmount: { type: ["number", "null"] },
    currency: {
      type: ["string", "null"],
      enum: ["BGN", "EUR", "USD", null]
    },
    paymentMethod: {
      type: "string",
      enum: ["cash", "card", "bank_transfer", "unknown"]
    },
    category: { type: ["string", "null"] },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "quantity", "unitPrice", "totalPrice", "unit", "priceBasis", "vatRate"],
        properties: {
          name: {
            type: "string",
            description: "Clean Bulgarian product/service name. Use an empty string if unreadable."
          },
          quantity: { type: ["number", "null"] },
          unitPrice: { type: ["number", "null"] },
          totalPrice: { type: ["number", "null"] },
          unit: { type: ["string", "null"], description: "Visible unit of measure; null when absent, do not infer." },
          priceBasis: { type: "string", enum: ["net", "gross", "unknown"], description: "Whether unitPrice and totalPrice exclude VAT, include VAT, or are unclear." },
          vatRate: { type: ["number", "null"], description: "Explicit line VAT percentage, e.g. 20, 9 or 0. Null when not evidenced." }
        }
      }
    },
    confidence: {
      type: "number",
      minimum: 0,
      maximum: 1
    }
  }
};

module.exports = {
  expenseDocumentSchema
};
