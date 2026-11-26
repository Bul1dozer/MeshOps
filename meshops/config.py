from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Load project-local configuration before reading environment-backed settings.
load_dotenv(Path.cwd() / ".env", override=False)


def _database_path() -> Path:
    configured = os.getenv("MESHOPS_DB") or os.getenv("NETSENTINEL_DB")
    if configured:
        return Path(configured).expanduser()
    # Preserve a Phase 1 local database when upgrading an existing installation.
    legacy = Path.home() / ".netsentinel" / "netsentinel.db"
    if legacy.exists():
        return legacy
    return Path.home() / ".meshops" / "meshops.db"


@dataclass(frozen=True)
class Settings:
    bind_host: str = os.getenv("MESHOPS_BIND", os.getenv("NETSENTINEL_BIND", "127.0.0.1"))
    port: int = int(os.getenv("MESHOPS_PORT", os.getenv("NETSENTINEL_PORT", "8765")))
    access_token: str = os.getenv("MESHOPS_ACCESS_TOKEN", os.getenv("NETSENTINEL_ACCESS_TOKEN", ""))
    database_path: Path = _database_path()
    unifi_base_url: str = os.getenv("UNIFI_BASE_URL", "").rstrip("/")
    unifi_site_id: str = os.getenv("UNIFI_SITE_ID", "")
    unifi_api_key: str = os.getenv("UNIFI_API_KEY", "")
    unifi_verify_tls: bool = os.getenv("UNIFI_VERIFY_TLS", "true").lower() not in {"0", "false", "no"}
    mdns_discovery_seconds: float = float(os.getenv("MESHOPS_MDNS_SECONDS", "2.5"))
    ssdp_discovery_seconds: float = float(os.getenv("MESHOPS_SSDP_SECONDS", "1.8"))

    @property
    def is_remote_bind(self) -> bool:
        return self.bind_host not in {"127.0.0.1", "localhost", "::1"}


settings = Settings()
