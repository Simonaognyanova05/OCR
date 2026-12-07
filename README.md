# OCR Finance

MVP приложение за OCR обработка на фактури и касови бележки.

Потребителят качва PDF/JPG/PNG документ, системата извлича счетоводни данни с AI, документът минава през човешка проверка, записва се в MongoDB и може да се експортира към Excel/PDF.

За автосервизи работният плот приема сервизни протоколи, приемо-предавателни протоколи и гаранционни карти. OCR извлича VIN, регистрационен номер, клиент, километри, ремонти и части. Данните се преглеждат и одобряват по същия процес като останалите документи.

За строителни екипи работният плот приема количествено-стойностни сметки, актове, оферти и протоколи. OCR извлича материали, количества, мерни единици, цени и срокове, включително начални/крайни и междинни дати, когато са посочени.

В менюто има отделни раздели **Фактури и бележки** (`/documents`),
**Автосервиз** (`/documents/automotive`) и **Строителство** (`/documents/construction`).
Всеки запазва познатото оформление, но зарежда само своята група и показва собствени филтри и колони.
Неразпознатите качвания остават във входящия списък за фактури/бележки до
класифициране. Бутонът за добавяне отваря „Сканирай“ с избраната група.
За локална разработка използвай `npm run backend:dev`, за да се презареждат
новите backend филтри автоматично. UI отхвърля отговори с грешна/непотвърдена
категория вместо да показва смесени документи от стар backend процес.

Полетата са разделени по категории:
- **Фактури и бележки:** доставчик, получател, суми, ДДС, валута и счетоводна категория.
- **Автосервиз:** VIN, регистрационен номер, клиент и километри; при преглед — ремонти и части.
- **Строителство:** начална/крайна дата и продължителност; при преглед — материали, позиции и междинни срокове. Филтрите за работа по период използват начална/крайна дата, отделно от датата на документа.
Дата на документа, статус и подтип са общи. Скритите полета от друга категория не
се изпращат към API. При отваряне на запис работният плот избира неговата категория
и подтип; смяната на категорията премахва предишния резултат от формата за преглед.

## Структура

```text
backend/   Express API, MongoDB, OpenAI extraction, exports, PDF -> image converter
frontend/  React приложение, създадено с npx create-react-app
```

Backend-ът е CommonJS и е разделен на:

```text
backend/src/config/
backend/src/controllers/
backend/src/middleware/
backend/src/models/
backend/src/routes/
backend/src/services/
backend/src/utils/
```

Frontend-ът е разделен на:

```text
frontend/src/components/
frontend/src/hooks/
frontend/src/pages/
frontend/src/services/
frontend/src/utils/
frontend/src/config/
frontend/src/constants/
```

## Локално стартиране

Създай `backend/.env` ръчно и добави:

```env
OPENAI_API_KEY=your_openai_key
OPENAI_MODEL=gpt-5.4-mini
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/ocr-finance?retryWrites=true&w=majority&appName=Cluster0
AUTH_SECRET=change-this-secret
PORT=3000
PYTHON_COMMAND=py
PDF_RENDER_DPI=200
PDF_MAX_PAGES=20
```

Стартиране:

```bash
npm install --prefix backend
npm install --prefix frontend
npm run backend:start
npm run frontend:dev
```

Frontend-ът по подразбиране прави заявки към:

```text
http://localhost:3000
```

Ако искаш друг backend URL, създай `frontend/.env`:

```env
REACT_APP_API_URL=http://localhost:3000
```

## Render deploy

Проектът има `render.yaml`, който подготвя два service-а:

- `ocr-finance-backend`
- `ocr-finance-frontend`

В Render избери:

```text
New + -> Blueprint
```

и свържи GitHub repo-то.

### Backend env vars в Render

Добави стойности за:

```text
OPENAI_API_KEY
MONGODB_URI
CORS_ORIGINS
```

`AUTH_SECRET` се генерира автоматично от Render blueprint-а.

Пример за `CORS_ORIGINS`:

```text
https://ocr-finance-frontend.onrender.com
```

Ако имаш повече от един origin:

```text
https://ocr-finance-frontend.onrender.com,http://localhost:3001
```

### Frontend env vars в Render

Добави:

```text
REACT_APP_API_URL=https://ocr-finance-backend.onrender.com
```

След промяна на `REACT_APP_API_URL` трябва нов deploy/build на frontend-а.

PDF обработката приема до `PDF_MAX_PAGES` страници (по подразбиране 20) и изпраща
всички страници към OCR. По-дългите файлове се отхвърлят с ясно съобщение, вместо
да се отрязват и да се губят крайните суми от последната страница. При съществуващ
deploy провери дали environment настройката не е останала `PDF_MAX_PAGES=5`.
Дългите фактури се извличат последователно на групи до 5 страници. Редовете се
събират без обединяване на варианти. Заглавните данни и крайните суми се прочитат
отделно от първата и последната страница. Това може да отнеме повече
време, но запазва редовете при многостранични фактури.
Когато PDF-ът има вграден текст, той се подава като допълнителен източник заедно с
изображенията, за по-точно четене на гъсти таблици. Самостоятелен символ `$` не е
доказателство за USD — неясната валута остава за човешка проверка.

Когато пълният вграден текст съдържа `SUB TOTAL`, `SHIPPING` и `TOTAL`, всички
разпознати редове са с изрична ставка 0%, броят им съвпада с видимите ставки и
сумите се съгласуват точно, системата извежда нетната сума с доставката и ДДС 0.
Основанието се показва в прегледа. При липсващи или противоречиви доказателства
стойностите остават за проверка. За документ само със символ `$` избери изрично
валутата в полето **Валута**; USD не се задава по подразбиране за всеки доларов документ.

## MongoDB Atlas

В Atlas провери:

- `Database Access` има потребител с правилна парола.
- `Network Access` допуска Render.
- За бърз MVP тест може временно да добавиш `0.0.0.0/0`.
- URI-то трябва да съдържа име на база, например `/ocr-finance`.

## Важна production бележка

Render filesystem-ът не е постоянен storage. За production файловете от `uploads/` и `outputs/` трябва да се преместят към S3, Cloudinary или друг object storage.

За MVP deploy е достатъчно, но при restart/redeploy качените файлове може да се изгубят.

## Production release runbook

Before deploying:

1. Run all backend tests, all frontend tests, the frontend production build, and both dependency audits.
2. Deploy only from a reviewed, clean, committed branch. Record the commit SHA.
3. Set OPENAI_API_KEY, MONGODB_URI, and the exact CORS_ORIGINS in Render.
4. Set frontend REACT_APP_API_URL and REACT_APP_SITE_URL, then rebuild the static service.
5. Confirm Render generated strong AUTH_SECRET and DATA_ENCRYPTION_KEY; back them up securely because changing the encryption key makes encrypted OCR fields unreadable.
6. Restrict MongoDB Atlas network access and use a least-privilege application user. Enable automated backups and perform a restore test.
7. Confirm the private Render disk is mounted at /var/data, then monitor disk usage. Uploaded source files expire after the configured retention period.
8. Verify ClamAV starts with a current signature database and that an unavailable scanner makes uploads fail closed.
9. Smoke-test registration, login, public demo, authenticated upload, OCR, review, approval, protected preview, exports, dashboard, contracts, and cross-company denial.
10. Configure external uptime/error alerts for /health and backend 5xx responses.

Rollback:

1. In Render, redeploy the previously recorded healthy commit for both services.
2. Do not rotate DATA_ENCRYPTION_KEY during an application rollback.
3. If a database change is ever introduced, take an Atlas snapshot first and document its compatible application versions.
4. After rollback, verify /health, login, protected file access, and one non-destructive document read.

## Контрол на разходите

Новият модул е на `/expense-control` и е достъпен за `owner` и `accountant`.
Избери месец от навигацията **Контрол на разходите**. Анализът се обновява от
одобрените/експортираните документи при отваряне или с **Обнови анализа** и използва
дата на документа, а не дата на качване. Историята обхваща избрания месец и
предходните 12 месеца. Няма допълнителни заявки към AI за този анализ.

При първо отваряне, ако текущият месец няма документи, страницата избира най-новия
месец с одобрени документи; ако няма одобрени, предлага най-новия месец с налични
документи. Ръчно избраният месец се запазва. Секцията **Документи за периода** и
списъкът **Месеци с документи** показват къде има данни и кои записи чакат одобрение.
Самото OCR разпознаване не е одобрение — отвори документа и натисни **Одобри документа**.
Броят налични/чакащи документи е отделен от броя проверени документи и финансовите
суми. Един проверен документ може да има нула сигнали: ценовото сравнение изисква
по-ранна сравнима покупка. Документи без валидна дата се показват отделно.

### Сигнали

- **Възможен дубликат:** еднакви доставчик, тип, номер, дата, валута и сума.
  Различни номера също могат да породят сигнал, когато фактурите имат еднакви
  дата, доставчик, валута, сума и всички редове с количества и цени.
- **Поскъпване:** нетната единична цена е поне с 15% над медианата на последните
  до три по-ранни документа за същия доставчик, артикул, мерна единица и валута.
  Прогнозният ефект трябва да е поне 5 единици от валутата и се изчислява като
  разлика в единичната цена × текущото количество.
- **Честота:** по една фактура за същите артикули/количества във всеки от
  предходните три месеца, но повече от една в избрания месец.
- **Фактура след договор:** дата след края на договор без автоматично подновяване,
  с точно съвпадащи страни и валута и без намерен действащ договор.

Всеки сигнал показва конкретните документи и използваните редове/стойности.
**Потвърди отклонението**, **Отхвърли сигнала** и **Върни за проверка** запазват
решение и бележка за фирмата. Решенията се запазват при повторен анализ на същите
доказателства; промяна на доказателствата поражда нов сигнал за проверка.

### История на цените и ДДС

OCR редовете вече съдържат допълнителни полета `unit`, `priceBasis`
(`net`, `gross`, `unknown`) и `vatRate` (процент или `null`). Те се редактират в
**Редове и ценова база за финансов контрол** при преглед на документа.

За ценово сравнение са необходими ясна мерна единица, положителни количество и
цена, съвпадение на количество × цена със стойността на реда и известна ДДС база.
Цена с ДДС се нормализира само при изрична ставка за реда. Непълните стари редове
остават видими в историята; не им се измислят единици или ставки. При редакция на
стар документ запази корекциите и го одобри отново, за да участва в анализа.

### Месечен отчет и финансов ефект

**Месечен PDF отчет** включва броя проверени документи, сигналите, решенията,
прогнозния ефект по валути и доказателствата. Сумите са без ДДС. Отхвърлените
сигнали не участват в общия ефект. За припокриващи се сигнали по една фактура се
отчита най-големият ефект до нетната ѝ стойност; различните ценови редове първо се
сумират. Потвърдено отклонение не означава възстановени средства.

Модулът не твърди, че е извършено плащане или че абонамент не се използва.
Падежи, банково съгласуване и проверка за реално двойно плащане изискват отделни
данни за задължения и банкови транзакции. Договорните сигнали са за преглед на
AI-извлечени данни, включително анекси и периоди на доставка.

### API и съвместимост

Всички endpoints изискват Bearer автентикация и роля `owner`/`accountant`:

```text
GET /api/expense-control?month=YYYY-MM&status=&type=&page=1&limit=20
GET /api/expense-control/prices?month=YYYY-MM&supplier=&item=&page=1&limit=20
PUT /api/expense-control/decisions/:fingerprint
    { "month": "YYYY-MM", "status": "open|confirmed|dismissed", "note": "..." }
GET /api/expense-control/report/pdf?month=YYYY-MM
```

Страниците са до 100 резултата; анализът не връща частични финансови обобщения
над 10 000 документа, 1 000 договора или 50 000 реда. Отчетите отразяват текущите
източници по месец на документа, а не неизменим архив на откриванията.

Не са нужни нови environment variables или миграция на документите. Решенията
се съхраняват в новия модел `ExpenseControlDecision`, с уникален индекс по фирма,
месец и отпечатък на доказателствата. Данните на старите документи са съвместими.

Проверки:

```bash
npm run test:backend
npm run test:frontend
npm run frontend:build
```
