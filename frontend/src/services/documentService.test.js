import { approveDocument, saveDocumentReview } from './documentService';
import { sendJson } from './apiClient';

jest.mock('./apiClient', () => ({ sendJson: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

test('passes explicit low-confidence confirmation only in the approval request', () => {
  const data = { documentType: 'invoice', confidence: 0.72 };
  approveDocument('doc-1', data, 'test-token', true);
  expect(sendJson).toHaveBeenLastCalledWith('/api/documents/doc-1/approve', 'POST',
    { data, confirmLowConfidence: true }, 'test-token');
  approveDocument('doc-1', data, 'test-token');
  expect(sendJson).toHaveBeenLastCalledWith('/api/documents/doc-1/approve', 'POST',
    { data, confirmLowConfidence: false }, 'test-token');
  saveDocumentReview('doc-1', data, 'test-token');
  expect(sendJson).toHaveBeenLastCalledWith('/api/documents/doc-1/review', 'PUT', { data }, 'test-token');
});
