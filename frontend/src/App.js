import './App.css';
import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import AppShell from './components/AppShell';
import AuthPanel from './components/AuthPanel';
import PageMetadata from './components/PageMetadata';
import { useAuth } from './hooks/useAuth';
import { useDashboard } from './hooks/useDashboard';
import { initialDocumentFilters, useDocuments } from './hooks/useDocuments';
import { useHealth } from './hooks/useHealth';
import AdminPage from './pages/AdminPage';
import CompanyPage from './pages/CompanyPage';
import ContractDetailPage from './pages/ContractDetailPage';
import ContractsPage from './pages/ContractsPage';
import DashboardPage from './pages/DashboardPage';
import DocumentsPage from './pages/DocumentsPage';
import DocumentGroupPage from './pages/DocumentGroupPage';
import ExpenseControlPage from './pages/ExpenseControlPage';
import MarketingPage from './pages/MarketingPage';
import PublicDemoPage from './pages/PublicDemoPage';
import WorkspacePage from './pages/WorkspacePage';
import { login, register } from './services/authService';
import { getCompanyProfile, requestSubscriptionPlan, updateCompany } from './services/companyService';
import { extractContract, uploadContract } from './services/contractService';
import { approveDocument, extractDocument, saveDocumentReview, uploadDocument } from './services/documentService';
import { downloadDocumentExport, downloadMonthlyPdfReport } from './services/exportService';
import { getCurrentMonthValue } from './utils/date';
import { setFieldValue } from './utils/form';
import { documentGroups, getDocumentGroup } from './constants/labels';

function AuthenticatedApp({ auth, companyDraft, health, logout, saveAuth, updateCompanyDraft }) {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [documentKind, setDocumentKind] = useState('expense');
  const [automotiveDocumentType, setAutomotiveDocumentType] = useState('service_protocol');
  const [constructionDocumentType, setConstructionDocumentType] = useState('construction_estimate');
  const [dragActive, setDragActive] = useState(false);
  const [result, setResult] = useState(null);
  const [draft, setDraft] = useState(null);
  const [reportMonth, setReportMonth] = useState(getCurrentMonthValue);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState(auth.company?.plan || 'free');

  const handleError = useCallback((message) => {
    setError(message);
  }, []);

  const { dashboard, loadDashboard } = useDashboard(auth, handleError);
  const {
    documentFilters,
    documents,
    documentsError,
    loadDocuments,
    openDocument,
    setDocumentFilters,
  } = useDocuments(auth, handleError, 'expense');

  useEffect(() => {
    if (auth?.token) {
      loadDashboard();
      loadDocuments();
    }
  }, [auth?.token, loadDashboard, loadDocuments]);

  useEffect(() => {
    async function loadCompanyProfile() {
      try {
        const data = await getCompanyProfile(auth.token);
        saveAuth({ ...auth, ...data });
        setRequestedPlan(data.company?.plan || auth.company?.plan || 'free');
      } catch (requestError) {
        setError(requestError.message);
      }
    }

    if (auth?.token) {
      loadCompanyProfile();
    }
    // Профилът се презарежда само при нов token, за да не правим loop след saveAuth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token]);

  function resetMessages() {
    setError('');
    setNotice('');
  }

  function logoutAndReset() {
    logout();
    setResult(null);
    setDraft(null);
    resetMessages();
  }

  function updateDraft(path, value) {
    setDraft((currentDraft) => setFieldValue(currentDraft, path, value));
  }

  async function refreshBusinessData(filters) {
    await Promise.all([
      loadDashboard(),
      loadDocuments(filters),
    ]);
  }

  async function handleCompanySave() {
    if (!companyDraft) return;

    setSaving(true);
    resetMessages();

    try {
      const data = await updateCompany({
        name: companyDraft.name,
        tax_id: companyDraft.tax_id,
        vat_id: companyDraft.vat_id,
        address: companyDraft.address,
      }, auth.token);
      saveAuth({ ...auth, company: data.company });
      setNotice('Фирменият профил е запазен.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSubscriptionRequest(plan) {
    setSaving(true);
    resetMessages();

    try {
      const data = await requestSubscriptionPlan({ plan }, auth.token);
      saveAuth({ ...auth, pending_subscription_request: data.subscription_request });
      setNotice('Заявката за абонамент е изпратена успешно.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (dashboard?.usage?.limitReached) {
      setError('Достигнат е месечният лимит за OCR документи. Заяви по-висок план, за да качваш още.');
      return;
    }

    if (!file) {
      setError('Избери PDF, DOCX, JPG, PNG или WebP документ.');
      return;
    }

    setLoading(true);
    resetMessages();
    setResult(null);
    setDraft(null);

    try {
      const data = documentKind === 'contract'
        ? await extractContract(file, auth.token)
        : await extractDocument(file, auth.token, documentKind === 'automotive'
          ? automotiveDocumentType
          : documentKind === 'construction' ? constructionDocumentType : undefined);
      setResult(data);
      setDraft(data.data);
      setNotice(documentKind === 'contract'
        ? 'Договорът е качен, разпознат и записан.'
        : documentKind === 'automotive'
          ? 'Автосервизният документ е разпознат. Провери данните и одобри документа.'
          : documentKind === 'construction'
            ? 'Строителният документ е разпознат. Провери позициите и сроковете.'
          : 'Данните са извлечени. Прегледай и одобри документа.');
      navigate('/workspace');
      refreshBusinessData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadOnly() {
    if (dashboard?.usage?.limitReached) {
      setError('Достигнат е месечният лимит за документи. Заяви по-висок план, за да качваш още.');
      return;
    }

    if (!file) {
      setError('Избери PDF, DOCX, JPG, PNG или WebP документ.');
      return;
    }

    setLoading(true);
    resetMessages();
    setResult(null);
    setDraft(null);

    try {
      const data = documentKind === 'contract'
        ? await uploadContract(file, auth.token)
        : await uploadDocument(file, auth.token, documentKind === 'automotive'
          ? automotiveDocumentType
          : documentKind === 'construction' ? constructionDocumentType : undefined);
      setResult(data);
      setNotice(documentKind === 'contract'
        ? 'Договорът е качен със статус uploaded.'
        : 'Документът е качен със статус uploaded.');
      navigate('/workspace');
      refreshBusinessData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  function handleDragOver(event) {
    event.preventDefault();
    setDragActive(true);
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragActive(false);
    setFile(event.dataTransfer.files?.[0] || null);
  }

  async function handleOpenDocument(documentId) {
    resetMessages();
    const data = await openDocument(documentId);
    if (!data) return false;

    setResult(data);
    setDraft(data.data);
    const type = data.document_type || data.data?.documentType;
    const kind = getDocumentGroup(type);
    setDocumentKind(kind);
    if (kind === 'automotive') setAutomotiveDocumentType(type);
    if (kind === 'construction') setConstructionDocumentType(type);
    setFile(null);
    navigate('/workspace');
    return true;
  }

  function handleCreateGroupDocument(kind) {
    setDocumentKind(kind);
    if (kind === 'automotive') setAutomotiveDocumentType('service_protocol');
    if (kind === 'construction') setConstructionDocumentType('construction_estimate');
    setFile(null);
    setResult(null);
    setDraft(null);
    resetMessages();
    navigate('/workspace');
  }

  function handleDocumentKindChange(kind) {
    if (kind === documentKind) return;
    setDocumentKind(kind);
    setResult(null);
    setDraft(null);
    resetMessages();
    if (kind !== 'contract' && file?.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') setFile(null);
  }

  async function handleSaveReview() {
    if (!result?.id || !draft) return;

    setSaving(true);
    resetMessages();

    try {
      const data = await saveDocumentReview(result.id, draft, auth.token);
      setResult(data);
      setDraft(data.data);
      setNotice('Документът е запазен. Ще го намериш в списъка със статус „за преглед“ и можеш да го довършиш по-късно.');
      refreshBusinessData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleApproveDocument({ confirmLowConfidence = false } = {}) {
    if (!result?.id || !draft) return;

    setSaving(true);
    resetMessages();

    try {
      const data = await approveDocument(result.id, draft, auth.token, confirmLowConfidence);
      setResult(data);
      setDraft(data.data);
      setNotice('Документът е одобрен.');
      refreshBusinessData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadExport(type) {
    if (!result?.id) {
      setError('Първо извлечи документ.');
      return;
    }

    if (result.status !== 'approved' && result.status !== 'exported') {
      setError('Документът трябва да бъде одобрен преди експорт.');
      return;
    }

    try {
      await downloadDocumentExport(result.id, type, auth.token);
      refreshBusinessData();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function handleDownloadMonthlyPdfReport() {
    if (!reportMonth) {
      setError('Избери месец за PDF отчета.');
      return;
    }

    try {
      await downloadMonthlyPdfReport(reportMonth, auth.token);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function handleClearFilters(clearedFilters = initialDocumentFilters) {
    setDocumentFilters(clearedFilters);
    loadDocuments(clearedFilters);
  }

  return (
    <Routes>
      <Route element={<AppShell auth={auth} health={health} onLogout={logoutAndReset} />}>
        <Route index element={<DashboardPage dashboard={dashboard} onRefresh={loadDashboard} />} />
        <Route
          path="expense-control"
          element={['owner', 'accountant'].includes(auth.membership?.role)
            ? <ExpenseControlPage auth={auth} onOpenDocument={handleOpenDocument} />
            : <Navigate to="/" replace />}
        />
        <Route
          path="documents/automotive"
          element={<DocumentGroupPage key="automotive" auth={auth} documentGroup="automotive" onOpenDocument={handleOpenDocument} onCreate={() => handleCreateGroupDocument('automotive')} />}
        />
        <Route
          path="documents/construction"
          element={<DocumentGroupPage key="construction" auth={auth} documentGroup="construction" onOpenDocument={handleOpenDocument} onCreate={() => handleCreateGroupDocument('construction')} />}
        />
        <Route
          path="documents"
          element={(
            <DocumentsPage
              documentFilters={documentFilters}
              documents={documents}
              error={documentsError}
              documentTypes={documentGroups.expense.types}
              documentGroup="expense"
              onClearFilters={handleClearFilters}
              onDownloadMonthlyPdfReport={handleDownloadMonthlyPdfReport}
              onFilterChange={setDocumentFilters}
              onOpenDocument={handleOpenDocument}
              onRefresh={() => loadDocuments()}
              reportMonth={reportMonth}
              setReportMonth={setReportMonth}
            />
          )}
        />
        <Route
          path="contracts"
          element={(
            <ContractsPage
              auth={auth}
              onRefreshDashboard={loadDashboard}
              usage={dashboard?.usage}
            />
          )}
        />
        <Route path="contracts/:id" element={<ContractDetailPage auth={auth} />} />
        <Route
          path="workspace"
          element={(
            <WorkspacePage
              dragActive={dragActive}
              documentKind={documentKind}
              automotiveDocumentType={automotiveDocumentType}
              constructionDocumentType={constructionDocumentType}
              draft={draft}
              error={error}
              file={file}
              loading={loading}
              notice={notice}
              onApprove={handleApproveDocument}
              onDownloadExport={handleDownloadExport}
              onDocumentKindChange={handleDocumentKindChange}
              onAutomotiveDocumentTypeChange={setAutomotiveDocumentType}
              onConstructionDocumentTypeChange={setConstructionDocumentType}
              onDragLeave={() => setDragActive(false)}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onFileChange={setFile}
              onSaveReview={handleSaveReview}
              onSubmit={handleSubmit}
              onUpdateDraft={updateDraft}
              onUploadOnly={handleUploadOnly}
              result={result}
              saving={saving}
              token={auth.token}
              usage={dashboard?.usage}
            />
          )}
        />
        <Route
          path="company"
          element={(
            <CompanyPage
              auth={auth}
              companyDraft={companyDraft}
              onRequestSubscription={handleSubscriptionRequest}
              onSave={handleCompanySave}
              onUpdate={updateCompanyDraft}
              requestedPlan={requestedPlan}
              saving={saving}
              setRequestedPlan={setRequestedPlan}
            />
          )}
        />
        <Route
          path="admin"
          element={auth.user?.is_admin ? <AdminPage auth={auth} /> : <Navigate to="/" replace />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function LoginPage({ authForm, authMode, error, loading, notice, onAuthFormChange, onAuthModeChange, onSubmit, health }) {
  return (
    <main className="login-page">
      <PageMetadata
        canonicalPath="/login"
        description="Вход и регистрация в OCR Finance за обработка на фактури и касови бележки."
        noIndex
        title="Вход | OCR Finance"
      />
      <section className="login-hero">
        <div className="brand">
          <div className="brand-mark">O</div>
          <div>
            <strong>OCR Finance</strong>
            <span>Invoice intelligence</span>
          </div>
        </div>
        <h1>Премиум OCR платформа за фактури и касови бележки</h1>
        <p>Извличане, преглед, контрол, отчети и бизнес табло в един подреден работен процес.</p>
        <div className="feedback-card">
          <span>Обратна връзка</span>
          <a href="mailto:pointsmart909@gmail.com">pointsmart909@gmail.com</a>
        </div>
        <div className={health?.ok ? 'status ok' : 'status'}>
          {health === null ? 'Проверка на връзката…' : health?.ok ? `Backend активен: ${health.model}` : 'Backend не е активен'}
        </div>
      </section>
      <AuthPanel
        authForm={authForm}
        authMode={authMode}
        error={error}
        loading={loading}
        notice={notice}
        onAuthFormChange={onAuthFormChange}
        onAuthModeChange={onAuthModeChange}
        onSubmit={onSubmit}
      />
    </main>
  );
}

function AppContent() {
  const [searchParams] = useSearchParams();
  const health = useHealth();
  const {
    auth,
    companyDraft,
    logout,
    saveAuth,
    updateCompanyDraft,
  } = useAuth();
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', company_name: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  function resetMessages() {
    setError('');
    setNotice('');
  }

  useEffect(() => {
    if (searchParams.get('mode') === 'register') {
      setAuthMode('register');
    }
  }, [searchParams]);

  async function handleAuthSubmit(event) {
    event.preventDefault();
    setLoading(true);
    resetMessages();

    try {
      const data = authMode === 'register'
        ? await register(authForm)
        : await login(authForm);

      saveAuth(data);
      setNotice(authMode === 'register' ? 'Регистрацията е успешна.' : 'Успешен вход.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  if (!auth) {
    return (
      <Routes>
        <Route index element={<Navigate to="/ocr-fakturi-kasovi-belezhki" replace />} />
        <Route path="ocr-fakturi-kasovi-belezhki" element={<MarketingPage />} />
        <Route path="demo" element={<PublicDemoPage />} />
        <Route
          path="login"
          element={(
            <LoginPage
              authForm={authForm}
              authMode={authMode}
              error={error}
              health={health}
              loading={loading}
              notice={notice}
              onAuthFormChange={setAuthForm}
              onAuthModeChange={setAuthMode}
              onSubmit={handleAuthSubmit}
            />
          )}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  return (
    <AuthenticatedApp
      auth={auth}
      companyDraft={companyDraft}
      health={health}
      logout={logout}
      saveAuth={saveAuth}
      updateCompanyDraft={updateCompanyDraft}
    />
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

export default App;
