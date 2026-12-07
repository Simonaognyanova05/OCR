import { useEffect, useState } from 'react';
import DocumentsPanel from '../components/DocumentsPanel';
import { documentGroups } from '../constants/labels';
import { initialDocumentFilters, useDocuments } from '../hooks/useDocuments';

function DocumentGroupPage({ auth, documentGroup, onCreate, onOpenDocument }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const { documents, documentFilters, setDocumentFilters, loadDocuments } = useDocuments(auth, setError, documentGroup);
  const group = documentGroups[documentGroup];

  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    loadDocuments().finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadDocuments]);

  async function refresh() {
    setError('');
    setLoading(true);
    await loadDocuments();
    setLoading(false);
  }

  async function openDocument(id) {
    setError('');
    try {
      if (await onOpenDocument(id) === false) setError('Документът не може да бъде отворен. Обнови списъка и опитай отново.');
    } catch (requestError) { setError(requestError.message); }
  }

  return (
    <>
      <section className="page-hero">
        <div><p className="eyebrow">Документооборот</p><h2>{group.title}</h2><p>{group.description}</p></div>
        <button type="button" onClick={onCreate}>{group.createLabel}</button>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      <DocumentsPanel documentGroup={documentGroup} documentFilters={documentFilters} documents={documents} documentTypes={group.types}
        showMonthlyReport={false} loading={loading} error={error}
        onClearFilters={(filters = initialDocumentFilters) => setDocumentFilters({ ...filters })}
        onFilterChange={setDocumentFilters} onOpenDocument={openDocument} onRefresh={refresh} />
    </>
  );
}

export default DocumentGroupPage;
