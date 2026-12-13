import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import { PreferenceManager } from "@/components/preferences";

export const metadata: Metadata = {
  title: "SpatialMind",
  description: "A spatial workspace for reading, connecting and synthesising research.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-GB" data-theme="dark" suppressHydrationWarning>
    <body><PreferenceManager />{children}</body>
  </html>;
}
