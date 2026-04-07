from pathlib import Path
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Database
    database_url: str = "postgresql+asyncpg://claude_memo:claude_memo_dev@localhost:5432/claude_memo"

    # AI Providers
    claude_api_key: str = ""
    openai_api_key: str = ""
    default_ai_provider: str = "openai"
    claude_model: str = "claude-sonnet-4-20250514"
    openai_model: str = "gpt-4o"

    # HuggingFace
    huggingface_token: str = ""

    # Whisper
    whisper_model_size: str = "turbo"
    whisper_device: str = "cpu"

    # Embeddings
    embedding_provider: str = "openai"
    embedding_model: str = "text-embedding-3-small"

    # Storage
    storage_root: str = "./storage"
    max_upload_size_mb: int = 2048
    max_audio_duration_sec: int = 14400

    # Server
    backend_host: str = "0.0.0.0"
    backend_port: int = 8888
    frontend_url: str = "http://localhost:3333"
    cors_origins: list[str] = ["http://localhost:3333", "http://192.168.6.71:3333"]

    @property
    def storage_path(self) -> Path:
        return Path(self.storage_root).resolve()

    model_config = {
        "env_file": "../.env",
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


settings = Settings()
