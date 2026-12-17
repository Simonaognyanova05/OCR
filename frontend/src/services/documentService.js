import { buildQuery } from '../utils/form';
import { downloadBlob, getJson, sendForm, sendJson } from './apiClient';

export function listDocuments(filters, token) {
  const query = buildQuery(filters);
  return getJson(`/api/documents${query ? `?${query}` : ''}`, token);
}

export function getDocument(documentId, token) {
  return getJson(`/api/documents/${documentId}`, token);
}

export function getDocumentFile(documentId, token) {
  return downloadBlob(`/api/documents/${documentId}/file`, token, 'Файлът не може да бъде зареден.');
}

export function uploadDocument(file, token, documentType) {
  const formData = new FormData();
  if (documentType) formData.append('documentType', documentType);
  formData.append('document', file);
  return sendForm('/api/documents/upload', formData, token);
}

export function extractDocument(file, token, documentType) {
  const formData = new FormData();
  if (documentType) formData.append('documentType', documentType);
  formData.append('document', file);
  return sendForm('/api/documents/extract', formData, token);
}

export function extractPublicDemoDocument(file) {
  const formData = new FormData();
  formData.append('document', file);
  return sendForm('/api/public/demo/extract', formData);
}

export function saveDocumentReview(documentId, data, token) {
  return sendJson(`/api/documents/${documentId}/review`, 'PUT', { data }, token);
}

export function approveDocument(documentId, data, token, confirmLowConfidence = false) {
  return sendJson(`/api/documents/${documentId}/approve`, 'POST', { data, confirmLowConfidence }, token);
}
