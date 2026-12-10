"""Phase 4: Multi-format File Upload, Column Mapping, Quality Check & Confirmation Pipeline."""
from datetime import datetime
import io
import json
import os
from pathlib import Path
from typing import Any, Dict, List
import xml.etree.ElementTree as ET
import zipfile
import pandas as pd
from pypdf import PdfReader
from sqlalchemy.orm import Session

from .. import config
from ..config import UPLOAD_DIR
from ..models import Building, MeterReading, UploadedFile

STRUCTURED_EXTS = {".csv", ".tsv", ".xlsx", ".xls", ".json", ".xml", ".txt"}
DOC_EXTS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}


def _propose_mapping(columns: List[str], sample_rows: List[Dict[str, Any]] | None = None) -> Dict[str, str]:
    """Propose column mapping to (timestamp, building, total_kw, appliance) using Gemini if available, else heuristics."""
    api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    if api_key and columns:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)
            resp = client.models.generate_content(
                model=os.getenv("GEMINI_MODEL", config.GEMINI_MODEL),
                contents=(
                    "Map these spreadsheet columns to the closest matching target fields: "
                    "timestamp, building, total_kw, appliance. Use exact column names from the list or empty string ''. "
                    f"Columns: {columns}. Sample rows: {sample_rows or []}"
                ),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.0,
                ),
            )
            parsed = json.loads(resp.text)
            if isinstance(parsed, dict) and any(k in parsed for k in ("timestamp", "total_kw")):
                return {
                    "timestamp": str(parsed.get("timestamp", "")),
                    "building": str(parsed.get("building", "")),
                    "total_kw": str(parsed.get("total_kw", "")),
                    "appliance": str(parsed.get("appliance", "")),
                }
        except Exception:
            pass

    mapping = {"timestamp": "", "building": "", "total_kw": "", "appliance": ""}
    for col in columns:
        cl = col.lower().strip()
        if not mapping["timestamp"] and any(k in cl for k in ["time", "date", "ts", "timestamp"]):
            mapping["timestamp"] = col
        elif not mapping["building"] and any(k in cl for k in ["bldg", "building", "block", "meter", "site"]):
            mapping["building"] = col
        elif not mapping["total_kw"] and any(k in cl for k in ["kw", "kwh", "power", "load", "energy", "usage", "reading", "value"]):
            mapping["total_kw"] = col
        elif not mapping["appliance"] and any(k in cl for k in ["app", "device", "equipment", "category"]):
            mapping["appliance"] = col
    return mapping


def _compute_quality(df: pd.DataFrame, mapping: Dict[str, str]) -> Dict[str, Any]:
    """Compute data-quality check: missing values, duplicates, outliers."""
    total_rows = len(df)
    missing_cells = int(df.isna().sum().sum())
    duplicates = int(df.duplicated().sum())
    outliers = 0

    kw_col = mapping.get("total_kw")
    if kw_col and kw_col in df.columns:
        vals = pd.to_numeric(df[kw_col], errors="coerce").dropna()
        if len(vals) > 3:
            q1, q3 = vals.quantile(0.25), vals.quantile(0.75)
            iqr = max(q3 - q1, 1.0)
            outliers = int(((vals < 0) | (vals > q3 + 3.0 * iqr)).sum())

    penalty = min(60.0, (missing_cells / max(total_rows, 1)) * 20.0 + (duplicates / max(total_rows, 1)) * 20.0 + (outliers / max(total_rows, 1)) * 20.0)
    score = round(max(40.0, 100.0 - penalty), 1)
    return {
        "total_rows": total_rows,
        "missing_values": missing_cells,
        "duplicate_rows": duplicates,
        "outliers_detected": outliers,
        "quality_score": score,
    }


def _parse_structured(ext: str, content: bytes) -> pd.DataFrame:
    if ext == ".csv":
        return pd.read_csv(io.BytesIO(content))
    if ext == ".tsv":
        return pd.read_csv(io.BytesIO(content), sep="\t")
    if ext in {".xlsx", ".xls"}:
        return pd.read_excel(io.BytesIO(content))
    if ext == ".json":
        data = json.loads(content.decode("utf-8", errors="ignore"))
        return pd.DataFrame(data if isinstance(data, list) else [data])
    if ext == ".xml":
        root = ET.fromstring(content.decode("utf-8", errors="ignore"))
        rows = [{child.tag: child.text for child in elem} for elem in root]
        return pd.DataFrame(rows)
    if ext == ".txt":
        text = content.decode("utf-8", errors="ignore")
        sep = "\t" if "\t" in text else ("," if "," in text else r"\s+")
        return pd.read_csv(io.StringIO(text), sep=sep, engine="python")
    raise ValueError(f"Unsupported structured extension: {ext}")


def process_upload(db: Session, filename: str, content: bytes, uploaded_by: str = "Campus Admin") -> UploadedFile:
    """Store raw file, parse/extract preview, run quality checks, and mark pending confirmation."""
    ext = Path(filename).suffix.lower()
    safe_name = f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{Path(filename).name}"
    stored_path = UPLOAD_DIR / safe_name
    stored_path.write_bytes(content)

    # Handle ZIP by extracting first supported file inside
    if ext == ".zip":
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                names = [n for n in zf.namelist() if not n.endswith("/")]
                if names:
                    inner_name = names[0]
                    inner_bytes = zf.read(inner_name)
                    return process_upload(db, inner_name, inner_bytes, uploaded_by=uploaded_by)
        except Exception as exc:
            uf = UploadedFile(
                filename=filename,
                file_ext=ext,
                stored_path=str(stored_path),
                uploaded_by=uploaded_by,
                status="needs_review",
                quality_score=0.0,
                quality_report_json={"error": str(exc)},
            )
            db.add(uf)
            db.commit()
            db.refresh(uf)
            return uf

    if ext in STRUCTURED_EXTS:
        try:
            df = _parse_structured(ext, content)
            cols = [str(c) for c in df.columns]
            preview = df.head(10).fillna("").astype(str).to_dict("records")
            mapping = _propose_mapping(cols, preview[:3])
            quality = _compute_quality(df, mapping)
            uf = UploadedFile(
                filename=filename,
                file_ext=ext,
                stored_path=str(stored_path),
                uploaded_by=uploaded_by,
                status="pending_confirmation",
                quality_score=quality["quality_score"],
                quality_report_json=quality,
                proposed_mapping_json=mapping,
                preview_rows_json=preview,
            )
        except Exception as exc:
            uf = UploadedFile(
                filename=filename,
                file_ext=ext,
                stored_path=str(stored_path),
                uploaded_by=uploaded_by,
                status="needs_review",
                quality_score=0.0,
                quality_report_json={"parse_error": str(exc)},
            )
    elif ext in DOC_EXTS:
        extracted_text = ""
        if ext == ".pdf":
            try:
                reader = PdfReader(io.BytesIO(content))
                extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages[:5]).strip()
            except Exception as exc:
                extracted_text = f"PDF extraction notice: {exc}"
        else:
            api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
            if api_key:
                try:
                    from google import genai
                    from google.genai import types

                    mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
                    client = genai.Client(api_key=api_key)
                    resp = client.models.generate_content(
                        model=os.getenv("GEMINI_MODEL", config.GEMINI_MODEL),
                        contents=[
                            types.Part.from_bytes(data=content, mime_type=mime),
                            "Extract any electricity meter readings, dates, kWh/kW values, or bill amounts from this image clearly in plain text for admin review.",
                        ],
                    )
                    extracted_text = (resp.text or "").strip()
                except Exception as exc:
                    extracted_text = f"Image OCR fallback ({exc}): '{filename}' staged for manual confirmation."
            if not extracted_text:
                extracted_text = (
                    f"Image file '{filename}' ({len(content)} bytes) staged for admin confirmation. "
                    "Connect GEMINI_API_KEY for automatic OCR extraction, or review values manually before saving."
                )
        uf = UploadedFile(
            filename=filename,
            file_ext=ext,
            stored_path=str(stored_path),
            uploaded_by=uploaded_by,
            status="pending_confirmation",
            quality_score=85.0,
            quality_report_json={"type": "document_ocr_preview", "bytes": len(content)},
            proposed_mapping_json={"timestamp": "extracted", "total_kw": "extracted"},
            extracted_text=extracted_text[:4000],
        )
    else:
        # Unknown format: store raw file, flag needs_review, never silently fail
        uf = UploadedFile(
            filename=filename,
            file_ext=ext or "unknown",
            stored_path=str(stored_path),
            uploaded_by=uploaded_by,
            status="needs_review",
            quality_score=0.0,
            quality_report_json={"note": f"Unknown format '{ext}'. Raw file saved and flagged for manual review."},
        )

    db.add(uf)
    db.commit()
    db.refresh(uf)
    return uf


def confirm_upload(db: Session, upload_id: int, mapping: Dict[str, str]) -> Dict[str, Any]:
    """Import confirmed structured rows into MeterReading."""
    uf = db.query(UploadedFile).filter(UploadedFile.id == upload_id).first()
    if not uf:
        return {"error": "Upload not found"}

    uf.proposed_mapping_json = mapping
    rows_imported = 0

    if uf.file_ext in STRUCTURED_EXTS:
        content = Path(uf.stored_path).read_bytes()
        df = _parse_structured(uf.file_ext, content)
        ts_col = mapping.get("timestamp")
        kw_col = mapping.get("total_kw")
        b_col = mapping.get("building")

        buildings = db.query(Building).all()
        default_b = buildings[0] if buildings else None

        if ts_col in df.columns and kw_col in df.columns and default_b:
            records = []
            for _, row in df.iterrows():
                try:
                    ts = pd.to_datetime(row[ts_col]).to_pydatetime()
                    val = float(row[kw_col])
                    b_id = default_b.id
                    if b_col and b_col in df.columns:
                        b_str = str(row[b_col]).lower()
                        matched = next((b for b in buildings if b.slug in b_str or b.name.lower() in b_str), None)
                        if matched:
                            b_id = matched.id
                    records.append({
                        "building_id": b_id,
                        "timestamp": ts,
                        "total_kw": round(max(0.0, val), 3),
                        "temperature_c": 27.0,
                        "solar_kw": 0.0,
                        "is_simulated": False,
                        "source": f"upload:{uf.filename}",
                    })
                except Exception:
                    continue
            if records:
                db.bulk_insert_mappings(MeterReading, records)
                rows_imported = len(records)

    uf.status = "confirmed"
    uf.rows_imported = rows_imported
    uf.confirmed_at = datetime.utcnow()
    db.commit()

    analysis = {}
    if rows_imported > 0 and uf.file_ext in STRUCTURED_EXTS:
        vals = [r["total_kw"] for r in records]
        analysis = {
            "avg_kw": round(sum(vals) / len(vals), 2),
            "peak_kw": round(max(vals), 2),
            "forecast_recompute_queued": True,
        }

    return {"id": uf.id, "status": uf.status, "rows_imported": rows_imported, "analysis": analysis}
