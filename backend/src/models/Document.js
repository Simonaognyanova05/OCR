const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    originalName: {
      type: String,
      required: true,
      trim: true
    },
    originalFileName: {
      type: String,
      trim: true,
      default: null
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    storedFile: {
      type: String,
      required: true
    },
    fileUrl: {
      type: String,
      default: null
    },
    mimeType: {
      type: String,
      required: true
    },
    model: {
      type: String,
      default: null
    },
    status: {
      type: String,
      enum: ["uploaded", "processing", "needs_review", "approved", "exported", "failed"],
      required: true,
      default: "uploaded"
    },
    documentType: {
      type: String,
      default: null
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    extractedAt: {
      type: Date,
      default: null
    },
    processingStartedAt: {
      type: Date,
      default: null
    },
    processingCompletedAt: {
      type: Date,
      default: null
    },
    failedAt: {
      type: Date,
      default: null
    },
    failureCode: {
      type: String,
      trim: true,
      default: null
    },
    failureMessage: {
      type: String,
      trim: true,
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    exports: {
      excel: {
        exportedAt: {
          type: Date,
          default: null
        }
      },
      pdf: {
        exportedAt: {
          type: Date,
          default: null
        }
      }
    }
  },
  {
    timestamps: true
  }
);

documentSchema.index({ status: 1, createdAt: -1 });
documentSchema.index({ companyId: 1, createdAt: -1 });
documentSchema.index({ companyId: 1, status: 1, "data.issueDate": 1, _id: 1 });
documentSchema.index({ "data.documentNumber": 1 });
documentSchema.index({ "data.issueDate": 1 });
documentSchema.index({ "data.supplierName": 1 });
documentSchema.index({ "data.recipientName": 1 });
documentSchema.index({ "data.totalAmount": 1 });
documentSchema.index({ "data.currency": 1 });
documentSchema.index({ "data.category": 1 });
documentSchema.index({ documentType: 1 });
documentSchema.index({
  companyId: 1,
  "data.documentNumber": 1,
  "data.supplierName": 1,
  "data.totalAmount": 1
});

module.exports = mongoose.model("Document", documentSchema);
