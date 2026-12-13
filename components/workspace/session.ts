"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { emptyGraph, graphSchema, type Board, type BoardListItem, type Graph } from "@/lib/board";
import { sampleBoard, sampleGraph } from "@/lib/sample";
import { replaceGraph, useWorkspace } from "@/lib/store";
import { browserClient } from "@/lib/supabase/browser";

const libraryKey = "spatialmind.boards.v1";
const currentKey = "spatialmind.current-board.v1";

export class RequestFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw new RequestFailure(failure.error || "The request could not be completed.", response.status);
  }
  return await response.json() as T;
}

export function asJson(method: string, data: unknown): RequestInit {
  return { method, body: JSON.stringify(data), headers: { "Content-Type": "application/json" } };
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something interrupted the request.";
}

function localLibrary(): Board[] {
  try {
    const boards = JSON.parse(localStorage.getItem(libraryKey) || "[]") as Board[];
    const valid = boards.filter((board) => board && typeof board.title === "string" && graphSchema.safeParse(board.graph).success);
    if (valid.length) return valid;
  } catch {}
  return [structuredClone(sampleBoard)];
}

export function useBoardSession(cloud: boolean) {
  const graph = useWorkspace((state) => state.graph);
  const [board, setBoard] = useState<Board | null>(null);
  const [title, setTitle] = useState("");
  const [list, setList] = useState<BoardListItem[]>([]);
  const [busy, setBusy] = useState(true);
  const [save, setSave] = useState<"saved" | "saving" | "failed" | "conflict">("saved");
  const [problem, setProblem] = useState("");
  const current = useRef<Board | null>(null);
  const titleRef = useRef("");
  const local = useRef<Board[]>([]);
  const flight = useRef<Promise<boolean> | null>(null);
  const conflict = useRef(false);

  const setName = useCallback((value: string) => {
    titleRef.current = value;
    setTitle(value);
  }, []);

  const install = useCallback((value: Board) => {
    current.current = value;
    conflict.current = false;
    setBoard(value);
    setName(value.title);
    setSave("saved");
    setProblem("");
    replaceGraph(value.graph);
    try { localStorage.setItem(currentKey, value.id); } catch {}
  }, [setName]);

  const updateList = useCallback((item: BoardListItem) => {
    setList((previous) => [item, ...previous.filter((entry) => entry.id !== item.id)]);
  }, []);

  const isDirty = useCallback(() => {
    const saved = current.current;
    return !!saved && saved.role !== "reader"
      && (saved.graph !== useWorkspace.getState().graph || saved.title !== titleRef.current.trim());
  }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    if (flight.current) {
      const ok = await flight.current;
      return ok && isDirty() ? flush() : ok;
    }
    const baseline = current.current;
    if (!baseline || !isDirty()) return true;
    if (conflict.current) return false;

    const next = { ...baseline, graph: useWorkspace.getState().graph, title: titleRef.current.trim() || "Untitled board" };
    setSave("saving");
    setProblem("");
    const operation = async () => {
      try {
        const commit = cloud
          ? await api<Pick<Board, "revision" | "updated_at">>("/api/boards", asJson("PUT", next))
          : { revision: next.revision + 1, updated_at: new Date().toISOString() };
        const saved = { ...next, ...commit };
        if (!cloud) {
          const persisted = [saved, ...local.current.filter((item) => item.id !== saved.id)];
          localStorage.setItem(libraryKey, JSON.stringify(persisted));
          local.current = persisted;
        }
        current.current = saved;
        setBoard(saved);
        if (!titleRef.current.trim()) setName(next.title);
        updateList(saved);
        setSave("saved");
        return true;
      } catch (error) {
        conflict.current = error instanceof RequestFailure && error.status === 409;
        setSave(conflict.current ? "conflict" : "failed");
        setProblem(errorText(error));
        return false;
      }
    };
    flight.current = operation().finally(() => { flight.current = null; });
    return flight.current;
  }, [cloud, isDirty, setName, updateList]);

  useEffect(() => {
    if (!board || board.role === "reader" || !isDirty() || save === "failed" || save === "conflict") return;
    const timer = window.setTimeout(() => { void flush(); }, 550);
    return () => window.clearTimeout(timer);
  }, [board, graph, title, save, flush, isDirty]);

  useEffect(() => {
    let enabled = true;
    async function boot() {
      try {
        if (!cloud) {
          local.current = localLibrary();
          const last = (() => { try { return localStorage.getItem(currentKey); } catch { return null; } })();
          setList(local.current);
          install(local.current.find((item) => item.id === last) ?? local.current[0]);
          return;
        }
        const entries = await api<BoardListItem[]>("/api/boards");
        if (!enabled) return;
        setList(entries);
        const last = (() => { try { return localStorage.getItem(currentKey); } catch { return null; } })();
        const entry = entries.find((item) => item.id === last) ?? entries[0];
        if (entry) {
          const loaded = await api<Board>(`/api/boards?id=${entry.id}`);
          if (enabled) install(loaded);
        }
      } catch (error) {
        if (enabled) setProblem(errorText(error));
      } finally {
        if (enabled) setBusy(false);
      }
    }
    void boot();
    return () => { enabled = false; };
  }, [cloud, install]);

  const open = useCallback(async (id: string, force = false) => {
    if (!force && id === current.current?.id) return true;
    if (force && flight.current) await flight.current;
    if (!force && !await flush()) return false;
    try {
      const result = cloud ? await api<Board>(`/api/boards?id=${id}`) : local.current.find((entry) => entry.id === id);
      if (result) { install(result); return true; }
    } catch (error) {
      setProblem(errorText(error));
    }
    return false;
  }, [cloud, flush, install]);

  const create = useCallback(async (name: string, sample = false, copy?: Graph) => {
    if (copy && flight.current) await flight.current;
    if (!copy && !await flush()) return false;
    try {
      const created: Board = cloud ? await api<Board>("/api/boards", asJson("POST", { title: name, sample, graph: copy }))
        : { ...sampleBoard, graph: copy ?? (sample ? structuredClone(sampleGraph) : emptyGraph), title: name, id: crypto.randomUUID(), updated_at: new Date().toISOString() };
      if (!cloud) {
        const persisted = [created, ...local.current];
        localStorage.setItem(libraryKey, JSON.stringify(persisted));
        local.current = persisted;
      }
      updateList(created);
      install(created);
      return true;
    } catch (error) {
      setProblem(errorText(error));
      return false;
    }
  }, [cloud, flush, install, updateList]);

  const activeId = board?.id;
  useEffect(() => {
    if (!cloud || !activeId) return;
    const channelName = `board:${activeId}`;
    const supabase = browserClient();
    let disposed = false;
    const sync = async () => {
      if (disposed || current.current?.id !== activeId || flight.current || isDirty()) return;
      try {
        const updated = await api<Board>(`/api/boards?id=${activeId}`);
        const baseline = current.current;
        if (disposed || baseline?.id !== activeId || flight.current || isDirty()) return;
        if (updated.revision > baseline.revision || updated.role !== baseline.role) {
          install(updated);
          updateList(updated);
        }
      } catch (error) {
        if (error instanceof RequestFailure && error.status === 404 && !disposed && current.current?.id === activeId) {
          current.current = null;
          setBoard(null);
          setList((previous) => previous.filter(({ id }) => id !== activeId));
          setProblem("Your access to this board has ended.");
          replaceGraph(emptyGraph);
        }
      }
    };
    const channel = supabase.channel(channelName)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "boards", filter: `id=eq.${activeId}` }, () => { void sync(); })
      .subscribe();
    const onFocus = () => {
      void sync();
      void api<BoardListItem[]>("/api/boards").then((entries) => { if (!disposed) setList(entries); }).catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => { disposed = true; window.removeEventListener("focus", onFocus); void supabase.removeChannel(channel); };
  }, [activeId, cloud, install, isDirty, updateList]);

  useEffect(() => {
    const preserve = (event: BeforeUnloadEvent) => {
      if (isDirty()) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", preserve);
    return () => window.removeEventListener("beforeunload", preserve);
  }, [isDirty]);

  return { graph, list, board, title, setName, flush, save, problem, busy, open, create };
}
