/** Mirrors backend/app/mkulima/models.py. */
export type EvidenceStatus = "verified" | "simulated" | "awaiting_validation";

export type KnowledgeDocument = {
  id: number;
  title: string;
  filename: string;
  source_name: string;
  source_date: string;
  coverage: string;
  evidence_status: EvidenceStatus;
  pages: number;
  chunk_count: number;
  created_at: string;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type AnswerSource = Omit<KnowledgeDocument, "id" | "filename" | "pages" | "chunk_count" | "created_at"> & {
  document_id: number;
  page: number;
};

export type AskResponse = {
  answer: string;
  found_in_knowledge: boolean;
  sources: AnswerSource[];
  location: string | null;
  season: string | null;
  disclaimer: string;
};

export const evidenceLabels: Record<EvidenceStatus, [string, string]> = {
  verified: ["Verified", "Imethibitishwa"],
  simulated: ["Simulated", "Mfano"],
  awaiting_validation: ["Awaiting validation", "Inasubiri uthibitisho"],
};
