"use client";

import React from "react";
import { NavSection } from "./types";

interface SidebarNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  openAlertsCount: number;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "dashboard" },
  { id: "hologram", label: "Campus Hologram", icon: "view_in_ar" },
  { id: "alerts", label: "Alerts", icon: "warning" },
  { id: "forecast", label: "Forecast & Scheduler", icon: "schedule" },
  { id: "setup", label: "Setup & Data", icon: "tune" },
];

export default function SidebarNav({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  openAlertsCount,
}: SidebarNavProps) {
  return (
    <aside
      id="sidebar"
      className={`min-h-screen shrink-0 bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border-r border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between transition-all duration-250 z-20 ${
        collapsed ? "w-[72px]" : "w-[240px]"
      }`}
    >
      <div className="p-4 flex flex-col gap-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-9 h-9 rounded bg-voltage-sky/15 border border-electric-cyan/50 flex items-center justify-center shrink-0 text-electric-cyan">
              <span
                className="material-symbols-outlined text-[20px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                electric_bolt
              </span>
            </div>
            {!collapsed && (
              <div className="flex flex-col">
                <span className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface leading-tight">
                  Ampora
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Campus Telemetry
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            className="w-8 h-8 rounded flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors duration-100"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              dock_to_right
            </span>
          </button>
        </div>

        {/* 5 Core Navigation Sections */}
        <nav aria-label="Primary navigation" className="flex flex-col gap-1.5">
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center ${
                  item.id === "alerts" && !collapsed ? "justify-between" : ""
                } gap-3 px-3 py-2.5 rounded transition-all duration-100 text-left ${
                  isActive
                    ? "bg-light-primary/10 dark:bg-electric-cyan/15 text-light-primary dark:text-electric-cyan border border-light-primary/25 dark:border-electric-cyan/40"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface border border-transparent"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span
                    className="material-symbols-outlined text-[20px] shrink-0"
                    style={isActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                  {!collapsed && <span className="font-label text-label-lg">{item.label}</span>}
                </span>

                {item.id === "alerts" && !collapsed && openAlertsCount > 0 && (
                  <span
                    role="status"
                    className="inline-flex items-center justify-center min-w-6 h-5 px-1.5 rounded-full bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error font-mono tabular-nums"
                  >
                    <span className="text-label-sm">{openAlertsCount}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Rail Footer Status */}
      <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2 px-2 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-energy-emerald animate-pulse" aria-hidden="true" />
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Grid Connected
              </span>
            </div>
            <span className="font-mono tabular-nums text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              50.0 Hz
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-center py-2" title="Grid Connected • 50.0 Hz">
            <span className="w-2.5 h-2.5 rounded-full bg-energy-emerald animate-pulse" />
          </div>
        )}
      </div>
    </aside>
  );
}
