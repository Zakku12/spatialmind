import type { Metadata } from "next";
import { Playroom } from "@/components/playground/playroom";

export const metadata: Metadata = { title: "Playground · SpatialMind" };

export default function Playground() {
  return <Playroom />;
}
