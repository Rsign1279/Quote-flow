"use client";
import { useEffect, useState } from "react";
import QuoteApp from "@/components/QuoteApp";
import { demoRepo, resetDemo } from "@/lib/demoRepo";
import type { Repo } from "@/lib/types";

export default function DemoPage() {
  const [repo, setRepo] = useState<Repo | null>(null);
  useEffect(() => { setRepo(demoRepo()); }, []);
  if (!repo) return <p className="muted content">Loading demo…</p>;
  return <QuoteApp repo={repo} onResetDemo={() => { resetDemo(); window.location.hash = "#today"; window.location.reload(); }} />;
}
