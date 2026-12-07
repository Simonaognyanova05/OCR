export const reviewReasonLabels = {
  document_type_missing: 'Липсва тип на документа',
  document_number_missing: 'Липсва номер на документа',
  issue_date_missing: 'Липсва дата',
  invalid_issue_date: 'Датата не е във формат YYYY-MM-DD',
  future_issue_date: 'Датата е в бъдещето',
  supplier_name_missing: 'Липсва доставчик',
  supplier_vat_missing: 'Липсва ДДС/ЕИК номер на доставчика',
  recipient_name_missing: 'Липсва получател',
  currency_missing: 'Липсва валута',
  unsupported_currency: 'Валутата не се поддържа',
  total_missing: 'Липсва сума',
  net_amount_missing: 'Липсва сума без ДДС',
  non_positive_total: 'Общата сума трябва да е положителна',
  negative_net_amount: 'Сумата без ДДС не може да е отрицателна',
  vat_missing: 'Липсва ДДС',
  negative_vat_amount: 'ДДС не може да е отрицателен',
  vat_exceeds_total: 'ДДС не може да е по-голям от общата сума',
  amount_mismatch: 'Общата сума не съвпада с основа + ДДС',
  payment_method_missing: 'Липсва начин на плащане',
  payment_method_unknown: 'Начинът на плащане трябва да бъде потвърден',
  low_confidence: 'Ниска увереност при разчитане',
  unclear_image: 'Документът не е достатъчно ясен',
  automotive_date_missing: 'Липсва дата на автосервизния документ',
  automotive_customer_missing: 'Липсва клиент',
  automotive_vin_missing: 'Липсва VIN',
  construction_date_missing: 'Липсва дата на строителния документ',
};

export const warningLabels = {
  amount_mismatch: 'Общата сума не съвпада с основа + ДДС',
  future_issue_date: 'Датата е в бъдещето',
  item_amount_mismatch: 'Има ред с несъвпадащи количество, ед. цена и сума',
  possible_duplicate: 'Възможен дубликат: същият номер, доставчик и сума вече съществуват',
  recipient_vat_missing: 'Липсва ДДС/ЕИК номер на получателя',
  vat_rate_unusual: 'ДДС ставката изглежда необичайна',
  construction_material_amount_mismatch: 'Сумата на материал не съвпада с количество × единична цена',
};

export const documentTypeLabels = {
  invoice: 'Фактура',
  receipt: 'Касова бележка',
  service_protocol: 'Сервизен протокол',
  handover_protocol: 'Приемо-предавателен протокол',
  warranty_card: 'Гаранционна карта',
  construction_estimate: 'Количествено-стойностна сметка',
  construction_act: 'Строителен акт',
  construction_offer: 'Строителна оферта',
  construction_protocol: 'Строителен протокол',
};

const commonDocumentFilters = ['dateFrom', 'dateTo', 'status', 'documentType'];
const commonDocumentColumns = [['date', 'Дата'], ['documentType', 'Тип']];

export const documentGroups = {
  expense: {
    title: 'Фактури и бележки', types: ['invoice', 'receipt'], recordTypes: ['invoice', 'receipt', null, 'other'],
    filterFields: [...commonDocumentFilters, 'supplier', 'recipient', 'amountMin', 'amountMax', 'currency', 'category'],
    columns: [...commonDocumentColumns, ['supplierName', 'Доставчик'], ['recipientName', 'Получател'], ['totalAmount', 'Сума'], ['vatAmount', 'ДДС'], ['status', 'Статус'], ['category', 'Категория']],
  },
  automotive: {
    title: 'Автосервизни документи', description: 'Сервизни протоколи, приемо-предавателни протоколи и гаранционни карти.', createLabel: 'Добави автосервизен документ',
    types: ['service_protocol', 'handover_protocol', 'warranty_card'],
    filterFields: [...commonDocumentFilters, 'vin', 'registrationNumber'],
    columns: [...commonDocumentColumns, ['customerName', 'Клиент'], ['registrationNumber', 'Регистрационен номер'], ['vin', 'VIN'], ['odometerKm', 'Километри'], ['status', 'Статус']],
  },
  construction: {
    title: 'Строителни документи', description: 'Количествено-стойностни сметки, актове, оферти и протоколи.', createLabel: 'Добави строителен документ',
    types: ['construction_estimate', 'construction_act', 'construction_offer', 'construction_protocol'],
    filterFields: [...commonDocumentFilters, 'startDateFrom', 'startDateTo', 'endDateFrom', 'endDateTo'],
    columns: [...commonDocumentColumns, ['startDate', 'Начална дата'], ['endDate', 'Крайна дата'], ['durationDays', 'Продължителност'], ['status', 'Статус']],
  },
};

export function getDocumentGroup(documentType) {
  return Object.entries(documentGroups).find(([, group]) => group.types.includes(documentType))?.[0] || 'expense';
}

export const documentStatusLabels = {
  uploaded: 'качен',
  processing: 'обработва се',
  needs_review: 'за преглед',
  approved: 'одобрен',
  exported: 'експортиран',
  failed: 'неуспешен',
};

export const paymentMethodLabels = {
  cash: 'В брой',
  card: 'Карта',
  bank_transfer: 'Банков превод',
  unknown: 'Неизвестно',
};
