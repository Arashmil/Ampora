"use client";

import React, { useCallback, useEffect, useState } from "react";
import SidebarNav from "@/components/SidebarNav";
import TopUtilityBar from "@/components/TopUtilityBar";
import CopilotDrawer from "@/components/CopilotDrawer";
import OverviewSection from "@/components/OverviewSection";
import CampusHologramSection from "@/components/CampusHologramSection";
import BuildingDetailSection from "@/components/BuildingDetailSection";
import AlertsSection from "@/components/AlertsSection";
import ForecastSchedulerSection from "@/components/ForecastSchedulerSection";
import SetupDataSection from "@/components/SetupDataSection";
import {
  BuildingInfo,
  DashboardSummary,
  LiveMeterPayload,
  NavSection,
  UnknownLoadItem,
  WasteAlertItem,
} from "@/components/types";

export default function AmporaPage() {
  const [activeSection, setActiveSection] = useState<NavSection>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isDark, setIsDark] = useState(true);

  const [buildings, setBuildings] = useState<BuildingInfo[]>([]);
  const [selectedBuilding, setSelectedBuilding] = useState<string>("all");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [detailMeta, setDetailMeta] = useState<{ name: string; color: string }>({
    name: "Millenium Block",
    color: "#C084FC",
  });

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [alerts, setAlerts] = useState<WasteAlertItem[]>([]);
  const [unknownLoads, setUnknownLoads] = useState<UnknownLoadItem[]>([]);
  const [modelF1Pct, setModelF1Pct] = useState<number | null>(null);

  const [liveMeter, setLiveMeter] = useState<LiveMeterPayload | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [demoMode, setDemoMode] = useState<boolean>(false);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotQuestion, setCopilotQuestion] = useState<string | null>(null);
  const [focusedAlertId, setFocusedAlertId] = useState<number | null>(null);

  const [campusLoc, setCampusLoc] = useState<{
    city?: string | null;
    display_name?: string | null;
    lat?: number | null;
    lon?: number | null;
    needs_location?: boolean;
  } | null>(null);
  const [liveWeather, setLiveWeather] = useState<{ temperature_c?: number | null; weather_label?: string } | null>(null);
  const [syncingWeather, setSyncingWeather] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [askLocationPrompt, setAskLocationPrompt] = useState(false);
  const [autoInsight, setAutoInsight] = useState<{ step: string; insight: string; engine: string } | null>(null);
  const [autoLogs, setAutoLogs] = useState<Array<{ timestamp: string; step: string; action: string; detail: string; engine: string }>>([]);
  const [showAutoLog, setShowAutoLog] = useState(false);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  const fetchBuildings = useCallback(async () => {
    try {
      const res = await fetch("/api/buildings");
      if (res.ok) setBuildings(await res.json());
    } catch {
      // ignore
    }
  }, []);

  const fetchDashboardData = useCallback(async () => {
    const bParam =
      selectedBuilding && selectedBuilding !== "all"
        ? `building_slug=${encodeURIComponent(selectedBuilding)}`
        : "";
    const dParam = selectedDate ? `date=${encodeURIComponent(selectedDate)}` : "";
    const qs = [bParam, dParam].filter(Boolean).join("&");

    try {
      const [sumRes, alRes, unkRes, accRes] = await Promise.all([
        fetch(`/api/dashboard/summary${qs ? `?${qs}` : ""}`),
        fetch(`/api/alerts${bParam ? `?${bParam}` : ""}`),
        fetch("/api/unknown-loads"),
        fetch("/api/accuracy"),
      ]);
      if (sumRes.ok) setSummary(await sumRes.json());
      if (alRes.ok) setAlerts(await alRes.json());
      if (unkRes.ok) setUnknownLoads(await unkRes.json());
      if (accRes.ok) {
        const acc = await accRes.json();
        const f1 = acc?.disaggregator?.metrics?.overall_f1;
        if (f1 != null) setModelF1Pct(Number(f1));
      }
    } catch {
      // ignore
    }
  }, [selectedBuilding, selectedDate]);

  const fetchLocationAndWeather = useCallback(async () => {
    try {
      const res = await fetch("/api/location");
      if (res.ok) {
        const data = await res.json();
        if (data.location) {
          setCampusLoc(data.location);
          if (data.location.needs_location) {
            if (typeof navigator !== "undefined" && navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  handleSetLocation(`${pos.coords.latitude}, ${pos.coords.longitude}`);
                },
                () => {
                  setAskLocationPrompt(true);
                },
                { timeout: 4000 }
              );
            } else {
              setAskLocationPrompt(true);
            }
          }
        }
        if (data.weather) setLiveWeather(data.weather);
      }
    } catch {
      // ignore
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSetLocation = async (query: string): Promise<boolean> => {
    setSyncingWeather(true);
    setLocationError(null);
    try {
      const res = await fetch("/api/location/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLocationError(data?.detail || "Could not resolve that location.");
        return false;
      }
      if (data.location) setCampusLoc(data.location);
      if (data.weather) setLiveWeather(data.weather);
      fetchDashboardData();
      return true;
    } catch {
      setLocationError("Network error while resolving location.");
      return false;
    } finally {
      setSyncingWeather(false);
    }
  };

  useEffect(() => {
    fetchBuildings();
    fetchLocationAndWeather();
  }, [fetchBuildings, fetchLocationAndWeather]);

  const triggerAutomationStep = useCallback(async (step: string, bSlug?: string, metadata?: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/automation/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step,
          building_slug: bSlug ?? selectedBuilding,
          metadata: metadata || {},
        }),
      });
      if (res.ok) {
        const d = await res.json();
        setAutoInsight(d);
      }
      const logRes = await fetch("/api/automation/log");
      if (logRes.ok) {
        const ld = await logRes.json();
        setAutoLogs(ld.events || []);
      }
    } catch {
      // ignore
    }
  }, [selectedBuilding]);

  useEffect(() => {
    fetchDashboardData();
    triggerAutomationStep("building_selected", selectedBuilding, { date: selectedDate, section: activeSection });
  }, [fetchDashboardData, triggerAutomationStep, selectedBuilding, selectedDate, activeSection]);

  // Self-updating 60-second automation loop
  useEffect(() => {
    const id = setInterval(() => {
      fetchDashboardData();
      fetchLocationAndWeather();
    }, 60000);
    return () => clearInterval(id);
  }, [fetchDashboardData, fetchLocationAndWeather]);

  // Live Virtual Meter SSE Stream
  useEffect(() => {
    const es = new EventSource("/api/stream/live");
    es.onmessage = (event) => {
      try {
        const data: LiveMeterPayload = JSON.parse(event.data);
        setLiveMeter(data);
        setSpeed(data.speed_multiplier);
        setDemoMode(data.demo_mode);
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, []);

  const handleChangeSpeed = async (newSpeed: number) => {
    setSpeed(newSpeed);
    try {
      await fetch(`/api/meter/control?speed=${newSpeed}`, { method: "POST" });
    } catch {
      // ignore
    }
  };

  const handleToggleDemo = async () => {
    const next = !demoMode;
    setDemoMode(next);
    try {
      await fetch(`/api/meter/control?demo_mode=${next}`, { method: "POST" });
    } catch {
      // ignore
    }
  };

  const handleNavigate = (section: NavSection, alertId?: number) => {
    if (alertId != null) setFocusedAlertId(alertId);
    setActiveSection(section);
  };

  const handleExplain = (question: string) => {
    setCopilotQuestion(question);
    setCopilotOpen(true);
  };

  const handleOpenBuildingDetails = (backendSlug: string, displayName: string, color: string) => {
    setSelectedBuilding(backendSlug);
    setDetailMeta({ name: displayName, color });
    setActiveSection("building");
  };

  const openAlertsCount =
    summary?.counters.open_alerts_count ??
    alerts.filter((a) => a.status === "open").length;

  const liveKw =
    selectedBuilding !== "all" && liveMeter?.buildings?.[selectedBuilding]
      ? liveMeter.buildings[selectedBuilding].total_kw
      : liveMeter?.campus_total_kw ?? 148.4;

  const activeBuildingObj =
    buildings.find((b) => b.slug === selectedBuilding) || buildings[0] || null;

  return (
    <div className="min-h-screen flex">
      <SidebarNav
        activeSection={activeSection === "building" ? "hologram" : activeSection}
        onSelectSection={(sec) => setActiveSection(sec)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        openAlertsCount={openAlertsCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopUtilityBar
          buildings={buildings}
          selectedBuilding={selectedBuilding}
          onSelectBuilding={setSelectedBuilding}
          selectedDate={selectedDate}
          onChangeDate={setSelectedDate}
          liveKw={liveKw}
          speed={speed}
          onChangeSpeed={handleChangeSpeed}
          demoMode={demoMode}
          onToggleDemo={handleToggleDemo}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenCopilot={() => {
            setCopilotQuestion(null);
            setCopilotOpen(true);
          }}
          locationDisplay={campusLoc?.display_name || campusLoc?.city || undefined}
          locationCoords={
            campusLoc?.lat != null && campusLoc?.lon != null
              ? `${campusLoc.lat}, ${campusLoc.lon}`
              : undefined
          }
          weatherTempC={liveWeather?.temperature_c ?? undefined}
          weatherLabel={liveWeather?.weather_label}
          syncingWeather={syncingWeather}
          locationError={locationError}
          forceOpenLocationPrompt={askLocationPrompt}
          onSetLocation={async (q) => {
            const ok = await handleSetLocation(q);
            if (ok) setAskLocationPrompt(false);
            return ok;
          }}
        />

        <main className="flex-1 p-6 flex flex-col gap-6 max-w-[1440px] w-full">
          {autoInsight && (
            <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-electric-cyan/30 px-4 py-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full bg-energy-emerald animate-pulse" />
                  <span className="font-semibold text-electric-cyan">Live Campus Insight:</span>
                  <span className="text-light-on-surface dark:text-dark-on-surface">{autoInsight.insight}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowAutoLog((s) => !s)}
                    className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-electric-cyan underline"
                  >
                    {showAutoLog ? "Hide activity" : `Recent Activity (${autoLogs.length})`}
                  </button>
                </div>
              </div>
              {showAutoLog && autoLogs.length > 0 && (
                <div className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant max-h-36 overflow-y-auto space-y-1 text-[11px]">
                  {autoLogs.slice(0, 8).map((ev, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <span>
                        <strong className="text-light-on-surface dark:text-dark-on-surface">{ev.action}</strong> — {ev.detail}
                      </span>
                      <span className="font-mono shrink-0">{ev.timestamp.slice(11, 19)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeSection === "overview" && (
            <OverviewSection
              summary={summary}
              alerts={alerts}
              liveMeter={liveMeter}
              modelF1Pct={modelF1Pct}
              onNavigate={handleNavigate}
              onExplainChart={handleExplain}
            />
          )}

          {activeSection === "hologram" && (
            <CampusHologramSection
              selectedBuilding={selectedBuilding}
              buildings={buildings}
              series={summary?.series ?? []}
              liveMeter={liveMeter}
              alerts={alerts}
              onSelectBuildingAndOpenDetails={handleOpenBuildingDetails}
              onNavigateOverview={() => setActiveSection("overview")}
            />
          )}

          {activeSection === "building" && (
            <BuildingDetailSection
              displayName={detailMeta.name}
              accentColor={detailMeta.color}
              building={activeBuildingObj}
              summary={summary}
              alerts={alerts}
              liveMeter={liveMeter}
              onBackToHologram={() => setActiveSection("hologram")}
              onNavigate={handleNavigate}
              onExplain={handleExplain}
            />
          )}

          {activeSection === "alerts" && (
            <AlertsSection
              alerts={alerts}
              unknownLoads={unknownLoads}
              series={summary?.series ?? []}
              focusedAlertId={focusedAlertId}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onRefresh={fetchDashboardData}
              onExplainAlert={handleExplain}
            />
          )}

          {activeSection === "forecast" && (
            <ForecastSchedulerSection
              selectedBuilding={selectedBuilding}
              onExplainForecast={handleExplain}
            />
          )}

          {activeSection === "setup" && (
            <SetupDataSection
              buildings={buildings}
              selectedBuilding={selectedBuilding}
              onRefreshBuildings={fetchBuildings}
            />
          )}
        </main>
      </div>

      <CopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        selectedBuilding={selectedBuilding}
        initialQuestion={copilotQuestion}
        onApplyRecommendation={() => {
          setCopilotOpen(false);
          setActiveSection("forecast");
        }}
      />
    </div>
  );
}
