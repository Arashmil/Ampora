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
  "Why did Academic Block spike?",
  "Best pump window today",
  "Summarize today's open waste",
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
      text: "Academic Block's 38 kW after-hours load came from Chiller Loop 2 & Wing B split ACs remaining active until 20:30. Shifting the Hostel water pump to 11:30–14:30 recovers Rs 890/day using surplus rooftop solar.",
      evidence: "meter_id=MTR-ACAD-01 | rule=POST_CLOSE_HVAC_GT_20KW | conf=0.94",
    },
  ]);

  useEffect(() => {
    fetch("/api/copilot/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setGeminiConfigured(Boolean(d.gemini_configured));
      })
      .catch(() => {});
  }, []);

  const askQuestion = async (question: string) => {
    const q = question.trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/copilot/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          building_slug: selectedBuilding === "all" ? null : selectedBuilding,
        }),
      });
      if (!res.ok) throw new Error("Copilot request failed");
      const data = await res.json();
      const evidenceStr = data.evidence
        ? JSON.stringify(data.evidence)
        : `building=${selectedBuilding} | source=${data.mode || "telemetry_db"}`;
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
          text: "Unable to reach the Energy Copilot backend right now. Verify the FastAPI server is running on port 8000.",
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
            {geminiConfigured ? "Gemini Live" : "Telemetry AI"}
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

      {/* Body */}
      <div className="flex-1 p-5 flex flex-col gap-4 overflow-y-auto">
        <div className="flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => askQuestion(p)}
              className="px-3 py-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:border-electric-cyan transition-colors"
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`p-4 rounded-md flex flex-col gap-2.5 ${
                m.role === "user"
                  ? "bg-electric-cyan/10 border border-electric-cyan/30 ml-6"
                  : "bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/30"
              }`}
            >
              <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface whitespace-pre-wrap">
                {m.text}
              </p>
              {m.evidence && (
                <details className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <summary className="cursor-pointer font-label text-label-md text-electric-cyan">
                    Database Evidence
                  </summary>
                  <p className="mt-2 break-all">{m.evidence}</p>
                </details>
              )}
            </div>
          ))}
          {loading && (
            <div className="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/20 font-label text-label-md text-electric-cyan animate-pulse">
              Querying campus telemetry &amp; waste evidence...
            </div>
          )}
        </div>
      </div>

      {/* Footer Input & Apply Action */}
      <div className="p-5 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about spikes, solar, or waste..."
            className="flex-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-electric-cyan focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container-high border border-electric-cyan/50 text-electric-cyan font-label text-label-md hover:bg-electric-cyan/15 disabled:opacity-50"
          >
            Send
          </button>
        </form>
        <button
          type="button"
          onClick={onApplyRecommendation || onClose}
          className="w-full py-2.5 px-4 rounded bg-electric-cyan text-slate-navy font-label text-label-lg hover:opacity-90 transition-opacity duration-100"
        >
          Apply to Dashboard
        </button>
      </div>
    </aside>
  );
}
