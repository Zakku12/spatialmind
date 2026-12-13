import type { Board, Graph } from "./board";

const id = (value: number) => `49850000-71e3-4f62-8200-${String(value).padStart(12, "0")}`;

export const sampleTarget = id(4);
export const sampleGraph: Graph = {
  nodes: [
    { id: id(1), type: "note", position: { x: 0, y: 0 }, data: {
      title: "Street-level observations",
      body: "Field notes from a midday walk. The shaded side of the avenue felt cooler, even where the air reading barely moved. Several exposed bus stops had nowhere to wait out of the sun.\n\n**Open question**\nCan we measure how much direct sunlight a pedestrian receives along a route?",
    } },
    { id: id(2), type: "pdf", position: { x: 0, y: 231 }, data: {
      title: "Cooling interventions",
      body: "Sample research excerpt. Reflective paving lowers pavement surface temperature, but bright surfaces can increase reflected radiation received by pedestrians. Trees cool through shade and evapotranspiration, with performance affected by canopy size, irrigation and climate.",
      fileName: "sample-research-excerpt.pdf", pages: 6,
    } },
    { id: id(3), type: "link", position: { x: 0, y: 457 }, data: {
      title: "Heat island strategies",
      body: "The EPA describes trees and vegetation, cool roofs and cool pavements as heat island strategies. Comparing methods requires care about where temperature is measured and which outcomes are considered.",
      url: "https://www.epa.gov/heatislands/heat-island-cooling-strategies",
    } },
    { id: sampleTarget, type: "synthesis", position: { x: 394, y: 226 }, data: {
      title: "The cooling trade-off",
      body: "",
      prompt: "Where do these sources disagree about how to cool a street, and what would you measure next?",
    } },
    { id: id(5), type: "result", position: { x: 779, y: 262 }, data: {
      title: "Shade changes the question",
      body: "**Sample synthesis**\n\nA cooler surface can still leave a pedestrian exposed to more reflected radiation. The field notes point to shade as a direct benefit to people walking or waiting.\n\nCompare air temperature and radiant exposure at the same time of day, then record which route people actually choose.",
    } },
  ],
  edges: [
    { id: id(11), source: id(1), target: sampleTarget },
    { id: id(12), source: id(2), target: sampleTarget },
    { id: id(13), source: id(3), target: sampleTarget },
    { id: id(14), source: sampleTarget, target: id(5) },
  ],
};

export const sampleBoard: Board = {
  id: id(0), title: "Urban heat atlas", graph: sampleGraph, revision: 0,
  updated_at: "2026-01-01T00:00:00.000Z", role: "owner",
};
