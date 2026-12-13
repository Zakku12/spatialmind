import { z } from "zod";
import { emptyGraph, graphSchema, titleSchema } from "@/lib/board";
import { sampleGraph } from "@/lib/sample";
import { limitedJson, problem, sameOrigin, signedIn } from "@/lib/server/http";

const boardId = z.uuid();
const listColumns = "id,title,revision,updated_at,owner_id";
const saveSchema = z.object({ id: boardId, title: titleSchema, revision: z.number().int().nonnegative(), graph: graphSchema });
const inviteSchema = z.object({ id: boardId, email: z.email().max(254), role: z.enum(["editor", "reader", "remove"]) });

export async function GET(request: Request) {
  const session = await signedIn();
  if (!session) return problem("Sign in to open your cloud boards.", 401);
  const { db, user } = session;
  const id = new URL(request.url).searchParams.get("id");
  if (id && !boardId.safeParse(id).success) return problem("Invalid board.");

  const memberships = await db.from("board_members").select("board_id,role").eq("user_id", user.id);
  if (memberships.error) return problem("Could not load board memberships.", 503);
  const roles = new Map(memberships.data.map(({ board_id, role }) => [board_id, role]));

  if (id) {
    const query = await db.from("boards").select(`${listColumns},graph`).eq("id", id).maybeSingle();
    if (query.error) return problem("Could not open this board.", 503);
    if (!query.data) return problem("This board is unavailable.", 404);
    return Response.json({ ...query.data, role: query.data.owner_id === user.id ? "owner" : roles.get(id) ?? "reader" });
  }
  const query = await db.from("boards").select(listColumns).order("updated_at", { ascending: false });
  if (query.error) return problem("Could not load your boards.", 503);
  return Response.json(query.data.map((board) => ({
    ...board, role: board.owner_id === user.id ? "owner" : roles.get(board.id) ?? "reader",
  })));
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  const session = await signedIn();
  if (!session) return problem("Sign in to create a board.", 401);
  const parsed = z.object({ title: titleSchema, sample: z.boolean().optional(), graph: graphSchema.optional() })
    .safeParse(await limitedJson(request, 1_300_000));
  if (!parsed.success) return problem("Enter a title and use up to 100 cards and 400 connections.");

  const { title, sample, graph } = parsed.data;
  const copy = graph && {
    ...graph,
    nodes: graph.nodes.map((node) => node.data.documentId
      ? { ...node, data: { ...node.data, documentId: undefined, pages: undefined, fileName: undefined, body: "" } }
      : node),
  };
  const { data, error } = await session.db.from("boards").insert({ title, graph: copy ?? (sample ? sampleGraph : emptyGraph) })
    .select(`${listColumns},graph`).single();
  if (error) return problem("Could not create the board.", 503);
  return Response.json({ ...data, role: "owner" }, { status: 201 });
}

export async function PUT(request: Request) {
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  const session = await signedIn();
  if (!session) return problem("Sign in to save this board.", 401);
  const parsed = saveSchema.safeParse(await limitedJson(request, 1_300_000));
  if (!parsed.success) return problem("This board exceeds the save limits, or contains an invalid connection.", 422);
  const { id, revision, title, graph } = parsed.data;
  const { data, error } = await session.db.rpc("save_board", { p_board: id, p_revision: revision, p_title: title, p_graph: graph });
  if (error) return problem(error.code === "42501" ? "You no longer have permission to edit this board." : "The board could not be saved.", error.code === "42501" ? 403 : 503);
  if (!data?.length) return problem("Another editor saved a newer version of this board.", 409);
  return Response.json(data[0]);
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return problem("Invalid request origin.", 403);
  const session = await signedIn();
  if (!session) return problem("Sign in to share a board.", 401);
  const parsed = inviteSchema.safeParse(await limitedJson(request, 4_096));
  if (!parsed.success) return problem("Enter a valid account email and access level.");
  const { id, email, role } = parsed.data;
  const { error } = await session.db.rpc("share_board", { p_board: id, p_email: email, p_role: role });
  if (error) return problem(error.code === "22023" ? "Use an existing account with a confirmed email." : "Only the board owner can change access.", error.code === "22023" ? 400 : 403);
  return Response.json({ ok: true });
}
