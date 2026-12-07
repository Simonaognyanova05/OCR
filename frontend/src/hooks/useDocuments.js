import { useCallback, useEffect, useRef, useState } from 'react';
import { getDocument, listDocuments } from '../services/documentService';
import { documentGroups } from '../constants/labels';

export const initialDocumentFilters = {
  dateFrom: '',
  dateTo: '',
  startDateFrom: '',
  startDateTo: '',
  endDateFrom: '',
  endDateTo: '',
  supplier: '',
  recipient: '',
  vin: '',
  registrationNumber: '',
  amountMin: '',
  amountMax: '',
  currency: '',
  category: '',
  status: '',
  documentType: '',
};

export function useDocuments(auth, onError, documentGroup = '') {
  const [documents, setDocuments] = useState([]);
  const [documentsError, setDocumentsError] = useState('');
  const [documentFilters, setDocumentFilters] = useState(initialDocumentFilters);
  const requestId = useRef(0);

  useEffect(() => {
    setDocuments([]);
    setDocumentsError('');
    return () => { requestId.current += 1; };
  }, [auth?.token, documentGroup]);

  const loadDocuments = useCallback(async (filters = documentFilters) => {
    if (!auth?.token) return;
    const currentRequest = ++requestId.current;
    setDocumentsError('');

    try {
      const group = documentGroups[documentGroup];
      const queryFilters = group ? Object.fromEntries([...group.filterFields, 'page', 'limit']
        .filter((field) => filters[field] !== undefined).map((field) => [field, filters[field]])) : filters;
      const data = await listDocuments(documentGroup ? { ...queryFilters, documentGroup } : queryFilters, auth.token);
      if (currentRequest !== requestId.current) return;
      const rows = data.documents || [];
      const allowedTypes = group?.recordTypes || group?.types;
      if (!Array.isArray(rows) || (documentGroup && (data.documentGroup !== documentGroup || !allowedTypes
        || rows.some((document) => !allowedTypes.includes(document.documentType ?? null))))) {
        throw new Error('Сървърът не приложи правилно категорията на документите. Рестартирай backend-а и обнови страницата.');
      }
      setDocuments(rows);
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setDocuments([]);
      setDocumentsError(error.message);
      onError(error.message);
    }
  }, [auth?.token, documentFilters, onError, documentGroup]);

  const openDocument = useCallback(async (documentId) => {
    if (!auth?.token) return null;

    try {
      return await getDocument(documentId, auth.token);
    } catch (error) {
      onError(error.message);
      return null;
    }
  }, [auth?.token, onError]);

  const group = documentGroups[documentGroup];
  const allowedTypes = group?.recordTypes || group?.types;
  return {
    documentFilters,
    // Hide stale state immediately on a scope change. This does not replace
    // server-side filtering/pagination, which is validated on every response.
    documents: documentGroup ? documents.filter((document) => allowedTypes?.includes(document.documentType ?? null)) : documents,
    documentsError,
    loadDocuments,
    openDocument,
    setDocumentFilters,
  };
}

