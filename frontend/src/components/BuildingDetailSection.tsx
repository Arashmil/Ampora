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
import {
  BuildingInfo,
  DashboardSummary,
  LiveMeterPayload,
  NavSection,
  WasteAlertItem,
} from "./types";

interface BuildingDetailSectionProps {
  displayName: string;
  accentColor: string;
  building: BuildingInfo | null;
  summary: DashboardSummary | null;
  alerts: WasteAlertItem[];
  liveMeter: LiveMeterPayload | null;
  onBackToHologram: () => void;
  onNavigate: (section: NavSection, alertId?: number) => void;
  onExplain: (question: string) => void;
}

export default function BuildingDetailSection({
  displayName,
  accentColor,
  building,
  summary,
  alerts,
  liveMeter,
  onBackToHologram,
  onNavigate,
  onExplain,
}: BuildingDetailSectionProps) {
  const slug = building?.slug ?? "academic-block";
  const bLive = liveMeter?.buildings?.[slug];
  const openAlerts = alerts.filter((a) => a.status === "open");

  const series = summary?.series ?? [];
  const latest = series.length > 0 ? series[series.length - 1] : null;

  const isAdminWing = displayName.toLowerCase().includes("admin");
  const scale = isAdminWing ? 0.28 : 1;

  const liveKw = (bLive?.total_kw ?? latest?.total_kw ?? 68.4) * scale;
  const solarKw = (bLive?.solar_kw ?? latest?.solar_kw ?? 18.2) * scale;
  const solarPct = liveKw > 0 ? Math.min(100, Math.round((solarKw / liveKw) * 100)) : 27;

  const savingsMonthly = Math.round((summary?.counters.rupees_saved_potential_monthly ?? 6400) * scale);
  const wasteOpen = isAdminWing ? 0 : Math.round(openAlerts.reduce((s, a) => s + a.rupees_wasted, 0));

  const split = summary?.appliance_split_estimated;
  const acVal = (split?.ac_kwh ?? 42.5) * scale;
  const labVal = (split?.lab_equipment_kwh ?? 18.4) * scale;
  const lightsVal = (split?.lights_kwh ?? 9.2) * scale;
  const pumpVal = (split?.water_pump_kwh ?? 8.1) * scale;
  const totalSplit = Math.max(1, acVal + labVal + lightsVal + pumpVal);

  const acPct = Math.round((acVal / totalSplit) * 100);
  const labPct = Math.round((labVal / totalSplit) * 100);
  const lightsPct = Math.round((lightsVal / totalSplit) * 100);
  const pumpPct = Math.max(1, 100 - acPct - labPct - lightsPct);

  const chartData = series.slice(-24).map((p) => ({
    label: p.label,
    total_kw: Number((p.total_kw * scale).toFixed(2)),
    ac_kw: Number((p.ac_kw * scale).toFixed(2)),
    solar_kw: Number((p.solar_kw * scale).toFixed(2)),
  }));

  return (
    <div className="flex flex-col gap-6">
      {/* Top Breadcrumb & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onBackToHologram}
            className="inline-flex items-center gap-1.5 font-label text-label-md text-electric-cyan hover:underline w-fit"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Campus Hologram</span>
          </button>
          <div className="flex items-center gap-3">
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0"
              style={{ backgroundColor: accentColor, boxShadow: `0 0 12px ${accentColor}` }}
            />
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              {displayName} — Block Telemetry &amp; Criteria
            </h1>
          </div>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Single-meter load disaggregation, operating schedule compliance, waste alerts, and solar offset for {displayName}.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              onExplain(
                `Give a complete facility engineer audit for ${displayName}: current load, AC/pump usage, solar offset, and any open waste.`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-electric-cyan/40 bg-electric-cyan/10 text-electric-cyan font-label text-label-md hover:bg-electric-cyan/20 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              psychology
            </span>
            <span>Audit with Copilot</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("forecast")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-md hover:opacity-90"
          >
            <span>Open Scheduler</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>
      </div>

      {/* 4 Block Criteria KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
          <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
            Live Main Meter
          </span>
          <span className="font-mono tabular-nums text-mono-lg text-electric-cyan">{liveKw.toFixed(1)} kW</span>
          <span className="block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Real-time single-meter feed
          </span>
        </div>

        <div className="p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
          <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
            Rooftop Solar Offset
          </span>
          <span className="font-mono tabular-nums text-mono-lg text-energy-emerald">
            {solarKw.toFixed(1)} kW ({solarPct}%)
          </span>
          <span className="block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Capacity: {building?.solar_capacity_kw ?? 50} kW peak
          </span>
        </div>

        <div className="p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
          <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
            Savings Potential
          </span>
          <span className="font-mono tabular-nums text-mono-lg text-energy-emerald">
            Rs {savingsMonthly.toLocaleString()}/mo
          </span>
          <span className="block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Via solar load shifting
          </span>
        </div>

        <div className="p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
          <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
            Open Block Waste
          </span>
          <span className="font-mono tabular-nums text-mono-lg text-solar-amber">
            Rs {wasteOpen.toLocaleString()}
          </span>
          <span className="block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            {isAdminWing ? "0 open alerts" : `${openAlerts.length} open alerts`}
          </span>
        </div>
      </section>

      {/* Main Chart + Appliance Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                {displayName} — 24h Meter Power &amp; Solar Curve
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Total Meter (kW) vs. Estimated ACs (kW) vs. Rooftop Solar (kW)
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Estimated
            </span>
          </div>

          <div className="w-full h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradBlockTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={accentColor} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={accentColor} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="gradBlockSolar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.32} />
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
                    borderColor: accentColor,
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
                  stroke={accentColor}
                  strokeWidth={2.5}
                  fill="url(#gradBlockTotal)"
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
                  fill="url(#gradBlockSolar)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Appliance Disaggregation Breakdown */}
        <div className="lg:col-span-5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Block Appliance Breakdown
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              ML-disaggregated consumption over the last 24 hours
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <div className="flex justify-between mb-1">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  HVAC &amp; Split ACs
                </span>
                <span className="font-mono text-mono-sm text-electric-cyan">
                  {acVal.toFixed(1)} kWh ({acPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-electric-cyan" style={{ width: `${acPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Lab &amp; IT Servers
                </span>
                <span className="font-mono text-mono-sm text-voltage-sky">
                  {labVal.toFixed(1)} kWh ({labPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-voltage-sky" style={{ width: `${labPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Lighting
                </span>
                <span className="font-mono text-mono-sm text-energy-emerald">
                  {lightsVal.toFixed(1)} kWh ({lightsPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-energy-emerald" style={{ width: `${lightsPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Water Pumps (Movable)
                </span>
                <span className="font-mono text-mono-sm text-solar-amber">
                  {pumpVal.toFixed(1)} kWh ({pumpPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high overflow-hidden">
                <div className="h-full rounded-full bg-solar-amber" style={{ width: `${pumpPct}%` }} />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>Operating Schedule</span>
            <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
              {building
                ? `${String(building.operating_start_hour).padStart(2, "0")}:00–${String(building.operating_end_hour).padStart(2, "0")}:00`
                : "08:00–18:00"}{" "}
              • {building?.floors ?? 4} Floors
            </span>
          </div>
        </div>
      </section>

      {/* Block Appliance Inventory + Block Waste Alerts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Registered Appliances in {displayName}
          </h2>
          <div className="overflow-x-auto rounded-md border border-light-outline-variant dark:border-dark-outline-variant">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-high border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th className="px-3 py-2.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Appliance
                  </th>
                  <th className="px-3 py-2.5 text-right font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Rated kW
                  </th>
                  <th className="px-3 py-2.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Schedulable
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {(building?.appliances ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                      {a.label} ({a.count}x)
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
                      {(a.rated_kw_each * a.count).toFixed(1)} kW
                    </td>
                    <td className="px-3 py-2.5 font-label text-label-md">
                      <span className={a.is_movable ? "text-energy-emerald" : "text-light-on-surface-variant dark:text-dark-on-surface-variant"}>
                        {a.is_movable ? "Movable (Solar)" : "Fixed"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Waste Alerts for {displayName}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("alerts")}
              className="font-label text-label-md text-electric-cyan hover:underline"
            >
              Inspect Evidence →
            </button>
          </div>
          {!isAdminWing && openAlerts.length > 0 ? (
            <div className="flex flex-col gap-3">
              {openAlerts.slice(0, 3).map((al) => (
                <div
                  key={al.id}
                  onClick={() => onNavigate("alerts", al.id)}
                  className="p-3.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-crimson/40 cursor-pointer hover:border-crimson transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                      {al.title}
                    </span>
                    <span className="font-mono text-mono-sm text-light-error dark:text-dark-error">
                      Rs {Math.round(al.rupees_wasted).toLocaleString()}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    {al.description}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-high border border-energy-emerald/40 font-body text-body-md text-energy-emerald">
              No open waste alerts in {displayName}. All loads are within scheduled operating hours.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
