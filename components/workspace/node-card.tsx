"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { FileText, Globe2, NotebookPen, Sparkles, TextQuote, type LucideIcon } from "lucide-react";
import { labels, safeLink, type Card, type Kind } from "@/lib/board";
import ReactMarkdown from "react-markdown";

export const icons: Record<Kind, LucideIcon> = {
  note: NotebookPen, pdf: FileText, link: Globe2, synthesis: Sparkles, result: TextQuote,
};

export type FlowData = Card["data"] & { incoming: number; running?: boolean; editable: boolean };
export type FlowCard = Node<FlowData, Kind>;

export function Markdown({ children }: { children: string }) {
  return <ReactMarkdown
    allowedElements={["p", "strong", "em", "del", "code", "pre", "h1", "h2", "h3", "h4", "blockquote", "ul", "ol", "li", "a"]}
    components={{ a: ({ children: text }) => <span>{text}</span> }}>
    {children}
  </ReactMarkdown>;
}

export function NodeCard({ type, data, selected }: NodeProps<FlowCard>) {
  const kind = type ?? "note";
  const Icon = icons[kind];
  const text = data.body.trim();
  const domain = data.url ? safeLink(data.url)?.hostname.replace(/^www\./, "") : null;
  const summary = kind === "synthesis" ? data.prompt || "Add a research question."
    : text || (kind === "pdf" ? "Add a text-based PDF." : "Add research here.");
  return <article className={`node-card node-${kind}${selected ? " node-selected" : ""}`}>
    <Handle type="target" id="in" position={Position.Left} isConnectable={data.editable} aria-label="Incoming connection" />
    <Handle type="source" id="out" position={Position.Right} isConnectable={data.editable} aria-label="Outgoing connection" />
    <div className="node-type"><span className="node-symbol"><Icon size={14} strokeWidth={1.8} /></span><span>{labels[kind]}</span>
      {data.running && <span className="live-indicator" aria-label="Streaming" />}
    </div>
    <h3>{data.title}</h3>
    <div className={`node-excerpt${data.running ? " node-stream" : ""}`}>
      <Markdown>{summary.slice(0, data.running || selected ? 780 : 200)}</Markdown>
    </div>
    {kind === "synthesis" && <div className="node-meta">{data.incoming} {data.incoming === 1 ? "source" : "sources"} connected</div>}
    {kind === "pdf" && data.pages && <div className="node-meta">{data.pages} {data.pages === 1 ? "page" : "pages"}{data.documentId ? " · Imported" : ""}</div>}
    {kind === "link" && domain && <div className="node-meta">{domain}</div>}
  </article>;
}
