import { documentGroups, documentStatusLabels, documentTypeLabels } from '../constants/labels';
import { initialDocumentFilters } from '../hooks/useDocuments';
import styles from './DocumentsPanel.module.css';

function DocumentsPanel({
  documentFilters,
  documents,
  onClearFilters,
  onDownloadMonthlyPdfReport,
  onFilterChange,
  onOpenDocument,
  onRefresh,
  reportMonth,
  setReportMonth,
  documentTypes,
  showMonthlyReport = true,
  loading = false,
  error = '',
  documentGroup = 'expense',
}) {
  function clearFilters() {
    onClearFilters(initialDocumentFilters);
  }

  const group = documentGroups[documentGroup] || documentGroups.expense;
  const fields = new Set(group.filterFields);
  const columns = group.columns;
  const typeLabels = { ...documentTypeLabels, construction_act: 'Акт', construction_offer: 'Оферта', construction_protocol: 'Протокол' };
  const typeOptions = Object.entries(typeLabels).filter(([type]) => (documentTypes || group.types).includes(type));

  function renderValue(document, field) {
    if (field === 'documentType') return documentTypeLabels[document.documentType] || document.documentType || '-';
    if (field === 'status') return documentStatusLabels[document.status] || document.status;
    if (field === 'totalAmount') return `${document.totalAmount ?? '-'} ${document.currency || ''}`;
    if (field === 'durationDays') return document.durationDays == null ? '-' : `${document.durationDays} дни`;
    return document[field] ?? '-';
  }

  return (
    <section className={`${styles.moduleRoot} documents-panel`} aria-busy={loading}>
      <div className="panel-heading">
        <h2>Списък с документи</h2>
        <div className="panel-tools">
          {showMonthlyReport && documentGroup === 'expense' && <><label className="field compact-field">
            <span>Месец за PDF отчет</span>
            <input type="month" value={reportMonth} onChange={(event) => setReportMonth(event.target.value)} />
          </label>
          <button type="button" className="secondary-button" onClick={onDownloadMonthlyPdfReport}>
            PDF отчет за месец
          </button></>}
          <button type="button" className="secondary-button" onClick={onRefresh}>
            Обнови
          </button>
        </div>
      </div>
      <div className="filters-grid">
        <label className="field"><span>От дата</span><input type="date" value={documentFilters.dateFrom} onChange={(event) => onFilterChange({ ...documentFilters, dateFrom: event.target.value })} /></label>
        <label className="field"><span>До дата</span><input type="date" value={documentFilters.dateTo} onChange={(event) => onFilterChange({ ...documentFilters, dateTo: event.target.value })} /></label>
        {fields.has('supplier') && <label className="field"><span>Доставчик</span><input value={documentFilters.supplier} onChange={(event) => onFilterChange({ ...documentFilters, supplier: event.target.value })} /></label>}
        {fields.has('recipient') && <label className="field"><span>Получател</span><input value={documentFilters.recipient} onChange={(event) => onFilterChange({ ...documentFilters, recipient: event.target.value })} /></label>}
        {fields.has('vin') && <label className="field"><span>VIN</span><input value={documentFilters.vin} onChange={(event) => onFilterChange({ ...documentFilters, vin: event.target.value })} /></label>}
        {fields.has('registrationNumber') && <label className="field"><span>Регистрационен номер</span><input value={documentFilters.registrationNumber} onChange={(event) => onFilterChange({ ...documentFilters, registrationNumber: event.target.value })} /></label>}
        {fields.has('amountMin') && <label className="field"><span>Сума от</span><input type="number" value={documentFilters.amountMin} onChange={(event) => onFilterChange({ ...documentFilters, amountMin: event.target.value })} /></label>}
        {fields.has('amountMax') && <label className="field"><span>Сума до</span><input type="number" value={documentFilters.amountMax} onChange={(event) => onFilterChange({ ...documentFilters, amountMax: event.target.value })} /></label>}
        {fields.has('currency') && <label className="field"><span>Валута</span><select value={documentFilters.currency} onChange={(event) => onFilterChange({ ...documentFilters, currency: event.target.value })}><option value="">Всички</option><option value="BGN">BGN</option><option value="EUR">EUR</option><option value="USD">USD</option></select></label>}
        {fields.has('category') && <label className="field"><span>Категория</span><input value={documentFilters.category} onChange={(event) => onFilterChange({ ...documentFilters, category: event.target.value })} /></label>}
        {fields.has('startDateFrom') && <label className="field"><span>Начална дата от</span><input type="date" value={documentFilters.startDateFrom || ''} onChange={(event) => onFilterChange({ ...documentFilters, startDateFrom: event.target.value })} /></label>}
        {fields.has('startDateTo') && <label className="field"><span>Начална дата до</span><input type="date" value={documentFilters.startDateTo || ''} onChange={(event) => onFilterChange({ ...documentFilters, startDateTo: event.target.value })} /></label>}
        {fields.has('endDateFrom') && <label className="field"><span>Крайна дата от</span><input type="date" value={documentFilters.endDateFrom || ''} onChange={(event) => onFilterChange({ ...documentFilters, endDateFrom: event.target.value })} /></label>}
        {fields.has('endDateTo') && <label className="field"><span>Крайна дата до</span><input type="date" value={documentFilters.endDateTo || ''} onChange={(event) => onFilterChange({ ...documentFilters, endDateTo: event.target.value })} /></label>}
        <label className="field"><span>Статус</span><select value={documentFilters.status} onChange={(event) => onFilterChange({ ...documentFilters, status: event.target.value })}><option value="">Всички</option><option value="uploaded">качен</option><option value="processing">обработва се</option><option value="needs_review">за преглед</option><option value="approved">одобрен</option><option value="exported">експортиран</option><option value="failed">неуспешен</option></select></label>
        <label className="field"><span>Тип документ</span><select value={documentFilters.documentType} onChange={(event) => onFilterChange({ ...documentFilters, documentType: event.target.value })}><option value="">Всички</option>{typeOptions.map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select></label>
      </div>
      <div className="actions">
        <button type="button" className="secondary-button" onClick={clearFilters}>
          Изчисти филтрите
        </button>
        <button type="button" onClick={onRefresh}>
          Филтрирай
        </button>
      </div>
      <div className="table-wrap">
        <table className="documents-table">
          <thead>
            <tr>
              {columns.map(([field, label]) => <th key={field} scope="col">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={columns.length} className="empty-cell">Зареждане на документите…</td></tr> : error ? <tr><td colSpan={columns.length} className="empty-cell">Списъкът не можа да бъде зареден.</td></tr> : documents.length === 0 ? (
              <tr><td colSpan={columns.length} className="empty-cell">Няма документи по тези филтри.</td></tr>
            ) : documents.map((document) => (
              <tr key={document.id} onClick={() => onOpenDocument(document.id)}>
                {columns.map(([field, label]) => <td key={field} data-label={label}>{renderValue(document, field)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default DocumentsPanel;
