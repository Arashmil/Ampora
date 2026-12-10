"use client";

import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface ForecastSchedulerSectionProps {
  selectedBuilding: string;
  onExplainForecast: (question: string) => void;
}

interface ForecastRow {
  label: string;
  predicted_kw: number;
  actual_kw: number | null;
  solar_kw: number;
}

export default function ForecastSchedulerSection({
  selectedBuilding,
  onExplainForecast,
}: ForecastSchedulerSectionProps) {
  const [rows, setRows] = useState<ForecastRow[]>([]);
  const [mape, setMape] = useState<number>(4.2);
  const [rmse, setRmse] = useState<number>(5.8);
  const [startHour, setStartHour] = useState<number>(11.5);
  const [durationHours, setDurationHours] = useState<number>(3);
  const [bestHour, setBestHour] = useState<number>(11.5);
  const [whatIfCost, setWhatIfCost] = useState<number>(64);
  const [solarPct, setSolarPct] = useState<number>(92);
  const [dailySavings, setDailySavings] = useState<number>(615);

  const bSlug = selectedBuilding === "all" ? "academic-block" : selectedBuilding;

  useEffect(() => {
    fetch(`/api/forecast?building_slug=${encodeURIComponent(bSlug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.rows) setRows(d.rows.slice(-48));
        if (d?.metrics) {
          if (d.metrics.overall_mape_pct != null) setMape(Number(d.metrics.overall_mape_pct));
          if (d.metrics.overall_rmse_kw != null) setRmse(Number(d.metrics.overall_rmse_kw));
        }
      })
      .catch(() => {});
  }, [bSlug]);

  useEffect(() => {
    const hInt = Math.floor(startHour);
    fetch(
      `/api/schedule?building_slug=${encodeURIComponent(bSlug)}&start_hour=${hInt}&duration_hours=${durationHours}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.recommended_window?.start_hour != null) {
          setBestHour(d.recommended_window.start_hour);
        }
        if (d?.what_if) {
          setWhatIfCost(Math.round(d.what_if.cost_inr));
          setSolarPct(Math.round(d.what_if.solar_pct));
          setDailySavings(Math.round(d.what_if.savings_vs_baseline_inr));
        }
      })
      .catch(() => {
        const dist = Math.abs(startHour - 11.5);
        const sPct = Math.max(8, Math.round(92 - dist * 14));
        const cost = Math.round(679 - (sPct / 100) * 615);
        setSolarPct(sPct);
        setWhatIfCost(cost);
        setDailySavings(679 - cost);
      });
  }, [bSlug, startHour, durationHours]);

  const fmt = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const hrs = Math.floor(norm);
    const mins = norm % 1 ? "30" : "00";
    return `${hrs < 10 ? "0" : ""}${hrs}:${mins}`;
  };

  const monthlySavings = dailySavings * 30;
  const barLeftPct = (startHour / 24) * 100;
  const barWidthPct = (durationHours / 24) * 100;

  return (
    <div className="view-enter flex flex-col gap-6">
      <div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Forecast &amp; Smart Load Scheduler
        </h1>
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Compare tomorrow&apos;s predicted demand against rooftop solar and schedule movable water pumps onto peak solar hours.
        </p>
      </div>

      {/* 1. Next-Day Demand vs. Solar Curve */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Next-Day Demand vs. Rooftop Solar Curve
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Predicted Demand (kW), Actual Meter (kW), and Expected Rooftop Solar (kW)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-3 py-1 rounded-full bg-energy-emerald/15 border border-energy-emerald/40 font-mono tabular-nums text-mono-sm text-energy-emerald">
              MAPE {mape.toFixed(1)}% • RMSE {rmse.toFixed(1)} kW
            </span>
            <button
              type="button"
              onClick={() =>
                onExplainForecast(
                  "Explain tomorrow's demand forecast and the optimal solar window for scheduling movable loads."
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-electric-cyan hover:text-electric-cyan transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                psychology
              </span>
              <span>Explain this</span>
            </button>
          </div>
        </div>

        <div className="w-full h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="solarAreaFc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.32} />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "JetBrains Mono" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "JetBrains Mono" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0C111D",
                  borderColor: "rgba(56, 189, 248, 0.35)",
                  borderRadius: "8px",
                  fontFamily: "JetBrains Mono",
                  fontSize: "12px",
                  color: "#F1F5F9",
                }}
              />
              <Area
                type="monotone"
                dataKey="solar_kw"
                name="Expected Rooftop Solar (kW)"
                stroke="#F59E0B"
                strokeWidth={2.2}
                fill="url(#solarAreaFc)"
                animationDuration={450}
              />
              <Area
                type="monotone"
                dataKey="predicted_kw"
                name="Predicted Demand (kW)"
                stroke="#38BDF8"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                fill="none"
                animationDuration={450}
              />
              <Area
                type="monotone"
                dataKey="actual_kw"
                name="Actual Meter (kW)"
                stroke="#0284C7"
                strokeWidth={2.5}
                fill="none"
                animationDuration={450}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md">
          <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
            <span className="w-3 h-1 rounded-full bg-electric-cyan" aria-hidden="true" /> Predicted Demand (kW)
          </span>
          <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
            <span className="w-3 h-1 rounded-full bg-voltage-sky" aria-hidden="true" /> Actual Meter (kW)
          </span>
          <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
            <span className="w-3 h-1 rounded-full bg-solar-amber" aria-hidden="true" /> Expected Rooftop Solar (kW)
          </span>
        </div>
      </section>

      {/* 2. Interactive Smart Water Pump Scheduler */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Interactive Smart Water Pump Scheduler
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Adjust cycle duration and start time to align movable pumps onto peak rooftop solar hours.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex p-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant gap-1">
              {[2, 3, 4].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDurationHours(d)}
                  className={`px-2.5 py-1 rounded font-mono text-label-md transition-colors ${
                    durationHours === d
                      ? "bg-electric-cyan text-slate-navy"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                >
                  {d}h
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setStartHour(bestHour)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-energy-emerald text-slate-navy font-label text-label-lg hover:opacity-90 transition-opacity"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                wb_sunny
              </span>
              <span>Snap to Best Solar Window</span>
            </button>
          </div>
        </div>

        {/* 24-Hour Tactile Visual Timeline Bar */}
        <div className="flex flex-col gap-3">
          <div className="relative w-full h-12 rounded-md bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <div className="absolute top-0 bottom-0 left-[45%] w-[18%] bg-solar-amber/20 border-x border-solar-amber/50 flex items-center justify-center">
              <span className="font-label text-label-sm text-solar-amber">Peak Solar</span>
            </div>
            <div className="absolute top-0 bottom-0 left-[75%] w-[17%] bg-crimson/15 border-x border-crimson/40 flex items-center justify-center">
              <span className="font-label text-label-sm text-light-error dark:text-dark-error">Peak Tariff</span>
            </div>
            <div
              style={{ left: `${barLeftPct}%`, width: `${barWidthPct}%` }}
              className="absolute top-1.5 bottom-1.5 rounded bg-electric-cyan/95 border border-electric-cyan flex items-center justify-center shadow-md transition-all duration-200 ease-out"
            >
              <span className="font-mono tabular-nums text-mono-sm text-slate-navy font-bold">
                {fmt(startHour)}–{fmt(startHour + durationHours)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <label
              htmlFor="start-hour-slider"
              className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface shrink-0"
            >
              What-If Start Time:
            </label>
            <input
              id="start-hour-slider"
              type="range"
              min={0}
              max={24 - durationHours}
              step={0.5}
              value={Math.min(startHour, 24 - durationHours)}
              onChange={(e) => setStartHour(parseFloat(e.target.value))}
              className="w-full accent-electric-cyan cursor-pointer"
            />
            <span className="font-mono tabular-nums text-mono-md text-electric-cyan shrink-0 w-16 text-right">
              {fmt(startHour)}
            </span>
          </div>
        </div>

        {/* Live-Updating Scheduler KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card-lift p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Selected Window Cost
            </span>
            <span className="font-mono tabular-nums text-mono-lg text-light-on-surface dark:text-dark-on-surface">
              Rs {whatIfCost}
            </span>
          </div>
          <div className="card-lift p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Rooftop Solar Used
            </span>
            <span className="font-mono tabular-nums text-mono-lg text-energy-emerald">{solarPct}%</span>
          </div>
          <div className="card-lift p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Daily Savings vs. Peak
            </span>
            <span className="font-mono tabular-nums text-mono-lg text-electric-cyan">Rs {dailySavings}/day</span>
          </div>
          <div className="card-lift p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
              Monthly Savings
            </span>
            <span className="font-mono tabular-nums text-mono-lg text-energy-emerald">
              Rs {monthlySavings.toLocaleString()}/mo
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
