import DocumentsPanel from '../components/DocumentsPanel';

function DocumentsPage(props) {
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Документооборот</p>
          <h2>Списък и филтриране</h2>
          <p>Преглеждай, филтрирай и отваряй документи за корекция или експорт.</p>
        </div>
      </section>
      {props.error && <p className="error" role="alert">{props.error}</p>}
      <DocumentsPanel {...props} />
    </>
  );
}

export default DocumentsPage;

