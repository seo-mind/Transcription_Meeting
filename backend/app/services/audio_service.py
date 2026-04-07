import asyncio
import json
import logging
import subprocess
from pathlib import Path

from app.config import settings

logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".webm", ".mp4", ".wma", ".aac"}


def validate_audio_file(filename: str, file_size: int) -> str | None:
    """Returns error message if invalid, None if valid."""
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        return f"지원하지 않는 파일 형식입니다: {ext}"

    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if file_size > max_bytes:
        return f"파일 크기가 너무 큽니다. 최대 {settings.max_upload_size_mb}MB"

    return None


async def get_audio_duration(audio_path: Path) -> float | None:
    """Get audio duration in seconds using ffprobe."""
    def _run():
        try:
            result = subprocess.run(
                ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", str(audio_path)],
                capture_output=True, text=True, timeout=30,
            )
            info = json.loads(result.stdout)
            return float(info["format"]["duration"])
        except Exception:
            return None

    return await asyncio.to_thread(_run)


async def convert_to_wav(input_path: Path, output_path: Path) -> bool:
    """Convert audio to 16kHz mono WAV for Whisper/pyannote processing."""
    logger.info(f"Converting audio: {input_path} -> {output_path}")
    logger.info(f"Input exists: {input_path.exists()}, size: {input_path.stat().st_size if input_path.exists() else 'N/A'}")

    def _run():
        try:
            result = subprocess.run(
                ["ffmpeg", "-y", "-i", str(input_path), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(output_path)],
                capture_output=True, text=True, timeout=600,
            )
            if result.returncode != 0:
                logger.error(f"ffmpeg failed (code {result.returncode}): {result.stderr[-500:]}")
                return False
            logger.info(f"Conversion OK, output size: {output_path.stat().st_size}")
            return True
        except Exception as e:
            logger.exception(f"ffmpeg exception: {e}")
            return False

    return await asyncio.to_thread(_run)
