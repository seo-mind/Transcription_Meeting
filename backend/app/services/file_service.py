import json
from pathlib import Path
from uuid import UUID

import aiofiles

from app.config import settings


def get_project_dir(project_id: UUID) -> Path:
    path = settings.storage_path / "projects" / str(project_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_audio_dir(project_id: UUID) -> Path:
    path = get_project_dir(project_id) / "audio"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_meeting_dir(project_id: UUID, meeting_id: UUID) -> Path:
    path = get_project_dir(project_id) / "meetings" / str(meeting_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_temp_dir() -> Path:
    path = settings.storage_path / "temp"
    path.mkdir(parents=True, exist_ok=True)
    return path


async def save_upload_file(file_content: bytes, dest_path: Path) -> None:
    async with aiofiles.open(dest_path, "wb") as f:
        await f.write(file_content)


async def write_json(data: dict, path: Path) -> None:
    async with aiofiles.open(path, "w", encoding="utf-8") as f:
        await f.write(json.dumps(data, ensure_ascii=False, indent=2, default=str))


async def read_json(path: Path) -> dict:
    async with aiofiles.open(path, "r", encoding="utf-8") as f:
        return json.loads(await f.read())


async def write_markdown(content: str, path: Path) -> None:
    async with aiofiles.open(path, "w", encoding="utf-8") as f:
        await f.write(content)


async def read_markdown(path: Path) -> str:
    async with aiofiles.open(path, "r", encoding="utf-8") as f:
        return await f.read()
