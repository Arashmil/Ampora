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
  const [selectedDate, setSelectedDate] = useState<string>("2026-12-09");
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

  useEffect(() => {
    fetchBuildings();
  }, [fetchBuildings]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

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
        />

        <main className="flex-1 p-6 flex flex-col gap-6 max-w-[1440px] w-full">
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
