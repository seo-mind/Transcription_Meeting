from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings as app_settings
from app.database import get_db
from app.models.app_setting import AppSetting

router = APIRouter()

# Keys that are stored as secrets (masked in GET responses)
SECRET_KEYS = {"claude_api_key", "openai_api_key", "huggingface_token"}

# Keys exposed to the frontend settings page
# (maps settings_api key -> config.py attribute name)
MANAGED_KEYS = {
    "default_ai_provider": "default_ai_provider",
    "claude_api_key": "claude_api_key",
    "openai_api_key": "openai_api_key",
    "claude_model": "claude_model",
    "openai_model": "openai_model",
    "huggingface_token": "huggingface_token",
    "whisper_model_size": "whisper_model_size",
    "whisper_device": "whisper_device",
    "embedding_provider": "embedding_provider",
    "embedding_model": "embedding_model",
}


def _get_config_defaults() -> dict[str, str]:
    """Read current values from config.py (loaded from .env) as defaults."""
    defaults = {}
    for key, attr in MANAGED_KEYS.items():
        val = getattr(app_settings, attr, None)
        if val is not None:
            defaults[key] = str(val)
    return defaults


@router.get("/settings")
async def get_settings(
    db: AsyncSession = Depends(get_db),
):
    # Start with .env / config.py defaults
    response = _get_config_defaults()

    # Override with DB values (DB takes priority)
    q = select(AppSetting)
    result = await db.execute(q)
    db_settings = result.scalars().all()

    for s in db_settings:
        if s.key in MANAGED_KEYS:
            response[s.key] = s.value

    # Feature flags (check before masking)
    hf_val = response.get("huggingface_token", "")
    response["has_pyannote"] = bool(hf_val and not hf_val.startswith("***"))

    # Mask secret values for the response
    for key in SECRET_KEYS:
        val = response.get(key, "")
        if val and not val.startswith("***"):
            response[key] = "***" + val[-4:] if len(val) > 4 else "****"

    return response


@router.put("/settings")
async def update_settings(
    data: dict,
    db: AsyncSession = Depends(get_db),
):
    updated = []
    for key, value in data.items():
        # Skip masked values (user didn't change the secret)
        if isinstance(value, str) and value.startswith("***"):
            continue

        # Save to DB
        existing = await db.get(AppSetting, key)
        if existing:
            existing.value = str(value)
        else:
            setting = AppSetting(
                key=key,
                value=str(value),
                is_secret=key in SECRET_KEYS,
                category="ai" if "api" in key or "model" in key or "provider" in key else "general",
            )
            db.add(setting)

        # Also update the runtime settings object so services pick up changes immediately
        attr = MANAGED_KEYS.get(key)
        if attr and hasattr(app_settings, attr):
            setattr(app_settings, attr, str(value))

        updated.append(key)

    await db.commit()
    return {"updated": updated}


@router.post("/settings/test-connection")
async def test_connection(
    data: dict,
    db: AsyncSession = Depends(get_db),
):
    provider = data.get("provider", "")

    # Read API key: check DB first, then fall back to config.py
    async def _get_key(key_name: str) -> str:
        db_setting = await db.get(AppSetting, key_name)
        if db_setting and db_setting.value:
            return db_setting.value
        return getattr(app_settings, key_name, "")

    if provider == "claude":
        api_key = await _get_key("claude_api_key")
        if not api_key:
            return {"success": False, "message": "Claude API 키가 설정되지 않았습니다."}
        try:
            import anthropic
            client = anthropic.Anthropic(api_key=api_key)
            client.messages.create(
                model="claude-haiku-4-5-20251001",
                max_tokens=10,
                messages=[{"role": "user", "content": "ping"}],
            )
            return {"success": True, "message": "Claude API 연결 성공"}
        except Exception as e:
            return {"success": False, "message": f"Claude API 연결 실패: {str(e)}"}

    elif provider == "openai":
        api_key = await _get_key("openai_api_key")
        if not api_key:
            return {"success": False, "message": "OpenAI API 키가 설정되지 않았습니다."}
        try:
            from openai import OpenAI
            client = OpenAI(api_key=api_key)
            client.chat.completions.create(
                model="gpt-4o-mini",
                max_tokens=10,
                messages=[{"role": "user", "content": "ping"}],
            )
            return {"success": True, "message": "OpenAI API 연결 성공"}
        except Exception as e:
            return {"success": False, "message": f"OpenAI API 연결 실패: {str(e)}"}

    return {"success": False, "message": f"알 수 없는 제공자: {provider}"}
