const mongoose = require("mongoose");

const expenseControlDecisionSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
  month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  fingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  status: { type: String, required: true, enum: ["open", "confirmed", "dismissed"] },
  note: { type: String, default: "", maxlength: 1000 },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  decidedAt: { type: Date, required: true }
}, { timestamps: true });

expenseControlDecisionSchema.index({ companyId: 1, month: 1, fingerprint: 1 }, { unique: true });

module.exports = mongoose.model("ExpenseControlDecision", expenseControlDecisionSchema);
