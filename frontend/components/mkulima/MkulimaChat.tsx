"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { farmApi } from "@/lib/farm";
import { evidenceLabels, type AskResponse, type ChatTurn } from "@/lib/mkulima";
import { useLanguage } from "../LanguageProvider";
import { Icon } from "../Icon";
import { MarkdownAnswer } from "./MarkdownAnswer";
import "./mkulima.css";

type Message = ChatTurn & { response?: AskResponse; failed?: boolean };

// The conversation lives in this browser tab only; the server keeps nothing.
const STORAGE_KEY = "mkulima-ai-chat";
const HISTORY_TURNS = 8;

function restoreChat(): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? (saved as Message[]) : [];
  } catch {
    return [];
  }
}

/** Floating Mkulima AI help assistant, answering from admin-uploaded knowledge PDFs. */
export function MkulimaChat() {
  const { t } = useLanguage();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Read lazily: the closed launcher renders the same with or without saved messages.
  const [messages, setMessages] = useState<Message[]>(restoreChat);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages)); } catch { /* Storage full or blocked. */ }
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  // Expert and assistant chat pages have their own composer at the bottom of the screen.
  if (pathname.startsWith("/chat")) return null;

  async function send(event?: { preventDefault(): void }) {
    event?.preventDefault();
    const question = draft.trim();
    if (question.length < 2 || busy) return;
    const history = messages.filter((message) => !message.failed).slice(-HISTORY_TURNS)
      .map(({ role, content }) => ({ role, content: content.slice(0, 4000) }));
    setMessages((current) => [...current, { role: "user", content: question }]);
    setDraft("");
    setBusy(true);
    try {
      const response = await farmApi<AskResponse>("/mkulima/ask", { method: "POST", body: { question, history }, timeoutMs: 90_000 });
      setMessages((current) => [...current, { role: "assistant", content: response.answer, response }]);
    } catch (error) {
      const content = error instanceof Error && error.name !== "TimeoutError" ? error.message : "Mkulima AI took too long to answer. Please try again.";
      setMessages((current) => [...current, { role: "assistant", content: t(content), failed: true }]);
    } finally {
      setBusy(false);
    }
  }

  function closeOnPhone() {
    if (window.matchMedia("(max-width: 639px)").matches) setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) void send(event);
  }

  if (!open) {
    return (
      <button type="button" className="mkulima-launcher" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="chat" size={22} />Mkulima AI
      </button>
    );
  }

  return (
    <section className="mkulima-panel" role="dialog" aria-modal="false" aria-labelledby="mkulima-title"
      onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <header className="mkulima-header">
        <Icon name="leaf" size={22} />
        <div>
          <h2 id="mkulima-title">Mkulima AI</h2>
          <p>{t("Answers from Duducare's knowledge documents", "Majibu kutoka kwa nyaraka za maarifa za Duducare")}</p>
        </div>
        {messages.length > 0 && (
          <button type="button" className="mkulima-icon-button" onClick={() => setMessages([])}
            aria-label={t("Start a new conversation", "Anza mazungumzo mapya")} title={t("New conversation", "Mazungumzo mapya")}>
            <Icon name="refresh" size={18} />
          </button>
        )}
        <button type="button" className="mkulima-icon-button" onClick={() => setOpen(false)} aria-label={t("Close Mkulima AI", "Funga Mkulima AI")}>×</button>
      </header>

      <div className="mkulima-messages" aria-live="polite">
        <p className="mkulima-bubble mkulima-assistant">
          {t("Hello! Ask me about farming topics covered in Duducare's documents. Tell me your county and season when it matters.",
            "Habari! Niulize kuhusu mada za kilimo zilizo kwenye nyaraka za Duducare. Niambie kaunti na msimu wako inapohitajika.")}
        </p>
        {messages.map((message, index) => (
          <div key={index} className={`mkulima-bubble ${message.role === "user" ? "mkulima-user" : message.failed ? "mkulima-error" : "mkulima-assistant"}`}>
            {message.role === "assistant" && !message.failed ? <MarkdownAnswer content={message.content} onNavigate={closeOnPhone} /> : message.content}
            {message.response && <AnswerDetails response={message.response} />}
          </div>
        ))}
        {busy && <LoadingIndicator />}
        <div ref={end} />
      </div>

      <form className="mkulima-composer" onSubmit={send}>
        <textarea id="mkulima-question" ref={input} rows={1} maxLength={1000} value={draft} disabled={busy}
          aria-label={t("Your question", "Swali lako")}
          placeholder={t("Ask a question…", "Uliza swali…")} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} />
        <button type="submit" className="mkulima-send" disabled={busy || draft.trim().length < 2} aria-label={t("Send", "Tuma")}>
          <Icon name="send" size={18} />
        </button>
      </form>
    </section>
  );
}

function LoadingIndicator() {
  const { t } = useLanguage();
  return (
    <p className="mkulima-bubble mkulima-assistant mkulima-loading" role="status">
      <span className="sr-only">{t("Thinking and searching the knowledge base…", "Inafikiri na kutafuta kwenye maarifa…")}</span>
      <span className="mkulima-loading-labels" aria-hidden="true">
        <span className="mkulima-loading-thinking">{t("Thinking", "Inafikiri")}<span className="mkulima-loading-dots">...</span></span>
        <span className="mkulima-loading-searching">{t("Searching the knowledge base", "Inatafuta kwenye maarifa")}<span className="mkulima-loading-dots">...</span></span>
      </span>
    </p>
  );
}

function AnswerDetails({ response }: { response: AskResponse }) {
  const { t } = useLanguage();
  const context = [response.location, response.season].filter(Boolean).join(" · ");
  return (
    <>
      {!response.found_in_knowledge && (
        <p className="mkulima-meta">{t("Not found in the knowledge base.", "Haikupatikana kwenye maarifa.")}</p>
      )}
      {context && <p className="mkulima-meta">{t("Using", "Inatumia")}: {context}. {t("Tell me if this is wrong.", "Niambie kama si sahihi.")}</p>}
      {response.sources.length > 0 && (
        <details className="mkulima-sources">
          <summary>{t("Sources", "Vyanzo")} ({response.sources.length})</summary>
          <ul>
            {response.sources.map((source) => {
              const [en, sw] = evidenceLabels[source.evidence_status];
              return (
                <li key={`${source.document_id}-${source.page}`}>
                  {source.title}, {t("p.", "uk.")} {source.page}
                  <span className={`mkulima-tag ${source.evidence_status === "verified" ? "" : "mkulima-tag-warn"}`}>{t(en, sw)}</span>
                  <br /><small>{source.source_name} · {source.source_date} · {source.coverage}</small>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </>
  );
}
