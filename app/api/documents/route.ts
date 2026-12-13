import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { cloudEnabled } from "@/lib/supabase/config";
import { problem, sameOrigin, signedIn } from "@/lib/server/http";
import { chunkPage, embedExcerpts, hasModel } from "@/lib/server/research";

export const runtime = "nodejs";
export const maxDuration = 45;
const maxBytes = 4 * 1024 * 1024;
const maxPages = 80;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  if (Number(request.headers.get("content-length")) > maxBytes + 32_768) return problem("Use a PDF under 4 MiB.", 413);
  const session = await signedIn();
  if (cloudEnabled && !session) return problem("Sign in to import PDFs to this board.", 401);
  const data = await request.formData().catch(() => null);
  if (!data) return problem("Choose a PDF file.");
  const file = data.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf")) return problem("Choose a PDF file.");
  if (!file.size || file.size > maxBytes) return problem("Use a PDF under 4 MiB.", 413);

  const scope = z.object({ boardId: z.uuid(), nodeId: z.uuid() }).safeParse({
    boardId: data.get("boardId"), nodeId: data.get("nodeId"),
  });
  if (session) {
    if (!scope.success) return problem("Choose a PDF card on a saved board.");
    const { data: board } = await session.db.from("boards").select("owner_id,graph").eq("id", scope.data.boardId).maybeSingle();
    const member = board?.owner_id === session.user.id ? null : await session.db.from("board_members")
      .select("role").eq("board_id", scope.data.boardId).eq("user_id", session.user.id).maybeSingle();
    if (!board || (board.owner_id !== session.user.id && member?.data?.role !== "editor")) return problem("Board edit access required.", 403);
    if (!board.graph?.nodes?.some((node: { id: string; type: string }) => node.id === scope.data.nodeId && node.type === "pdf")) {
      return problem("Save the PDF card before importing a document.", 409);
    }
    const quota = await session.db.rpc("consume_research_quota", { p_board: scope.data.boardId, p_action: "pdf" });
    if (quota.error) return problem("Could not verify import access.", 503);
    if (!quota.data) return problem("PDF import limit reached for this hour.", 429);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return problem("The file does not have a valid PDF header.");

  let pages: number;
  let excerpts;
  let document: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    document = await getDocumentProxy(bytes, { maxImageSize: 16_777_216 });
    pages = document.numPages;
    if (pages > maxPages) return problem("Use a PDF with at most 80 pages.", 413);
    const { text } = await extractText(document, { mergePages: false });
    excerpts = text.flatMap((page, index) => chunkPage(page, index + 1));
    if (!excerpts.length) return problem("This PDF has no selectable text. Use a text-based or OCR-processed copy.", 422);
    if (excerpts.length > 160) return problem("This PDF has too much text to index at once. Split it into shorter files.", 413);
  } catch {
    return problem("Could not read this PDF. Check whether it is damaged or password protected.", 422);
  } finally {
    await document?.loadingTask.destroy().catch(() => {});
  }

  const fileName = file.name.slice(0, 180);
  if (!session || !scope.success) {
    return Response.json({ fileName, pages, body: excerpts.map(({ body }) => body).join("\n\n").slice(0, 20_000), indexed: false });
  }

  try {
    const embeddings = hasModel() ? await embedExcerpts(excerpts, request.signal) : null;
    const documentId = crypto.randomUUID();
    const { error } = await session.db.rpc("index_board_document", {
      p_board: scope.data.boardId, p_node: scope.data.nodeId, p_document: documentId,
      p_chunks: excerpts.map((excerpt, index) => ({ ...excerpt, embedding: embeddings ? JSON.stringify(embeddings[index]) : null })),
    });
    if (error) return problem("Could not store the document on this board.", 503);
    return Response.json({ fileName, pages, documentId, body: excerpts[0].body, indexed: !!embeddings });
  } catch {
    return problem("The embedding service could not index this PDF. Please try again.", 502);
  }
}
