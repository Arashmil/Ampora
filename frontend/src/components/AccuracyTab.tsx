"use client";
import React, { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { EstimatedBadge, InfoTip, SimulatedBadge } from "./TooltipBadge";

interface AccuracyResponse {
  building_name: string;
  disaggregator: {
    version: string;
    metrics: {
      train_start?: string;
      train_end?: string;
      test_start?: string;
      test_end?: string;
      test_rows?: number;
      overall_mae_kw?: number;
      overall_f1?: number;
      total_energy_error_pct?: number;
      mae_kw?: Record<string, number>;
      f1_on_off?: Record<string, number>;
    };
  };
  forecaster?: {
    version: string;
    metrics: {
      overall_mape_pct?: number;
      overall_rmse_kw?: number;
      backtest_days?: number;
      per_building?: Record<string, { mape_pct: number; rmse_kw: number }>;
    };
  };
  version_history: Array<{
    version: string;
    trained_at: string;
    is_active: boolean;
    overall_mae_kw: number;
    overall_f1: number;
    notes: string;
  }>;
  overlay: Array<{
    label: string;
    true_ac_kw: number;
    est_ac_kw: number;
    true_lights_kw: number;
    est_lights_kw: number;
    true_lab_kw: number;
    est_lab_kw: number;
    true_pump_kw: number;
    est_pump_kw: number;
  }>;
}

export function AccuracyTab({
  buildingSlug,
  onExplain,
}: {
  buildingSlug: string;
  onExplain: (prompt: string) => void;
}) {
  const effectiveSlug = buildingSlug === "all" ? "academic-block" : buildingSlug;
  const [data, setData] = useState<AccuracyResponse | null>(null);
  const [selectedApp, setSelectedApp] = useState<"ac" | "lights" | "lab" | "pump">("ac");
  const [retraining, setRetraining] = useState(false);
  const [retrainMsg, setRetrainMsg] = useState<string | null>(null);

  const load = () => {
    fetch(`/api/accuracy?building_slug=${effectiveSlug}`)
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [effectiveSlug]);

  const handleRetrain = async () => {
    setRetraining(true);
    setRetrainMsg(null);
    try {
      const r = await fetch("/api/models/retrain", { method: "POST" });
      const res = await r.json();
      setRetrainMsg(
        res.replaced
          ? `Promoted new model ${res.active_version}!`
          : `Kept active model ${res.active_version} (candidate did not beat accuracy).`
      );
      load();
    } finally {
      setRetraining(false);
    }
  };

  const dm = data?.disaggregator?.metrics || {};
  const fm = data?.forecaster?.metrics || {};
  const bldgFc = fm.per_building?.[effectiveSlug];
  const appKeys = [
    { key: "ac_kw", label: "ACs" },
    { key: "lights_kw", label: "Lights" },
    { key: "lab_equipment_kw", label: "Lab / IT Equipment" },
    { key: "water_pump_kw", label: "Water Pump" },
  ];

  const chartKeyMap = {
    ac: { t: "true_ac_kw", e: "est_ac_kw", name: "AC Load (kW)" },
    lights: { t: "true_lights_kw", e: "est_lights_kw", name: "Lights Load (kW)" },
    lab: { t: "true_lab_kw", e: "est_lab_kw", name: "Lab / IT Load (kW)" },
    pump: { t: "true_pump_kw", e: "est_pump_kw", name: "Water Pump Load (kW)" },
  }[selectedApp];

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs text-[var(--muted)] flex items-center">
            Average Error (MAE)
            <InfoTip text="Mean Absolute Error: how many kW off our estimate is on average on days the model never trained on." />
          </div>
          <div className="text-2xl font-bold mt-1">{dm.overall_mae_kw ?? "—"} kW</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">
            Evaluated on {dm.test_rows?.toLocaleString() ?? "—"} held-out test minutes
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs text-[var(--muted)] flex items-center">
            On / Off Detection Score (F1)
            <InfoTip text="1.00 = perfect detection of when an appliance is ON vs OFF on unseen days." />
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{dm.overall_f1 ?? "—"}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">Strict time-based 45d train / 15d test split</div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs text-[var(--muted)] flex items-center">
            Total Energy Error %
            <InfoTip text="Percentage difference between total estimated kWh and total hidden ground-truth kWh over the 15 test days." />
          </div>
          <div className="text-2xl font-bold mt-1">{dm.total_energy_error_pct ?? "—"}%</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">Active model: {data?.disaggregator?.version}</div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs text-[var(--muted)] flex items-center">
            Next-Day Forecast Error
            <InfoTip text="10-day held-out hourly demand backtest error (MAPE & RMSE) for the selected building and campus overall." />
          </div>
          <div className="text-2xl font-bold mt-1">
            {bldgFc?.mape_pct ?? fm.overall_mape_pct ?? "—"}% MAPE
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-1">
            {bldgFc?.rmse_kw ?? fm.overall_rmse_kw ?? "—"} kW RMSE • Campus: {fm.overall_mape_pct ?? "—"}%
          </div>
        </div>
      </div>

      {/* Per-appliance table */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">Per-Appliance Accuracy (Unseen Test Days)</h2>
            <SimulatedBadge />
            <EstimatedBadge />
          </div>
          <button
            onClick={() => onExplain("How accurate are the appliance estimates on unseen test days?")}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Explain this
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 pr-4">Appliance Type</th>
                <th className="py-2 pr-4">Error (MAE kW)</th>
                <th className="py-2 pr-4">On/Off F1 Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {appKeys.map((a) => (
                <tr key={a.key}>
                  <td className="py-2.5 pr-4 font-medium">{a.label}</td>
                  <td className="py-2.5 pr-4">{dm.mae_kw?.[a.key] ?? "—"} kW</td>
                  <td className="py-2.5 pr-4">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-xs font-medium">
                      {dm.f1_on_off?.[a.key] ?? "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* True vs Estimated Overlay Chart */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold">
              True vs Estimated Overlay — {data?.building_name}
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Compares our single-meter ML estimate against the simulator&apos;s hidden ground truth
            </p>
          </div>
          <div className="flex gap-1.5">
            {(["ac", "lights", "lab", "pump"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setSelectedApp(k)}
                className={`px-3 py-1 rounded-lg text-xs font-medium capitalize border ${
                  selectedApp === k
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "border-[var(--border)] hover:border-emerald-500"
                }`}
              >
                {k === "lab" ? "Lab/IT" : k}
              </button>
            ))}
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data?.overlay || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
              <YAxis tick={{ fontSize: 11 }} unit=" kW" />
              <Tooltip />
              <Legend />
              <Line
                type="monotone"
                dataKey={chartKeyMap.t}
                name={`Hidden Ground Truth ${chartKeyMap.name}`}
                stroke="#0ea5e9"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey={chartKeyMap.e}
                name={`Estimated ${chartKeyMap.name}`}
                stroke="#10b981"
                strokeWidth={2}
                strokeDasharray="5 3"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Learning Loop / Model Versions */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold">Model Versions &amp; Learning Loop</h2>
            <p className="text-xs text-[var(--muted)]">
              Retraining compares candidate accuracy on the same test days and only promotes if it improves
            </p>
          </div>
          <button
            onClick={handleRetrain}
            disabled={retraining}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retraining ? "animate-spin" : ""}`} />
            {retraining ? "Retraining..." : "Retrain models"}
          </button>
        </div>

        {retrainMsg && (
          <div className="mb-3 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
            {retrainMsg}
          </div>
        )}

        <div className="space-y-2">
          {(data?.version_history || []).map((v) => (
            <div
              key={v.version}
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-[var(--border)] text-xs"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold">{v.version}</span>
                {v.is_active && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600">
                    <CheckCircle2 className="w-3 h-3" /> Active
                  </span>
                )}
                <span className="text-[var(--muted)]">{v.notes}</span>
              </div>
              <div className="font-medium">
                MAE: {v.overall_mae_kw} kW • F1: {v.overall_f1}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
