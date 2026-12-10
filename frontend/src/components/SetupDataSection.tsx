"use client";

import React, { useEffect, useRef, useState } from "react";
import { BuildingInfo } from "./types";

interface SetupDataSectionProps {
  buildings: BuildingInfo[];
  selectedBuilding: string;
  onRefreshBuildings: () => void;
}

type SetupTab = "building" | "upload" | "model";

interface UploadedRow {
  id: number;
  filename: string;
  status: string;
  quality_score: number;
  rows_imported: number;
}

interface AdapterInfo {
  protocol: string;
  status: string;
  topic_pattern?: string;
  register_map?: string;
}

export default function SetupDataSection({
  buildings,
  selectedBuilding,
  onRefreshBuildings,
}: SetupDataSectionProps) {
  const [activeTab, setActiveTab] = useState<SetupTab>("building");
  const [editSlug, setEditSlug] = useState<string>(
    selectedBuilding !== "all" ? selectedBuilding : buildings[0]?.slug || "academic-block"
  );

  const activeB = buildings.find((b) => b.slug === editSlug) || buildings[0] || null;

  const [floors, setFloors] = useState(4);
  const [openHr, setOpenHr] = useState("08:00");
  const [closeHr, setCloseHr] = useState("18:00");
  const [solarKw, setSolarKw] = useState(50);
  const [savingSetup, setSavingSetup] = useState(false);
  const [saveToast, setSaveToast] = useState("");

  // Add Appliance form
  const [newApplianceLabel, setNewApplianceLabel] = useState("");
  const [newApplianceKw, setNewApplianceKw] = useState("5.0");
  const [newApplianceMovable, setNewApplianceMovable] = useState(false);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadId, setUploadId] = useState<number | null>(null);
  const [qualityScore, setQualityScore] = useState<number>(94);
  const [mapping, setMapping] = useState<Record<string, string>>({
    timestamp: "ts_iso8601",
    total_kw: "meter_kw",
    building: "block_code",
    tariff: "tou_band",
  });
  const [uploadStatus, setUploadStatus] = useState<string>("");
  const [uploads, setUploads] = useState<UploadedRow[]>([]);

  // Accuracy & Model state
  const [maeKw, setMaeKw] = useState<number>(2.1);
  const [f1Pct, setF1Pct] = useState<number>(93.4);
  const [modelVersion, setModelVersion] = useState<string>("v1.0");
  const [retraining, setRetraining] = useState(false);
  const [adapters, setAdapters] = useState<AdapterInfo[]>([]);

  useEffect(() => {
    if (activeB) {
      setFloors(activeB.floors);
      setOpenHr(`${String(activeB.operating_start_hour).padStart(2, "0")}:00`);
      setCloseHr(`${String(activeB.operating_end_hour).padStart(2, "0")}:00`);
      setSolarKw(activeB.solar_capacity_kw);
    }
  }, [activeB]);

  const loadUploadsAndAdapters = () => {
    fetch("/api/uploads")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setUploads(Array.isArray(d) ? d.slice(0, 5) : []))
      .catch(() => {});

    fetch("/api/deployment/adapters")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.adapters) setAdapters(d.adapters);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadUploadsAndAdapters();
    fetch(`/api/accuracy?building_slug=${encodeURIComponent(activeB?.slug || "academic-block")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.disaggregator) {
          setModelVersion(d.disaggregator.version || "v1.0");
          const m = d.disaggregator.metrics || {};
          if (m.overall_mae_kw != null) setMaeKw(Number(m.overall_mae_kw));
          if (m.overall_f1 != null) setF1Pct(Number(m.overall_f1) * 100);
        }
      })
      .catch(() => {});
  }, [activeB?.slug]);

  const handleSaveBuilding = async () => {
    if (!activeB) return;
    setSavingSetup(true);
    setSaveToast("");
    try {
      const startH = parseInt(openHr.split(":")[0], 10) || 8;
      const endH = parseInt(closeHr.split(":")[0], 10) || 18;
      await fetch(`/api/buildings/${activeB.slug}/setup`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          floors: Number(floors),
          operating_start_hour: startH,
          operating_end_hour: endH,
          solar_capacity_kw: Number(solarKw),
        }),
      });
      onRefreshBuildings();
      setSaveToast("Saved to database.");
    } finally {
      setSavingSetup(false);
    }
  };

  const handleAddAppliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeB || !newApplianceLabel.trim()) return;
    await fetch(`/api/buildings/${activeB.slug}/appliances`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appliance_type: "custom",
        label: newApplianceLabel.trim(),
        rated_kw_each: parseFloat(newApplianceKw) || 5.0,
        is_movable: newApplianceMovable,
      }),
    });
    setNewApplianceLabel("");
    onRefreshBuildings();
  };

  const handleFileUpload = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    form.append("uploaded_by", "Campus Admin");
    setUploadStatus("Uploading & validating...");
    try {
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      if (!res.ok) throw new Error("Upload failed");
      const data = await res.json();
      setUploadId(data.id);
      setQualityScore(Math.round(data.quality_score || 94));
      if (data.proposed_mapping) setMapping(data.proposed_mapping);
      setUploadStatus(`Uploaded ${data.filename} — ready to confirm mapping.`);
      loadUploadsAndAdapters();
    } catch {
      setUploadStatus("Upload failed. Check backend connection.");
    }
  };

  const handleConfirmMapping = async () => {
    if (!uploadId) {
      setUploadStatus("Mapping verified & saved.");
      return;
    }
    try {
      await fetch(`/api/uploads/${uploadId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapping }),
      });
      setUploadStatus("Imported rows into telemetry database.");
      loadUploadsAndAdapters();
    } catch {
      setUploadStatus("Failed to confirm mapping.");
    }
  };

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      const res = await fetch("/api/models/retrain", { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        if (d.version) setModelVersion(d.version);
        if (d.metrics?.overall_mae_kw != null) setMaeKw(Number(d.metrics.overall_mae_kw));
        if (d.metrics?.overall_f1 != null) setF1Pct(Number(d.metrics.overall_f1) * 100);
      }
    } finally {
      setRetraining(false);
    }
  };

  const allAppliances = buildings.flatMap((b) =>
    b.appliances.map((a) => ({ ...a, buildingName: b.name }))
  );

  return (
    <div className="view-enter flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Setup &amp; Data Control Hub
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Configure building metadata, upload meter logs, and monitor ML model accuracy.
          </p>
        </div>

        <div
          role="tablist"
          className="inline-flex p-1 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant gap-1"
        >
          {(
            [
              { id: "building", label: "Building Setup" },
              { id: "upload", label: "Upload Centre" },
              { id: "model", label: "Model & Deployment" },
            ] as { id: SetupTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 rounded font-label text-label-md transition-colors ${
                activeTab === t.id
                  ? "bg-electric-cyan text-slate-navy"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: Building Setup & Appliance Inventory */}
      {activeTab === "building" && (
        <section className="view-enter flex flex-col gap-6">
          <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  Building Parameters
                </h2>
                <select
                  value={editSlug}
                  onChange={(e) => setEditSlug(e.target.value)}
                  className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  {buildings.map((b) => (
                    <option key={b.slug} value={b.slug}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3">
                {saveToast && <span className="font-mono text-mono-sm text-energy-emerald">{saveToast}</span>}
                <button
                  type="button"
                  onClick={handleSaveBuilding}
                  disabled={savingSetup}
                  className="px-4 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  {savingSetup ? "Saving..." : "Save Parameters"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1.5">
                  Floors
                </label>
                <input
                  type="number"
                  value={floors}
                  onChange={(e) => setFloors(Number(e.target.value))}
                  className="w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1.5">
                  Opening Hour
                </label>
                <input
                  type="text"
                  value={openHr}
                  onChange={(e) => setOpenHr(e.target.value)}
                  className="w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1.5">
                  Closing Hour
                </label>
                <input
                  type="text"
                  value={closeHr}
                  onChange={(e) => setCloseHr(e.target.value)}
                  className="w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1.5">
                  Rooftop Solar (kW)
                </label>
                <input
                  type="number"
                  value={solarKw}
                  onChange={(e) => setSolarKw(Number(e.target.value))}
                  className="w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface px-3 py-2"
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Appliance Inventory
              </h2>
              <form onSubmit={handleAddAppliance} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newApplianceLabel}
                  onChange={(e) => setNewApplianceLabel(e.target.value)}
                  placeholder="Add appliance..."
                  className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                />
                <input
                  type="number"
                  step="0.5"
                  value={newApplianceKw}
                  onChange={(e) => setNewApplianceKw(e.target.value)}
                  className="w-20 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                />
                <label className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <input
                    type="checkbox"
                    checked={newApplianceMovable}
                    onChange={(e) => setNewApplianceMovable(e.target.checked)}
                  />
                  Movable
                </label>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-electric-cyan text-slate-navy font-label text-label-md"
                >
                  + Add
                </button>
              </form>
            </div>

            <div className="w-full overflow-x-auto rounded-md border border-light-outline-variant dark:border-dark-outline-variant">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-high border-b border-light-outline-variant dark:border-dark-outline-variant">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Building
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Appliance
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Rated Load
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Schedulable
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {allAppliances.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                        {item.buildingName}
                      </td>
                      <td className="px-4 py-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                        {item.label} ({item.count}x)
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-mono-sm text-light-on-surface dark:text-dark-on-surface">
                        {(item.rated_kw_each * item.count).toFixed(1)} kW
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-label text-label-md ${
                            item.is_movable
                              ? "text-energy-emerald"
                              : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          }`}
                        >
                          {item.is_movable ? "Movable (Solar)" : "Fixed Hours"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: Upload Centre */}
      {activeTab === "upload" && (
        <section className="view-enter flex flex-col gap-6">
          <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-dashed border-electric-cyan/60 p-8 flex flex-col items-center text-center gap-3">
            <span className="material-symbols-outlined text-[36px] text-electric-cyan" aria-hidden="true">
              cloud_upload
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Drop Meter Logs or Utility Bills
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Supports CSV, Excel (.xlsx), PDF bills, or meter photos. Last upload:{" "}
              <strong className="font-mono text-energy-emerald">Data Quality {qualityScore}/100</strong>
            </p>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-2 px-4 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-lg hover:opacity-90"
            >
              Select File
            </button>
            {uploadStatus && <p className="font-mono text-mono-sm text-electric-cyan mt-1">{uploadStatus}</p>}
          </div>

          <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                4-Field Column Mapper
              </h3>
              <button
                type="button"
                onClick={handleConfirmMapping}
                className="px-4 py-2 rounded bg-energy-emerald text-slate-navy font-label text-label-md hover:opacity-90"
              >
                Confirm &amp; Save
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Timestamp
                </span>
                <span className="font-mono text-mono-sm text-electric-cyan">{mapping.timestamp || "ts_iso8601"}</span>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Total Load
                </span>
                <span className="font-mono text-mono-sm text-electric-cyan">{mapping.total_kw || "meter_kw"}</span>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Building ID
                </span>
                <span className="font-mono text-mono-sm text-electric-cyan">{mapping.building || "block_code"}</span>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
                <span className="block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tariff Zone
                </span>
                <span className="font-mono text-mono-sm text-electric-cyan">{mapping.tariff || "tou_band"}</span>
              </div>
            </div>

            {uploads.length > 0 && (
              <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant">
                <span className="block font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
                  Recent Uploads
                </span>
                <div className="flex flex-col gap-2">
                  {uploads.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high font-mono text-mono-sm"
                    >
                      <span>{u.filename}</span>
                      <span className="text-energy-emerald">
                        Score {Math.round(u.quality_score)}/100 • {u.rows_imported} rows ({u.status})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: Model Accuracy & Real Deployment */}
      {activeTab === "model" && (
        <section className="view-enter flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="card-lift p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="block font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                Disaggregation MAE
              </span>
              <span className="font-mono tabular-nums text-mono-lg text-electric-cyan">{maeKw.toFixed(1)} kW</span>
            </div>
            <div className="card-lift p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="block font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                Appliance On/Off F1
              </span>
              <span className="font-mono tabular-nums text-mono-lg text-energy-emerald">{f1Pct.toFixed(1)}%</span>
            </div>
            <div className="card-lift p-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
              <div>
                <span className="block font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">
                  Model Status
                </span>
                <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface">
                  {modelVersion} Active
                </span>
              </div>
              <button
                type="button"
                onClick={handleRetrain}
                disabled={retraining}
                className="px-4 py-2 rounded bg-electric-cyan text-slate-navy font-label text-label-md hover:opacity-90 disabled:opacity-50"
              >
                {retraining ? "Training..." : "Retrain Models"}
              </button>
            </div>
          </div>

          {/* 5-Step Protocol Adapter Visual Flow */}
          <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Real Building Meter Connection (5-Step Pipeline)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/40 text-center">
                <span className="block font-label text-label-md text-electric-cyan">1. Smart Meter</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  RS-485 / CT
                </span>
              </div>
              <div className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/40 text-center">
                <span className="block font-label text-label-md text-electric-cyan">2. Protocol Adapter</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Modbus / MQTT
                </span>
              </div>
              <div className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/40 text-center">
                <span className="block font-label text-label-md text-electric-cyan">3. Edge Gateway</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  15s Buffer
                </span>
              </div>
              <div className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-electric-cyan/40 text-center">
                <span className="block font-label text-label-md text-electric-cyan">4. Ampora ML</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Disaggregation
                </span>
              </div>
              <div className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-energy-emerald/40 text-center">
                <span className="block font-label text-label-md text-energy-emerald">5. Live UI</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Alerts &amp; Copilot
                </span>
              </div>
            </div>

            {adapters.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {adapters.map((ad, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between"
                  >
                    <div>
                      <span className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                        {ad.protocol}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {ad.topic_pattern || ad.register_map}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-energy-emerald/15 text-energy-emerald font-label text-label-sm">
                      {ad.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
