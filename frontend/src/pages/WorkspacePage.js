import ReviewPanel from '../components/ReviewPanel';
import UploadPanel from '../components/UploadPanel';
import styles from './WorkspacePage.module.css';

function WorkspacePage({
  dragActive,
  documentKind,
  automotiveDocumentType,
  constructionDocumentType,
  draft,
  error,
  file,
  loading,
  notice,
  onApprove,
  onDocumentKindChange,
  onAutomotiveDocumentTypeChange,
  onConstructionDocumentTypeChange,
  onDownloadExport,
  onDragLeave,
  onDragOver,
  onDrop,
  onFileChange,
  onSaveReview,
  onSubmit,
  onUpdateDraft,
  onUploadOnly,
  result,
  saving,
  token,
  usage,
}) {
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">OCR работен плот</p>
          <h2>Качване, извличане и човешка проверка</h2>
          <p>Ляво качваш документа, дясно преглеждаш оригинала и коригираш извлечените полета.</p>
        </div>
      </section>

      <section className={`${styles.moduleRoot} workspace`}>
        <UploadPanel
          documentKind={documentKind}
          automotiveDocumentType={automotiveDocumentType}
          constructionDocumentType={constructionDocumentType}
          dragActive={dragActive}
          error={error}
          file={file}
          loading={loading}
          notice={notice}
          onDocumentKindChange={onDocumentKindChange}
          onAutomotiveDocumentTypeChange={onAutomotiveDocumentTypeChange}
          onConstructionDocumentTypeChange={onConstructionDocumentTypeChange}
          onDownloadExport={onDownloadExport}
          onDragLeave={onDragLeave}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onFileChange={onFileChange}
          onSubmit={onSubmit}
          onUploadOnly={onUploadOnly}
          result={result}
          usage={usage}
        />
        <ReviewPanel
          draft={draft}
          onApprove={onApprove}
          onSaveReview={onSaveReview}
          onUpdateDraft={onUpdateDraft}
          result={result}
          saving={saving}
          token={token}
        />
      </section>
    </>
  );
}

export default WorkspacePage;
