"""Audio processing pipeline orchestrator.

Pipeline steps:
1. Audio conversion (ffmpeg -> 16kHz mono WAV)
2. Speaker diarization (pyannote-audio)
3. Transcription (Whisper, per speaker segment)
4. Transcript assembly + DB storage + file export
5. AI summary generation
6. Task extraction from action items
7. File export (JSON/MD)
8. Auto-comparison with previous meeting

Resilience:
- If summary/downstream steps fail, transcript is preserved (status=transcribed)
- Summary can be retried independently via run_summary_pipeline()
"""
import asyncio
import logging
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import async_session
from app.models.meeting import Meeting, MeetingStatus
from app.models.processing_job import ProcessingJob, JobStep
from app.models.speaker import Speaker
from app.models.transcript_segment import TranscriptSegment
from app.models.task import Task, TaskStatus, TaskPriority, TaskType
from app.services import audio_service, file_service, summary_service, embedding_service

logger = logging.getLogger(__name__)

# Well-known API error patterns for user-friendly messages
_API_ERROR_MESSAGES = {
    "insufficient_quota": "AI API 사용량(크레딧)이 부족합니다. OpenAI 대시보드에서 크레딧을 충전해주세요.",
    "rate_limit": "AI API 요청 한도를 초과했습니다. 잠시 후 다시 시도해주세요.",
    "invalid_api_key": "AI API 키가 올바르지 않습니다. 설정에서 API 키를 확인해주세요.",
    "authentication": "AI API 인증에 실패했습니다. API 키를 확인해주세요.",
}

# Async lock to prevent concurrent processing
_processing_lock = asyncio.Lock()


async def _update_job(
    db: AsyncSession,
    job: ProcessingJob,
    step: JobStep,
    status: str = "running",
    progress: float = 0.0,
):
    """Update job progress."""
    job.current_step = step
    job.progress = progress
    details = dict(job.step_details) if job.step_details else {}
    details[step.value] = {"status": status}
    job.step_details = details
    job.updated_at = datetime.now(timezone.utc)
    await db.commit()


async def _complete_step(db: AsyncSession, job: ProcessingJob, step: JobStep, progress: float):
    details = dict(job.step_details) if job.step_details else {}
    details[step.value] = {"status": "done"}
    job.step_details = details
    job.progress = progress
    job.updated_at = datetime.now(timezone.utc)
    await db.commit()


async def _load_meeting_with_job(db: AsyncSession, meeting_id: UUID):
    """Load meeting with processing_job eagerly loaded."""
    q = (
        select(Meeting)
        .options(selectinload(Meeting.processing_job))
        .where(Meeting.id == meeting_id)
    )
    result = await db.execute(q)
    return result.scalar_one_or_none()


async def run_pipeline(meeting_id: UUID) -> None:
    """Run the full audio processing pipeline for a meeting."""
    async with _processing_lock:
        async with async_session() as db:
            try:
                await _run_pipeline_inner(db, meeting_id)
            except Exception as e:
                logger.exception(f"Pipeline failed for meeting {meeting_id}")
                meeting = await _load_meeting_with_job(db, meeting_id)
                if meeting:
                    error_msg = _get_friendly_error_message(e)
                    job = meeting.processing_job
                    error_step = job.current_step if job else None

                    # If transcription was already done, preserve that progress
                    if meeting.status == MeetingStatus.TRANSCRIBED or meeting.transcript_json_path:
                        meeting.status = MeetingStatus.TRANSCRIBED
                        meeting.error_message = f"[요약 실패] {error_msg}"
                        logger.info(f"Transcript preserved for meeting {meeting_id}, marked as transcribed")
                    else:
                        meeting.status = MeetingStatus.FAILED
                        meeting.error_message = error_msg

                    if job:
                        job.error_message = error_msg
                        job.error_step = error_step
                    await db.commit()


async def run_summary_pipeline(meeting_id: UUID) -> None:
    """Run only the summary + downstream steps for an already-transcribed meeting.

    This allows retrying summary generation after fixing API key/quota issues.
    """
    async with _processing_lock:
        async with async_session() as db:
            try:
                await _run_summary_pipeline_inner(db, meeting_id)
            except Exception as e:
                logger.exception(f"Summary pipeline failed for meeting {meeting_id}")
                meeting = await _load_meeting_with_job(db, meeting_id)
                if meeting:
                    error_msg = _get_friendly_error_message(e)
                    meeting.status = MeetingStatus.TRANSCRIBED
                    meeting.error_message = f"[요약 실패] {error_msg}"
                    job = meeting.processing_job
                    if job:
                        job.error_message = error_msg
                        job.error_step = job.current_step
                    await db.commit()


async def _run_pipeline_inner(db: AsyncSession, meeting_id: UUID) -> None:
    meeting = await _load_meeting_with_job(db, meeting_id)
    if not meeting:
        raise ValueError(f"Meeting {meeting_id} not found")

    job = meeting.processing_job
    if not job:
        raise ValueError(f"No processing job for meeting {meeting_id}")

    meeting.status = MeetingStatus.PROCESSING
    job.started_at = datetime.now(timezone.utc)
    await db.commit()

    storage = settings.storage_path
    audio_path = storage / meeting.audio_file_path
    project_id = meeting.project_id
    meeting_dir = file_service.get_meeting_dir(project_id, meeting_id)

    logger.info(f"Pipeline start: meeting={meeting_id}, audio={audio_path}, exists={audio_path.exists()}")

    # Step 1: Audio conversion
    await _update_job(db, job, JobStep.AUDIO_CONVERSION, progress=0.0)
    wav_path = file_service.get_audio_dir(project_id) / f"{meeting_id}_converted.wav"
    success = await audio_service.convert_to_wav(audio_path, wav_path)
    if not success:
        raise RuntimeError(f"Audio conversion failed: input={audio_path}, exists={audio_path.exists()}")
    duration = await audio_service.get_audio_duration(wav_path)
    if duration:
        meeting.audio_duration_sec = duration
    await _complete_step(db, job, JobStep.AUDIO_CONVERSION, 0.1)

    # Step 2: Speaker diarization
    await _update_job(db, job, JobStep.DIARIZATION, progress=0.1)
    speaker_segments = await asyncio.to_thread(
        _run_diarization, wav_path, meeting.num_speakers or 2
    )
    await _complete_step(db, job, JobStep.DIARIZATION, 0.3)

    # Step 3: Transcription
    await _update_job(db, job, JobStep.TRANSCRIPTION, progress=0.3)
    transcript_result = await asyncio.to_thread(
        _run_transcription, wav_path
    )
    await _complete_step(db, job, JobStep.TRANSCRIPTION, 0.55)

    # Step 4: Speaker assignment + DB storage
    await _update_job(db, job, JobStep.SPEAKER_ASSIGNMENT, progress=0.55)
    segments_data = _align_speakers_with_transcript(
        speaker_segments, transcript_result.segments
    )

    # Create/update speakers in DB
    speaker_map = {}
    for seg_data in segments_data:
        label = seg_data["speaker"]
        if label not in speaker_map:
            existing = await db.execute(
                select(Speaker).where(
                    Speaker.project_id == project_id,
                    Speaker.label == label,
                )
            )
            speaker = existing.scalar_one_or_none()
            if not speaker:
                speaker = Speaker(project_id=project_id, label=label)
                db.add(speaker)
                await db.flush()
            speaker_map[label] = speaker

    # Store transcript segments
    for i, seg_data in enumerate(segments_data):
        speaker = speaker_map.get(seg_data["speaker"])
        segment = TranscriptSegment(
            meeting_id=meeting_id,
            speaker_id=speaker.id if speaker else None,
            start_time=seg_data["start"],
            end_time=seg_data["end"],
            text=seg_data["text"],
            confidence=seg_data.get("confidence"),
            segment_index=i,
        )
        db.add(segment)

    await db.flush()
    meeting.status = MeetingStatus.TRANSCRIBED
    await _complete_step(db, job, JobStep.SPEAKER_ASSIGNMENT, 0.6)

    # Build transcript text for AI
    transcript_text = _build_transcript_text(segments_data, speaker_map)

    # Save transcript files
    transcript_json = {
        "meeting_id": str(meeting_id),
        "language": transcript_result.language,
        "total_duration_sec": duration,
        "segment_count": len(segments_data),
        "segments": [
            {
                "index": i,
                "speaker": {"label": s["speaker"], "display_name": speaker_map.get(s["speaker"], Speaker(label=s["speaker"])).display_name},
                "start_time": s["start"],
                "end_time": s["end"],
                "text": s["text"],
            }
            for i, s in enumerate(segments_data)
        ],
    }
    await file_service.write_json(transcript_json, meeting_dir / "transcript.json")
    await file_service.write_markdown(transcript_text, meeting_dir / "transcript.md")
    meeting.transcript_json_path = str((meeting_dir / "transcript.json").relative_to(storage))
    meeting.transcript_md_path = str((meeting_dir / "transcript.md").relative_to(storage))

    # Commit transcript progress before attempting AI steps
    # This ensures transcript is saved even if summary fails
    await db.commit()
    logger.info(f"Transcript saved for meeting {meeting_id}, proceeding to AI summary...")

    # Run summary + downstream steps (these can fail without losing transcript)
    await _run_summary_steps(db, meeting_id, project_id, meeting, job, meeting_dir, storage, transcript_text, segments_data, speaker_map)


async def _run_summary_pipeline_inner(db: AsyncSession, meeting_id: UUID) -> None:
    """Re-run summary + downstream steps for an already-transcribed meeting."""
    meeting = await _load_meeting_with_job(db, meeting_id)
    if not meeting:
        raise ValueError(f"Meeting {meeting_id} not found")

    if meeting.status not in (MeetingStatus.TRANSCRIBED, MeetingStatus.FAILED):
        raise ValueError(f"Meeting {meeting_id} is in '{meeting.status.value}' state. Only 'transcribed' or 'failed' meetings can retry summary.")

    job = meeting.processing_job
    if not job:
        raise ValueError(f"No processing job for meeting {meeting_id}")

    storage = settings.storage_path
    project_id = meeting.project_id
    meeting_dir = file_service.get_meeting_dir(project_id, meeting_id)

    # Clear previous error
    meeting.error_message = None
    meeting.status = MeetingStatus.PROCESSING
    job.error_message = None
    job.error_step = None
    await db.commit()

    # Rebuild transcript text from DB segments
    seg_q = (
        select(TranscriptSegment)
        .where(TranscriptSegment.meeting_id == meeting_id)
        .order_by(TranscriptSegment.segment_index)
    )
    seg_result = await db.execute(seg_q)
    db_segments = seg_result.scalars().all()

    if not db_segments:
        raise ValueError("No transcript segments found. Please re-upload the audio file.")

    # Build transcript text from stored segments
    speaker_ids = {s.speaker_id for s in db_segments if s.speaker_id}
    speaker_map_by_id = {}
    if speaker_ids:
        sp_q = select(Speaker).where(Speaker.id.in_(speaker_ids))
        sp_result = await db.execute(sp_q)
        for sp in sp_result.scalars().all():
            speaker_map_by_id[sp.id] = sp

    lines = []
    segments_data = []
    speaker_map = {}
    for seg in db_segments:
        speaker = speaker_map_by_id.get(seg.speaker_id) if seg.speaker_id else None
        name = (speaker.display_name or speaker.label) if speaker else "SPEAKER_00"
        label = speaker.label if speaker else "SPEAKER_00"
        start = seg.start_time
        mm, ss = int(start // 60), int(start % 60)
        lines.append(f"[{mm:02d}:{ss:02d}] **{name}**: {seg.text}")
        segments_data.append({
            "speaker": label,
            "start": seg.start_time,
            "end": seg.end_time,
            "text": seg.text,
        })
        if speaker and label not in speaker_map:
            speaker_map[label] = speaker

    transcript_text = "\n\n".join(lines)

    await _run_summary_steps(db, meeting_id, project_id, meeting, job, meeting_dir, storage, transcript_text, segments_data, speaker_map)


async def _run_summary_steps(
    db: AsyncSession,
    meeting_id: UUID,
    project_id: UUID,
    meeting: Meeting,
    job: ProcessingJob,
    meeting_dir: Path,
    storage: Path,
    transcript_text: str,
    segments_data: list[dict],
    speaker_map: dict,
) -> None:
    """Run AI summary + all downstream steps. Shared by full pipeline and retry."""

    # Step 5: AI Summary
    await _update_job(db, job, JobStep.SUMMARY_GENERATION, progress=0.6)
    summary = await _generate_summary(transcript_text)
    await _complete_step(db, job, JobStep.SUMMARY_GENERATION, 0.75)

    # Resolve which provider was actually used
    provider, _, model = _resolve_ai_provider()

    # Save summary files
    summary_json = {
        "meeting_id": str(meeting_id),
        "provider": provider,
        "model": model,
        "summary": summary,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    await file_service.write_json(summary_json, meeting_dir / "summary.json")

    summary_md = _build_summary_markdown(summary, meeting)
    await file_service.write_markdown(summary_md, meeting_dir / "summary.md")

    minutes_md = _build_minutes_markdown(summary, transcript_text, meeting)
    await file_service.write_markdown(minutes_md, meeting_dir / "minutes.md")

    meeting.summary_json_path = str((meeting_dir / "summary.json").relative_to(storage))
    meeting.summary_md_path = str((meeting_dir / "summary.md").relative_to(storage))
    meeting.minutes_md_path = str((meeting_dir / "minutes.md").relative_to(storage))
    meeting.ai_provider = provider
    meeting.ai_model = model
    meeting.error_message = None
    meeting.status = MeetingStatus.SUMMARIZED

    # Step 6: Task extraction
    await _update_job(db, job, JobStep.TASK_EXTRACTION, progress=0.75)
    action_items = summary.get("action_items", [])
    for item in action_items:
        task = Task(
            project_id=project_id,
            source_meeting_id=meeting_id,
            title=item.get("task", ""),
            assignee=item.get("assignee"),
            deadline=_parse_deadline(item.get("deadline")),
            status=TaskStatus.TODO,
            priority=TaskPriority.MEDIUM,
            task_type=TaskType.ACTION_ITEM,
        )
        db.add(task)
    await _complete_step(db, job, JobStep.TASK_EXTRACTION, 0.85)

    # Step 7: File export complete
    await _update_job(db, job, JobStep.FILE_EXPORT, progress=0.8)
    await _complete_step(db, job, JobStep.FILE_EXPORT, 0.85)

    # Step 8: Embedding generation for semantic search
    await _update_job(db, job, JobStep.EMBEDDING, progress=0.85)
    try:
        seg_q = select(TranscriptSegment).where(
            TranscriptSegment.meeting_id == meeting_id,
        ).order_by(TranscriptSegment.segment_index)
        seg_result = await db.execute(seg_q)
        db_segments = seg_result.scalars().all()
        if db_segments:
            texts = [s.text for s in db_segments]
            embeddings = await embedding_service.generate_embeddings_batch(texts)
            for seg_obj, emb in zip(db_segments, embeddings):
                if emb:
                    seg_obj.embedding = emb
            await db.flush()
    except Exception as e:
        logger.warning(f"Embedding generation failed: {e}")
    await _complete_step(db, job, JobStep.EMBEDDING, 0.9)

    # Step 9: Auto-comparison with previous meeting
    await _update_job(db, job, JobStep.COMPARISON, progress=0.9)
    prev_q = (
        select(Meeting)
        .where(
            Meeting.project_id == project_id,
            Meeting.id != meeting_id,
            Meeting.status.in_([MeetingStatus.COMPLETED, MeetingStatus.SUMMARIZED]),
        )
        .order_by(Meeting.created_at.desc())
        .limit(1)
    )
    prev_result = await db.execute(prev_q)
    prev_meeting = prev_result.scalar_one_or_none()

    if prev_meeting and prev_meeting.summary_json_path:
        try:
            prev_summary_data = await file_service.read_json(
                storage / prev_meeting.summary_json_path
            )
            comparison = await _generate_comparison(
                prev_summary_data.get("summary", {}), summary
            )
            comparison_dir = meeting_dir / "comparison"
            comparison_dir.mkdir(parents=True, exist_ok=True)
            await file_service.write_json(
                comparison,
                comparison_dir / f"diff_{prev_meeting.id}.json",
            )
        except Exception as e:
            logger.warning(f"Auto-comparison failed: {e}")
    await _complete_step(db, job, JobStep.COMPARISON, 1.0)

    # Done
    meeting.status = MeetingStatus.COMPLETED
    job.completed_at = datetime.now(timezone.utc)
    job.progress = 1.0
    job.error_message = None
    job.error_step = None
    await db.commit()
    logger.info(f"Pipeline completed for meeting {meeting_id}")


def _get_friendly_error_message(error: Exception) -> str:
    """Convert technical API errors to user-friendly Korean messages."""
    error_str = str(error).lower()
    for pattern, message in _API_ERROR_MESSAGES.items():
        if pattern in error_str:
            return message
    # Fallback: return original error but truncated
    raw = str(error)
    if len(raw) > 300:
        raw = raw[:300] + "..."
    return raw


def _run_diarization(wav_path: Path, num_speakers: int = 2) -> list:
    """Run diarization in a thread."""
    from app.services.diarization_service import merge_short_segments

    if settings.huggingface_token:
        from app.services.diarization_service import diarize_audio
        logger.info("Running pyannote diarization (HF token available)")
        segments = diarize_audio(wav_path, settings.huggingface_token)
    else:
        from app.services.diarization_service import diarize_audio_simple
        logger.info(f"Running simple diarization (no HF token, {num_speakers} speakers)")
        segments = diarize_audio_simple(wav_path, num_speakers=num_speakers)

    return merge_short_segments(segments)


def _run_transcription(wav_path: Path):
    """Run Whisper transcription in a thread."""
    from app.services.transcription_service import transcribe_audio
    return transcribe_audio(
        wav_path,
        language="ko",
        model_size=settings.whisper_model_size,
        device=settings.whisper_device,
    )


def _align_speakers_with_transcript(
    speaker_segments: list,
    whisper_segments: list[dict],
) -> list[dict]:
    """Align Whisper transcript segments with speaker diarization."""
    if not speaker_segments:
        # No diarization available, assign all to SPEAKER_00
        return [
            {
                "speaker": "SPEAKER_00",
                "start": seg["start"],
                "end": seg["end"],
                "text": seg["text"],
            }
            for seg in whisper_segments
        ]

    result = []
    for wseg in whisper_segments:
        mid = (wseg["start"] + wseg["end"]) / 2
        best_speaker = "SPEAKER_00"
        best_overlap = 0

        for sseg in speaker_segments:
            overlap_start = max(wseg["start"], sseg.start)
            overlap_end = min(wseg["end"], sseg.end)
            overlap = max(0, overlap_end - overlap_start)
            if overlap > best_overlap:
                best_overlap = overlap
                best_speaker = sseg.speaker

        result.append({
            "speaker": best_speaker,
            "start": wseg["start"],
            "end": wseg["end"],
            "text": wseg["text"],
        })

    return result


def _build_transcript_text(
    segments: list[dict],
    speaker_map: dict,
) -> str:
    """Build human-readable transcript text."""
    lines = []
    for seg in segments:
        speaker = speaker_map.get(seg["speaker"])
        name = (speaker.display_name or speaker.label) if speaker else seg["speaker"]
        start = seg["start"]
        mm, ss = int(start // 60), int(start % 60)
        lines.append(f"[{mm:02d}:{ss:02d}] **{name}**: {seg['text']}")
    return "\n\n".join(lines)


def _resolve_ai_provider() -> tuple[str, str, str]:
    """Resolve which AI provider to use, with automatic fallback.
    Returns (provider, api_key, model) or raises if none available."""
    provider = settings.default_ai_provider

    if provider == "claude" and settings.claude_api_key:
        return "claude", settings.claude_api_key, settings.claude_model
    if provider == "openai" and settings.openai_api_key:
        return "openai", settings.openai_api_key, settings.openai_model

    # Fallback: try the other provider
    if settings.openai_api_key:
        logger.info(f"Default provider '{provider}' has no key, falling back to openai")
        return "openai", settings.openai_api_key, settings.openai_model
    if settings.claude_api_key:
        logger.info(f"Default provider '{provider}' has no key, falling back to claude")
        return "claude", settings.claude_api_key, settings.claude_model

    return "", "", ""


async def _generate_summary(transcript_text: str) -> dict:
    """Generate meeting summary using configured AI provider with auto-fallback."""
    provider, api_key, model = _resolve_ai_provider()

    if provider == "claude":
        return await summary_service.generate_summary_claude(transcript_text, api_key, model)
    elif provider == "openai":
        return await summary_service.generate_summary_openai(transcript_text, api_key, model)
    else:
        logger.warning("No AI API key configured, returning placeholder")
        return {
            "title": "API 키 미설정",
            "attendees": [],
            "key_points": ["AI 요약을 사용하려면 설정에서 API 키를 입력하세요."],
            "action_items": [],
            "decisions": [],
            "next_steps": [],
        }


async def _generate_comparison(summary_a: dict, summary_b: dict) -> dict:
    provider, api_key, model = _resolve_ai_provider()

    if provider == "claude":
        return await summary_service.generate_comparison_claude(summary_a, summary_b, api_key, model)
    elif provider == "openai":
        return await summary_service.generate_comparison_openai(summary_a, summary_b, api_key, model)
    return {"change_summary": "API 키가 설정되지 않아 비교를 수행할 수 없습니다."}


def _build_summary_markdown(summary: dict, meeting: Meeting) -> str:
    lines = [f"# {summary.get('title', meeting.title)}", ""]
    if meeting.meeting_date:
        lines.append(f"**날짜**: {meeting.meeting_date.strftime('%Y-%m-%d %H:%M')}")
    attendees = summary.get("attendees", [])
    if attendees:
        lines.append(f"**참석자**: {', '.join(attendees)}")
    lines.append("")

    kp = summary.get("key_points", [])
    if kp:
        lines.append("## 주요 논의 사항")
        for i, point in enumerate(kp, 1):
            lines.append(f"{i}. {point}")
        lines.append("")

    decisions = summary.get("decisions", [])
    if decisions:
        lines.append("## 결정 사항")
        for d in decisions:
            lines.append(f"- {d}")
        lines.append("")

    items = summary.get("action_items", [])
    if items:
        lines.append("## 액션 아이템")
        lines.append("| 담당자 | 내용 | 기한 |")
        lines.append("|--------|------|------|")
        for item in items:
            lines.append(f"| {item.get('assignee', '-')} | {item.get('task', '-')} | {item.get('deadline', '-')} |")
        lines.append("")

    ns = summary.get("next_steps", [])
    if ns:
        lines.append("## 다음 단계")
        for step in ns:
            lines.append(f"- {step}")

    return "\n".join(lines)


def _build_minutes_markdown(summary: dict, transcript_text: str, meeting: Meeting) -> str:
    summary_md = _build_summary_markdown(summary, meeting)
    return f"{summary_md}\n\n---\n\n## 전체 회의록\n\n{transcript_text}"


def _parse_deadline(value) -> datetime | None:
    if not value or value == "null":
        return None
    try:
        return datetime.fromisoformat(str(value))
    except (ValueError, TypeError):
        return None
