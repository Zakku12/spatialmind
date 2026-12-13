"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Background, BackgroundVariant, ConnectionLineType, MiniMap, ReactFlow, ReactFlowProvider,
  ViewportPortal, getBezierPath, BaseEdge, useReactFlow, type Connection, type Edge, type EdgeProps,
  type NodeChange, type OnNodeDrag, type Viewport, type XYPosition,
} from "@xyflow/react";
import {
  AudioLines, ChevronDown, CircleHelp, CirclePlay, FileText, FolderClosed, Globe2, LayoutPanelLeft, LogOut, Maximize,
  Minus, NotebookPen, PanelRight, Plus, Redo2, Settings2, Sparkles, Users, Undo2, X,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { PreferenceButtons } from "@/components/preferences";
import { connectedSources, labels, type Card, type Kind } from "@/lib/board";
import { sampleTarget } from "@/lib/sample";
import { play, usePreferences } from "@/lib/sound";
import { useWorkspace } from "@/lib/store";
import { browserClient } from "@/lib/supabase/browser";
import { Inspector } from "./inspector";
import { NodeCard, type FlowCard } from "./node-card";
import { api, asJson, errorText, useBoardSession } from "./session";

const nodeTypes = { note: NodeCard, pdf: NodeCard, link: NodeCard, synthesis: NodeCard, result: NodeCard };
const grid = 24;
const sizes: Record<Kind, string> = { note: "#d9ad6f", pdf: "#85b8e5", link: "#8dcbb4", synthesis: "#c0afff", result: "#78cbc7" };
const addActions = [
  { type: "note", label: "Note", icon: NotebookPen },
  { type: "pdf", label: "PDF", icon: FileText },
  { type: "link", label: "Link", icon: Globe2 },
  { type: "synthesis", label: "Synthesis", icon: Sparkles },
] as const;

function ThreadEdge(props: EdgeProps) {
  const [path] = getBezierPath(props);
  return <BaseEdge id={props.id} path={path} interactionWidth={22} className={props.animated ? "thread-edge active-thread" : "thread-edge"} />;
}
const edgeTypes = { thread: ThreadEdge };

type Draft = { target: string; card: Card; text: string; edgeId: string };
type Modal = "boards" | "share" | "settings" | "help" | null;
type WorkspaceProps = { cloud: boolean; model: boolean; email: string | null };
const clamp = (value: number) => Math.max(-999_990, Math.min(999_990, value));
const snap = (point: XYPosition) => ({ x: clamp(Math.round(point.x / grid) * grid), y: clamp(Math.round(point.y / grid) * grid) });
const compactCanvas = () => window.matchMedia("(max-width: 690px)").matches;
const viewportKey = (id: string) => `spatialmind.viewport.${id}.${compactCanvas() ? "compact" : "wide"}`;

function readViewport(id: string): Viewport | null {
  try {
    const value = JSON.parse(localStorage.getItem(viewportKey(id)) ?? "null");
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && value.zoom >= .2 && value.zoom <= 2.3) {
      return value;
    }
  } catch {}
  return null;
}

export function Workspace(props: WorkspaceProps) {
  return <ReactFlowProvider><CanvasWorkspace {...props}/></ReactFlowProvider>;
}

function CanvasWorkspace({ cloud, model, email }: WorkspaceProps) {
  const session = useBoardSession(cloud);
  const { board, graph } = session;
  const router = useRouter();
  const flow = useReactFlow<FlowCard, Edge>();
  const canvas = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; position: XYPosition } | null>(null);
  const [measurements, setMeasurements] = useState<Record<string, { width: number; height: number }>>({});
  const [modal, setModal] = useState<Modal>(null);
  const [promptBoardName, setPromptBoardName] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const [boardLoading, setBoardLoading] = useState(false);
  const [activity, setActivity] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [activeEdge, setActiveEdge] = useState<string | null>(null);
  const [magnification, setMagnification] = useState(100);
  const light = usePreferences((state) => state.light);
  const ambient = usePreferences((state) => state.ambient);
  const past = useSyncExternalStore(useWorkspace.temporal.subscribe, () => useWorkspace.temporal.getState().pastStates.length, () => 0);
  const future = useSyncExternalStore(useWorkspace.temporal.subscribe, () => useWorkspace.temporal.getState().futureStates.length, () => 0);
  const writable = !!board && board.role !== "reader";
  const pending = !!running || !!importing;
  const boardId = board?.id;

  const fitView = useCallback(() => {
    void flow.fitView({ padding: .18, maxZoom: 1.05, duration: 260 });
  }, [flow]);

  useEffect(() => {
    if (!boardId) return;
    const records = useWorkspace.getState().graph.nodes;
    const sample = records.find((card) => card.id === sampleTarget);
    setSelected(sample && window.innerWidth > 900 ? sample.id : null);
    setActiveEdge(null);
    setDrag(null);
    const timer = window.setTimeout(() => {
      const saved = readViewport(boardId);
      const focalCard = sample ?? records[0];
      if (saved) void flow.setViewport(saved);
      else if (focalCard && compactCanvas()) void flow.setCenter(focalCard.position.x + 132, focalCard.position.y + 78, { zoom: .75 });
      else if (records.length) fitView();
      else void flow.setViewport({ x: 25, y: 60, zoom: .9 });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [boardId, fitView, flow]);

  useEffect(() => {
    if (modal && !dialog.current?.open) dialog.current?.showModal();
    if (!modal && dialog.current?.open) dialog.current?.close();
  }, [modal]);

  const change = useCallback((id: string, value: Partial<Card["data"]>) => {
    if (writable) useWorkspace.getState().updateCard(id, (card) => ({ ...card, data: { ...card.data, ...value } }));
  }, [writable]);

  const undo = useCallback((direction: "undo" | "redo") => {
    if (!writable || pending) return;
    const history = useWorkspace.temporal.getState();
    if (!(direction === "undo" ? history.pastStates : history.futureStates).length) return;
    history[direction]();
    play("undo");
  }, [writable, pending]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (target.matches("input, textarea, select") || target.isContentEditable || modal) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo(event.shiftKey ? "redo" : "undo");
      }
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [undo, modal]);

  const selectedCard = graph.nodes.find((node) => node.id === selected);
  const sources = useMemo(() => selected ? connectedSources(graph, selected) : [], [graph, selected]);
  const nodes = useMemo<FlowCard[]>(() => {
    const records = draft ? [...graph.nodes, { ...draft.card, data: { ...draft.card.data, body: draft.text } }] : graph.nodes;
    return records.map((card) => ({
      ...card, position: drag?.id === card.id ? drag.position : card.position,
      measured: measurements[card.id],
      selected: card.id === selected, draggable: writable && card.id !== draft?.card.id,
      data: { ...card.data, incoming: card.type === "synthesis" ? connectedSources(graph, card.id).length : 0,
        running: card.id === draft?.card.id || card.id === running, editable: writable && card.id !== draft?.card.id },
    }));
  }, [graph, selected, drag, writable, draft, running, measurements]);
  const edges = useMemo<Edge[]>(() => {
    const original = graph.edges.map((edge) => ({
      ...edge, type: "thread", sourceHandle: "out", targetHandle: "in", selected: edge.id === activeEdge,
      className: edge.target === selected || edge.source === selected ? "edge-near" : undefined,
      animated: edge.target === running,
    }));
    if (!draft) return original;
    return [...original, { id: draft.edgeId, source: draft.target, target: draft.card.id, sourceHandle: "out", targetHandle: "in", type: "thread", animated: true }];
  }, [activeEdge, graph.edges, draft, selected, running]);

  const dragNode: OnNodeDrag<FlowCard> = (_event, node) => {
    setDrag({ id: node.id, position: snap(node.position) });
  };

  const finishDrag: OnNodeDrag<FlowCard> = (_event, node) => {
    const position = snap(node.position);
    const previous = graph.nodes.find((card) => card.id === node.id)?.position;
    if (previous && (previous.x !== position.x || previous.y !== position.y)) {
      useWorkspace.getState().updateCard(node.id, (card) => ({ ...card, position }));
      play("place", .5);
    }
    setDrag(null);
  };

  function onNodeChanges(changes: NodeChange<FlowCard>[]) {
    const dimensions = changes.filter((change) => change.type === "dimensions" && change.dimensions);
    if (dimensions.length) setMeasurements((previous) => {
      let next = previous;
      for (const measurement of dimensions) {
        if (measurement.type !== "dimensions" || !measurement.dimensions) continue;
        const before = next[measurement.id];
        const after = measurement.dimensions;
        if (after.width === before?.width && after.height === before?.height) continue;
        if (next === previous) next = { ...previous };
        next[measurement.id] = after;
      }
      return next;
    });
    if (writable) {
      for (const updated of changes) {
        if (updated.type !== "position" || !updated.position || updated.dragging !== undefined) continue;
        const position = snap(updated.position);
        const before = graph.nodes.find((node) => node.id === updated.id)?.position;
        if (before && (before.x !== position.x || before.y !== position.y)) {
          useWorkspace.getState().updateCard(updated.id, (card) => ({ ...card, position }));
        }
      }
    }
    const pick = changes.find((change) => change.type === "select" && change.selected);
    if (pick?.type === "select") { setSelected(pick.id); setActiveEdge(null); }
    const remove = changes.filter((change) => change.type === "remove").map((change) => change.id);
    if (remove.length && writable && !pending) {
      useWorkspace.getState().remove(remove);
      if (selected && remove.includes(selected)) setSelected(null);
      play("undo");
    }
  }

  function connect(connection: Connection) {
    if (!writable || pending || !connection.source || !connection.target || connection.source === connection.target) return;
    if (graph.edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return;
    if (graph.edges.length >= 400) { setActivity("This board already has 400 connections."); return; }
    useWorkspace.getState().connect({ id: crypto.randomUUID(), source: connection.source, target: connection.target });
    play("connect");
  }

  function add(type: (typeof addActions)[number]["type"]) {
    if (!writable || !canvas.current) return;
    if (graph.nodes.length >= 100) { setActivity("This board already has 100 cards."); return; }
    const { left, top, width, height } = canvas.current.getBoundingClientRect();
    const starting = flow.screenToFlowPosition({ x: left + width / 2 - 125, y: top + height / 2 - 85 });
    let position = snap(starting);
    for (let attempt = 0; attempt < 24 && graph.nodes.some((node) => Math.abs(node.position.x - position.x) < 200 && Math.abs(node.position.y - position.y) < 145); attempt++) {
      position = { x: position.x + grid * 2, y: position.y + grid * 2 };
    }
    const node: Card = { id: crypto.randomUUID(), type, position, data: { title: labels[type], body: "", prompt: type === "synthesis" ? "" : undefined } };
    useWorkspace.getState().addCard(node);
    setSelected(node.id);
    setActiveEdge(null);
    if (width < 620) void flow.setCenter(position.x + 130, position.y + 85, { zoom: Math.min(flow.getZoom(), 1), duration: 260 });
    play("place");
  }

  async function upload(id: string, file: File) {
    if (!board || !writable || pending) return;
    setImporting(id);
    setActivity("");
    try {
      if (!await session.flush()) throw new Error("Save the board before importing research.");
      const payload = new FormData();
      payload.set("file", file);
      payload.set("boardId", board.id);
      payload.set("nodeId", id);
      const { indexed, ...result } = await api<Pick<Card["data"], "fileName" | "pages" | "documentId" | "body"> & { indexed: boolean }>("/api/documents", { method: "POST", body: payload });
      change(id, {
        ...result, documentId: result.documentId, title: file.name.replace(/\.pdf$/i, "").trim().slice(0, 100) || "PDF document",
      });
      setActivity(indexed ? "PDF indexed and ready." : "PDF text imported.");
      play("complete");
    } catch (error) {
      setActivity(errorText(error));
    } finally {
      setImporting(null);
    }
  }

  async function synthesise(card: Card, prompt: string) {
    if (!board || !writable || pending || controller.current) return;
    const inputs = connectedSources(graph, card.id);
    if (inputs.length < 2 || inputs.length > 8) return;
    if (graph.nodes.length >= 100 || graph.edges.length >= 400) { setActivity("Make room for a result card and its connection first."); return; }
    const abort = new AbortController();
    controller.current = abort;
    setRunning(card.id);
    setActivity("");
    change(card.id, { prompt });

    let y = card.position.y;
    const x = card.position.x + 384;
    while (graph.nodes.some((node) => Math.abs(node.position.x - x) < 250 && Math.abs(node.position.y - y) < 185)) y += 216;
    const result: Card = { id: crypto.randomUUID(), type: "result", position: snap({ x, y }), data: { title: `Synthesis · ${card.data.title}`.slice(0, 100), body: "" } };
    const edgeId = crypto.randomUUID();
    try {
      if (!await session.flush()) throw new Error("Save your connections before running a synthesis.");
      const parents = new Set(inputs.map((source) => source.id));
      const response = await fetch("/api/synthesis", {
        ...asJson("POST", {
          boardId: board.id, target: card.id, prompt,
          localGraph: cloud ? undefined : {
            edges: graph.edges,
            nodes: graph.nodes.map(({ id, type, position, data }) => ({
              id, type, position, data: { title: data.title, body: parents.has(id) ? data.body.slice(0, 6_000) : "" },
            })),
          },
        }),
        signal: abort.signal,
      });
      if (!response.ok || !response.body) {
        const failure = await response.json().catch(() => ({}));
        throw new Error(failure.error || "Could not start the synthesis.");
      }
      const isPreview = response.headers.get("x-spatialmind-mode") === "preview";
      if (isPreview) result.data.title = `Source excerpts · ${card.data.title}`.slice(0, 100);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      let completed = false;
      setDraft({ target: card.id, card: result, text, edgeId });
      void flow.fitView({ padding: .14, duration: 330, maxZoom: 1.04 });
      try {
        while (!abort.signal.aborted) {
          const next = await reader.read();
          if (next.done) { completed = true; break; }
          text += decoder.decode(next.value, { stream: true });
          if (text.length > 20_000) throw new Error("The response exceeded the card limit.");
          setDraft({ target: card.id, card: result, text, edgeId });
        }
      } finally {
        if (!completed) await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      text += decoder.decode();
      if (abort.signal.aborted) return;
      if (!text.trim()) throw new Error("The stream ended without a response. Try again.");
      const currentGraph = useWorkspace.getState().graph;
      if (!currentGraph.nodes.some((node) => node.id === card.id) || currentGraph.nodes.length >= 100 || currentGraph.edges.length >= 400) {
        throw new Error("The board changed while streaming. Make room and try again.");
      }
      useWorkspace.getState().addCard({ ...result, data: { ...result.data, body: text } }, { id: edgeId, source: card.id, target: result.id });
      setSelected(result.id);
      setActivity(isPreview ? "Source excerpts collected." : "Synthesis saved to a new card.");
      play("complete");
    } catch (error) {
      if (!abort.signal.aborted) setActivity(errorText(error));
    } finally {
      if (abort.signal.aborted) setActivity("Synthesis stopped.");
      controller.current = null;
      setDraft(null);
      setRunning(null);
    }
  }

  useEffect(() => () => controller.current?.abort(), []);

  function removeCard(id: string) {
    if (!writable || pending) return;
    useWorkspace.getState().remove([id]);
    setSelected(null);
    play("undo");
  }

  async function makeBoard(event?: FormEvent, sample = false) {
    event?.preventDefault();
    if (boardLoading || pending) return;
    const name = sample ? "Urban heat atlas" : promptBoardName.trim() || "Untitled board";
    setBoardLoading(true);
    if (await session.create(name, sample)) {
      setModal(null); setPromptBoardName(""); setActivity(""); play("place");
    }
    setBoardLoading(false);
  }

  async function openBoard(id: string) {
    if (boardLoading || pending) return;
    setBoardLoading(true);
    if (await session.open(id)) { setModal(null); setActivity(""); }
    setBoardLoading(false);
  }

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!board) return;
    const values = new FormData(event.currentTarget);
    try {
      setShareMessage("Saving access…");
      await api("/api/boards", asJson("PATCH", { id: board.id, email: values.get("email"), role: values.get("role") }));
      setShareMessage(values.get("role") === "remove" ? "Board access removed." : "Board access saved.");
      play("connect");
    } catch (error) { setShareMessage(errorText(error)); }
  }

  async function signOut() {
    if (!await session.flush()) return;
    const result = await browserClient().auth.signOut();
    if (result.error) { setActivity(result.error.message); return; }
    router.replace("/login");
    router.refresh();
  }

  function navigatePlayground(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!pending) void session.flush().then((okay) => { if (okay) router.push("/playground"); });
  }

  const guides = drag && {
    x: graph.nodes.some((node) => node.id !== drag.id && Math.abs(node.position.x - drag.position.x) < 7),
    y: graph.nodes.some((node) => node.id !== drag.id && Math.abs(node.position.y - drag.position.y) < 7),
  };

  return <main className="workspace">
    <header className="workspace-header">
      <Brand />
      <div className="breadcrumb"><span>Boards</span><span className="breadcrumb-slash">/</span>
        <button className="board-picker" onClick={() => setModal("boards")} aria-label="Open board library" title="Board library">
          <span>{board ? session.title || "Untitled board" : "Workspace"}</span><ChevronDown size={14}/>
        </button>
      </div>
      <div className="header-controls">
        <Link href="/playground" className="playground-link" onClick={navigatePlayground} title="Open playground"><CirclePlay size={17}/><span>Playground</span></Link>
        <div className="header-separator"/>
        <PreferenceButtons />
        {board?.role === "owner" && cloud && <button className="secondary-button share-button" onClick={() => { setShareMessage(""); setModal("share"); }}><Users size={15}/><span>Share</span></button>}
      </div>
    </header>

    <div className="workspace-main">
      <nav className="rail" aria-label="Workspace controls">
        <div className="rail-group">
          <button className="icon-button rail-current" title="Board library" aria-label="Board library" onClick={() => setModal("boards")}><LayoutPanelLeft size={19}/></button>
          <button className="icon-button" title="Fit canvas" aria-label="Fit canvas" onClick={fitView}><Maximize size={18}/></button>
        </div>
        <div className="rail-group">
          <button className="icon-button" title="Help" aria-label="Help" onClick={() => setModal("help")}><CircleHelp size={18}/></button>
          <button className="icon-button" title="Settings" aria-label="Settings" onClick={() => setModal("settings")}><Settings2 size={18}/></button>
        </div>
      </nav>

      <div className="canvas" ref={canvas}>
        <ReactFlow<FlowCard, Edge>
          nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          defaultViewport={{ x: 30, y: 60, zoom: .8 }} minZoom={.2} maxZoom={2.3}
          snapToGrid snapGrid={[grid, grid]} colorMode={light ? "light" : "dark"}
          nodesDraggable={writable} nodesConnectable={writable && !pending} edgesReconnectable={false}
          connectionLineType={ConnectionLineType.Bezier} connectionLineStyle={{ stroke: "var(--accent)", strokeWidth: 1.5 }}
          connectionRadius={24} panOnDrag={[0, 1, 2]} zoomOnDoubleClick={false}
          multiSelectionKeyCode={null} deleteKeyCode={writable && !pending ? ["Backspace", "Delete"] : null}
          onNodesChange={onNodeChanges} onNodeDrag={dragNode} onNodeDragStop={finishDrag} onConnect={connect}
          onNodeClick={(_event, node) => { if (node.id !== draft?.card.id) { setSelected(node.id); setActiveEdge(null); } }}
          onEdgeClick={(_event, edge) => { if (edge.id !== draft?.edgeId) { setActiveEdge(edge.id); setSelected(null); } }}
          onPaneClick={() => { setSelected(null); setActiveEdge(null); }}
          onEdgesChange={(changes) => {
            const removed = changes.filter((item) => item.type === "remove").map((item) => item.id);
            if (writable && !pending && removed.length) { useWorkspace.getState().remove([], removed); setActiveEdge(null); play("undo"); }
          }}
          onMove={(_event, viewport) => setMagnification(Math.round(viewport.zoom * 100))}
          onMoveEnd={(_event, viewport) => {
            if (!boardId) return;
            try { localStorage.setItem(viewportKey(boardId), JSON.stringify(viewport)); } catch {}
          }}
          proOptions={{ hideAttribution: false }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.15} color="var(--dot)" bgColor="var(--canvas)"/>
          {graph.nodes.length > 0 && <MiniMap<FlowCard> pannable zoomable position="bottom-right" ariaLabel="Canvas map"
            nodeColor={(node) => sizes[node.type ?? "note"]} nodeStrokeWidth={0} nodeBorderRadius={10} maskColor="var(--map-mask)" /> }
          {guides && drag && <ViewportPortal>
            {guides.x && <div className="canvas-guide guide-x" style={{ left: drag.position.x }}/>}
            {guides.y && <div className="canvas-guide guide-y" style={{ top: drag.position.y }}/>}
          </ViewportPortal>}
        </ReactFlow>

        {board && <div className="canvas-title">
          <span className="canvas-board-type">{cloud && board.role === "reader" ? "Read-only board" : cloud ? "Research board" : "Local research board"}</span>
          <h1>{session.title || "Untitled board"}</h1>
          <p>{graph.nodes.length} {graph.nodes.length === 1 ? "card" : "cards"} <span aria-hidden="true">/</span> {graph.edges.length} {graph.edges.length === 1 ? "connection" : "connections"}</p>
        </div>}

        {!board && <div className="empty-board">
          {session.busy ? <p>Opening your workspace…</p> : <>
            <FolderClosed size={29} strokeWidth={1.4}/>
            <h1>A board to begin with</h1>
            <p>Start with a blank canvas or open the sample research board.</p>
            <div><button className="primary-button" disabled={boardLoading} onClick={() => void makeBoard()}>Create board</button>
              <button className="secondary-button" disabled={boardLoading} onClick={() => void makeBoard(undefined, true)}>Open sample</button></div>
          </>}
        </div>}

        {board && <div className="zoom-strip" aria-label="Canvas zoom">
          <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => void flow.zoomOut({ duration: 170 })}><Minus size={15}/></button>
          <button className="zoom-value" onClick={fitView} title="Fit canvas" aria-label={`Zoom ${magnification} percent. Fit canvas`}>{magnification}%</button>
          <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => void flow.zoomIn({ duration: 170 })}><Plus size={15}/></button>
        </div>}

        {writable && <div className="canvas-tools" aria-label="Add cards and edit history">
          <div className="tool-history">
            <button className="icon-button" disabled={!past || pending} onClick={() => undo("undo")} title="Undo" aria-label="Undo"><Undo2 size={17}/></button>
            <button className="icon-button" disabled={!future || pending} onClick={() => undo("redo")} title="Redo" aria-label="Redo"><Redo2 size={17}/></button>
          </div>
          {addActions.map(({ type, label, icon: Icon }) => <button className="tool-add" key={type} title={`Add ${label}`} onClick={() => add(type)}>
            <Icon size={17}/><span>{label}</span>
          </button>)}
        </div>}

        {board && !selectedCard && !activeEdge && <button className="icon-button reopen-inspector" title="Inspect a card" aria-label="Inspect a card"
          onClick={() => { setSelected(graph.nodes.find((node) => node.type === "synthesis")?.id ?? graph.nodes[0]?.id ?? null); }}><PanelRight size={17}/></button>}
        {activeEdge && writable && !pending && <button className="secondary-button remove-connection" onClick={() => { useWorkspace.getState().remove([], [activeEdge]); setActiveEdge(null); play("undo"); }}>Remove connection</button>}
      </div>

      {selectedCard && <Inspector key={selectedCard.id} card={selectedCard} sources={sources} canEdit={writable}
        model={model} running={running === selectedCard.id} importing={importing === selectedCard.id}
        close={() => setSelected(null)} change={(value) => change(selectedCard.id, value)}
        run={(prompt) => void synthesise(selectedCard, prompt)} stop={() => controller.current?.abort()}
        upload={(file) => void upload(selectedCard.id, file)} remove={() => removeCard(selectedCard.id)} select={setSelected}/>}
    </div>

    <footer className="workspace-status">
      <div><span className={`save-symbol save-${session.save}`} aria-hidden="true" />{board?.role === "reader" ? "Read only" : session.save === "saving" ? "Saving…" : session.save === "failed" ? "Save failed"
        : session.save === "conflict" ? "Save conflict" : cloud ? board ? "Synced" : "Cloud workspace" : "Saved on this device"}</div>
      <p role="status">{session.problem || activity}</p>
      {session.save === "failed" && <button className="text-button" onClick={() => void session.flush()}>Retry</button>}
      {session.save === "conflict" && board && <div className="conflict-actions">
        <button className="text-button" disabled={boardLoading} onClick={() => void session.open(board.id, true)}>Use cloud version</button>
        <button className="text-button" disabled={boardLoading} onClick={async () => {
          setBoardLoading(true); await session.create(`${session.title.slice(0, 90)} (copy)`, false, graph); setBoardLoading(false);
        }}>Save a copy</button>
      </div>}
    </footer>

    <dialog className="workspace-dialog" ref={dialog} onClose={() => setModal(null)} aria-labelledby="dialog-title">
      <div className="dialog-heading"><h2 id="dialog-title">{modal === "boards" ? "Board library" : modal === "share" ? "Share board" : modal === "settings" ? "Settings" : "Working on the canvas"}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={() => setModal(null)}><X size={18}/></button></div>
      {modal === "boards" && <>
        {board && writable && <label className="board-name-label">Current board name<input value={session.title} maxLength={100} onChange={(event) => session.setName(event.target.value)} /></label>}
        <div className="board-list">
          {session.list.map((entry) => <button className={`board-list-row${entry.id === boardId ? " current-board" : ""}`} disabled={boardLoading || pending} key={entry.id} onClick={() => void openBoard(entry.id)}>
            <FolderClosed size={17}/><span>{entry.title}</span><small>{cloud ? entry.role : "Local"}</small>
          </button>)}
        </div>
        <form className="board-create" onSubmit={makeBoard}><input aria-label="New board name" maxLength={100} placeholder="New board name" value={promptBoardName} onChange={(event) => setPromptBoardName(event.target.value)}/>
          <button className="primary-button" disabled={boardLoading || pending}><Plus size={15}/> Create</button></form>
        <button className="text-button" disabled={boardLoading || pending} onClick={() => void makeBoard(undefined, true)}>Open a fresh sample</button>
        {session.problem && <p role="status">{session.problem}</p>}
      </>}
      {modal === "share" && <form className="share-form" onSubmit={grant}>
        <p>Give an existing account access to this board by entering its confirmed email address.</p>
        <label>Email<input name="email" type="email" required placeholder="researcher@example.com"/></label>
        <label>Access<select name="role"><option value="editor">Can edit</option><option value="reader">Can read</option><option value="remove">Remove access</option></select></label>
        <button className="primary-button">Save access</button>
        {shareMessage && <p role="status">{shareMessage}</p>}
      </form>}
      {modal === "settings" && <div className="settings-sheet">
        <label><AudioLines size={17}/> Background ambience<input type="checkbox" checked={ambient} onChange={(event) => usePreferences.setState({ ambient: event.target.checked })}/></label>
        <p>Sound starts after you interact. Use the speaker in the header to mute everything.</p>
        {email && <><p className="account-email">{email}</p><button className="secondary-button" disabled={pending} onClick={() => void signOut()}><LogOut size={15}/> Sign out</button></>}
      </div>}
      {modal === "help" && <div className="help-content">
        <p>Drag the canvas to pan and scroll or pinch to zoom. Move any card to snap it to the grid.</p>
        <p>Drag from a card’s right handle to another card’s left handle. Connect two to eight research cards into a synthesis card, then enter a question.</p>
        <p>Use the toolbar or Ctrl/⌘ Z to undo changes. Use Ctrl/⌘ Shift Z to redo them.</p>
      </div>}
    </dialog>
  </main>;
}
