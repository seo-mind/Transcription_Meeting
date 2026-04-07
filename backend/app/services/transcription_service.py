"""Whisper-based transcription service."""
import logging
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

_model = None


@dataclass
class TranscriptionResult:
    text: str
    segments: list[dict]  # [{start, end, text, ...}]
    language: str


def _get_model(model_size: str = "turbo", device: str = "cpu"):
    global _model
    if _model is None:
        import whisper
        logger.info(f"Loading Whisper model '{model_size}' on {device}...")
        _model = whisper.load_model(model_size, device=device)
        logger.info("Whisper model loaded.")
    return _model


def transcribe_audio(
    audio_path: Path,
    language: str = "ko",
    model_size: str = "turbo",
    device: str = "cpu",
) -> TranscriptionResult:
    """Transcribe an audio file using Whisper.

    Returns full text and timestamped segments.
    """
    model = _get_model(model_size, device)
    result = model.transcribe(
        str(audio_path),
        language=language,
        task="transcribe",
        verbose=False,
        word_timestamps=True,
    )
    segments = [
        {
            "start": seg["start"],
            "end": seg["end"],
            "text": seg["text"].strip(),
        }
        for seg in result["segments"]
    ]
    return TranscriptionResult(
        text=result["text"],
        segments=segments,
        language=result.get("language", language),
    )


def transcribe_segment(
    audio_path: Path,
    start: float,
    end: float,
    language: str = "ko",
    model_size: str = "turbo",
    device: str = "cpu",
) -> str:
    """Transcribe a specific time range from an audio file."""
    import whisper
    import numpy as np

    model = _get_model(model_size, device)
    audio = whisper.load_audio(str(audio_path))
    sr = 16000
    start_sample = int(start * sr)
    end_sample = int(end * sr)
    segment_audio = audio[start_sample:end_sample]

    # Pad to 30 seconds if needed
    if len(segment_audio) < sr * 1:
        return ""

    result = model.transcribe(
        segment_audio,
        language=language,
        task="transcribe",
        verbose=False,
    )
    return result["text"].strip()
