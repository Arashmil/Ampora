"use client";
import React, { useEffect, useState } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Sun, Zap, Sparkles, Sliders } from "lucide-react";
import { InfoTip, SimulatedBadge } from "./TooltipBadge";

interface ForecastRow {
  timestamp: string;
  label: string;
  predicted_kw: number;
  actual_kw: number | null;
  temperature_c: number;
  solar_kw: number;
  is_backtest: boolean;
}

interface ScheduleData {
  building_name: string;
  pump_kw: number;
  duration_hours: number;
  baseline_window: { start_hour: number; end_hour: number; cost_inr: number; solar_pct: number };
  recommended_window: { start_hour: number; end_hour: number; cost_inr: number; solar_pct: number };
  daily_savings_inr: number;
  monthly_savings_inr: number;
  daily_co2_saved_kg: number;
  reason: string;
  hourly_profile: Array<{
    hour: number;
    label: string;
    tariff_inr: number;
    expected_solar_kw: number;
    base_load_kw: number;
    hourly_cost_inr: number;
    solar_share_pct: number;
  }>;
  what_if?: {
    start_hour: number;
    end_hour: number;
    cost_inr: number;
    solar_pct: number;
    savings_vs_baseline_inr: number;
  };
}

export function ForecastScheduleTab({
  buildingSlug,
  onExplain,
  initialStartHour,
}: {
  buildingSlug: string;
  onExplain: (prompt: string) => void;
  initialStartHour?: number;
}) {
  const effectiveSlug = buildingSlug === "all" ? "academic-block" : buildingSlug;
  const [forecast, setForecast] = useState<{
    building_name: string;
    metrics: {
      overall_mape_pct?: number;
      overall_rmse_kw?: number;
      per_building?: Record<string, { mape_pct: number; rmse_kw: number }>;
    };
    rows: ForecastRow[];
  } | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [whatIfHour, setWhatIfHour] = useState<number>(initialStartHour ?? 11);

  useEffect(() => {
    if (initialStartHour !== undefined) setWhatIfHour(initialStartHour);
  }, [initialStartHour]);

  useEffect(() => {
    fetch(`/api/forecast?building_slug=${effectiveSlug}`)
      .then((r) => r.json())
      .then(setForecast)
      .catch(() => {});
  }, [effectiveSlug]);

  useEffect(() => {
    fetch(`/api/schedule?building_slug=${effectiveSlug}&start_hour=${whatIfHour}`)
      .then((r) => r.json())
      .then(setSchedule)
      .catch(() => {});
  }, [effectiveSlug, whatIfHour]);

  return (
    <div className="space-y-6">
      {/* Forecast Section */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">
                Next-Day Demand Forecast — {forecast?.building_name || "Loading..."}
              </h2>
              <SimulatedBadge />
              <InfoTip text="Predicted hourly power (kW) using LightGBM with weekday, timetable, recent days, and Open-Meteo weather." />
            </div>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Held-out 10-day backtest error ({forecast?.building_name || effectiveSlug}):{" "}
              <strong>
                {forecast?.metrics?.per_building?.[effectiveSlug]?.mape_pct ??
                  forecast?.metrics?.overall_mape_pct ??
                  "—"}
                % MAPE
              </strong>{" "}
              <InfoTip text="MAPE (Mean Absolute Percentage Error): average % difference between predicted and actual demand on unseen days." />{" "}
              •{" "}
              <strong>
                {forecast?.metrics?.per_building?.[effectiveSlug]?.rmse_kw ??
                  forecast?.metrics?.overall_rmse_kw ??
                  "—"}{" "}
                kW RMSE
              </strong>
              <span className="ml-2 opacity-80">
                (Campus overall: {forecast?.metrics?.overall_mape_pct ?? "—"}% MAPE •{" "}
                {forecast?.metrics?.overall_rmse_kw ?? "—"} kW RMSE)
              </span>
            </p>
          </div>
          <button
            onClick={() =>
              onExplain(`Explain tomorrow's demand forecast and expected peak for ${effectiveSlug}`)
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Explain this
          </button>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={forecast?.rows || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
              <YAxis tick={{ fontSize: 11 }} unit=" kW" />
              <Tooltip />
              <Legend />
              <Area
                type="monotone"
                dataKey="actual_kw"
                name="Actual Meter (kW)"
                stroke="#0ea5e9"
                fill="#0ea5e9"
                fillOpacity={0.15}
                connectNulls={false}
              />
              <Area
                type="monotone"
                dataKey="predicted_kw"
                name="Predicted Demand (kW)"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.18}
              />
              <Area
                type="monotone"
                dataKey="solar_kw"
                name="Expected Rooftop Solar (kW)"
                stroke="#f59e0b"
                fill="#f59e0b"
                fillOpacity={0.12}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Smart Scheduling + What-If Slider */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-500" />
              <h2 className="text-base font-semibold">
                Smart Water Pump Scheduler (Movable Load)
              </h2>
              <InfoTip text="We only recommend shifting movable loads like water pumps—never classrooms or labs. Moving pumps to sunny, low-tariff hours cuts bills." />
            </div>
            <p className="text-xs text-[var(--muted)] mt-0.5">{schedule?.reason}</p>
          </div>
          <button
            onClick={() =>
              onExplain(`What if the pump in ${effectiveSlug} ran at ${whatIfHour}:00?`)
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Explain this
          </button>
        </div>

        {/* Interactive What-If Slider */}
        <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 mb-5">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <span>What-If Pump Start Time:</span>
              <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-mono text-xs">
                {String(whatIfHour).padStart(2, "0")}:00 –{" "}
                {String((whatIfHour + (schedule?.duration_hours || 2)) % 24).padStart(2, "0")}:00
              </span>
            </div>
            <div className="text-xs text-[var(--muted)]">
              Best Recommended:{" "}
              <button
                onClick={() => setWhatIfHour(schedule?.recommended_window.start_hour ?? 11)}
                className="font-semibold text-emerald-600 underline"
              >
                {String(schedule?.recommended_window.start_hour ?? 11).padStart(2, "0")}:00
              </button>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={23}
            value={whatIfHour}
            onChange={(e) => setWhatIfHour(Number(e.target.value))}
            className="w-full accent-emerald-600 cursor-pointer"
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <div className="p-3 rounded-lg bg-[var(--card)] border border-[var(--border)]">
              <div className="text-[11px] text-[var(--muted)]">Selected Window Cost</div>
              <div className="text-lg font-bold">
                Rs {schedule?.what_if?.cost_inr ?? "—"}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--card)] border border-[var(--border)]">
              <div className="text-[11px] text-[var(--muted)]">Rooftop Solar Used</div>
              <div className="text-lg font-bold text-amber-500">
                {schedule?.what_if?.solar_pct ?? 0}%
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--card)] border border-[var(--border)]">
              <div className="text-[11px] text-[var(--muted)]">Savings vs Evening Peak</div>
              <div className="text-lg font-bold text-emerald-600">
                Rs {schedule?.what_if?.savings_vs_baseline_inr ?? 0}/day
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--card)] border border-[var(--border)]">
              <div className="text-[11px] text-[var(--muted)]">Optimal Monthly Savings</div>
              <div className="text-lg font-bold text-emerald-600">
                Rs {schedule?.monthly_savings_inr ?? 0}/mo
              </div>
            </div>
          </div>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={schedule?.hourly_profile || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="expected_solar_kw" name="Expected Solar (kW)" fill="#f59e0b" />
              <Bar dataKey="hourly_cost_inr" name="Grid Cost to Run Pump (Rs/hr)" fill="#6366f1" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
