import { documentTypeLabels, paymentMethodLabels, reviewReasonLabels, warningLabels } from '../constants/labels';
import { getImportantWarnings } from '../utils/review';
import DocumentPreview from './DocumentPreview';
import Field from './forms/Field';
import SelectField from './forms/SelectField';
import styles from './ReviewPanel.module.css';

const contractTypeLabels = {
  Lease: 'Наем',
  SalePurchase: 'Покупко-продажба',
  Service: 'Услуга',
  Client: 'Клиент',
  Supplier: 'Доставчик',
  NDA: 'NDA',
  Employment: 'Трудов',
  License: 'Лицензионен',
  Other: 'Друг',
};

const contractStatusLabels = {
  uploaded: 'качен',
  processing: 'обработва се',
  extracted: 'разпознат',
  failed: 'неуспешен',
};

function ContractResult({ draft, result, token }) {
  return (
    <div className="review-layout">
      <section className="preview-panel">
        <h3>Оригинален документ</h3>
        <DocumentPreview result={result} token={token} />
      </section>

      <section className="fields-panel">
        <div className="summary-grid">
          <div><span>Статус</span><strong>{contractStatusLabels[result?.status] || result?.status || '-'}</strong></div>
          <div><span>Тип</span><strong>{contractTypeLabels[draft.contractType] || draft.contractType || '-'}</strong></div>
          <div><span>Страна A</span><strong>{draft.partyA || '-'}</strong></div>
          <div><span>Страна B</span><strong>{draft.partyB || '-'}</strong></div>
          <div><span>Край</span><strong>{draft.endDate || '-'}</strong></div>
          <div><span>Стойност</span><strong>{draft.contractValue ?? '-'} {draft.currency || ''}</strong></div>
        </div>

        {draft.summary && (
          <div className="review-box">
            <div>{draft.summary}</div>
          </div>
        )}

        {draft.importantClauses?.length > 0 && (
          <div className="warning-box">
            {draft.importantClauses.map((clause) => <div key={clause}>! {clause}</div>)}
          </div>
        )}

        <details open>
          <summary>JSON резултат</summary>
          <pre className="json-preview">{JSON.stringify(result, null, 2)}</pre>
        </details>
      </section>
    </div>
  );
}

function ExpenseResult({
  draft,
  onApprove,
  onSaveReview,
  onUpdateDraft,
  publicMode = false,
  result,
  saving,
  token,
}) {
  const extracted = draft;
  const warnings = getImportantWarnings(extracted);
  const reviewReasonCodes = new Set(extracted?.reviewReasons || []);
  const visibleWarningCodes = (extracted?.warnings || []).filter((warning) => !reviewReasonCodes.has(warning));
  const reviewMessages = [
    ...warnings,
    ...(extracted?.reviewReasons || []).filter((reason) => reason !== 'currency_missing' || !extracted.currency).map((reason) => (
      reason === 'currency_missing' && extracted.currencySymbol === '$'
        ? 'Потвърди валутата: в документа е изписано само $. Избери кода в полето „Валута“.'
        : reviewReasonLabels[reason] || reason
    ))
  ].filter(Boolean);

  return (
    <div className="review-layout">
      <section className="preview-panel">
        <h3>Оригинален документ</h3>
        {publicMode ? (
          <p className="empty">В публичния тест файлът се обработва временно и не се съхранява за преглед.</p>
        ) : (
          <DocumentPreview result={result} token={token} />
        )}
      </section>

      <section className="fields-panel">
        <div className="summary-grid">
          <div><span>Статус</span><strong>{result?.status || '-'}</strong></div>
          <div><span>Тип</span><strong>{documentTypeLabels[extracted.documentType] || extracted.documentType || '-'}</strong></div>
          <div><span>Номер</span><strong>{extracted.documentNumber || '-'}</strong></div>
          <div><span>Общо</span><strong>{extracted.totalAmount ?? '-'} {extracted.currency || ''}</strong></div>
        </div>

        {(reviewMessages.length > 0 || extracted.needsReview) && (
          <div className="review-box">
            {reviewMessages.map((warning) => <div key={warning}>! {warning}</div>)}
          </div>
        )}

        {visibleWarningCodes.length > 0 && (
          <div className="warning-box">
            {visibleWarningCodes.map((warning) => (
              <div key={warning}>! {warningLabels[warning] || warning}</div>
            ))}
          </div>
        )}

        {extracted.amountReconciliation?.method === 'zero_vat_subtotal_shipping' && (
          <div className="notice">
            <strong>Сумите са съгласувани с оригиналния документ.</strong>
            <div>Междинна сума {extracted.amountReconciliation.subtotalAmount} + доставка {extracted.amountReconciliation.shippingAmount} = {extracted.amountReconciliation.totalAmount}.</div>
            <div>Проверени са {extracted.amountReconciliation.sourceRowCount} реда с видима ставка 0%. Сума без ДДС: {extracted.netAmount}; ДДС: {extracted.vatAmount}.</div>
          </div>
        )}

        <div className="edit-form review-fields">
          <Field label="Дата" path="issueDate" type="date" draft={draft} onChange={onUpdateDraft} />
          <Field label="Доставчик" path="supplierName" draft={draft} onChange={onUpdateDraft} />
          <Field label="Получател" path="recipientName" draft={draft} onChange={onUpdateDraft} />
          <Field label="Сума" path="totalAmount" type="number" draft={draft} onChange={onUpdateDraft} />
          <Field label="ДДС" path="vatAmount" type="number" draft={draft} onChange={onUpdateDraft} />
          <SelectField label="Начин на плащане" path="paymentMethod" draft={draft} onChange={onUpdateDraft} options={['cash', 'card', 'bank_transfer', 'unknown']} labels={paymentMethodLabels} />
          <Field label="Категория" path="category" draft={draft} onChange={onUpdateDraft} />
          <Field label="Сума без ДДС" path="netAmount" type="number" draft={draft} onChange={onUpdateDraft} />
          <SelectField label="Валута" path="currency" draft={draft} onChange={onUpdateDraft} options={['BGN', 'EUR', 'USD']} labels={{ BGN: 'BGN — български лев', EUR: 'EUR — евро', USD: 'USD — американски долар' }} />
        </div>

        {draft.items?.length > 0 && (
          <details>
            <summary>Редове и ценова база за финансов контрол ({draft.items.length})</summary>
            <p>За сравнение на цени провери мерната единица и дали цените включват ДДС. При неизвестна база редът няма да се използва за ценови сигнали.</p>
            {draft.items.map((item, index) => (
              <fieldset key={index}>
                <legend>Ред {index + 1}</legend>
                <div className="edit-form review-fields">
                  <Field label="Артикул / услуга" path={`items.${index}.name`} draft={draft} onChange={onUpdateDraft} />
                  <Field label="Количество" path={`items.${index}.quantity`} type="number" draft={draft} onChange={onUpdateDraft} />
                  <Field label="Мерна единица" path={`items.${index}.unit`} draft={draft} onChange={onUpdateDraft} />
                  <Field label="Единична цена" path={`items.${index}.unitPrice`} type="number" draft={draft} onChange={onUpdateDraft} />
                  <Field label="Стойност на реда" path={`items.${index}.totalPrice`} type="number" draft={draft} onChange={onUpdateDraft} />
                  <SelectField label="Ценова база" path={`items.${index}.priceBasis`} draft={draft} onChange={onUpdateDraft} options={['net', 'gross', 'unknown']} labels={{ net: 'Без ДДС', gross: 'С ДДС', unknown: 'Неизвестна' }} />
                  <Field label="ДДС ставка (%)" path={`items.${index}.vatRate`} type="number" draft={draft} onChange={onUpdateDraft} />
                </div>
              </fieldset>
            ))}
          </details>
        )}

        {!publicMode && (
          <div className="actions">
            <button type="button" className="secondary-button" onClick={onSaveReview} disabled={saving}>Запази корекциите</button>
            <button type="button" onClick={onApprove} disabled={saving}>Одобри документа</button>
          </div>
        )}

        <details>
          <summary>JSON резултат</summary>
          <pre>{JSON.stringify(result, null, 2)}</pre>
        </details>
      </section>
    </div>
  );
}

function ReviewPanel({
  draft,
  onApprove,
  onSaveReview,
  onUpdateDraft,
  publicMode = false,
  result,
  saving,
  token,
}) {
  const isContract = result?.file_endpoint?.startsWith('/api/contracts/');

  return (
    <section className={`${styles.moduleRoot} result-panel`}>
      <h2>Проверка от потребителя</h2>
      {draft ? (
        isContract ? (
          <ContractResult draft={draft} result={result} token={token} />
        ) : (
          <ExpenseResult
            draft={draft}
            onApprove={onApprove}
            onSaveReview={onSaveReview}
            onUpdateDraft={onUpdateDraft}
            publicMode={publicMode}
            result={result}
            saving={saving}
            token={token}
          />
        )
      ) : (
        <p className="empty">Качи PDF, DOCX, JPG, PNG или WebP документ, за да започнеш.</p>
      )}
    </section>
  );
}

export default ReviewPanel;
