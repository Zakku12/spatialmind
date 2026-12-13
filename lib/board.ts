import { z } from "zod";

export const kinds = ["note", "pdf", "link", "synthesis", "result"] as const;
export type Kind = (typeof kinds)[number];
export const labels: Record<Kind, string> = {
  note: "Research note",
  pdf: "PDF document",
  link: "Web link",
  synthesis: "AI synthesis",
  result: "Synthesis result",
};

const id = z.uuid();
export const titleSchema = z.string().trim().min(1).max(100);
export const cardSchema = z.object({
  id,
  type: z.enum(kinds),
  position: z.object({ x: z.number().min(-1e6).max(1e6), y: z.number().min(-1e6).max(1e6) }),
  data: z.object({
    title: titleSchema,
    body: z.string().max(20_000),
    url: z.string().max(2_048).optional(),
    pages: z.number().int().min(1).max(80).optional(),
    fileName: z.string().max(180).optional(),
    documentId: id.optional(),
    prompt: z.string().max(2_000).optional(),
  }),
});
export const edgeSchema = z.object({ id, source: id, target: id });
export const graphSchema = z.object({
  nodes: z.array(cardSchema).max(100),
  edges: z.array(edgeSchema).max(400),
}).superRefine(({ nodes, edges }, context) => {
  const ids = new Set(nodes.map((node) => node.id));
  const edgeIds = new Set<string>();
  const pairs = new Set<string>();
  if (ids.size !== nodes.length) context.addIssue({ code: "custom", message: "Card IDs must be unique." });
  for (const edge of edges) {
    const pair = `${edge.source}:${edge.target}`;
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target || edgeIds.has(edge.id) || pairs.has(pair)) {
      context.addIssue({ code: "custom", message: "Each connection needs two different cards and a unique ID." });
      return;
    }
    pairs.add(pair);
    edgeIds.add(edge.id);
  }
});

export type Card = z.infer<typeof cardSchema>;
export type Link = z.infer<typeof edgeSchema>;
export type Graph = z.infer<typeof graphSchema>;
export type Role = "owner" | "editor" | "reader";
export type BoardListItem = { id: string; title: string; revision: number; updated_at: string; role: Role };
export type Board = BoardListItem & { graph: Graph };

export const emptyGraph: Graph = { nodes: [], edges: [] };
const researchTypes = new Set<Kind>(["note", "pdf", "link", "result"]);

export function connectedSources(graph: Graph, target: string) {
  const parents = new Set(graph.edges.filter((edge) => edge.target === target).map((edge) => edge.source));
  return graph.nodes.filter((node) => parents.has(node.id) && researchTypes.has(node.type));
}

export function safeLink(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
