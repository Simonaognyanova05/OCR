function emptyCounts() {
  return { totalDocuments: 0, approvedDocuments: 0, needsReviewDocuments: 0,
    uploadedDocuments: 0, processingDocuments: 0, failedDocuments: 0, otherDocuments: 0 };
}

const statusFields = {
  approved: "approvedDocuments", exported: "approvedDocuments", needs_review: "needsReviewDocuments",
  uploaded: "uploadedDocuments", processing: "processingDocuments", failed: "failedDocuments"
};

function summarizeDocumentAvailability(groups, selectedMonth) {
  const totals = emptyCounts();
  const undated = emptyCounts();
  const byMonth = new Map();
  for (const group of groups) {
    const { month, status } = group._id;
    const field = statusFields[status] || "otherDocuments";
    totals.totalDocuments += group.count;
    totals[field] += group.count;
    let bucket = undated;
    if (month) {
      if (!byMonth.has(month)) byMonth.set(month, { month, ...emptyCounts() });
      bucket = byMonth.get(month);
    }
    bucket.totalDocuments += group.count;
    bucket[field] += group.count;
  }
  const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));
  const selected = byMonth.get(selectedMonth) || { month: selectedMonth, ...emptyCounts() };
  const latestApprovedMonth = months.find((month) => month.approvedDocuments > 0)?.month || null;
  return {
    totals, undated, selectedMonth: selected,
    // Keep the explicitly selected month whenever it has documents, including drafts.
    suggestedMonth: selected.totalDocuments > 0 ? selectedMonth : latestApprovedMonth || months[0]?.month || selectedMonth,
    latestApprovedMonth,
    monthCount: months.length,
    months: months.slice(0, 36)
  };
}

module.exports = { summarizeDocumentAvailability };
