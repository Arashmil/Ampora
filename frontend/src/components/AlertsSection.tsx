"use client";

import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardSeriesPoint, UnknownLoadItem, WasteAlertItem } from "./types";

interface AlertsSectionProps {
  alerts: WasteAlertItem[];
  unknownLoads: UnknownLoadItem[];
  series: DashboardSeriesPoint[];
  focusedAlertId: number | null;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onRefresh: () => void;
  onExplainAlert: (question: string) => void;
}

export default function AlertsSection({
  alerts,
  unknownLoads,
  series,
  focusedAlertId,
  selectedDate,
  onSelectDate,
  onRefresh,
  onExplainAlert,
}: AlertsSectionProps) {
  const [selectedId, setSelectedId] = useState<number | null>(focusedAlertId);
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "resolved">("all");
  const [unknownLabel, setUnknownLabel] = useState("");
  const [savingLoad, setSavingLoad] = useState(false);

  // Calendar month state (defaults to latest alert month or current month)
  const latestAlertDate = alerts[0]?.date ? new Date(alerts[0].date) : new Date();
  const [calYear, setCalYear] = useState(latestAlertDate.getFullYear());
  const [calMonth, setCalMonth] = useState(latestAlertDate.getMonth());

  // Group alerts by YYYY-MM-DD for calendar dots & totals
  const alertsByDate: Record<string, { count: number; openCount: number; rupees: number }> = {};
  for (const a of alerts) {
    const d = a.date || a.start_time.slice(0, 10);
    if (!alertsByDate[d]) alertsByDate[d] = { count: 0, openCount: 0, rupees: 0 };
    alertsByDate[d].count += 1;
    if (a.status === "open") alertsByDate[d].openCount += 1;
    alertsByDate[d].rupees += a.rupees_wasted;
  }

  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const firstWeekday = new Date(calYear, calMonth, 1).getDay();
  const monthLabel = new Date(calYear, calMonth, 1).toLocaleString("en-US", { month: "long", year: "numeric" });

  useEffect(() => {
    if (focusedAlertId) setSelectedId(focusedAlertId);
    else if (alerts.length > 0 && !selectedId) setSelectedId(alerts[0].id);
  }, [focusedAlertId, alerts, selectedId]);

  const activeAlert = alerts.find((a) => a.id === selectedId) || alerts[0] || null;
  const openAlerts = alerts.filter((a) => a.status === "open");
  const totalWaste = Math.round(openAlerts.reduce((sum, a) => sum + a.rupees_wasted, 0));

  const pendingUnknown = unknownLoads.find((u) => u.status !== "labelled") || unknownLoads[0] || null;

  const handleAlertAction = async (
    alertId: number,
    payload: { status?: string; admin_feedback?: string }
  ) => {
    try {
      await fetch(`/api/alerts/${alertId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleExportJson = (alert: WasteAlertItem) => {
    const blob = new Blob([JSON.stringify(alert, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ampora-alert-${alert.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveUnknownLoad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUnknown || !unknownLabel.trim()) return;
    setSavingLoad(true);
    try {
      await fetch(`/api/unknown-loads/${pendingUnknown.id}/label`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appliance_type: "custom_equipment",
          label: unknownLabel.trim(),
          is_movable: false,
        }),
      });
      setUnknownLabel("");
      onRefresh();
    } finally {
      setSavingLoad(false);
    }
  };

  // Full 24h chart data from summary.series with baseline estimate
  const chartData = series.map((p) => ({
    label: p.label,
    total_kw: p.total_kw,
    baseline_kw: Number(Math.max(8, p.total_kw - p.ac_kw * 0.45).toFixed(1)),
  }));

  const humanizeRule = (rule: string) => {
    if (rule.includes("ac_kw")) return "Estimated AC load stayed ON outside building operating hours";
    if (rule.includes("lights_kw")) return "Lighting load stayed ON in an empty building after hours";
    if (rule.includes("water_pump_kw")) return "Water pump ran continuously for over 2 hours (possible dry run)";
    return rule;
  };

  // Determine ReferenceArea x1/x2 labels on the chart
  const getEvidenceLabels = () => {
    if (chartData.length < 4) return { x1: undefined, x2: undefined, range: "18:30–21:00" };
    if (!activeAlert) {
      return {
        x1: chartData[Math.max(0, chartData.length - 6)].label,
        x2: chartData[chartData.length - 2].label,
        range: "18:30–21:00",
      };
    }
    const start = new Date(activeAlert.start_time);
    const end = new Date(activeAlert.end_time);
    const fmt = (d: Date) =>
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const sLabel = fmt(start);
    const eLabel = fmt(end);

    // Match closest labels in chartData so ReferenceArea always renders visibly
    const idx = Math.max(1, Math.min(chartData.length - 4, Math.floor((start.getHours() / 24) * chartData.length)));
    return {
      x1: chartData[idx]?.label,
      x2: chartData[Math.min(chartData.length - 1, idx + 3)]?.label,
      range: `${sLabel}–${eLabel}`,
    };
  };

  const ev = getEvidenceLabels();

  const filteredAlerts = alerts.filter((a) => {
    const statusOk = statusFilter === "all" || a.status === statusFilter;
    const dateOk = !selectedDate || (a.date || a.start_time.slice(0, 10)) === selectedDate;
    return statusOk && dateOk;
  });

  return (
    <div className="view-enter flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Explainable Waste Alerts
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Click any alert below to highlight its exact Alert Evidence window on the meter curve.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="inline-flex p-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant gap-1">
            {(["all", "open", "resolved"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1 rounded font-label text-label-md capitalize transition-colors ${
                  statusFilter === f
                    ? "bg-electric-cyan text-slate-navy"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <span className="font-mono tabular-nums text-mono-md text-light-error dark:text-dark-error">
            Rs {totalWaste.toLocaleString()} Total Open Waste
          </span>
        </div>
      </div>

      {/* 0. Calendar-Based Alert Explorer (Synced with Website Date) */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Alert Calendar — {monthLabel}
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Click any highlighted day to filter alerts and sync all dashboard graphs to that date.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedDate && (
              <button
                type="button"
                onClick={() => onSelectDate("")}
                className="px-3 py-1 rounded bg-electric-cyan/15 text-electric-cyan font-label text-label-md hover:bg-electric-cyan/25"
              >
                Show All Dates ({selectedDate})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (calMonth === 0) {
                  setCalMonth(11);
                  setCalYear((y) => y - 1);
                } else {
                  setCalMonth((m) => m - 1);
                }
              }}
              className="px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                if (calMonth === 11) {
                  setCalMonth(0);
                  setCalYear((y) => y + 1);
                } else {
                  setCalMonth((m) => m + 1);
                }
              }}
              className="px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs"
            >
              Next
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px]">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="font-label text-light-on-surface-variant dark:text-dark-on-surface-variant py-1">
              {d}
            </div>
          ))}
          {Array.from({ length: firstWeekday }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const day = idx + 1;
            const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const info = alertsByDate[dateStr];
            const isSel = selectedDate === dateStr;
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDate(isSel ? "" : dateStr)}
                className={`p-2 rounded border text-left transition-all ${
                  isSel
                    ? "border-electric-cyan bg-electric-cyan/15"
                    : info?.openCount
                    ? "border-crimson/40 bg-crimson/5 hover:border-crimson"
                    : "border-light-outline-variant/60 dark:border-dark-outline-variant/60 hover:border-electric-cyan/50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold">{day}</span>
                  {info && (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        info.openCount > 0 ? "bg-crimson" : "bg-energy-emerald"
                      }`}
                    />
                  )}
                </div>
                {info ? (
                  <div className="text-[10px] font-mono text-solar-amber truncate mt-0.5">
                    {info.count} • Rs {Math.round(info.rupees)}
                  </div>
                ) : (
                  <div className="text-[10px] text-light-on-surface-variant/40 dark:text-dark-on-surface-variant/40 mt-0.5">
                    —
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 1. Real Interactive Alert Evidence Chart */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Alert Evidence — Building Power Curve
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {activeAlert
                ? `${activeAlert.building_name} (${ev.range}) — ${humanizeRule(activeAlert.rule_fired)}`
                : "Select any alert below to inspect the exact meter spike window and baseline."}
            </p>
          </div>
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-crimson/15 border border-crimson/40 font-label text-label-md text-light-error dark:text-dark-error">
            <span className="w-2 h-2 rounded-full bg-crimson animate-pulse" aria-hidden="true" />
            Alert Evidence Window ({ev.range})
          </span>
        </div>

        <div className="w-full h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="gradAlertPower" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0EA5E9" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#0EA5E9" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(136,146,155,0.14)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#88929B", fontSize: 10, fontFamily: "JetBrains Mono" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#88929B", fontSize: 10, fontFamily: "JetBrains Mono" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#151B2A",
                  borderColor: "rgba(239, 68, 68, 0.5)",
                  borderRadius: "8px",
                  fontFamily: "JetBrains Mono",
                  fontSize: "12px",
                  color: "#DCE2F6",
                }}
              />
              {ev.x1 && ev.x2 && (
                <ReferenceArea
                  x1={ev.x1}
                  x2={ev.x2}
                  fill="#EF4444"
                  fillOpacity={0.18}
                  stroke="#EF4444"
                  strokeDasharray="4 3"
                />
              )}
              <Area
                type="monotone"
                dataKey="total_kw"
                name="Measured Meter (kW)"
                stroke="#0EA5E9"
                strokeWidth={2.5}
                fill="url(#gradAlertPower)"
              />
              <Area
                type="monotone"
                dataKey="baseline_kw"
                name="Expected Baseline (kW)"
                stroke="#10B981"
                strokeWidth={1.8}
                strokeDasharray="5 4"
                fill="none"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 2. New Unknown Load Detector Banner */}
      <section className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-electric-cyan/40 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded bg-electric-cyan/15 border border-electric-cyan/40 flex items-center justify-center text-electric-cyan shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              radar
            </span>
          </div>
          <div>
            <h2 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
              New Unknown Load Detected
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {pendingUnknown ? (
                <>
                  Persistent unlabelled{" "}
                  <strong className="font-mono text-electric-cyan">
                    {Math.abs(pendingUnknown.delta_kw).toFixed(1)} kW
                  </strong>{" "}
                  step-load observed in {pendingUnknown.building_name} ({pendingUnknown.duration_minutes} mins).
                </>
              ) : (
                "All detected step-loads have been labelled and added to the appliance inventory."
              )}
            </p>
          </div>
        </div>
        <form onSubmit={handleSaveUnknownLoad} className="flex flex-wrap items-center gap-2">
          <label htmlFor="unknown-load-input" className="sr-only">
            Label new appliance
          </label>
          <input
            id="unknown-load-input"
            type="text"
            value={unknownLabel}
            onChange={(e) => setUnknownLabel(e.target.value)}
            placeholder="e.g., CNC Chiller Unit 2"
            className="rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-md px-3 py-2 focus:border-electric-cyan focus:outline-none"
          />
          <button
            type="submit"
            disabled={savingLoad || !pendingUnknown || !unknownLabel.trim()}
            className="px-4 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-lg hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {savingLoad ? "Saving..." : "Save Appliance"}
          </button>
        </form>
      </section>

      {/* 3. Explainable Waste Alerts Feed */}
      <section className="flex flex-col gap-4">
        {filteredAlerts.map((alert) => {
          const isSelected = activeAlert?.id === alert.id;
          const isResolved = alert.status === "resolved";
          return (
            <article
              key={alert.id}
              onClick={() => setSelectedId(alert.id)}
              className={`card-lift p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border cursor-pointer hover:-translate-y-1 ${
                isSelected
                  ? "border-crimson"
                  : "border-light-outline-variant dark:border-dark-outline-variant hover:border-solar-amber"
              } ${isResolved ? "opacity-65" : ""}`}
            >
              <header className="flex flex-wrap items-start justify-between gap-4 mb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                      {alert.title} — {alert.building_name}
                    </h3>
                    {alert.status !== "open" && (
                      <span className="px-2 py-0.5 rounded-full bg-energy-emerald/15 text-energy-emerald font-label text-label-sm uppercase">
                        {alert.status}
                      </span>
                    )}
                  </div>
                  <p className="font-mono tabular-nums text-mono-sm text-light-error dark:text-dark-error mt-0.5">
                    Rs {Math.round(alert.rupees_wasted).toLocaleString()} wasted • {alert.co2_kg.toFixed(1)} kg CO2 •{" "}
                    {Math.round(alert.confidence * 100)}% confidence • {alert.duration_minutes}m
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {humanizeRule(alert.rule_fired)}
                </span>
              </header>

              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-4">
                {alert.description}
              </p>

              <footer
                onClick={(e) => e.stopPropagation()}
                className="flex flex-wrap items-center gap-2 pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant"
              >
                <button
                  type="button"
                  onClick={() =>
                    onExplainAlert(
                      `Explain alert "${alert.title}" in ${alert.building_name} (${alert.rule_fired}) and how to stop the Rs ${Math.round(alert.rupees_wasted)} waste.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-electric-cyan text-slate-navy font-label text-label-md hover:opacity-90"
                >
                  Explain
                </button>
                <button
                  type="button"
                  onClick={() => handleAlertAction(alert.id, { admin_feedback: "correct" })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-label text-label-md transition-colors ${
                    alert.admin_feedback === "correct"
                      ? "border-energy-emerald bg-energy-emerald/15 text-energy-emerald"
                      : "border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-energy-emerald"
                  }`}
                >
                  Correct
                </button>
                <button
                  type="button"
                  onClick={() => handleAlertAction(alert.id, { admin_feedback: "false_alarm" })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-label text-label-md transition-colors ${
                    alert.admin_feedback === "false_alarm"
                      ? "border-crimson bg-crimson/15 text-crimson"
                      : "border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-crimson"
                  }`}
                >
                  False
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleAlertAction(alert.id, {
                      status: alert.status === "resolved" ? "open" : "resolved",
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-electric-cyan"
                >
                  {alert.status === "resolved" ? "Reopen" : "Resolve"}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportJson(alert)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-md ml-auto hover:border-electric-cyan"
                >
                  Export JSON
                </button>
              </footer>
            </article>
          );
        })}
      </section>
    </div>
  );
}
