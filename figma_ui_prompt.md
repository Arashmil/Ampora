# Ampora — Figma UI Design Prompt

Paste the prompt below into Figma alongside your building hologram reference image:

```text
Design a modern, interactive web application UI for "Ampora — Campus Energy Intelligence", an electricity and campus energy management platform that monitors single-meter building power, estimates appliance-level usage with ML, detects energy waste, forecasts demand, and schedules movable loads like water pumps onto rooftop solar hours.

VISUAL & ELECTRICITY THEME:
- Aesthetic: Clean, high-contrast "smart grid / electric telemetry" interface supporting both crisp Light Mode and deep Slate-Navy Dark Mode (#0B1220).
- Color Palette: Electric Cyan (#22D3EE) for live telemetry & hologram glow, Energy Emerald (#10B981) for savings & optimal states, Solar Amber (#F59E0B) for rooftop solar & waste warnings, Voltage Sky (#0EA5E9) for total meter load, and Crimson (#EF4444) for critical alert windows.
- Typography: Plus Jakarta Sans for clean plain-language headings/labels, JetBrains Mono (tabular-nums) for live kW, kWh, Rs, CO2, and timestamps.
- Subtle background details: Faint blueprint/circuit grid lines on dark telemetry surfaces, glowing live status dots, and clean "Simulated Data" / "Estimated" pill badges with (?) info tooltips.

LAYOUT & NAVIGATION ARCHITECTURE (SHIFTED TO THE LEFT — 4 CORE SECTIONS ONLY):
- Replace top horizontal tabs with a sleek, left-aligned vertical navigation rail/sidebar (collapsible, fixed on the left) containing ONLY 4 core sections:
  1. Overview
  2. Alerts
  3. Forecast & Scheduler (Reworked)
  4. Setup & Data
- Top Utility Bar: Compact header with Building Filter dropdown (All Buildings, Academic Block, Hostel, Lab Block), Date Picker, Live Virtual Meter pill (pulsing green dot + live kW + 1x/5x/30x/60x speed selector), Demo Mode play/stop button, Light/Dark theme toggle, and a glowing "Energy Copilot" button that opens a right-side AI chat drawer.
- Shift all main content sections to align cleanly from the left next to the sidebar for fast scanning.

"OBJECTS IN MOTION" HOVER INTERACTIVITY (CORE UX REQUIREMENT):
- Every interactive card, building hologram, alert row, and control must feel alive with "objects in motion" hover physics:
  - Hologram buildings: On hover, the 3D building-shaped hologram smoothly elevates and illuminates with an energized neon outline, and its overview details card glides smoothly into view.
  - KPI & Alert cards: Smooth upward lift (-4px) on hover with an energized glowing border trace and subtle animated power-flow shimmer.
  - Charts & Sliders: Fluid hover crosshairs, glowing active data points, and responsive bar/area highlights.
  - Navigation & Buttons: Tactile micro-scale/slide transitions on hover.

DETAILED BREAKDOWN OF THE 4 SECTIONS:

1. OVERVIEW (Left-Aligned Building Holograms + Important Alerts + Live Meter):
- Campus Block Hologram Explorer (Building-Shaped 3D Holograms — matching the attached hologram reference image):
  - Positioned prominently at the top-left of Overview.
  - Render 3 distinct, glowing 3D holographic silhouettes shaped like the actual campus buildings:
    1. Academic Block (multi-wing 4-story academic building shape with rooftop solar panels)
    2. Hostel (tall 5-story residential block shape with rooftop solar array)
    3. Lab Block (technical 3-story laboratory facility shape with rooftop solar & chiller units)
  - Visual Style: Translucent electric cyan (#22D3EE) wireframe/glass hologram material on a subtle circuit/blueprint floor grid, with an energized base projection ring. If a building has open waste alerts, its hologram accent shifts to pulsing Solar Amber (#F59E0B).
  - Hover & Click Behavior:
    • Default state: Clean glowing building-shaped holograms with just the building name and live kW badge floating above each structure.
    • On hover over any building hologram: The 3D building shape smoothly elevates/illuminates, and a sleek glassmorphic Overview Details popover/card glides into view showing: Live Power (kW) & Rooftop Solar (kW), Top Estimated Load (e.g., ACs: 42.5 kW), Outdoor Temp (°C) & Operating Hours, and Open Waste Alert count & Rs wasted.
    • Clicking a building hologram filters the entire dashboard to that building (and marks it Selected).
- Very Important Alerts Strip (Click-to-Redirect):
  - High-priority alert summary cards right below/beside the hologram showing only the most critical/costly open waste alerts (with Rs wasted, building name, and pulsing severity dot).
  - Clicking any important alert card redirects the user directly to the dedicated "Alerts" section and focuses that alert.
- Compact KPI Row (3 cards): Potential Savings (Rs/mo), CO2 Reduction Potential (kg/mo), and Open Waste Detected (Rs + count).
- Today's Plain-Language Campus Briefing: 5-bullet auto-generated summary card.
- Main Charts Row: Building Meter Power (Total kW vs Estimated ACs vs Rooftop Solar area chart with "Explain this" AI button) + Estimated Appliance Split horizontal bar chart (ACs, Lights, Lab/IT, Water Pump).

2. ALERTS (Dedicated Waste Detection & Action Section):
- Interactive Alert Evidence Chart at the top: Clicking any alert highlights its exact time window in red ("Alert Evidence") on the building power curve.
- Explainable Waste Alerts Feed: Clean cards showing alert title, Rs wasted, CO2 kg, confidence %, plain-language description, and the exact rule fired.
- One-click interactive actions on each alert: "Explain" (opens Energy Copilot), "Correct" / "False" (thumbs up/down feedback for the ML learning loop), "Resolve", and "Export JSON".
- New Unknown Load Detector banner (when persistent unlabelled kW spikes occur) with an inline input to label and save the new appliance.

3. FORECAST & SCHEDULER (REWORKED — Simple, Visual, Interactive):
- Reworked into a unified, easy-to-use two-part visual planner instead of dense technical blocks:
  - Top/Left: Next-Day Demand vs. Solar Curve — clean area chart overlaying Predicted Demand (kW), Actual Meter (kW), and Expected Rooftop Solar (kW), with a compact accuracy badge (MAPE % & RMSE kW) and "Explain this" button.
  - Bottom/Right: Interactive Smart Water Pump Scheduler — a tactile, visual 24-hour timeline bar + draggable "What-If Start Time" slider (00:00–23:00) showing live-updating Selected Window Cost (Rs), Rooftop Solar Used (%), Daily Savings vs. Evening Peak (Rs/day), and Monthly Savings (Rs/mo), with a one-click "Snap to Best Solar Window" button.

4. SETUP & DATA (Simplified Control Hub — Heavy Logic Stays in Backend):
- Clean, plain-language tabbed/accordion cards for non-technical campus admins:
  - Building Setup: Simple inputs for Floors, Opening/Closing Hours, Rooftop Solar kW, and a clean Appliance Inventory table (marking movable/schedulable loads).
  - Upload Centre: Drag-and-drop zone for CSV/Excel/PDF/photo meter logs or bills with a Data Quality Score (/100), simple 4-field column mapper, and "Confirm & Save" preview.
  - Model Accuracy & Real Deployment: Simplified status cards showing active ML accuracy (MAE kW, On/Off F1 score), a "Retrain Models" button, and a clean 5-step visual diagram of how Ampora connects to real building meters (Protocol Adapters).

5. ENERGY COPILOT DRAWER (Slide-over Right Panel):
- Accessible from any screen or "Explain this" button. Shows "Gemini Live" or "Local Grounded Mode" badge, clickable starter prompt chips, plain-English answers with an expandable "Database Evidence" toggle, and an "Apply to Dashboard" action button.
```
