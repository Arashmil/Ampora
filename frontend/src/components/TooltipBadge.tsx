"use client";
import React, { useState } from "react";
import { HelpCircle, ShieldAlert, Sparkles } from "lucide-react";

export function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center ml-1 align-middle">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="text-slate-400 hover:text-emerald-500 transition-colors focus:outline-none"
        aria-label="Plain-language explanation"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-2.5 text-xs leading-relaxed rounded-lg shadow-xl bg-slate-900 text-slate-100 border border-slate-700 z-50 pointer-events-none">
          {text}
        </span>
      )}
    </span>
  );
}

export function SimulatedBadge() {
  return (
    <span
      title="Data comes from the Ampora seeded 60-day simulator and virtual meter."
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30"
    >
      <ShieldAlert className="w-3 h-3" />
      Simulated data
    </span>
  );
}

export function EstimatedBadge() {
  return (
    <span
      title="Estimated from the single building meter using machine learning — not a sub-meter reading."
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30"
    >
      <Sparkles className="w-3 h-3" />
      Estimated
    </span>
  );
}
