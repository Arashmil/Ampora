"use client";

import React from "react";
import { BuildingInfo } from "./types";

interface TopUtilityBarProps {
  buildings: BuildingInfo[];
  selectedBuilding: string;
  onSelectBuilding: (slug: string) => void;
  selectedDate: string;
  onChangeDate: (date: string) => void;
  liveKw: number;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  demoMode: boolean;
  onToggleDemo: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenCopilot: () => void;
}

const SPEEDS = [1, 5, 30, 60];

export default function TopUtilityBar({
  buildings,
  selectedBuilding,
  onSelectBuilding,
  selectedDate,
  onChangeDate,
  liveKw,
  speed,
  onChangeSpeed,
  demoMode,
  onToggleDemo,
  isDark,
  onToggleTheme,
  onOpenCopilot,
}: TopUtilityBarProps) {
  return (
    <header className="min-h-[60px] sticky top-0 z-10 bg-light-surface-container-lowest/90 dark:bg-dark-surface-container-lowest/90 backdrop-blur-md border-b border-light-outline-variant dark:border-dark-outline-variant px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
      {/* Left Controls: Building Filter + Date Picker + Live Meter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="building-filter" className="sr-only">
            Building Filter
          </label>
          <select
            id="building-filter"
            value={selectedBuilding}
            onChange={(e) => onSelectBuilding(e.target.value)}
            className="rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg py-1.5 pl-3 pr-8 focus:border-electric-cyan focus:outline-none"
          >
            <option value="all">All Buildings (Campus)</option>
            {buildings.map((b) => (
              <option key={b.slug} value={b.slug}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface">
          <span
            className="material-symbols-outlined text-[16px] text-light-on-surface-variant dark:text-dark-on-surface-variant"
            aria-hidden="true"
          >
            calendar_today
          </span>
          <input
            type="date"
            aria-label="Filter telemetry date"
            value={selectedDate}
            onChange={(e) => onChangeDate(e.target.value)}
            className="bg-transparent font-mono tabular-nums text-mono-sm focus:outline-none text-light-on-surface dark:text-dark-on-surface"
          />
        </div>

        {/* Live Virtual Meter Pill */}
        <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-energy-emerald/40">
          <span
            role="status"
            aria-label="Live Virtual Meter Active"
            className="w-2.5 h-2.5 rounded-full bg-energy-emerald animate-pulse"
          />
          <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Live Meter
          </span>
          <span className="font-mono tabular-nums text-mono-sm text-light-on-surface dark:text-electric-cyan">
            {liveKw.toFixed(1)} kW
          </span>
          <div className="flex items-center gap-0.5 border-l border-light-outline-variant dark:border-dark-outline-variant pl-2">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeSpeed(s)}
                className={`px-1.5 py-0.5 rounded font-mono text-label-sm transition-colors ${
                  speed === s
                    ? "bg-electric-cyan/20 text-light-primary dark:text-electric-cyan"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Controls: Demo Mode, Theme Toggle, Energy Copilot */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleDemo}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-label text-label-md transition-colors duration-100 ${
            demoMode
              ? "border-energy-emerald bg-energy-emerald/15 text-energy-emerald"
              : "border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-electric-cyan"
          }`}
        >
          <span
            className={`material-symbols-outlined text-[16px] ${
              demoMode ? "text-energy-emerald" : "text-energy-emerald"
            }`}
            aria-hidden="true"
          >
            {demoMode ? "pause" : "play_arrow"}
          </span>
          <span>{demoMode ? "Demo Active" : "Demo Mode"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle Light and Dark Mode"
          className="inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-electric-cyan hover:border-electric-cyan transition-colors duration-100"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {isDark ? "light_mode" : "dark_mode"}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCopilot}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-electric-cyan text-slate-navy font-label transition-all duration-180 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-cyan"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            auto_awesome
          </span>
          <span className="text-label-lg">Energy Copilot</span>
        </button>
      </div>
    </header>
  );
}
