import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { downloadExpenseControlReport, getExpenseControlOverview, getExpenseControlPrices, saveExpenseControlDecision } from '../services/expenseControlService';
import { getCurrentMonthValue } from '../utils/date';
import { formatMoney } from '../utils/format';
import styles from './ExpenseControlPage.module.css';

const typeLabels = {
  duplicate: 'Възможен дубликат',
  price_increase: 'Увеличение на цена',
  billing_frequency: 'Честота на фактуриране',
  expired_contract: 'Фактура след край на договор',
};
const statusLabels = { open: 'За проверка', confirmed: 'Потвърдено', dismissed: 'Отхвърлено' };
const basisLabels = { net: 'без ДДС', gross: 'с ДДС', unknown: 'неизвестна ДДС база' };

function money(value, currency) {
  return value === null || value === undefined ? 'Неоценен ефект' : formatMoney(value, currency);
}

function Amounts({ values }) {
  if (!values?.length) return <span>Няма оценена сума</span>;
  return values.map(({ currency, amount }) => <span className={styles.amount} key={currency}>{formatMoney(amount, currency)}</span>);
}

function monthLabel(month) {
  return new Intl.DateTimeFormat('bg-BG', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`));
}

function AvailabilityPanel({ availability, checkedDocuments, onSelectMonth, busy }) {
  if (!availability) return null;
  const selected = availability.selectedMonth;
  const months = selected.totalDocuments > 0 && !availability.months.some((entry) => entry.month === selected.month)
    ? [selected, ...availability.months] : availability.months;
  return (
    <section className={`${styles.panel} ${styles.availability}`} aria-label="Налични документи и статус">
      <div>
        <h3>Документи за {monthLabel(selected.month)}</h3>
        <p>{selected.totalDocuments} налични · {selected.approvedDocuments} одобрени/експортирани · {selected.needsReviewDocuments} чакат одобрение</p>
        {selected.needsReviewDocuments > 0 && <p>Разпознатите документи влизат в анализа след действие „Одобри документа“. Отвори наличния документ, провери данните и го одобри.</p>}
        {selected.uploadedDocuments + selected.processingDocuments + selected.failedDocuments > 0 && (
          <p>Качени без извличане: {selected.uploadedDocuments} · Обработват се: {selected.processingDocuments} · Неуспешни: {selected.failedDocuments}</p>
        )}
        {selected.approvedDocuments > checkedDocuments && <p>Част от одобрените записи нямат достатъчни данни за този анализ. Провери типа, доставчика, валутата и положителната крайна сума.</p>}
        {availability.undated.totalDocuments > 0 && <p>{availability.undated.totalDocuments} документа нямат валидна дата на издаване и не могат да се отнесат към месец.</p>}
        <Link to="/documents">Прегледай наличните документи</Link>
      </div>
      {months.length > 0 && (
        <label className="field">
          <span>Месеци с документи</span>
          <select value={months.some((entry) => entry.month === selected.month) ? selected.month : ''} disabled={busy} onChange={(event) => { if (event.target.value) onSelectMonth(event.target.value); }}>
            <option value="">Избери месец с данни</option>
            {months.map((entry) => <option key={entry.month} value={entry.month}>{monthLabel(entry.month)} · {entry.totalDocuments} документа · {entry.approvedDocuments} одобрени</option>)}
          </select>
        </label>
      )}
    </section>
  );
}

function Pagination({ pagination, onChange, disabled }) {
  if (!pagination || pagination.pages < 2) return null;
  return (
    <div className={styles.pagination}>
      <button type="button" className="secondary-button" disabled={disabled || pagination.page <= 1} onClick={() => onChange(pagination.page - 1)}>Предишна</button>
      <span>Страница {pagination.page} от {pagination.pages} · {pagination.total} резултата</span>
      <button type="button" className="secondary-button" disabled={disabled || pagination.page >= pagination.pages} onClick={() => onChange(pagination.page + 1)}>Следваща</button>
    </div>
  );
}

function Evidence({ point, onOpenDocument }) {
  if (point.sourceType === 'contract') {
    return (
      <article className={styles.evidence}>
        <strong>{point.title}</strong>
        <span>{point.partyA} / {point.partyB}</span>
        <span>{point.startDate} – {point.endDate}</span>
        <span>Без автоматично подновяване</span>
        <Link to={`/contracts/${point.contractId}`}>Отвори договора</Link>
      </article>
    );
  }
  return (
    <article className={styles.evidence}>
      <strong>№ {point.documentNumber || 'Без номер'} · {point.issueDate}</strong>
      <span>{point.supplierName}{point.supplierVatNumber ? ` · ${point.supplierVatNumber}` : ''}</span>
      <span>Документ: {money(point.totalAmount, point.currency)} с ДДС</span>
      {point.itemIndex !== undefined && (
        <>
          <strong>Ред {point.itemIndex + 1}: {point.itemName || 'Без наименование'}</strong>
          <span>{point.quantity ?? '—'} {point.unit || 'неизвестна мерна единица'} × {money(point.unitPrice, point.currency)} ({basisLabels[point.priceBasis]})</span>
          <span>ДДС ставка: {point.vatRate === null ? 'неизвестна' : `${point.vatRate}%`} · Стойност на реда: {money(point.totalPrice, point.currency)}</span>
          <span>Единична цена без ДДС: {point.normalizedUnitPrice === null ? 'недостатъчни данни' : `${point.normalizedUnitPrice} ${point.currency}`}</span>
        </>
      )}
      <button type="button" className="secondary-button" onClick={() => onOpenDocument(point.documentId)}>Отвори оригинала и данните</button>
    </article>
  );
}

function AlertCard({ alert, busy, onDecision, onOpenDocument }) {
  const [note, setNote] = useState(alert.note || '');
  useEffect(() => { setNote(alert.note || ''); }, [alert.note]);
  return (
    <article className={`${styles.alert} ${alert.status === 'dismissed' ? styles.dismissed : ''}`}>
      <div className={styles.alertHeading}>
        <div>
          <span className={styles.type}>{typeLabels[alert.type]} · {statusLabels[alert.status]}</span>
          <h3>{alert.title}</h3>
          <p>{alert.supplierName || 'Без доставчик'} · {alert.issueDate}</p>
        </div>
        <div className={styles.impact}>
          <strong>{money(alert.estimatedAmount, alert.currency)}</strong>
          <span>Прогнозен ефект без ДДС</span>
        </div>
      </div>
      <p>{alert.explanation}</p>
      {alert.type === 'price_increase' && (
        <div className={styles.calculation}>
          ({alert.details.currentUnitPrice} − {alert.details.baselineUnitPrice}) × {alert.details.quantity} {alert.details.unit}
          {' = '}{money(alert.estimatedAmount, alert.currency)} без ДДС · база: {alert.details.baselineDocuments} предходни документа
        </div>
      )}
      <details>
        <summary>Доказателства · {alert.evidence.length} източника</summary>
        <div className={styles.evidenceGrid}>
          {alert.evidence.map((point, index) => <Evidence key={`${point.documentId || point.contractId}-${point.itemIndex ?? index}`} point={point} onOpenDocument={onOpenDocument} />)}
        </div>
      </details>
      <div className={styles.decision}>
        <label className="field">
          <span>Бележка към решението</span>
          <textarea value={note} maxLength={1000} rows={2} disabled={busy} onChange={(event) => setNote(event.target.value)} />
        </label>
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={() => onDecision(alert.fingerprint, 'confirmed', note)}>Потвърди отклонението</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => onDecision(alert.fingerprint, 'dismissed', note)}>Отхвърли сигнала</button>
          {alert.status !== 'open' && <button type="button" className="secondary-button" disabled={busy} onClick={() => onDecision(alert.fingerprint, 'open', note)}>Върни за проверка</button>}
        </div>
        {alert.decidedAt && <small>Последно решение: {new Date(alert.decidedAt).toLocaleString('bg-BG')}</small>}
      </div>
    </article>
  );
}

function PriceHistory({ month, token, onOpenDocument }) {
  const [draft, setDraft] = useState({ supplier: '', item: '' });
  const [filters, setFilters] = useState({ supplier: '', item: '', page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getExpenseControlPrices({ month, ...filters }, token).then((result) => {
      if (active) setData(result);
    }).catch((requestError) => {
      if (active) { setError(requestError.message); setData(null); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, token, filters]);

  return (
    <section className={styles.panel}>
      <h3>История на единичните цени</h3>
      <p>Текущият месец и предходните 12 месеца. Непълните редове са видими, но не се използват за ценови сигнали. Валутите и мерните единици не се преобразуват по предположение.</p>
      <form className={styles.filters} onSubmit={(event) => { event.preventDefault(); setFilters({ ...draft, page: 1 }); }}>
        <label className="field"><span>Доставчик</span><input value={draft.supplier} maxLength={80} onChange={(event) => setDraft({ ...draft, supplier: event.target.value })} /></label>
        <label className="field"><span>Артикул / услуга</span><input value={draft.item} maxLength={80} onChange={(event) => setDraft({ ...draft, item: event.target.value })} /></label>
        <button type="submit" disabled={loading}>Покажи историята</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p role="status">Зареждане на ценовата история…</p>}
      {!loading && data && (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>Редове от одобрени документи, от най-нов към най-стар</caption>
              <thead><tr><th>Дата / доставчик</th><th>Артикул</th><th>Количество</th><th>Единична цена</th><th>ДДС</th><th>Ед. цена без ДДС</th><th>Доказателство</th></tr></thead>
              <tbody>
                {data.prices.length === 0 && <tr><td colSpan={7}>Няма редове по избраните филтри.</td></tr>}
                {data.prices.map((point) => (
                  <tr key={`${point.documentId}-${point.itemIndex}`}>
                    <td>{point.issueDate}<br />{point.supplierName}<br /><small>{point.supplierVatNumber}</small></td>
                    <td>{point.itemName || 'Нечетим ред'}</td>
                    <td>{point.quantity ?? '—'} {point.unit || 'неизвестна единица'}</td>
                    <td>{point.unitPrice === null ? '—' : money(point.unitPrice, point.currency)}<br /><small>{basisLabels[point.priceBasis]}</small></td>
                    <td>{point.vatRate === null ? '—' : `${point.vatRate}%`}</td>
                    <td>{point.comparable ? `${point.normalizedUnitPrice} ${point.currency}` : point.comparisonReason === 'multiple_prices_in_document' ? 'Различни цени на същия артикул в документа' : 'Недостатъчни данни за сравнение'}</td>
                    <td><button type="button" className="secondary-button" onClick={() => onOpenDocument(point.documentId)}>№ {point.documentNumber || 'Без номер'} · ред {point.itemIndex + 1}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination pagination={data.pagination} disabled={loading} onChange={(page) => setFilters({ ...filters, page })} />
        </>
      )}
    </section>
  );
}

function ExpenseControlWorkspace({ auth, month, onOpenDocument, onAvailability, onSelectMonth }) {
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ status: '', type: '', page: 1 });
  const [tab, setTab] = useState('alerts');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const result = await getExpenseControlOverview({ month, ...filters }, auth.token);
      if (id === requestId.current) {
        if (onAvailability(result.availability)) return;
        setData(result);
      }
    } catch (requestError) {
      if (id === requestId.current) { setError(requestError.message); setData(null); }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [month, filters, auth.token, onAvailability]);
  useEffect(() => {
    load();
    return () => { requestId.current += 1; };
  }, [load]);

  async function decide(fingerprint, status, note) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await saveExpenseControlDecision(fingerprint, { month, status, note }, auth.token);
      setNotice('Решението е запазено. Потвърждението обозначава отклонение, а не възстановени средства.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally { setSaving(false); }
  }

  async function openDocument(id) {
    setError('');
    try {
      const opened = await onOpenDocument(id);
      if (opened === false) setError('Документът не може да бъде отворен. Обновете анализа и опитайте отново.');
    } catch (requestError) { setError(requestError.message); }
  }

  async function exportReport() {
    setExporting(true);
    setError('');
    try { await downloadExpenseControlReport(month, auth.token); }
    catch (requestError) { setError(requestError.message); }
    finally { setExporting(false); }
  }

  return (
    <>
      <div className={styles.toolbar}>
        <p>Отчет по дата на документа · {month}</p>
        <div className={styles.actions}>
          <button type="button" className="secondary-button" onClick={load} disabled={loading || saving}>Обнови анализа</button>
          <button type="button" onClick={exportReport} disabled={!data || loading || exporting || saving}>{exporting ? 'Подготовка…' : 'Месечен PDF отчет'}</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {loading && <p role="status">Анализ на одобрените документи…</p>}
      {data && (
        <>
          <AvailabilityPanel availability={data.availability} checkedDocuments={data.coverage.checkedDocuments} onSelectMonth={onSelectMonth} busy={loading || saving} />
          <section className={`${styles.metrics} ${data.availability ? styles.metricsWithAvailability : ''}`} aria-label="Месечен финансов контрол">
            {data.availability && <>
              <article><span>Налични документи</span><strong>{data.availability.selectedMonth.totalDocuments}</strong><small>По дата на издаване за избрания месец</small></article>
              <article><span>Чакат одобрение</span><strong>{data.availability.selectedMonth.needsReviewDocuments}</strong><small>Прегледай и одобри, за да участват в анализа</small></article>
            </>}
            <article><span>Сигнали за месеца</span><strong>{data.summary.total}</strong><small>{data.summary.open} за проверка · {data.summary.dismissed} отхвърлени</small></article>
            <article><span>Прогнозен финансов ефект</span><strong><Amounts values={data.summary.estimatedExposure} /></strong><small>Без ДДС · без отхвърлените · {data.summary.unquantified} неоценени</small></article>
            <article><span>Проверени документи</span><strong>{data.coverage.checkedDocuments}</strong><small>{data.coverage.historyDocuments} с историята</small></article>
            <article><span>Потвърдени отклонения</span><strong>{data.summary.confirmed}</strong><small><Amounts values={data.summary.confirmedExposure} /> · прогнозно, без ДДС</small></article>
          </section>
          <section className={styles.method}>
            <h3>Как е изчислен резултатът</h3>
            <p>Прогнозите не доказват двойно плащане или спестени средства. За една фактура се отчита най-големият от припокриващите се ефекти, до нетната ѝ стойност; отделните ценови редове се сумират. Валутите са отделни.</p>
            <p>Ценови праг: {data.coverage.priceIncreaseThresholdPercent}% и поне {data.coverage.minimumPriceImpact} единици от съответната валута. История от {data.historyFrom}. Редове с достатъчни данни за сравнение: {data.coverage.comparableItemRows} от {data.coverage.itemRows}.</p>
            <p>Анализът използва текущите одобрени/експортирани документи. Редакция на доказателствата може да породи нов сигнал за проверка. Липсват данни за банкови плащания и реална употреба на абонаменти.</p>
          </section>
          <div className={styles.tabs} role="group" aria-label="Изглед на контрола">
            <button type="button" aria-pressed={tab === 'alerts'} className={tab === 'alerts' ? '' : 'secondary-button'} onClick={() => setTab('alerts')}>Сигнали и доказателства</button>
            <button type="button" aria-pressed={tab === 'prices'} className={tab === 'prices' ? '' : 'secondary-button'} onClick={() => setTab('prices')}>История на цените</button>
          </div>
          {tab === 'prices' ? <PriceHistory month={month} token={auth.token} onOpenDocument={openDocument} /> : (
            <section aria-label="Сигнали" aria-busy={loading || saving}>
              <div className={styles.filters}>
                <label className="field"><span>Статус на сигнала</span><select value={filters.status} disabled={saving} onChange={(event) => setFilters({ ...filters, status: event.target.value, page: 1 })}><option value="">Всички</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                <label className="field"><span>Вид отклонение</span><select value={filters.type} disabled={saving} onChange={(event) => setFilters({ ...filters, type: event.target.value, page: 1 })}><option value="">Всички</option>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                <span>{data.pagination.total} сигнала по филтрите</span>
              </div>
              {!loading && data.alerts.length === 0 && (
                <div className={styles.empty}>
                  <h3>{data.coverage.checkedDocuments === 0
                    ? data.availability?.selectedMonth.approvedDocuments > 0 ? 'Няма документи с достатъчни данни за анализ'
                      : data.availability?.selectedMonth.totalDocuments > 0 ? 'Наличните документи още не са готови за анализ'
                        : 'Все още няма одобрени документи за този месец'
                    : 'Няма сигнали по избраните филтри'}</h3>
                  <p>{data.coverage.checkedDocuments === 0
                    ? data.availability?.totals.totalDocuments > 0 ? 'Провери статуса и датата на наличните документи. За анализа са необходими одобрени данни за избрания месец.'
                      : 'Качи, прегледай и одобри документи, за да започне контролът.'
                    : 'Провери и историята на цените. Липсата на сигнал не означава, че всички разходи са проверени спрямо банкови плащания.'}</p>
                  {data.coverage.checkedDocuments > 0 && data.coverage.historyDocuments === 1 && <p>За сравнение на цени е нужен поне един по-ранен одобрен документ за същия доставчик и артикул.</p>}
                  {data.coverage.checkedDocuments === 0 && !data.availability?.totals.totalDocuments && <Link to="/workspace">Към качване на документи</Link>}
                </div>
              )}
              {!loading && data.alerts.map((alert) => <AlertCard key={alert.fingerprint} alert={alert} busy={saving} onDecision={decide} onOpenDocument={openDocument} />)}
              <Pagination pagination={data.pagination} disabled={loading || saving} onChange={(page) => setFilters({ ...filters, page })} />
            </section>
          )}
        </>
      )}
    </>
  );
}

function ExpenseControlPage({ auth, onOpenDocument }) {
  const [month, setMonth] = useState(getCurrentMonthValue);
  const [periodNotice, setPeriodNotice] = useState('');
  const canSuggestMonth = useRef(true);
  const handleAvailability = useCallback((availability) => {
    if (!availability || !canSuggestMonth.current) return false;
    canSuggestMonth.current = false;
    if (availability.suggestedMonth && availability.suggestedMonth !== month) {
      setPeriodNotice(`Показваме ${monthLabel(availability.suggestedMonth)}, защото в начално избрания месец няма документи по дата на издаване.`);
      setMonth(availability.suggestedMonth);
      return true;
    }
    return false;
  }, [month]);

  function selectMonth(value) {
    canSuggestMonth.current = false;
    setPeriodNotice('');
    setMonth(value);
  }
  return (
    <div className={styles.root}>
      <section className="page-hero">
        <div><p className="eyebrow">Centche · Финансов контролер</p><h2>Контрол на разходите</h2><p>Открий необичайни разходи и провери документите, които ги доказват.</p></div>
        <label className="field"><span>Месец за анализ</span><input type="month" min="1900-01" max="2199-12" value={month} onChange={(event) => { if (event.target.value) selectMonth(event.target.value); }} /></label>
      </section>
      {periodNotice && <p className="notice" role="status">{periodNotice}</p>}
      <ExpenseControlWorkspace key={`${month}-${auth.token}`} auth={auth} month={month} onOpenDocument={onOpenDocument} onAvailability={handleAvailability} onSelectMonth={selectMonth} />
    </div>
  );
}

export default ExpenseControlPage;
