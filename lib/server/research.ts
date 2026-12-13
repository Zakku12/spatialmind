import { createOpenAI } from "@ai-sdk/openai";
import { embed, embedMany } from "ai";

export type Excerpt = { body: string; page: number | null };
export type ResearchSource = { id: string; title: string; excerpts: Excerpt[] };
export type ContextRow = { source_id: string; title: string | null; kind: string; body: string | null; page: number | null };

export const provider = () => createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
export const hasModel = () => Boolean(process.env.OPENAI_API_KEY);
const embeddingModel = () => provider().embedding("text-embedding-3-small");

export async function embedExcerpts(excerpts: Excerpt[], signal: AbortSignal) {
  const { embeddings } = await embedMany({
    model: embeddingModel(), values: excerpts.map((excerpt) => excerpt.body), abortSignal: signal, maxRetries: 1,
  });
  return embeddings;
}

export async function embedQuery(prompt: string, signal: AbortSignal) {
  const { embedding } = await embed({ model: embeddingModel(), value: prompt, abortSignal: signal, maxRetries: 1 });
  return JSON.stringify(embedding);
}

export function chunkPage(body: string, page: number): Excerpt[] {
  const words = body.replaceAll("\u0000", "").trim().split(/\s+/).filter(Boolean)
    .flatMap((word) => word.match(/.{1,500}/gu) ?? []);
  const chunks: Excerpt[] = [];
  let start = 0;
  while (start < words.length) {
    let end = start;
    let length = 0;
    while (end < words.length && length + words[end].length <= 1_100) {
      length += words[end].length + 1;
      end++;
    }
    chunks.push({ page, body: words.slice(start, end).join(" ") });
    if (end === words.length) break;
    start = Math.max(start + 1, end - Math.min(18, Math.floor((end - start) / 4)));
  }
  return chunks;
}

export function sourcesFromRows(rows: ContextRow[]) {
  const sources = new Map<string, ResearchSource>();
  for (const row of rows) {
    const source = sources.get(row.source_id) ?? { id: row.source_id, title: row.title || "Untitled source", excerpts: [] };
    if (row.body?.trim()) source.excerpts.push({ body: row.body.trim(), page: row.page });
    sources.set(row.source_id, source);
  }
  return Array.from(sources.values());
}

export function sampleAnswer(prompt: string, sources: ResearchSource[]) {
  const terms = new Set(prompt.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const safeHeading = (title: string) => title.replace(/[\r\n#*_[\]<>]/g, " ").trim();
  const picks = sources.filter((source) => source.excerpts.length).map((source, i) => {
    const sentences = source.excerpts.flatMap((excerpt) => excerpt.body.split(/(?<=[.!?])\s+|\n+/)
      .map((text) => ({ text: text.trim(), page: excerpt.page }))).filter(({ text }) => text.length > 30);
    const score = (text: string) => (text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((word) => terms.has(word)).length;
    const best = sentences.sort((a, b) => score(b.text) - score(a.text))[0]
      ?? { text: source.excerpts[0].body, page: source.excerpts[0].page };
    return `### [${i + 1}] ${safeHeading(source.title)}${best.page ? ` · page ${best.page}` : ""}\n\n> ${best.text.replace(/\s+/g, " ").slice(0, 390)}`;
  });
  return [
    "## Connected source excerpts",
    "Local preview selected passages from your connected cards. Compare these excerpts to draft your synthesis.",
    ...picks,
  ].join("\n\n");
}

export function previewStream(answer: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const pieces = Array.from(answer);
  let cursor = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (signal.aborted || cursor >= pieces.length) {
        controller.close();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 18));
      if (signal.aborted) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(pieces.slice(cursor, cursor + 24).join("")));
      cursor += 24;
    },
  });
}
