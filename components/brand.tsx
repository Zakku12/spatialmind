import Link from "next/link";
import { Orbit } from "lucide-react";

export function Brand() {
  return <Link className="brand" href="/" aria-label="SpatialMind home"><span className="brand-mark"><Orbit size={20} strokeWidth={1.8} /></span><span>SpatialMind</span></Link>;
}
