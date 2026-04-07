"""Speaker diarization service.

Supports two modes:
1. pyannote-audio (requires HuggingFace token) - best quality
2. Energy-based simple diarization (no token needed) - basic but functional
"""
import logging
import numpy as np
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

_pipeline = None


@dataclass
class SpeakerSegment:
    speaker: str  # e.g., "SPEAKER_00"
    start: float
    end: float


def _get_pipeline(huggingface_token: str):
    global _pipeline
    if _pipeline is None:
        from pyannote.audio import Pipeline
        logger.info("Loading pyannote speaker diarization pipeline...")
        _pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            token=huggingface_token,
        )
        logger.info("Pyannote pipeline loaded.")
    return _pipeline


def diarize_audio(
    audio_path: Path,
    huggingface_token: str,
) -> list[SpeakerSegment]:
    """Run speaker diarization using pyannote (requires HF token)."""
    import wave
    import torch

    pipeline = _get_pipeline(huggingface_token)

    # Load WAV in-memory to bypass torchcodec issues on Windows
    with wave.open(str(audio_path), "rb") as wf:
        sample_rate = wf.getframerate()
        n_channels = wf.getnchannels()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)

    waveform = torch.from_numpy(audio).unsqueeze(0)  # (1, samples)
    result = pipeline({"waveform": waveform, "sample_rate": sample_rate})

    # pyannote 4.x returns DiarizeOutput dataclass
    annotation = getattr(result, "speaker_diarization", result)

    segments = []
    for turn, _, speaker in annotation.itertracks(yield_label=True):
        segments.append(SpeakerSegment(
            speaker=speaker,
            start=turn.start,
            end=turn.end,
        ))

    return segments


def diarize_audio_simple(audio_path: Path, num_speakers: int = 2) -> list[SpeakerSegment]:
    """Simple energy + embedding based diarization without HuggingFace token.

    Uses Whisper's feature extractor for embeddings and spectral clustering.
    Works for basic speaker separation.
    """
    import wave

    logger.info("Running simple diarization (no HF token)...")

    # Load WAV using Python built-in (no torchaudio needed)
    with wave.open(str(audio_path), "rb") as wf:
        sample_rate = wf.getframerate()
        n_frames = wf.getnframes()
        n_channels = wf.getnchannels()
        raw = wf.readframes(n_frames)

    audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)

    total_duration = len(audio) / sample_rate

    # Segment audio into fixed-size windows
    window_sec = 1.5  # 1.5 second windows
    hop_sec = 0.75  # 50% overlap
    window_samples = int(window_sec * sample_rate)
    hop_samples = int(hop_sec * sample_rate)

    # Extract MFCC features for each window
    features = []
    timestamps = []

    for start_idx in range(0, len(audio) - window_samples, hop_samples):
        chunk = audio[start_idx:start_idx + window_samples]

        # Compute energy
        energy = np.sqrt(np.mean(chunk ** 2))
        if energy < 0.005:  # Skip silence
            continue

        # Simple MFCC-like features using FFT
        spectrum = np.abs(np.fft.rfft(chunk * np.hanning(len(chunk))))
        n_bands = 20
        band_size = len(spectrum) // n_bands
        band_energies = []
        for b in range(n_bands):
            band = spectrum[b * band_size:(b + 1) * band_size]
            band_energies.append(np.log1p(np.mean(band)))

        features.append(band_energies)
        timestamps.append(start_idx / sample_rate)

    if len(features) < 2:
        logger.warning("Not enough speech segments for diarization")
        return [SpeakerSegment(speaker="SPEAKER_00", start=0.0, end=total_duration)]

    features = np.array(features)

    # Normalize features
    mean = features.mean(axis=0)
    std = features.std(axis=0) + 1e-8
    features = (features - mean) / std

    # K-means clustering
    labels = _simple_kmeans(features, num_speakers)

    # Build speaker segments
    segments = []
    current_speaker = f"SPEAKER_{labels[0]:02d}"
    current_start = timestamps[0]

    for i in range(1, len(labels)):
        speaker = f"SPEAKER_{labels[i]:02d}"
        if speaker != current_speaker:
            segments.append(SpeakerSegment(
                speaker=current_speaker,
                start=current_start,
                end=timestamps[i],
            ))
            current_speaker = speaker
            current_start = timestamps[i]

    # Last segment
    segments.append(SpeakerSegment(
        speaker=current_speaker,
        start=current_start,
        end=total_duration,
    ))

    logger.info(f"Simple diarization done: {len(segments)} segments, {num_speakers} speakers")
    return segments


def _simple_kmeans(data: np.ndarray, k: int, max_iter: int = 50) -> np.ndarray:
    """Simple K-means clustering."""
    n = len(data)
    # Initialize centroids randomly
    rng = np.random.default_rng(42)
    indices = rng.choice(n, size=k, replace=False)
    centroids = data[indices].copy()

    labels = np.zeros(n, dtype=int)
    for _ in range(max_iter):
        # Assign labels
        for i in range(n):
            dists = np.sum((centroids - data[i]) ** 2, axis=1)
            labels[i] = np.argmin(dists)

        # Update centroids
        new_centroids = np.zeros_like(centroids)
        for j in range(k):
            members = data[labels == j]
            if len(members) > 0:
                new_centroids[j] = members.mean(axis=0)
            else:
                new_centroids[j] = centroids[j]

        if np.allclose(centroids, new_centroids):
            break
        centroids = new_centroids

    return labels


def merge_short_segments(
    segments: list[SpeakerSegment],
    min_duration: float = 0.5,
) -> list[SpeakerSegment]:
    """Merge very short segments into adjacent ones with the same speaker."""
    if not segments:
        return segments

    merged = [segments[0]]
    for seg in segments[1:]:
        prev = merged[-1]
        if seg.speaker == prev.speaker and (seg.start - prev.end) < min_duration:
            merged[-1] = SpeakerSegment(
                speaker=prev.speaker,
                start=prev.start,
                end=seg.end,
            )
        else:
            merged.append(seg)

    return merged
