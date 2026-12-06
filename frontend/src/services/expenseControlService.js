import { downloadBlob, downloadBrowserFile, getJson, sendJson } from './apiClient';
import { buildQuery } from '../utils/form';

export function getExpenseControlOverview(filters, token) {
  return getJson(`/api/expense-control?${buildQuery(filters)}`, token);
}

export function getExpenseControlPrices(filters, token) {
  return getJson(`/api/expense-control/prices?${buildQuery(filters)}`, token);
}

export function saveExpenseControlDecision(fingerprint, body, token) {
  return sendJson(`/api/expense-control/decisions/${encodeURIComponent(fingerprint)}`, 'PUT', body, token);
}

export async function downloadExpenseControlReport(month, token) {
  const blob = await downloadBlob(`/api/expense-control/report/pdf?${buildQuery({ month })}`, token, 'Отчетът не може да бъде изтеглен.');
  downloadBrowserFile(blob, `expense-control-${month}.pdf`);
}
