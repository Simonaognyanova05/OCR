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
    "vin",
    "registrationNumber",
    "customerName",
    "odometerKm",
    "repairs",
    "parts",
    "materials",
    "startDate",
    "endDate",
    "durationDays",
    "scheduleDescription",
    "deadlines",
    "confidence"
  ],
  properties: {
    documentType: {
      type: ["string", "null"],
      enum: ["invoice", "receipt", "service_protocol", "handover_protocol", "warranty_card", "construction_estimate", "construction_act", "construction_offer", "construction_protocol", null]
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
    vin: { type: ["string", "null"] },
    registrationNumber: { type: ["string", "null"] },
    customerName: { type: ["string", "null"] },
    odometerKm: { type: ["number", "null"] },
    repairs: { type: "array", items: { type: "string" } },
    parts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "partNumber", "quantity", "unit", "unitPrice", "totalPrice"],
        properties: {
          name: { type: "string" },
          partNumber: { type: ["string", "null"] },
          quantity: { type: ["number", "null"] },
          unit: { type: ["string", "null"] },
          unitPrice: { type: ["number", "null"] },
          totalPrice: { type: ["number", "null"] }
        }
      }
    },
    materials: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "quantity", "unit", "unitPrice", "totalPrice"],
        properties: {
          name: { type: "string" },
          quantity: { type: ["number", "null"] },
          unit: { type: ["string", "null"] },
          unitPrice: { type: ["number", "null"] },
          totalPrice: { type: ["number", "null"] }
        }
      }
    },
    startDate: { type: ["string", "null"] },
    endDate: { type: ["string", "null"] },
    durationDays: { type: ["number", "null"] },
    scheduleDescription: { type: ["string", "null"] },
    deadlines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "date", "description"],
        properties: {
          name: { type: "string" },
          date: { type: ["string", "null"] },
          description: { type: ["string", "null"] }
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
