"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, farmApi } from "@/lib/farm";
import { evidenceLabels, type EvidenceStatus, type KnowledgeDocument } from "@/lib/mkulima";
import { useLanguage } from "../LanguageProvider";

/** Admin page: upload PDFs (with provenance) that Mkulima AI searches, and remove them. */
export function MkulimaKnowledge() {
  const { t } = useLanguage();
  const form = useRef<HTMLFormElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [documents, setDocuments] = useState<KnowledgeDocument[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    farmApi<KnowledgeDocument[]>("/mkulima/documents")
      .then(setDocuments)
      .catch((error) => {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) setDenied(true);
        else setMessage({ error: true, text: error instanceof Error ? error.message : "Could not load documents." });
      });
  }, []);
  useEffect(load, [load]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      // Extraction and embedding happen during the request; large PDFs take a while.
      const document = await farmApi<KnowledgeDocument>("/mkulima/documents", { method: "POST", body: new FormData(event.currentTarget), timeoutMs: 300_000 });
      form.current?.reset();
      setMessage({ error: false, text: `${t("Added", "Imeongezwa")}: ${document.title} (${document.pages} ${t("pages", "kurasa")}, ${document.chunk_count} ${t("passages", "vifungu")})` });
      load();
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(document: KnowledgeDocument) {
    if (!window.confirm(`${t("Remove", "Ondoa")} "${document.title}"? ${t("Mkulima AI will stop using it.", "Mkulima AI itaacha kuitumia.")}`)) return;
    try {
      await farmApi(`/mkulima/documents/${document.id}`, { method: "DELETE" });
      load();
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "Could not remove the document." });
    }
  }

  if (denied) {
    return <p className="account-page-feedback" role="alert">{t("Mkulima AI knowledge is managed by administrator accounts only.", "Maarifa ya Mkulima AI yanasimamiwa na wasimamizi pekee.")}</p>;
  }

  return (
    <div className="stack">
      <div className="page-intro">
        <div>
          <p className="eyebrow">{t("ADMINISTRATION", "USIMAMIZI")}</p>
          <h1>{t("Mkulima AI knowledge", "Maarifa ya Mkulima AI")}</h1>
          <p>{t("PDFs uploaded here are split into passages and searched by Mkulima AI to answer questions. Answers cite the document, page and evidence status you set.",
            "PDF zinazopakiwa hapa hugawanywa na kutafutwa na Mkulima AI kujibu maswali. Majibu yanataja hati, ukurasa na hali ya ushahidi uliyoweka.")}</p>
        </div>
      </div>

      <div>
        <button ref={addButton} className="button button-primary" type="button" aria-expanded={formOpen} aria-controls="mkulima-upload-form" disabled={busy} onClick={() => setFormOpen((open) => !open)}>
          {formOpen ? t("Close form", "Funga fomu") : t("Add a document", "Ongeza hati")}
        </button>
      </div>

      {message && <p role={message.error ? "alert" : "status"}>{t(message.text)}</p>}

      {formOpen && <form id="mkulima-upload-form" ref={form} className="farm-card form-grid" onSubmit={upload} aria-busy={busy}>
        <h2 className="form-grid-wide">{t("Add a document", "Ongeza hati")}</h2>
        <label className="field-label form-grid-wide">{t("PDF file", "Faili ya PDF")} <span className="field-hint">{t("Up to 15 MB and 300 pages. Scanned PDFs need text recognition first.", "Hadi MB 15 na kurasa 300.")}</span>
          <input className="field" type="file" name="file" accept="application/pdf,.pdf" required />
        </label>
        <label className="field-label">{t("Title", "Kichwa")}
          <input className="field" name="title" required minLength={2} maxLength={200} />
        </label>
        <label className="field-label">{t("Source / publisher", "Chanzo / mchapishaji")}
          <input className="field" name="source_name" required minLength={2} maxLength={200} />
        </label>
        <label className="field-label">{t("Date or period", "Tarehe au kipindi")}
          <input className="field" name="source_date" required minLength={4} maxLength={40} placeholder="2025-03" />
        </label>
        <label className="field-label">{t("Geographic coverage", "Eneo linalohusika")}
          <input className="field" name="coverage" required minLength={2} maxLength={200} placeholder={t("e.g. Nakuru County, or Kenya", "mf. Kaunti ya Nakuru")} />
        </label>
        <label className="field-label">{t("Evidence status", "Hali ya ushahidi")}
          <select className="field" name="evidence_status" required defaultValue="awaiting_validation">
            {(Object.entries(evidenceLabels) as [EvidenceStatus, [string, string]][]).map(([value, [en, sw]]) => (
              <option key={value} value={value}>{t(en, sw)}</option>
            ))}
          </select>
        </label>
        <div className="form-grid-wide flex flex-wrap gap-2">
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? t("Reading and indexing…", "Inasoma na kupanga…") : t("Upload", "Pakia")}</button>
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => { setFormOpen(false); addButton.current?.focus(); }}>{t("Cancel", "Ghairi")}</button>
        </div>
      </form>}

      <section className="farm-card">
        <h2>{t("Documents", "Hati")}</h2>
        {!documents ? <p role="status">{t("Loading…", "Inapakia…")}</p> : documents.length === 0 ? (
          <p className="muted-note">{t("No documents yet. Mkulima AI will say it has no information until you add some.", "Hakuna hati bado.")}</p>
        ) : (
          <div className="data-table-wrap" tabIndex={0} role="region" aria-label={t("Documents", "Hati")}>
            <table className="data-table">
              <thead>
                <tr><th>{t("Title", "Kichwa")}</th><th>{t("Source", "Chanzo")}</th><th>{t("Coverage", "Eneo")}</th><th>{t("Status", "Hali")}</th><th>{t("Pages", "Kurasa")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id}>
                    <td>{document.title}<small className="cell-sub">{document.filename}</small></td>
                    <td>{document.source_name}<small className="cell-sub">{document.source_date}</small></td>
                    <td>{document.coverage}</td>
                    <td>{t(...evidenceLabels[document.evidence_status])}</td>
                    <td>{document.pages}<small className="cell-sub">{document.chunk_count} {t("passages", "vifungu")}</small></td>
                    <td><button type="button" className="button button-secondary" onClick={() => void remove(document)}>{t("Remove", "Ondoa")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
