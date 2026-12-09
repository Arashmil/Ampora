"""SQLAlchemy ORM models for Ampora."""
from datetime import datetime
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    Index,
)
from sqlalchemy.orm import relationship
from .database import Base


class Building(Base):
    __tablename__ = "buildings"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(64), unique=True, nullable=False, index=True)
    name = Column(String(128), nullable=False)
    building_type = Column(String(64), nullable=False)  # academic, hostel, lab
    floors = Column(Integer, default=3)
    operating_start_hour = Column(Integer, default=8)
    operating_end_hour = Column(Integer, default=18)
    solar_capacity_kw = Column(Float, default=25.0)
    holidays_json = Column(JSON, default=list)  # list of YYYY-MM-DD strings
    tariffs_json = Column(JSON, default=list)   # list of {start_hour, end_hour, rate_inr, label}
    timetable_json = Column(JSON, default=list) # list of {day, start_hour, end_hour, occupancy_pct}
    created_at = Column(DateTime, default=datetime.utcnow)

    appliances = relationship("ApplianceInventory", back_populates="building", cascade="all, delete-orphan")


class ApplianceInventory(Base):
    __tablename__ = "appliance_inventory"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False, index=True)
    appliance_type = Column(String(64), nullable=False)  # ac, lights, lab_equipment, water_pump, other
    label = Column(String(128), nullable=False)
    location_label = Column(String(128), default="Building-wide (from setup form)")
    count = Column(Integer, default=1)
    rated_kw_each = Column(Float, nullable=False)
    is_movable = Column(Boolean, default=False)
    is_user_labelled = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    building = relationship("Building", back_populates="appliances")


class MeterReading(Base):
    """Single building-level electricity meter readings (never room/floor level)."""
    __tablename__ = "meter_readings"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    total_kw = Column(Float, nullable=False)
    temperature_c = Column(Float, nullable=True)
    solar_kw = Column(Float, default=0.0)
    is_simulated = Column(Boolean, default=True)
    source = Column(String(64), default="simulator")

    __table_args__ = (
        Index("ix_meter_bldg_ts", "building_id", "timestamp"),
    )


class GroundTruth(Base):
    """Hidden per-appliance true readings from the simulator (for Accuracy evaluation only)."""
    __tablename__ = "ground_truth"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    ac_kw = Column(Float, default=0.0)
    lights_kw = Column(Float, default=0.0)
    lab_equipment_kw = Column(Float, default=0.0)
    water_pump_kw = Column(Float, default=0.0)
    noise_kw = Column(Float, default=0.0)

    __table_args__ = (
        Index("ix_gt_bldg_ts", "building_id", "timestamp"),
    )


class ApplianceEstimate(Base):
    """Model-estimated per-appliance usage (always labelled 'estimated' in UI)."""
    __tablename__ = "appliance_estimates"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    ac_kw = Column(Float, default=0.0)
    lights_kw = Column(Float, default=0.0)
    lab_equipment_kw = Column(Float, default=0.0)
    water_pump_kw = Column(Float, default=0.0)
    confidence = Column(Float, default=0.85)
    detected_event = Column(String(128), nullable=True)  # e.g. "+1.5 kW jump -> 1 AC ON"
    model_version = Column(String(64), default="v1.0")

    __table_args__ = (
        Index("ix_est_bldg_ts", "building_id", "timestamp"),
    )


class WasteAlert(Base):
    """Rule-based explainable waste alerts."""
    __tablename__ = "waste_alerts"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False, index=True)
    appliance_type = Column(String(64), nullable=False)
    title = Column(String(256), nullable=False)
    description = Column(Text, nullable=False)
    rule_fired = Column(String(256), nullable=False)
    start_time = Column(DateTime, nullable=False)
    end_time = Column(DateTime, nullable=False)
    duration_minutes = Column(Integer, nullable=False)
    avg_kw = Column(Float, nullable=False)
    kwh_wasted = Column(Float, nullable=False)
    rupees_wasted = Column(Float, nullable=False)
    co2_kg = Column(Float, nullable=False)
    confidence = Column(Float, nullable=False)
    status = Column(String(32), default="open")  # open, resolved, assigned
    assigned_to = Column(String(128), nullable=True)
    admin_feedback = Column(String(32), nullable=True)  # correct, false_alarm
    feedback_at = Column(DateTime, nullable=True)
    is_simulated = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class UnknownLoad(Base):
    """Persistent unexplained power jumps detected by the event detector."""
    __tablename__ = "unknown_loads"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False, index=True)
    detected_at = Column(DateTime, nullable=False)
    delta_kw = Column(Float, nullable=False)
    duration_minutes = Column(Integer, default=30)
    status = Column(String(32), default="unlabelled")  # unlabelled, labelled, dismissed
    assigned_appliance_type = Column(String(64), nullable=True)
    assigned_label = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class ForecastRecord(Base):
    """Hourly next-day demand forecast and backtest records."""
    __tablename__ = "forecast_records"

    id = Column(Integer, primary_key=True, index=True)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    predicted_kw = Column(Float, nullable=False)
    actual_kw = Column(Float, nullable=True)
    temperature_c = Column(Float, nullable=True)
    solar_kw = Column(Float, default=0.0)
    model_version = Column(String(64), default="v1.0")
    is_backtest = Column(Boolean, default=False)

    __table_args__ = (
        Index("ix_fc_bldg_ts", "building_id", "timestamp"),
    )


class ModelVersion(Base):
    """Tracks trained ML models and their held-out test metrics."""
    __tablename__ = "model_versions"

    id = Column(Integer, primary_key=True, index=True)
    version = Column(String(64), nullable=False, index=True)
    model_kind = Column(String(64), nullable=False)  # disaggregator, forecaster
    metrics_json = Column(JSON, nullable=False)
    is_active = Column(Boolean, default=True)
    notes = Column(Text, nullable=True)
    trained_at = Column(DateTime, default=datetime.utcnow)


class UploadedFile(Base):
    """Stores uploaded files, parsed previews, quality checks, and confirmation state."""
    __tablename__ = "uploaded_files"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(256), nullable=False)
    file_ext = Column(String(32), nullable=False)
    stored_path = Column(String(512), nullable=False)
    uploaded_by = Column(String(128), default="Campus Admin")
    source_label = Column(String(128), default="Manual Upload")
    status = Column(String(32), default="pending_confirmation")  # pending_confirmation, confirmed, needs_review
    quality_score = Column(Float, default=100.0)
    quality_report_json = Column(JSON, default=dict)
    proposed_mapping_json = Column(JSON, default=dict)
    preview_rows_json = Column(JSON, default=list)
    extracted_text = Column(Text, nullable=True)
    rows_imported = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    confirmed_at = Column(DateTime, nullable=True)
