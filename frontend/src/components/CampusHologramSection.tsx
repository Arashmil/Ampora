"use client";

import React, { useState } from "react";
import { BuildingInfo, DashboardSeriesPoint, LiveMeterPayload, NavSection, WasteAlertItem } from "./types";

export interface HoloBuildingMeta {
  key: string;
  backendSlug: string;
  label: string;
  fullName: string;
  color: string;
  defaultKw: number;
  defaultSolar: number;
  defaultTopLoad: string;
  popoverPos: { left: string; top: string };
}

export const HOLO_BUILDINGS: HoloBuildingMeta[] = [
  {
    key: "silver-jubilee-2",
    backendSlug: "hostel-block",
    label: "SILVER JUBILEE-2",
    fullName: "Silver Jubilee-2",
    color: "#F59E0B",
    defaultKw: 44.8,
    defaultSolar: 12.4,
    defaultTopLoad: "Water Pump: 18.5 kW",
    popoverPos: { left: "44%", top: "14%" },
  },
  {
    key: "silver-jubilee-1",
    backendSlug: "lab-block",
    label: "SILVER JUBILEE-1",
    fullName: "Silver Jubilee-1",
    color: "#10B981",
    defaultKw: 35.2,
    defaultSolar: 15.8,
    defaultTopLoad: "Lab & IT: 21.0 kW",
    popoverPos: { left: "44%", top: "55%" },
  },
  {
    key: "millenium",
    backendSlug: "academic-block",
    label: "MILLENIUM",
    fullName: "Millenium Block",
    color: "#A78BFA",
    defaultKw: 68.4,
    defaultSolar: 18.2,
    defaultTopLoad: "HVAC & ACs: 42.5 kW",
    popoverPos: { left: "58%", top: "16%" },
  },
  {
    key: "admin-block",
    backendSlug: "admin-block",
    label: "ADMIN BLOCK",
    fullName: "Admin Block",
    color: "#38BDF8",
    defaultKw: 18.5,
    defaultSolar: 8.4,
    defaultTopLoad: "Lighting & Office: 7.2 kW",
    popoverPos: { left: "58%", top: "57%" },
  },
];

type LayerMode = "all" | "hvac" | "solar" | "alerts";

interface CampusHologramSectionProps {
  selectedBuilding: string;
  buildings: BuildingInfo[];
  series: DashboardSeriesPoint[];
  liveMeter: LiveMeterPayload | null;
  alerts: WasteAlertItem[];
  onSelectBuildingAndOpenDetails: (backendSlug: string, displayName: string, color: string) => void;
  onNavigateOverview: (section: NavSection) => void;
}

export default function CampusHologramSection({
  selectedBuilding,
  buildings,
  series,
  liveMeter,
  alerts,
  onSelectBuildingAndOpenDetails,
  onNavigateOverview,
}: CampusHologramSectionProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [layerMode, setLayerMode] = useState<LayerMode>("all");

  const bTelemetry = liveMeter?.buildings ?? {};
  const openAlerts = alerts.filter((a) => a.status === "open");

  const getMetrics = (meta: HoloBuildingMeta) => {
    const live = bTelemetry[meta.backendSlug];
    const bInfo = buildings.find((b) => b.slug === meta.backendSlug);
    const bAlerts = openAlerts.filter((a) => a.building_slug === meta.backendSlug);
    const wasteInr = Math.round(bAlerts.reduce((s, a) => s + a.rupees_wasted, 0));

    let kw = live?.total_kw ?? meta.defaultKw;
    let solar = live?.solar_kw ?? meta.defaultSolar;
    let acKw = live?.ac_kw ?? kw * 0.45;
    let topLoad = meta.defaultTopLoad;

    if (meta.key === "admin-block") {
      kw = live ? Number((live.total_kw * 0.28).toFixed(1)) : meta.defaultKw;
      solar = live ? Number((live.solar_kw * 0.35).toFixed(1)) : meta.defaultSolar;
      acKw = live ? Number((live.ac_kw * 0.25).toFixed(1)) : 6.4;
      topLoad = `Lighting: ${live ? (live.lights_kw * 0.45).toFixed(1) : "7.2"} kW`;
    } else if (live) {
      const pairs = [
        { name: "ACs", val: live.ac_kw },
        { name: "Lab/IT", val: live.lab_equipment_kw },
        { name: "Lighting", val: live.lights_kw },
        { name: "Pump", val: live.water_pump_kw },
      ].sort((a, b) => b.val - a.val);
      topLoad = `${pairs[0].name}: ${pairs[0].val.toFixed(1)} kW`;
    }

    const displayTag =
      layerMode === "solar"
        ? `${solar.toFixed(1)}kW Solar`
        : layerMode === "hvac"
        ? `${acKw.toFixed(1)}kW HVAC`
        : layerMode === "alerts"
        ? meta.key === "admin-block"
          ? "0 Alerts"
          : `${bAlerts.length} Alerts`
        : `${kw.toFixed(1)}kW`;

    return {
      kw,
      solar,
      acKw,
      topLoad,
      displayTag,
      alertCount: meta.key === "admin-block" ? 0 : bAlerts.length,
      wasteInr: meta.key === "admin-block" ? 0 : wasteInr,
      floors: bInfo?.floors ?? 4,
      hours: bInfo
        ? `${String(bInfo.operating_start_hour).padStart(2, "0")}:00–${String(bInfo.operating_end_hour).padStart(2, "0")}:00`
        : "08:00–18:00",
    };
  };

  const sj2 = getMetrics(HOLO_BUILDINGS[0]);
  const sj1 = getMetrics(HOLO_BUILDINGS[1]);
  const mil = getMetrics(HOLO_BUILDINGS[2]);
  const adm = getMetrics(HOLO_BUILDINGS[3]);

  const campusKw = liveMeter?.campus_total_kw ?? Number((sj2.kw + sj1.kw + mil.kw).toFixed(1));
  const campusSolar = liveMeter?.campus_solar_kw ?? Number((sj2.solar + sj1.solar + mil.solar).toFixed(1));
  const solarPct = campusKw > 0 ? Math.min(100, Math.round((campusSolar / campusKw) * 100)) : 31;
  const dashOffset = 150.8 - (150.8 * solarPct) / 100;

  const getMiniBars = (scaleFactor: number) => {
    const pts = series.slice(-8);
    if (pts.length === 8) {
      const maxKw = Math.max(1, ...pts.map((p) => p.total_kw));
      return pts.map((p) => Math.max(6, Math.round((p.total_kw / maxKw) * 28 * scaleFactor)));
    }
    return [14, 20, 11, 24, 17, 22, 13, 26].map((h) => Math.max(6, Math.round(h * scaleFactor)));
  };

  const hoveredMeta = HOLO_BUILDINGS.find((b) => b.key === hoveredKey) || null;
  const hoveredMetrics = hoveredMeta ? getMetrics(hoveredMeta) : null;

  const activeMeta =
    hoveredMeta || HOLO_BUILDINGS.find((b) => b.backendSlug === selectedBuilding) || null;
  const activeMetrics = activeMeta ? getMetrics(activeMeta) : null;

  const widgetBars = [
    { h: Math.min(44, Math.max(8, Math.round((sj2.kw / 80) * 44))), color: "#F59E0B", op: 1 },
    { h: Math.min(44, Math.max(6, Math.round((sj2.solar / 40) * 34))), color: "#F59E0B", op: 0.55 },
    { h: Math.min(44, Math.max(8, Math.round((sj1.kw / 80) * 44))), color: "#10B981", op: 1 },
    { h: Math.min(44, Math.max(6, Math.round((sj1.solar / 40) * 34))), color: "#10B981", op: 0.55 },
    { h: Math.min(44, Math.max(8, Math.round((mil.kw / 80) * 44))), color: "#A78BFA", op: 1 },
    { h: Math.min(44, Math.max(6, Math.round((mil.solar / 40) * 34))), color: "#A78BFA", op: 0.55 },
    { h: Math.min(44, Math.max(8, Math.round((adm.kw / 80) * 44))), color: "#38BDF8", op: 1 },
    { h: Math.min(44, Math.max(6, Math.round((adm.solar / 40) * 34))), color: "#38BDF8", op: 0.55 },
  ];

  const nodeOpacity = (key: string) => {
    if (hoveredKey && hoveredKey !== key) return 0.58;
    if (layerMode === "alerts" && key === "admin-block") return 0.45;
    return 1;
  };

  return (
    <section className="view-enter relative flex-1 rounded-lg bg-light-surface-container-lowest dark:bg-slate-navy border border-light-outline-variant dark:border-dark-outline-variant blueprint-grid p-6 flex flex-col justify-between overflow-hidden min-h-[780px]">
      {/* Top Header + Interactive Layer Switcher + Glassmorphic Overview Card */}
      <div className="flex flex-wrap items-start justify-between gap-6 z-10">
        <div className="flex flex-col gap-3">
          <div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface uppercase tracking-wide">
              Ampora Campus Energy Map
            </h1>
            <p className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-widest mt-1">
              Hover a block for live telemetry • Click any block to open its full breakdown
            </p>
          </div>

          {/* Interactive Layer Pills */}
          <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-md bg-light-surface-container-low/90 dark:bg-dark-surface-container/90 border border-light-outline-variant dark:border-dark-outline-variant w-fit">
            {(
              [
                { id: "all", label: "All Load" },
                { id: "hvac", label: "HVAC Layer" },
                { id: "solar", label: "Solar Offset" },
                { id: "alerts", label: "Waste Alerts" },
              ] as { id: LayerMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayerMode(m.id)}
                className={`px-3 py-1 rounded font-label text-label-md transition-all duration-150 ${
                  layerMode === m.id
                    ? "bg-electric-cyan text-slate-navy shadow-sm"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Glassmorphic Top-Right Overview Widget */}
        <div className="w-80 p-4 rounded-md bg-light-surface-container-low/90 dark:bg-dark-surface-container/85 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant shadow-lg">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface uppercase tracking-wider">
              Total Consumption Today
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 mb-3">
            <svg viewBox="0 0 124 56" className="w-36 h-14" aria-label="Campus building consumption vs solar bars">
              {widgetBars.map((b, idx) => (
                <rect
                  key={idx}
                  x={4 + idx * 15}
                  y={52 - b.h}
                  width="10"
                  height={b.h}
                  rx="1.5"
                  fill={b.color}
                  opacity={b.op}
                  className="transition-all duration-300"
                />
              ))}
            </svg>

            <div className="relative w-16 h-16 flex items-center justify-center shrink-0" title="Solar offset % of campus load">
              <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90" aria-hidden="true">
                <circle cx="32" cy="32" r="24" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="7" />
                <circle
                  cx="32"
                  cy="32"
                  r="24"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="7"
                  strokeDasharray="150.8"
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  className="transition-all duration-500"
                />
              </svg>
              <span className="absolute font-mono tabular-nums text-mono-sm text-light-on-surface dark:text-dark-on-surface">
                {solarPct}%
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              <span>Solar Offset</span>
              <span className="font-mono tabular-nums text-electric-cyan">{campusKw.toFixed(1)} kW Live</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
              <div
                className="smooth-bar h-full rounded-full bg-electric-cyan/75"
                style={{ width: `${Math.min(100, Math.round((campusKw / 220) * 100))}%` }}
              />
            </div>
            <div className="h-1.5 w-full rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
              <div className="smooth-bar h-full rounded-full bg-energy-emerald/75" style={{ width: `${solarPct}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Enlarged & Closer Interactive Spatial Campus Hologram Map */}
      <div className="relative flex-1 w-full flex items-center justify-center my-2">
        <svg
          viewBox="0 0 1040 560"
          className="w-full max-w-[1040px] h-auto"
          role="img"
          aria-label="Interactive 3D Campus Hologram Map"
        >
          {/* Architectural Campus Perimeter & Road Guide Lines */}
          <path d="M120,38 L230,38 Q255,38 252,70 L215,320" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="1.5" />
          <line x1="270" y1="52" x2="760" y2="52" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />

          {/* 1. TOP-LEFT: SILVER JUBILEE-2 (Amber) */}
          <g
            style={{ opacity: nodeOpacity("silver-jubilee-2") }}
            className={`holo-node ${hoveredKey === "silver-jubilee-2" ? "is-selected" : ""}`}
            tabIndex={0}
            role="button"
            aria-label={`Silver Jubilee-2 ${sj2.displayTag}`}
            onClick={() => onSelectBuildingAndOpenDetails("hostel-block", "Silver Jubilee-2", "#F59E0B")}
            onMouseEnter={() => setHoveredKey("silver-jubilee-2")}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey("silver-jubilee-2")}
            onBlur={() => setHoveredKey(null)}
          >
            <polygon points="274,24 362,24 342,242 252,242" fill="rgba(245,158,11,0.06)" stroke="#F59E0B" strokeWidth="1.2" opacity="0.6" />
            <polygon points="288,12 362,12 344,210 268,210" fill="rgba(245,158,11,0.18)" stroke="#F59E0B" strokeWidth="2" />
            <polygon points="268,210 344,210 338,232 262,232" fill="rgba(245,158,11,0.26)" stroke="#F59E0B" strokeWidth="1.6" />
            <polygon points="288,12 268,210 262,232 282,34" fill="rgba(245,158,11,0.12)" stroke="#F59E0B" strokeWidth="1.4" />
            <polygon points="362,12 344,210 338,232 356,34" fill="rgba(245,158,11,0.15)" stroke="#F59E0B" strokeWidth="1.4" />
            <circle cx="316" cy="108" r="3.5" fill="#F59E0B" />
            <polyline points="316,108 370,48 394,48" fill="none" stroke="#F59E0B" strokeWidth="1.5" />
            <rect x="394" y="34" width="184" height="28" rx="4" fill="rgba(12,17,29,0.92)" stroke="#F59E0B" strokeWidth="1.2" />
            <text x="404" y="52" fill="#F1F5F9" fontFamily="Plus Jakarta Sans" fontSize="11.5" fontWeight="700">
              SILVER JUBILEE-2 • {sj2.displayTag}
            </text>
            <g transform="translate(394, 74)">
              {getMiniBars(0.95).map((h, i) => (
                <rect key={i} x={i * 10} y={32 - h} width="6" height={h} rx="1" fill="#F59E0B" opacity={0.75 + (i % 2) * 0.25} />
              ))}
              <line x1="-4" y1="34" x2="82" y2="34" stroke="#F59E0B" strokeWidth="1" opacity="0.5" />
            </g>
          </g>

          {/* 2. BOTTOM-LEFT: SILVER JUBLIEE-1 (Emerald) */}
          <g
            style={{ opacity: nodeOpacity("silver-jubilee-1") }}
            className={`holo-node ${hoveredKey === "silver-jubilee-1" ? "is-selected" : ""}`}
            tabIndex={0}
            role="button"
            aria-label={`Silver Jubilee-1 ${sj1.displayTag}`}
            onClick={() => onSelectBuildingAndOpenDetails("lab-block", "Silver Jubilee-1", "#10B981")}
            onMouseEnter={() => setHoveredKey("silver-jubilee-1")}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey("silver-jubilee-1")}
            onBlur={() => setHoveredKey(null)}
          >
            <polygon points="256,262 358,262 334,544 232,544" fill="rgba(16,185,129,0.06)" stroke="#10B981" strokeWidth="1.2" opacity="0.6" />
            <polygon points="270,248 358,248 336,512 246,512" fill="rgba(16,185,129,0.16)" stroke="#10B981" strokeWidth="2" />
            <polygon points="246,512 336,512 330,534 240,534" fill="rgba(16,185,129,0.24)" stroke="#10B981" strokeWidth="1.6" />
            <polygon points="270,248 246,512 240,534 264,270" fill="rgba(16,185,129,0.12)" stroke="#10B981" strokeWidth="1.4" />
            <polygon points="358,248 336,512 330,534 352,270" fill="rgba(16,185,129,0.15)" stroke="#10B981" strokeWidth="1.4" />
            <circle cx="304" cy="368" r="3.5" fill="#10B981" />
            <polyline points="304,368 366,304 394,304" fill="none" stroke="#10B981" strokeWidth="1.5" />
            <rect x="394" y="290" width="184" height="28" rx="4" fill="rgba(12,17,29,0.92)" stroke="#10B981" strokeWidth="1.2" />
            <text x="404" y="308" fill="#F1F5F9" fontFamily="Plus Jakarta Sans" fontSize="11.5" fontWeight="700">
              SILVER JUBILEE-1 • {sj1.displayTag}
            </text>
            <g transform="translate(394, 330)">
              {getMiniBars(0.85).map((h, i) => (
                <rect key={i} x={i * 10} y={32 - h} width="6" height={h} rx="1" fill="#10B981" opacity={0.75 + (i % 2) * 0.25} />
              ))}
              <line x1="-4" y1="34" x2="82" y2="34" stroke="#10B981" strokeWidth="1" opacity="0.5" />
            </g>
          </g>

          {/* 3. CENTER-RIGHT: MILLENIUM (Violet) */}
          <g
            style={{ opacity: nodeOpacity("millenium") }}
            className={`holo-node ${hoveredKey === "millenium" ? "is-selected" : ""}`}
            tabIndex={0}
            role="button"
            aria-label={`Millenium ${mil.displayTag}`}
            onClick={() => onSelectBuildingAndOpenDetails("academic-block", "Millenium Block", "#A78BFA")}
            onMouseEnter={() => setHoveredKey("millenium")}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey("millenium")}
            onBlur={() => setHoveredKey(null)}
          >
            <polygon points="462,158 756,158 774,332 680,332 668,218 462,218" fill="rgba(167,139,250,0.06)" stroke="#A78BFA" strokeWidth="1.2" opacity="0.6" />
            <polygon points="474,132 752,132 768,298 690,298 678,188 474,188" fill="rgba(167,139,250,0.18)" stroke="#A78BFA" strokeWidth="2" />
            <polygon points="474,188 678,188 672,210 474,210" fill="rgba(167,139,250,0.26)" stroke="#A78BFA" strokeWidth="1.6" />
            <polygon points="690,298 768,298 762,320 684,320" fill="rgba(167,139,250,0.26)" stroke="#A78BFA" strokeWidth="1.6" />
            <polygon points="678,188 690,298 684,320 672,210" fill="rgba(167,139,250,0.14)" stroke="#A78BFA" strokeWidth="1.4" />
            <circle cx="718" cy="218" r="3.5" fill="#A78BFA" />
            <polyline points="718,218 774,158 802,158" fill="none" stroke="#A78BFA" strokeWidth="1.5" />
            <rect x="802" y="144" width="168" height="28" rx="4" fill="rgba(12,17,29,0.92)" stroke="#A78BFA" strokeWidth="1.2" />
            <text x="812" y="162" fill="#F1F5F9" fontFamily="Plus Jakarta Sans" fontSize="11.5" fontWeight="700">
              MILLENIUM • {mil.displayTag}
            </text>
            <g transform="translate(802, 184)">
              {getMiniBars(1.0).map((h, i) => (
                <rect key={i} x={i * 10} y={32 - h} width="6" height={h} rx="1" fill="#A78BFA" opacity={0.75 + (i % 2) * 0.25} />
              ))}
              <line x1="-4" y1="34" x2="82" y2="34" stroke="#A78BFA" strokeWidth="1" opacity="0.5" />
            </g>
          </g>

          {/* 4. BOTTOM-RIGHT: ADMIN BLOCK (Azure Signal) */}
          <g
            style={{ opacity: nodeOpacity("admin-block") }}
            className={`holo-node ${hoveredKey === "admin-block" ? "is-selected" : ""}`}
            tabIndex={0}
            role="button"
            aria-label={`Admin Block ${adm.displayTag}`}
            onClick={() => onSelectBuildingAndOpenDetails("admin-block", "Admin Block", "#38BDF8")}
            onMouseEnter={() => setHoveredKey("admin-block")}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey("admin-block")}
            onBlur={() => setHoveredKey(null)}
          >
            <polygon points="454,376 756,376 792,534 454,462" fill="rgba(56,189,248,0.06)" stroke="#38BDF8" strokeWidth="1.2" opacity="0.6" />
            <polygon points="468,354 752,354 784,504 468,440" fill="rgba(56,189,248,0.18)" stroke="#38BDF8" strokeWidth="2" />
            <polygon points="468,440 784,504 778,528 468,462" fill="rgba(56,189,248,0.26)" stroke="#38BDF8" strokeWidth="1.6" />
            <polygon points="752,354 784,504 778,528 746,378" fill="rgba(56,189,248,0.15)" stroke="#38BDF8" strokeWidth="1.4" />
            <circle cx="734" cy="432" r="3.5" fill="#38BDF8" />
            <polyline points="734,432 786,378 812,378" fill="none" stroke="#38BDF8" strokeWidth="1.5" />
            <rect x="812" y="364" width="168" height="28" rx="4" fill="rgba(12,17,29,0.92)" stroke="#38BDF8" strokeWidth="1.2" />
            <text x="822" y="382" fill="#F1F5F9" fontFamily="Plus Jakarta Sans" fontSize="11.5" fontWeight="700">
              ADMIN BLOCK • {adm.displayTag}
            </text>
            <g transform="translate(812, 404)">
              {getMiniBars(0.75).map((h, i) => (
                <rect key={i} x={i * 10} y={32 - h} width="6" height={h} rx="1" fill="#38BDF8" opacity={0.75 + (i % 2) * 0.25} />
              ))}
              <line x1="-4" y1="34" x2="82" y2="34" stroke="#38BDF8" strokeWidth="1" opacity="0.5" />
            </g>
          </g>
        </svg>

        {/* Glassmorphic Hover Card Positioned Beside the Hovered Block */}
        {hoveredMeta && hoveredMetrics && (
          <div
            key={hoveredMeta.key}
            style={{
              left: hoveredMeta.popoverPos.left,
              top: hoveredMeta.popoverPos.top,
              borderColor: hoveredMeta.color,
            }}
            className="popover-enter pointer-events-none absolute z-30 w-72 p-4 rounded-md bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-lowest/95 backdrop-blur-lg border shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                {hoveredMeta.fullName}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                  hoveredMetrics.alertCount > 0
                    ? "bg-crimson/20 text-light-error dark:text-dark-error"
                    : "bg-energy-emerald/20 text-energy-emerald"
                }`}
              >
                {hoveredMetrics.alertCount > 0 ? `${hoveredMetrics.alertCount} Alert` : "Optimal"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-y-2 gap-x-3 font-body text-body-md">
              <div>
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Live Meter
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-electric-cyan">
                  {hoveredMetrics.kw.toFixed(1)} kW
                </span>
              </div>
              <div>
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Rooftop Solar
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-energy-emerald">
                  {hoveredMetrics.solar.toFixed(1)} kW
                </span>
              </div>
              <div className="col-span-2">
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Top Estimated Load
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-light-on-surface dark:text-dark-on-surface">
                  {hoveredMetrics.topLoad}
                </span>
              </div>
              <div className="col-span-2 flex items-center justify-between pt-1 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {hoveredMetrics.floors} Floors • {hoveredMetrics.hours}
                </span>
                <span className="font-label text-label-sm text-electric-cyan">Click for details →</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Telemetry Inspector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant z-10">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              Selected Block
            </span>
            <span className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
              {activeMeta ? activeMeta.fullName : "All Campus Buildings"}
            </span>
          </div>
          <div>
            <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              Live Meter
            </span>
            <span className="font-mono tabular-nums text-mono-md text-electric-cyan">
              {activeMetrics ? `${activeMetrics.kw.toFixed(1)} kW` : `${campusKw.toFixed(1)} kW`}
            </span>
          </div>
          <div>
            <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              Rooftop Solar
            </span>
            <span className="font-mono tabular-nums text-mono-md text-energy-emerald">
              {activeMetrics ? `${activeMetrics.solar.toFixed(1)} kW` : `${campusSolar.toFixed(1)} kW`}
            </span>
          </div>
          <div>
            <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              Top Estimated Load
            </span>
            <span className="font-mono tabular-nums text-mono-md text-light-on-surface dark:text-dark-on-surface">
              {activeMetrics ? activeMetrics.topLoad : `ACs: ${(mil.kw * 0.6).toFixed(1)} kW`}
            </span>
          </div>
          <div>
            <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              Open Alerts
            </span>
            <span className="font-mono tabular-nums text-mono-md text-solar-amber">
              {activeMetrics
                ? `${activeMetrics.alertCount} Alerts (Rs ${activeMetrics.wasteInr.toLocaleString()})`
                : `${openAlerts.length} Alerts`}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigateOverview("overview")}
          className="inline-flex items-center gap-2 px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-electric-cyan/40 text-light-on-surface dark:text-electric-cyan font-label text-label-md hover:border-electric-cyan transition-colors duration-150"
        >
          <span>View Charts in Overview</span>
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            arrow_forward
          </span>
        </button>
      </div>
    </section>
  );
}
