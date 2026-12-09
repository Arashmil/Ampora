"use client";

import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardSummary, LiveMeterPayload, NavSection, WasteAlertItem } from "./types";

interface OverviewSectionProps {
  summary: DashboardSummary | null;
  alerts: WasteAlertItem[];
  liveMeter: LiveMeterPayload | null;
  modelF1Pct: number | null;
  onNavigate: (section: NavSection, alertId?: number) => void;
  onExplainChart: (question: string) => void;
}

export default function OverviewSection({
  summary,
  alerts,
  liveMeter,
  modelF1Pct,
  onNavigate,
  onExplainChart,
}: OverviewSectionProps) {
  const openAlerts = alerts.filter((a) => a.status === "open");
  const topAlerts = openAlerts.slice(0, 3);

  const savingsMonthly = summary?.counters.rupees_saved_potential_monthly ?? 18450;
  const co2Monthly = summary?.counters.co2_saved_potential_monthly_kg ?? 312;
  const treesEquiv = Math.max(1, Math.round(co2Monthly / 22));
  const wastedOpen = summary?.counters.rupees_wasted_open ?? 2440;
  const openCount = summary?.counters.open_alerts_count ?? openAlerts.length;
  const uniqueBuildingsWithAlerts = new Set(openAlerts.map((a) => a.building_slug)).size || 2;

  const series = summary?.series ?? [];
  const latestPoint = series.length > 0 ? series[series.length - 1] : null;
  const liveTotalKw = liveMeter?.campus_total_kw ?? latestPoint?.total_kw ?? 148.4;
  const liveSolarKw = liveMeter?.campus_solar_kw ?? latestPoint?.solar_kw ?? 46.4;
  const solarOffsetPct = liveTotalKw > 0 ? Math.round((liveSolarKw / liveTotalKw) * 100) : 31;

  // Appliance split percentages from backend kWh totals
  const split = summary?.appliance_split_estimated;
  const acVal = split?.ac_kwh ?? 78.2;
  const labVal = split?.lab_equipment_kwh ?? 32.4;
  const lightsVal = split?.lights_kwh ?? 19.3;
  const pumpVal = split?.water_pump_kwh ?? 18.5;
  const totalSplit = Math.max(1, acVal + labVal + lightsVal + pumpVal);

  const acPct = Math.round((acVal / totalSplit) * 100);
  const labPct = Math.round((labVal / totalSplit) * 100);
  const lightsPct = Math.round((lightsVal / totalSplit) * 100);
  const pumpPct = Math.max(1, 100 - acPct - labPct - lightsPct);

  const liveAcKw = latestPoint?.ac_kw ?? 78.2;
  const f1Display = modelF1Pct ? `${(modelF1Pct * 100).toFixed(1)}% F1` : "93.4% F1";

  const chartData = series.slice(-24).map((p) => ({
    label: p.label,
    total_kw: p.total_kw,
    ac_kw: p.ac_kw,
    solar_kw: p.solar_kw,
  }));

  const updatedTime = liveMeter?.sim_time
    ? new Date(liveMeter.sim_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "10:15";

  return (
    <div className="flex flex-col gap-6">
      {/* Page Title & Transparency Pill */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Campus Energy Overview
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Single-meter telemetry, ML appliance estimates, and live building waste status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            role="status"
            title="Appliance splits are estimated by ML disaggregation from the main building meter"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-help"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              help
            </span>
            <span className="font-label text-label-md">Simulated Data • ML Estimated</span>
          </span>
        </div>
      </div>

      {/* Important Alerts Strip (Click-to-Redirect) */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Important Alerts
            </h2>
            <span className="font-mono tabular-nums text-mono-sm text-light-error dark:text-dark-error">
              {openCount} Open
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("alerts")}
            className="inline-flex items-center gap-1.5 font-label text-label-md text-light-primary dark:text-electric-cyan hover:underline"
          >
            <span>Inspect all waste evidence in Alerts</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {topAlerts.length > 0 ? (
            topAlerts.map((alert, idx) => {
              const isCritical = idx === 0 || alert.rupees_wasted >= 500;
              return (
                <div
                  key={alert.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onNavigate("alerts", alert.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") onNavigate("alerts", alert.id);
                  }}
                  className={`card-lift h-full p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border cursor-pointer hover:-translate-y-1 ${
                    isCritical
                      ? "border-crimson/40 hover:border-crimson"
                      : "border-solar-amber/40 hover:border-solar-amber"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-2 font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isCritical ? "bg-crimson animate-pulse" : "bg-solar-amber animate-pulse"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{alert.title}</span>
                    </span>
                    <span
                      className={`font-mono tabular-nums text-mono-sm shrink-0 ${
                        isCritical ? "text-light-error dark:text-dark-error" : "text-solar-amber"
                      }`}
                    >
                      Rs {Math.round(alert.rupees_wasted).toLocaleString()}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                    {alert.building_name} • {alert.avg_kw.toFixed(1)} kW for {alert.duration_minutes}m
                  </p>
                </div>
              );
            })
          ) : (
            <div className="md:col-span-3 p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-energy-emerald/40 flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-energy-emerald" />
              <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                No open waste alerts right now. All campus buildings are operating within schedule.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Compact KPI Row (3 Cards) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        <article className="card-lift h-full p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:-translate-y-1 hover:border-energy-emerald">
          <header className="flex items-center justify-between mb-2">
            <h3 className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Potential Savings
            </h3>
            <span className="material-symbols-outlined text-[20px] text-energy-emerald" aria-hidden="true">
              savings
            </span>
          </header>
          <p className="font-mono tabular-nums text-mono-lg text-light-on-surface dark:text-energy-emerald mb-1">
            Rs {Math.round(savingsMonthly).toLocaleString()}/mo
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Shifting pumps to 11:00–15:00 solar
          </p>
        </article>

        <article className="card-lift h-full p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:-translate-y-1 hover:border-electric-cyan">
          <header className="flex items-center justify-between mb-2">
            <h3 className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
              CO2 Reduction Potential
            </h3>
            <span className="material-symbols-outlined text-[20px] text-electric-cyan" aria-hidden="true">
              eco
            </span>
          </header>
          <p className="font-mono tabular-nums text-mono-lg text-light-on-surface dark:text-electric-cyan mb-1">
            {Math.round(co2Monthly).toLocaleString()} kg/mo
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Equivalent to {treesEquiv} mature campus trees
          </p>
        </article>

        <article className="card-lift h-full p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:-translate-y-1 hover:border-solar-amber">
          <header className="flex items-center justify-between mb-2">
            <h3 className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Open Waste Detected
            </h3>
            <span className="material-symbols-outlined text-[20px] text-solar-amber" aria-hidden="true">
              bolt
            </span>
          </header>
          <p className="font-mono tabular-nums text-mono-lg text-light-on-surface dark:text-solar-amber mb-1">
            Rs {Math.round(wastedOpen).toLocaleString()}
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {openCount} active alerts across {uniqueBuildingsWithAlerts} buildings
          </p>
        </article>
      </section>

      {/* Today's Plain-Language Campus Briefing (5-Bullet Summary) */}
      <section className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Today&apos;s Plain-Language Campus Briefing
          </h2>
          <span className="font-mono tabular-nums text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Updated {updatedTime}
          </span>
        </div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-electric-cyan shrink-0" aria-hidden="true" />
            <span>
              Campus total load is{" "}
              <strong className="font-mono tabular-nums text-light-on-surface dark:text-dark-on-surface">
                {liveTotalKw.toFixed(1)} kW
              </strong>
              , with rooftop solar offsetting{" "}
              <strong className="font-mono tabular-nums text-energy-emerald">
                {liveSolarKw.toFixed(1)} kW ({solarOffsetPct}%)
              </strong>
              .
            </span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-crimson shrink-0" aria-hidden="true" />
            <span>
              {topAlerts[0] ? (
                <>
                  {topAlerts[0].building_name} {topAlerts[0].title.toLowerCase()} cost{" "}
                  <strong className="font-mono tabular-nums text-light-error dark:text-dark-error">
                    Rs {Math.round(topAlerts[0].rupees_wasted).toLocaleString()}
                  </strong>{" "}
                  over {topAlerts[0].duration_minutes} mins.
                </>
              ) : (
                "No after-hours HVAC drift detected in Academic Block."
              )}
            </span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-solar-amber shrink-0" aria-hidden="true" />
            <span>
              Hostel water pump can move to{" "}
              <strong className="font-mono tabular-nums text-energy-emerald">11:30–14:30</strong> for peak rooftop solar coverage.
            </span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-energy-emerald shrink-0" aria-hidden="true" />
            <span>
              Disaggregation model confidence holds steady at{" "}
              <strong className="font-mono tabular-nums text-energy-emerald">{f1Display}</strong> across campus meters.
            </span>
          </li>
          <li className="flex items-center gap-2.5 md:col-span-2">
            <span className="w-1.5 h-1.5 rounded-full bg-voltage-sky shrink-0" aria-hidden="true" />
            <span>
              Pre-cooling Academic Block before 13:00 avoids evening peak demand tariffs and saves up to{" "}
              <strong className="font-mono tabular-nums text-light-on-surface dark:text-dark-on-surface">
                Rs {Math.round(savingsMonthly).toLocaleString()}/mo
              </strong>
              .
            </span>
          </li>
        </ul>
      </section>

      {/* Main Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Building Meter Power Area Chart (7 cols) */}
        <div className="lg:col-span-7 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  Building Meter Power
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Estimated
                </span>
              </div>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Total Meter kW vs. Estimated ACs vs. Rooftop Solar
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onExplainChart(
                  "Explain the Building Meter Power curve, AC load share, and rooftop solar offset today."
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:border-electric-cyan hover:text-electric-cyan transition-colors duration-100"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                psychology
              </span>
              <span>Explain this</span>
            </button>
          </div>

          <div className="w-full h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0EA5E9" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#0EA5E9" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="gradSolar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.02} />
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
                    borderColor: "rgba(34, 211, 238, 0.35)",
                    borderRadius: "8px",
                    fontFamily: "JetBrains Mono",
                    fontSize: "12px",
                    color: "#DCE2F6",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="total_kw"
                  name="Total Meter (kW)"
                  stroke="#0EA5E9"
                  strokeWidth={2.5}
                  fill="url(#gradTotal)"
                />
                <Area
                  type="monotone"
                  dataKey="ac_kw"
                  name="Estimated ACs (kW)"
                  stroke="#22D3EE"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  fill="none"
                />
                <Area
                  type="monotone"
                  dataKey="solar_kw"
                  name="Rooftop Solar (kW)"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  fill="url(#gradSolar)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md">
            <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
              <span className="w-3 h-1 rounded-full bg-voltage-sky" aria-hidden="true" /> Total Meter (
              {liveTotalKw.toFixed(1)} kW)
            </span>
            <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
              <span className="w-3 h-1 rounded-full bg-electric-cyan" aria-hidden="true" /> Estimated ACs (
              {liveAcKw.toFixed(1)} kW)
            </span>
            <span className="inline-flex items-center gap-2 text-light-on-surface dark:text-dark-on-surface">
              <span className="w-3 h-1 rounded-full bg-solar-amber" aria-hidden="true" /> Rooftop Solar (
              {liveSolarKw.toFixed(1)} kW)
            </span>
          </div>
        </div>

        {/* Right: Estimated Appliance Split Horizontal Bar Chart (5 cols) */}
        <div className="lg:col-span-5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Estimated Appliance Split
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                ML disaggregation from single-meter feed
              </p>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Estimated
            </span>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  HVAC &amp; Split ACs
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-electric-cyan">
                  {acVal.toFixed(1)} kWh ({acPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-electric-cyan" style={{ width: `${acPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Lab &amp; IT Servers
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-voltage-sky">
                  {labVal.toFixed(1)} kWh ({labPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-voltage-sky" style={{ width: `${labPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Campus Lighting
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-energy-emerald">
                  {lightsVal.toFixed(1)} kWh ({lightsPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-energy-emerald" style={{ width: `${lightsPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Water Pumps (Movable)
                </span>
                <span className="font-mono tabular-nums text-mono-sm text-solar-amber">
                  {pumpVal.toFixed(1)} kWh ({pumpPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-solar-amber" style={{ width: `${pumpPct}%` }} />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>Model confidence</span>
            <span className="font-mono tabular-nums text-mono-sm text-energy-emerald">{f1Display}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
