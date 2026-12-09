export type NavSection = "overview" | "hologram" | "alerts" | "forecast" | "setup" | "building";

export interface ApplianceItem {
  id: number;
  appliance_type: string;
  label: string;
  location_label: string;
  count: number;
  rated_kw_each: number;
  is_movable: boolean;
  is_user_labelled: boolean;
}

export interface BuildingInfo {
  id: number;
  slug: string;
  name: string;
  building_type: string;
  floors: number;
  operating_start_hour: number;
  operating_end_hour: number;
  solar_capacity_kw: number;
  holidays_json: string[];
  tariffs_json: { start_hour: number; end_hour: number; rate_inr: number; label: string }[];
  timetable_json: Record<string, unknown>[];
  appliances: ApplianceItem[];
}

export interface DashboardSeriesPoint {
  timestamp: string;
  label: string;
  total_kw: number;
  solar_kw: number;
  ac_kw: number;
  lights_kw: number;
  lab_equipment_kw: number;
  water_pump_kw: number;
  confidence: number;
  events: string[];
}

export interface DashboardSummary {
  is_simulated: boolean;
  selected_building: string;
  window_start: string;
  window_end: string;
  counters: {
    rupees_saved_potential_monthly: number;
    co2_saved_potential_monthly_kg: number;
    rupees_wasted_open: number;
    co2_wasted_open_kg: number;
    open_alerts_count: number;
  };
  appliance_split_estimated: {
    ac_kwh: number;
    lights_kwh: number;
    lab_equipment_kwh: number;
    water_pump_kwh: number;
  };
  series: DashboardSeriesPoint[];
}

export interface WasteAlertItem {
  id: number;
  building_id: number;
  building_name: string;
  building_slug: string;
  appliance_type: string;
  title: string;
  description: string;
  rule_fired: string;
  start_time: string;
  end_time: string;
  date: string;
  duration_minutes: number;
  avg_kw: number;
  kwh_wasted: number;
  rupees_wasted: number;
  co2_kg: number;
  confidence: number;
  status: string;
  assigned_to?: string | null;
  admin_feedback?: string | null;
  is_simulated: boolean;
}

export interface UnknownLoadItem {
  id: number;
  building_id: number;
  building_name: string;
  detected_at: string;
  delta_kw: number;
  duration_minutes: number;
  status: string;
  assigned_appliance_type?: string | null;
  assigned_label?: string | null;
}

export interface LiveMeterPayload {
  sim_time: string;
  speed_multiplier: number;
  demo_mode: boolean;
  paused: boolean;
  campus_total_kw: number;
  campus_solar_kw: number;
  buildings: Record<
    string,
    {
      name: string;
      total_kw: number;
      solar_kw: number;
      ac_kw: number;
      lights_kw: number;
      lab_equipment_kw: number;
      water_pump_kw: number;
      confidence: number;
    }
  >;
}
