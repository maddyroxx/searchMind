import json
import logging
import os
import re
from pathlib import Path
from pathlib import PurePosixPath
from typing import Any, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from dotenv import load_dotenv
from fastapi import HTTPException, status

BUCKET_NAME = "user-pdfs"
logger = logging.getLogger("searchmind.storage")
BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BACKEND_DIR / ".env")


class SupabaseStorageError(HTTPException):
    def __init__(
        self,
        status_code: int,
        detail: str,
        provider_status: int,
        provider_code: Optional[str] = None,
    ):
        super().__init__(status_code=status_code, detail=detail)
        self.provider_status = provider_status
        self.provider_code = provider_code


def _safe_provider_error(error_body: bytes) -> tuple[Optional[str], str]:
    try:
        payload: Any = json.loads(error_body)
    except (json.JSONDecodeError, UnicodeDecodeError, TypeError):
        payload = None

    code = None
    message = ""
    if isinstance(payload, dict):
        provider_code = payload.get("code") or payload.get("error") or payload.get("statusCode")
        if provider_code is not None:
            code = str(provider_code)[:80]
        provider_message = payload.get("message") or payload.get("error_description")
        if not provider_message:
            provider_message = payload.get("error")
        if isinstance(provider_message, str):
            message = provider_message
    elif isinstance(payload, str):
        message = payload

    if not message:
        message = "No safe provider message was returned."
    message = message[:500]
    message = re.sub(r"(?i)\bbearer\s+\S+", "Bearer [REDACTED]", message)
    message = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[REDACTED]", message)
    message = re.sub(r"\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+\b", "[REDACTED]", message)
    message = re.sub(
        r"\b(?:supabase[_-]?(?:service[_-]?role|key)|service[_-]?role|anon|api[_-]?key)\s*[:=]\s*\S+",
        "[REDACTED]",
        message,
        flags=re.IGNORECASE,
    )
    if code:
        code = re.sub(r"(?i)\bbearer\s+\S+", "******", code)
        code = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[REDACTED]", code)
        code = re.sub(r"\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+\b", "[REDACTED]", code)
        code = re.sub(
            r"\b(?:supabase[_-]?(?:service[_-]?role|key)|service[_-]?role|anon|api[_-]?key)\s*[:=]\s*\S+",
            "[REDACTED]",
            code,
            flags=re.IGNORECASE,
        )
    return code, message


def _storage_config() -> tuple[str, str]:
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not supabase_url or not service_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PDF cloud storage is not configured on the server.",
        )
    return supabase_url, service_key


def _request(url: str, method: str, service_key: str, body: bytes | None = None,
             content_type: str | None = None, extra_headers: dict[str, str] | None = None) -> bytes:
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    if content_type:
        headers["Content-Type"] = content_type
    if extra_headers:
        headers.update(extra_headers)

    request = Request(url, data=body, headers=headers, method=method)
    try:
        with urlopen(request, timeout=30) as response:
            return response.read()
    except HTTPError as exc:
        provider_code, provider_message = _safe_provider_error(exc.read())
        logger.error(
            "Supabase Storage request failed method=%s status=%d code=%s message=%s",
            method,
            exc.code,
            provider_code or "unknown",
            provider_message,
        )
        if exc.code in (401, 403):
            raise SupabaseStorageError(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="PDF cloud storage credentials or bucket permissions are invalid.",
                provider_status=exc.code,
                provider_code=provider_code,
            ) from exc
        if exc.code == 404:
            raise SupabaseStorageError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The stored PDF is unavailable.",
                provider_status=exc.code,
                provider_code=provider_code,
            ) from exc
        if exc.code == 413:
            raise SupabaseStorageError(
                status_code=413,
                detail="The PDF exceeds the configured Supabase Storage upload limit.",
                provider_status=exc.code,
                provider_code=provider_code,
            ) from exc
        raise SupabaseStorageError(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The PDF cloud storage service rejected the request.",
            provider_status=exc.code,
            provider_code=provider_code,
        ) from exc
    except (URLError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The PDF cloud storage service is unavailable.",
        ) from exc


def _bucket_url(supabase_url: str) -> str:
    return f"{supabase_url}/storage/v1/bucket/{quote(BUCKET_NAME, safe='')}"


def ensure_private_bucket() -> None:
    supabase_url, service_key = _storage_config()
    try:
        raw_bucket = _request(_bucket_url(supabase_url), "GET", service_key)
    except HTTPException as exc:
        if exc.status_code != status.HTTP_404_NOT_FOUND:
            raise
        bucket_body = json.dumps(
            {"id": BUCKET_NAME, "name": BUCKET_NAME, "public": False}
        ).encode("utf-8")
        try:
            _request(
                f"{supabase_url}/storage/v1/bucket",
                "POST",
                service_key,
                bucket_body,
                "application/json",
            )
        except SupabaseStorageError as create_error:
            if create_error.provider_status != 409:
                raise
            # A concurrent request may have created the bucket after our GET.
            raw_bucket = _request(_bucket_url(supabase_url), "GET", service_key)
        else:
            raw_bucket = _request(_bucket_url(supabase_url), "GET", service_key)

    try:
        bucket: Any = json.loads(raw_bucket)
    except (json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The PDF storage bucket configuration could not be verified.",
        ) from exc
    if not isinstance(bucket, dict) or bucket.get("public") is not False:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"The {BUCKET_NAME} bucket must be configured as private.",
        )


def _safe_filename(filename: str) -> str:
    basename = PurePosixPath(filename.replace("\\", "/")).name
    safe_name = "".join(
        char for char in basename
        if char.isalnum() or char in ("-", "_", ".", " ", "(", ")")
    ).strip(" .")
    if not safe_name or safe_name in {".", ".."}:
        return "document.pdf"
    return safe_name[:180]


def _validate_owned_path(storage_path: str, owner_id: str, document_id: str) -> None:
    parts = storage_path.split("/")
    if (
        len(parts) != 3
        or parts[0] != owner_id
        or parts[1] != document_id
        or parts[2] in {"", ".", ".."}
        or "\\" in storage_path
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The stored PDF is unavailable.",
        )


def upload_pdf(owner_id: str, document_id: str, filename: str, pdf_bytes: bytes) -> str:
    ensure_private_bucket()
    supabase_url, service_key = _storage_config()
    storage_path = f"{owner_id}/{document_id}/{_safe_filename(filename)}"
    encoded_path = quote(storage_path, safe="/")
    _request(
        f"{supabase_url}/storage/v1/object/{quote(BUCKET_NAME, safe='')}/{encoded_path}",
        "POST",
        service_key,
        pdf_bytes,
        "application/pdf",
        {"x-upsert": "false"},
    )
    return storage_path


def download_pdf(storage_path: str, owner_id: str, document_id: str) -> bytes:
    _validate_owned_path(storage_path, owner_id, document_id)
    ensure_private_bucket()
    supabase_url, service_key = _storage_config()
    encoded_path = quote(storage_path, safe="/")
    return _request(
        f"{supabase_url}/storage/v1/object/{quote(BUCKET_NAME, safe='')}/{encoded_path}",
        "GET",
        service_key,
    )


def delete_pdf(storage_path: str, owner_id: str, document_id: str) -> None:
    _validate_owned_path(storage_path, owner_id, document_id)
    ensure_private_bucket()
    supabase_url, service_key = _storage_config()
    body = json.dumps({"prefixes": [storage_path]}).encode("utf-8")
    _request(
        f"{supabase_url}/storage/v1/object/{quote(BUCKET_NAME, safe='')}",
        "DELETE",
        service_key,
        body,
        "application/json",
    )
