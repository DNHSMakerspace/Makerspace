"""Uploaded print-request model files (STL / 3MF) on local disk.

Render free has no persistent disk, so these files are best-effort: they live
until the next redeploy/restart. They are deliberately NOT part of db.json or
the Flask snapshot (200-char chunks cannot hold multi-MB models).
"""

import re
from pathlib import Path
from typing import Optional, Tuple

UPLOAD_DIR = Path(__file__).resolve().parent / "data" / "uploads"
MAX_MODEL_BYTES = 20 * 1024 * 1024
ALLOWED_EXTENSIONS = {".stl", ".3mf"}
CONTENT_TYPES = {
    ".stl": "model/stl",
    ".3mf": "model/3mf",
}


class ModelFileError(ValueError):
    """Upload rejected; message is safe to show the user."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def model_extension(file_name: str) -> str:
    match = re.search(r"\.(stl|3mf)$", file_name or "", re.I)
    if not match:
        raise ModelFileError(400, "File must be an STL (.stl) or 3MF (.3mf).")
    return "." + match.group(1).lower()


def _safe_request_id(request_id: str) -> str:
    # Request ids are server-generated (request-<ms>-<hex>); refuse anything
    # else so a crafted id can never escape UPLOAD_DIR.
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", request_id or ""):
        raise ModelFileError(400, "Invalid request id.")
    return request_id


def validate_upload_size(length: int) -> None:
    if length <= 0:
        raise ModelFileError(400, "The uploaded file is empty.")
    if length > MAX_MODEL_BYTES:
        raise ModelFileError(413, "Model files must be 20 MB or smaller.")


def save_model_file(request_id: str, file_name: str, data: bytes) -> None:
    safe_id = _safe_request_id(request_id)
    extension = model_extension(file_name)
    validate_upload_size(len(data))
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    # One file per request: drop an older upload with the other extension.
    for old in UPLOAD_DIR.glob(f"{safe_id}.*"):
        old.unlink(missing_ok=True)
    target = UPLOAD_DIR / f"{safe_id}{extension}"
    temp = target.with_suffix(extension + ".tmp")
    temp.write_bytes(data)
    temp.replace(target)


def load_model_file(request_id: str) -> Optional[Tuple[bytes, str]]:
    """Return (bytes, content_type), or None when the file is gone."""
    safe_id = _safe_request_id(request_id)
    for extension in ALLOWED_EXTENSIONS:
        path = UPLOAD_DIR / f"{safe_id}{extension}"
        if path.is_file():
            return path.read_bytes(), CONTENT_TYPES[extension]
    return None
