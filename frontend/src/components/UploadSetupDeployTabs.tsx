"use client";
import React, { useEffect, useState } from "react";
import { Upload, CheckCircle2, AlertTriangle, Server, Cpu, Database, LayoutDashboard, Radio } from "lucide-react";

interface UploadItem {
  id: number;
  filename: string;
  file_ext: string;
  status: string;
  quality_score: number;
  quality_report: Record<string, unknown>;
  proposed_mapping: Record<string, string>;
  preview_rows: Array<Record<string, string>>;
  extracted_text?: string;
  rows_imported?: number;
}

export function UploadCentreTab() {
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [activePreview, setActivePreview] = useState<UploadItem | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const load = () => {
    fetch("/api/uploads")
      .then((r) => r.json())
      .then(setUploads)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/uploads", { method: "POST", body: fd });
      const res: UploadItem = await r.json();
      setActivePreview(res);
      setMapping(res.proposed_mapping || {});
      load();
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    if (!activePreview) return;
    await fetch(`/api/uploads/${activePreview.id}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mapping }),
    });
    setActivePreview(null);
    load();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--card)] p-8 text-center">
        <Upload className="w-8 h-8 mx-auto text-emerald-600 mb-2" />
        <h2 className="text-base font-semibold">Upload Meter Logs, Timetables, or Bills</h2>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-lg mx-auto">
          Accepts CSV, TSV, XLSX/XLS, JSON, XML, TXT, PDF, Photos (PNG/JPG), and ZIP. Nothing is saved to your database until you review and confirm the preview.
        </p>
        <label className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium cursor-pointer hover:bg-emerald-700">
          <input
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
          {uploading ? "Analyzing file..." : "Choose File to Upload"}
        </label>
      </div>

      {activePreview && (
        <div className="rounded-xl border border-emerald-500/40 bg-[var(--card)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm">
                Preview &amp; Confirm: {activePreview.filename}
              </h3>
              <p className="text-xs text-[var(--muted)]">
                Data Quality Score: <strong>{activePreview.quality_score}/100</strong> • Status: {activePreview.status}
              </p>
            </div>
            {activePreview.status === "pending_confirmation" && (
              <button
                onClick={handleConfirm}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Confirm &amp; Save to Database
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {["timestamp", "building", "total_kw", "appliance"].map((field) => (
              <div key={field}>
                <label className="block text-[var(--muted)] mb-1 capitalize">Map {field}:</label>
                <input
                  value={mapping[field] || ""}
                  onChange={(e) => setMapping({ ...mapping, [field]: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border)] bg-transparent"
                  placeholder="Column name"
                />
              </div>
            ))}
          </div>

          {activePreview.extracted_text && (
            <pre className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs whitespace-pre-wrap max-h-48 overflow-y-auto">
              {activePreview.extracted_text}
            </pre>
          )}

          {activePreview.preview_rows && activePreview.preview_rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-[var(--border)] text-[var(--muted)]">
                  <tr>
                    {Object.keys(activePreview.preview_rows[0]).map((col) => (
                      <th key={col} className="py-1.5 pr-3">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {activePreview.preview_rows.slice(0, 5).map((row, i) => (
                    <tr key={i}>
                      {Object.values(row).map((val, j) => (
                        <td key={j} className="py-1.5 pr-3">{val}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <h3 className="text-sm font-semibold mb-3">Upload History &amp; Data Quality</h3>
        <div className="space-y-2">
          {uploads.length === 0 && (
            <p className="text-xs text-[var(--muted)]">No files uploaded yet.</p>
          )}
          {uploads.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-[var(--border)] text-xs">
              <div className="flex items-center gap-2">
                {u.status === "confirmed" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                )}
                <span className="font-medium">{u.filename}</span>
                <span className="text-[var(--muted)]">({u.status})</span>
              </div>
              <div>
                Quality: <strong>{u.quality_score}/100</strong> • Imported rows: {u.rows_imported ?? 0}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface BuildingInfo {
  slug: string;
  name: string;
  floors: number;
  operating_start_hour: number;
  operating_end_hour: number;
  solar_capacity_kw: number;
  holidays_json: string[];
  appliances: Array<{
    id: number;
    appliance_type: string;
    label: string;
    location_label: string;
    count: number;
    rated_kw_each: number;
    is_movable: boolean;
  }>;
}

export function SetupWizardTab({ buildingSlug }: { buildingSlug: string }) {
  const [buildings, setBuildings] = useState<BuildingInfo[]>([]);
  const [selected, setSelected] = useState<BuildingInfo | null>(null);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    fetch("/api/buildings")
      .then((r) => r.json())
      .then((list: BuildingInfo[]) => {
        setBuildings(list);
        const match = list.find((b) => b.slug === buildingSlug) || list[0];
        if (match) setSelected(match);
      });
  }, [buildingSlug]);

  const handleSave = async () => {
    if (!selected) return;
    await fetch(`/api/buildings/${selected.slug}/setup`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        floors: selected.floors,
        operating_start_hour: selected.operating_start_hour,
        operating_end_hour: selected.operating_end_hour,
        solar_capacity_kw: selected.solar_capacity_kw,
      }),
    });
    setSavedMsg(`Saved setup for ${selected.name}!`);
    setTimeout(() => setSavedMsg(""), 3000);
  };

  if (!selected) return <div className="text-sm text-[var(--muted)]">Loading setup...</div>;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Building Setup Wizard — {selected.name}</h2>
            <p className="text-xs text-[var(--muted)]">
              Remember: the electricity meter only measures the whole building. Floors and room labels come from this form so alerts are easy to understand.
            </p>
          </div>
          <select
            value={selected.slug}
            onChange={(e) => {
              const found = buildings.find((b) => b.slug === e.target.value);
              if (found) setSelected(found);
            }}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs"
          >
            {buildings.map((b) => (
              <option key={b.slug} value={b.slug}>{b.name}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">Floors</label>
            <input
              type="number"
              value={selected.floors}
              onChange={(e) => setSelected({ ...selected, floors: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">Opening Hour (0-23)</label>
            <input
              type="number"
              value={selected.operating_start_hour}
              onChange={(e) => setSelected({ ...selected, operating_start_hour: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">Closing Hour (0-24)</label>
            <input
              type="number"
              value={selected.operating_end_hour}
              onChange={(e) => setSelected({ ...selected, operating_end_hour: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">Rooftop Solar (kW)</label>
            <input
              type="number"
              value={selected.solar_capacity_kw}
              onChange={(e) => setSelected({ ...selected, solar_capacity_kw: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-transparent"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleSave}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
          >
            Save Building Settings
          </button>
          {savedMsg && <span className="text-xs text-emerald-600">{savedMsg}</span>}
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <h3 className="text-sm font-semibold mb-3">Appliance Inventory (used for event matching)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-[var(--border)] text-[var(--muted)] uppercase">
              <tr>
                <th className="py-2 pr-4">Appliance</th>
                <th className="py-2 pr-4">Location Label</th>
                <th className="py-2 pr-4">Count</th>
                <th className="py-2 pr-4">Rated kW Each</th>
                <th className="py-2 pr-4">Movable?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {selected.appliances.map((a) => (
                <tr key={a.id}>
                  <td className="py-2 pr-4 font-medium">{a.label}</td>
                  <td className="py-2 pr-4 text-[var(--muted)]">{a.location_label}</td>
                  <td className="py-2 pr-4">{a.count}</td>
                  <td className="py-2 pr-4">{a.rated_kw_each} kW</td>
                  <td className="py-2 pr-4">{a.is_movable ? "Yes (Schedulable)" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function RealDeploymentTab() {
  const [info, setInfo] = useState<{
    pipeline: Array<{ step: number; name: string; detail: string }>;
    adapters: Array<Record<string, unknown>>;
  } | null>(null);

  useEffect(() => {
    fetch("/api/deployment/adapters")
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => {});
  }, []);

  const icons = [Radio, Server, Database, Cpu, LayoutDashboard];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <h2 className="text-base font-semibold mb-1">Real Campus Deployment Architecture</h2>
        <p className="text-xs text-[var(--muted)] mb-5">
          How Ampora connects to physical building electricity meters in production
        </p>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {(info?.pipeline || []).map((p, i) => {
            const Icon = icons[i % icons.length];
            return (
              <div key={p.step} className="p-4 rounded-xl border border-[var(--border)] bg-emerald-500/5">
                <div className="flex items-center gap-2 text-emerald-600 font-semibold text-xs mb-1">
                  <Icon className="w-4 h-4" />
                  Step {p.step}
                </div>
                <div className="font-semibold text-sm">{p.name}</div>
                <div className="text-xs text-[var(--muted)] mt-1">{p.detail}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(info?.adapters || []).map((ad, idx) => (
          <div key={idx} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-sm">{String(ad.protocol)} Adapter</h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-600">
                {String(ad.status)}
              </span>
            </div>
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-xs overflow-x-auto">
              {JSON.stringify(ad, null, 2)}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
