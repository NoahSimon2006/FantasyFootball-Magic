from datetime import date
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables (and `api/.env` if present).

    Field names map to env vars case-insensitively: `database_url` <- `DATABASE_URL`.
    Defaults point at the local Docker Postgres from `docker-compose.yml`, so the app
    runs with no `.env` at all during development.
    """

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # 127.0.0.1, not "localhost": on Windows "localhost" tries IPv6 (::1) first, where
    # Docker isn't listening, and psycopg then waits on that dead attempt. connect_timeout
    # turns any unreachable database into a clear error after 10s instead of a silent hang.
    # repr=False: it holds the password, which must not show up when Settings is printed.
    database_url: str = Field(
        default="postgresql+psycopg://fantasy:fantasy@127.0.0.1:5432/fantasy_magic?connect_timeout=10",
        repr=False,
    )

    # Comma-separated Sleeper usernames the league crawler starts from.
    sleeper_seed_usernames: str = ""
    # Ceiling on Sleeper API calls. Sleeper asks clients to stay under 1000/minute.
    sleeper_max_requests_per_minute: int = 600
    # The web API's own, smaller budget for live league lookups. The ingest jobs run in a
    # separate process at up to 600/min, so 300 + 600 stays under Sleeper's 1000/min.
    sleeper_api_max_requests_per_minute: int = 300
    # Trade evaluations allowed per minute (see app/rate_limit.py). The calculator sends one
    # for every player changed in a synced league, so a quick person needs room; the total
    # protects the server when a bot fakes its address.
    evaluations_per_minute_per_client: int = 60
    evaluations_per_minute_total: int = 600
    # Local cache directory (gitignored), e.g. for the daily ~15 MB /players/nfl download.
    cache_dir: Path = Path(".cache")

    # Value players from this day's projections instead of the newest ones (YYYY-MM-DD; empty =
    # newest). Keeps a demo or an eval run on one fixed snapshot, e.g. after the season ends.
    values_snapshot_date: date | None = None

    # The day the calculator's midseason replay goes back to. The trained model covers weeks 2 to
    # 16, so outside them the replay is the only way to see it answer. Needs projections and
    # predictions stored for that day's week; None switches the replay off.
    replay_snapshot_date: date | None = date(2026, 10, 15)

    # AI trade advisor. Empty key = advisor disabled (its endpoint answers 503); the key is
    # read from the environment / api/.env and never committed. SecretStr prints as asterisks.
    anthropic_api_key: SecretStr = SecretStr("")
    advisor_model: str = "claude-sonnet-5-5"
    # Every advisor question costs real money, so the endpoint rate-limits itself.
    advisor_max_requests_per_hour: int = 20

    @field_validator("values_snapshot_date", "replay_snapshot_date", mode="before")
    @classmethod
    def _blank_means_newest(cls, value: object) -> object:
        """`VALUES_SNAPSHOT_DATE=` in a .env file arrives empty: newest, or no replay."""
        return None if value == "" else value

    @property
    def seed_usernames(self) -> list[str]:
        """`SLEEPER_SEED_USERNAMES` split on commas, with blanks dropped."""
        return [name.strip() for name in self.sleeper_seed_usernames.split(",") if name.strip()]


@lru_cache
def get_settings() -> Settings:
    """Build Settings once and reuse it; tests can call `get_settings.cache_clear()`."""
    return Settings()
