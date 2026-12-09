"use client";
import React, { useState } from "react";
import { Building2, Sun, AlertTriangle, CheckCircle2, Layers, Clock, Sparkles } from "lucide-react";

export interface HologramBuildingInfo {
  id: number;
  slug: string;
  name: string;
  building_type: string;
  floors: number;
  operating_start_hour: number;
  operating_end_hour: number;
  solar_capacity_kw: number;
}

export interface HologramLiveReading {
  building_slug: string;
  total_kw: number;
  solar_kw: number;
  temperature_c: number;
  estimated_split: {
    ac_kw: number;
    lights_kw: number;
    lab_equipment_kw: number;
    water_pump_kw: number;
    confidence: number;
  };
}

interface HologramCampusStageProps {
  buildings: HologramBuildingInfo[];
  liveReadings: HologramLiveReading[];
  selectedSlug: string;
  onSelectBuilding: (slug: string) => void;
  alertCountsBySlug: Record<string, { count: number; rupees: number }>;
}

export function HologramCampusStage({
  buildings,
  liveReadings,
  selectedSlug,
  onSelectBuilding,
  alertCountsBySlug,
}: HologramCampusStageProps) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);

  const fallbackBuildings: HologramBuildingInfo[] =
    buildings.length > 0
      ? buildings
      : [
          { id: 1, slug: "academic-block", name: "Academic Block", building_type: "academic", floors: 4, operating_start_hour: 8, operating_end_hour: 18, solar_capacity_kw: 35 },
          { id: 2, slug: "hostel-block", name: "Hostel", building_type: "hostel", floors: 5, operating_start_hour: 0, operating_end_hour: 24, solar_capacity_kw: 25 },
          { id: 3, slug: "lab-block", name: "Lab Block", building_type: "lab", floors: 3, operating_start_hour: 8, operating_end_hour: 20, solar_capacity_kw: 30 },
        ];

  return (
    <section className="relative overflow-hidden rounded-2xl border border-slate-800/80 bg-[#0b1220] text-slate-100 shadow-lg">
      {/* Subtle architectural blueprint grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(56, 189, 248, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(56, 189, 248, 0.16) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
        }}
      />
      <div className="pointer-events-none absolute -top-24 left-1/3 h-64 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-1/4 h-64 w-96 rounded-full bg-cyan-500/10 blur-3xl" />

      <div className="relative z-10 p-6">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]" />
              <h2 className="text-base font-semibold tracking-tight text-white">
                Campus Block Hologram Explorer
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Move your cursor over any building hologram to illuminate it and inspect live telemetry — click a block to filter the entire dashboard.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onSelectBuilding("all")}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all border ${
              selectedSlug === "all"
                ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/60 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
                : "bg-slate-900/60 text-slate-300 border-slate-700 hover:border-cyan-400/50 hover:text-white"
            }`}
          >
            All Campus ({fallbackBuildings.length})
          </button>
        </div>

        {/* 3 Interactive Hologram Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {fallbackBuildings.map((b) => {
            const live = liveReadings.find((r) => r.building_slug === b.slug);
            const alertInfo = alertCountsBySlug[b.slug] || { count: 0, rupees: 0 };
            const isHovered = hoveredSlug === b.slug;
            const isSelected = selectedSlug === b.slug;
            const hasAlert = alertInfo.count > 0;

            const glowColor = hasAlert
              ? "rgba(245, 158, 11, 0.55)" // warm amber glow when waste alerts exist
              : "rgba(34, 211, 238, 0.55)"; // crisp cyan-teal hologram glow

            const accentBorder = isSelected
              ? "border-emerald-400/80 ring-1 ring-emerald-400/40"
              : isHovered
              ? hasAlert
                ? "border-amber-400/75"
                : "border-cyan-400/75"
              : "border-slate-800";

            // Top estimated appliance
            let topAppLabel = "ACs";
            let topAppKw = live?.estimated_split.ac_kw ?? 0;
            if (live) {
              const candidates = [
                { label: "ACs", kw: live.estimated_split.ac_kw },
                { label: "Lights", kw: live.estimated_split.lights_kw },
                { label: "Lab / IT", kw: live.estimated_split.lab_equipment_kw },
                { label: "Water Pump", kw: live.estimated_split.water_pump_kw },
              ];
              const top = candidates.reduce((a, c) => (c.kw > a.kw ? c : a), candidates[0]);
              topAppLabel = top.label;
              topAppKw = top.kw;
            }

            const floorCount = Math.min(6, Math.max(2, b.floors));

            return (
              <div
                key={b.slug}
                role="button"
                tabIndex={0}
                onMouseEnter={() => setHoveredSlug(b.slug)}
                onMouseLeave={() => setHoveredSlug(null)}
                onClick={() => onSelectBuilding(isSelected ? "all" : b.slug)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectBuilding(isSelected ? "all" : b.slug);
                  }
                }}
                style={{
                  boxShadow:
                    isHovered || isSelected
                      ? `0 0 34px -6px ${glowColor}, inset 0 0 24px -12px ${glowColor}`
                      : "none",
                }}
                className={`group relative rounded-2xl border bg-slate-900/55 backdrop-blur-md p-5 cursor-pointer transition-all duration-300 ${accentBorder} ${
                  isHovered ? "-translate-y-1 bg-slate-900/85" : ""
                }`}
              >
                <div className="flex items-center gap-5">
                  {/* 3D Isometric Hologram Stack */}
                  <div className="relative w-24 h-32 shrink-0 flex flex-col items-center justify-end pb-2">
                    {/* Projection Base */}
                    <div
                      className={`absolute bottom-0 w-20 h-4 rounded-full blur-md transition-opacity duration-300 ${
                        isHovered || isSelected ? "opacity-90" : "opacity-35"
                      }`}
                      style={{ backgroundColor: hasAlert ? "#f59e0b" : "#22d3ee" }}
                    />
                    <div
                      className={`absolute bottom-1 w-20 h-2.5 rounded-full border transition-all duration-300 ${
                        hasAlert ? "border-amber-400/50 bg-amber-500/10" : "border-cyan-400/50 bg-cyan-500/10"
                      }`}
                    />

                    {/* Floating Solar Cap */}
                    <div
                      className={`mb-1.5 w-14 h-2.5 rounded-sm border transition-all duration-300 flex items-center justify-center ${
                        isHovered ? "-translate-y-2 border-amber-300 bg-amber-400/30" : "border-amber-400/40 bg-amber-400/15"
                      }`}
                      style={{ transform: `perspective(240px) rotateX(48deg) ${isHovered ? "translateY(-6px)" : ""}` }}
                    />

                    {/* Stacked Floor Plates */}
                    <div className="flex flex-col-reverse gap-1.5 items-center z-10">
                      {Array.from({ length: floorCount }).map((_, idx) => (
                        <div
                          key={idx}
                          className={`w-16 h-3 rounded-sm border transition-all duration-300 ${
                            hasAlert
                              ? isHovered || isSelected
                                ? "border-amber-300/90 bg-amber-400/35"
                                : "border-amber-400/40 bg-amber-400/15"
                              : isHovered || isSelected
                              ? "border-cyan-300/90 bg-cyan-400/35"
                              : "border-cyan-400/40 bg-cyan-400/15"
                          }`}
                          style={{
                            transform: `perspective(260px) rotateX(42deg) rotateZ(-8deg) ${
                              isHovered ? `translateY(-${idx * 1.5 + 2}px)` : ""
                            }`,
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Building Telemetry Summary */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-sm text-white truncate flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        {b.name}
                      </h3>
                      {isSelected && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                          Selected
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3 h-3" /> {b.floors} floors
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />{" "}
                        {b.operating_start_hour === 0 && b.operating_end_hour === 24
                          ? "24h"
                          : `${b.operating_start_hour}:00–${b.operating_end_hour}:00`}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-baseline gap-2">
                      <span className="font-mono text-2xl font-bold tabular-nums text-white">
                        {live ? live.total_kw.toFixed(1) : "—"}
                      </span>
                      <span className="text-xs text-slate-400">kW live</span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Sun className="w-3 h-3" />
                        {live ? `${live.solar_kw.toFixed(1)} kW solar` : `${b.solar_capacity_kw} kW cap`}
                      </span>
                      {hasAlert ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          {alertInfo.count} alerts
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          Normal
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Hover-Revealed Inspection Details */}
                <div
                  className={`mt-3 pt-3 border-t border-slate-800/90 grid grid-cols-3 gap-2 text-[11px] transition-all duration-300 ${
                    isHovered || isSelected ? "opacity-100" : "opacity-65"
                  }`}
                >
                  <div>
                    <div className="text-slate-400">Top Load (Est.)</div>
                    <div className="font-medium text-slate-100 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-cyan-400" />
                      {topAppLabel}: {topAppKw.toFixed(1)} kW
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Outdoor Temp</div>
                    <div className="font-mono font-medium text-slate-100">
                      {live ? `${live.temperature_c.toFixed(1)} °C` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Open Waste</div>
                    <div className="font-mono font-medium text-amber-300">
                      Rs {alertInfo.rupees.toFixed(0)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
