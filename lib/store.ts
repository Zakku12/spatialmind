"use client";

import { create } from "zustand";
import { temporal } from "zundo";
import type { Card, Graph, Link } from "./board";
import { emptyGraph } from "./board";

type WorkspaceState = {
  graph: Graph;
  setGraph: (graph: Graph) => void;
  addCard: (card: Card, edge?: Link) => void;
  updateCard: (id: string, change: (card: Card) => Card) => void;
  remove: (ids: string[], edgeIds?: string[]) => void;
  connect: (edge: Link) => void;
};

export const useWorkspace = create<WorkspaceState>()(temporal(
  (set) => ({
    graph: emptyGraph,
    setGraph: (graph) => set({ graph }),
    addCard: (card, edge) => set(({ graph }) => ({
      graph: { nodes: [...graph.nodes, card], edges: edge ? [...graph.edges, edge] : graph.edges },
    })),
    updateCard: (id, change) => set(({ graph }) => ({
      graph: { ...graph, nodes: graph.nodes.map((card) => card.id === id ? change(card) : card) },
    })),
    remove: (ids, edgeIds = []) => set(({ graph }) => ({
      graph: {
        nodes: graph.nodes.filter((card) => !ids.includes(card.id)),
        edges: graph.edges.filter((edge) => !edgeIds.includes(edge.id) && !ids.includes(edge.source) && !ids.includes(edge.target)),
      },
    })),
    connect: (edge) => set(({ graph }) => ({ graph: { ...graph, edges: [...graph.edges, edge] } })),
  }),
  { partialize: ({ graph }) => ({ graph }), equality: (past, current) => past.graph === current.graph, limit: 60 },
));

export function replaceGraph(graph: Graph, clearHistory = true) {
  const history = useWorkspace.temporal.getState();
  history.pause();
  useWorkspace.getState().setGraph(graph);
  if (clearHistory) history.clear();
  history.resume();
}
