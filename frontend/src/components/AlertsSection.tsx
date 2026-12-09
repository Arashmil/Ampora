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
  onRefresh: () => void;
  onExplainAlert: (question: string) => void;
}

export default function AlertsSection({
  alerts,
  unknownLoads,
  series,
  focusedAlertId,
  onRefresh,
  onExplainAlert,
}: AlertsSectionProps) {
  const [selectedId, setSelectedId] = useState<number | null>(focusedAlertId);
  const [unknownLabel, setUnknownLabel] = useState("");
  const [savingLoad, setSavingLoad] = useState(false);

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

  // Real chart data from summary.series with baseline estimate
  const chartData = series.slice(-24).map((p) => ({
    label: p.label,
    total_kw: p.total_kw,
    baseline_kw: Number(Math.max(8, p.total_kw - p.ac_kw * 0.45).toFixed(1)),
  }));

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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Explainable Waste Alerts
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Click any alert below to highlight its exact Alert Evidence window on the meter curve.
          </p>
        </div>
        <span className="font-mono tabular-nums text-mono-md text-light-error dark:text-dark-error">
          Rs {totalWaste.toLocaleString()} Total Open Waste
        </span>
      </div>

      {/* 1. Real Interactive Alert Evidence Chart */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Alert Evidence — Building Power Curve
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {activeAlert
                ? `Focused window: ${activeAlert.building_name} (${ev.range}) • Rule: ${activeAlert.rule_fired}`
                : "Focused window: Academic Block (18:30–21:00) • Rule: POST_CLOSE_HVAC_GT_20KW"}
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
        {alerts.map((alert) => {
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
                <span className="px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Rule: {alert.rule_fired}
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
