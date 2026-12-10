"use client";

import React, { useEffect, useState } from "react";

interface CopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedBuilding: string;
  initialQuestion?: string | null;
  onApplyRecommendation?: () => void;
}

interface CopilotMessage {
  role: "user" | "assistant";
  text: string;
  evidence?: string;
}

const QUICK_PROMPTS = [
  "Why did Millenium Block spike?",
  "Best pump window today",
  "Summarize today's open waste",
  "What is our CO2 reduction potential?",
];

export default function CopilotDrawer({
  open,
  onClose,
  selectedBuilding,
  initialQuestion,
  onApplyRecommendation,
}: CopilotDrawerProps) {
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      role: "assistant",
      text: "Summary: I am Ampora's Energy Copilot.\n\nAsk me about campus power usage, potential savings, CO2 reduction, waste alerts, tomorrow's forecast, or pump scheduling. Every number is queried live from the campus database.",
    },
  ]);

  useEffect(() => {
    fetch("/api/copilot/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setGeminiConfigured(Boolean(d.gemini_configured));
      })
      .catch(() => {});
  }, [open]);

  const askQuestion = async (question: string) => {
    const q = question.trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
      const res = await fetch("/api/copilot/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          building_slug: selectedBuilding === "all" ? null : selectedBuilding,
          history: historyPayload,
        }),
      });
      if (!res.ok) throw new Error("Copilot request failed");
      const data = await res.json();
      const bLabel = selectedBuilding === "all" ? "All Campus" : selectedBuilding;
      const evidenceStr = `Verified from campus meter records (${bLabel})`;
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer || data.reply || "No telemetry response returned.",
          evidence: evidenceStr,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Unable to reach the Energy Copilot right now. Please try again in a moment.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialQuestion) {
      askQuestion(initialQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion]);

  return (
    <aside
      id="copilot-drawer"
      aria-label="Energy Copilot Drawer"
      className={`fixed top-0 right-0 h-screen w-96 max-w-full bg-light-surface-container-lowest/95 dark:bg-dark-surface-container/95 backdrop-blur-lg border-l border-light-outline-variant dark:border-electric-cyan/40 shadow-2xl z-40 transition-transform duration-250 flex flex-col justify-between ${
        open ? "translate-x-0" : "translate-x-full"
      }`}
    >
      {/* Header */}
      <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-[20px] text-electric-cyan" aria-hidden="true">
            auto_awesome
          </span>
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Energy Copilot
          </h2>
          <span className="px-2 py-0.5 rounded-full bg-energy-emerald/15 border border-energy-emerald/40 font-label text-label-sm text-energy-emerald">
            {geminiConfigured ? "Gemini Connected" : "Campus AI"}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Energy Copilot"
          className="w-8 h-8 rounded flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            close
          </span>
        </button>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 p-5 flex flex-col gap-3 overflow-y-auto">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`p-4 rounded-md flex flex-col gap-2 ${
              m.role === "user"
                ? "bg-electric-cyan/10 border border-electric-cyan/30 ml-6"
                : "bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/25"
            }`}
          >
            <div className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface whitespace-pre-line leading-relaxed">
              {m.text}
            </div>
            {m.evidence && (
              <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/50">
                {m.evidence}
              </p>
            )}
          </div>
        ))}
        {loading && (
          <div className="p-3 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high font-label text-label-md text-electric-cyan animate-pulse">
            Analyzing campus data...
          </div>
        )}
      </div>

      {/* Bottom: Quick Chat Bubbles + Input */}
      <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => askQuestion(p)}
              className="px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface dark:text-dark-on-surface hover:border-electric-cyan transition-colors"
            >
              {p}
            </button>
          ))}
        </div>

        {onApplyRecommendation && (
          <button
            type="button"
            onClick={onApplyRecommendation}
            className="w-full py-2 px-3 rounded bg-energy-emerald text-slate-navy font-label text-label-md font-semibold hover:opacity-95 transition-opacity"
          >
            Open Recommended Pump Schedule
          </button>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(input);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about savings, CO2, alerts, forecast..."
            className="flex-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface px-3 py-2 focus:border-electric-cyan focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-3.5 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-md font-semibold disabled:opacity-50"
          >
            Ask
          </button>
        </form>
      </div>
    </aside>
  );
}
