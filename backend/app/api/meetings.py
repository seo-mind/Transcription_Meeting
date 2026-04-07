import math
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings as app_settings
from app.database import get_db
from app.models.project import Project
from app.schemas.meeting import (
    MeetingResponse,
    MeetingListResponse,
    MeetingUploadResponse,
    MeetingUpdate,
    ProcessingStatusResponse,
)
from app.services import meeting_service, audio_service, file_service
from app.services.project_service import get_project

router = APIRouter()


@router.get("/projects/{project_id}/meetings", response_model=MeetingListResponse)
async def list_meetings(
    project_id: UUID,
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    project = await get_project(db, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    meetings, total = await meeting_service.list_meetings(db, project_id, page, per_page)
    return MeetingListResponse(
        items=[MeetingResponse.model_validate(m) for m in meetings],
        total=total,
        page=page,
        per_page=per_page,
        pages=math.ceil(total / per_page) if total > 0 else 0,
    )


@router.post(
    "/projects/{project_id}/meetings/upload",
    response_model=MeetingUploadResponse,
    status_code=202,
)
async def upload_meeting(
    project_id: UUID,
    file: UploadFile = File(...),
    title: str = Form(None),
    meeting_date: str = Form(None),
    num_speakers: int = Form(2),
    db: AsyncSession = Depends(get_db),
):
    project = await get_project(db, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Read file content
    content = await file.read()
    file_size = len(content)

    # Validate
    error = audio_service.validate_audio_file(file.filename or "unknown", file_size)
    if error:
        raise HTTPException(status_code=400, detail=error)

    # Save to storage
    audio_dir = file_service.get_audio_dir(project_id)
    import uuid as _uuid
    meeting_id = _uuid.uuid4()
    ext = (file.filename or "audio").rsplit(".", 1)[-1]
    audio_path = audio_dir / f"{meeting_id}_original.{ext}"
    await file_service.save_upload_file(content, audio_path)

    # Get duration
    duration = await audio_service.get_audio_duration(audio_path)

    # Parse meeting date
    parsed_date = None
    if meeting_date:
        try:
            parsed_date = datetime.fromisoformat(meeting_date)
        except ValueError:
            pass

    # Create meeting record
    meeting, job = await meeting_service.create_meeting(
        db=db,
        project_id=project_id,
        title=title or file.filename or "Untitled Meeting",
        audio_file_path=str(audio_path.relative_to(file_service.settings.storage_path)),
        audio_file_name=file.filename,
        audio_file_size=file_size,
        audio_duration_sec=duration,
        meeting_date=parsed_date,
        num_speakers=num_speakers,
    )

    # Update project meeting count
    project.meeting_count += 1
    await db.commit()

    # Trigger async processing pipeline
    from app.tasks.audio_processing import start_pipeline_background
    start_pipeline_background(meeting.id)

    return MeetingUploadResponse(
        meeting_id=meeting.id,
        status=meeting.status.value,
        job_id=job.id,
    )


@router.get("/meetings/{meeting_id}", response_model=MeetingResponse)
async def get_meeting(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")
    return MeetingResponse.model_validate(meeting)


@router.put("/meetings/{meeting_id}", response_model=MeetingResponse)
async def update_meeting(
    meeting_id: UUID,
    data: MeetingUpdate,
    db: AsyncSession = Depends(get_db),
):
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(meeting, key, value)
    await db.commit()
    await db.refresh(meeting)
    return MeetingResponse.model_validate(meeting)


@router.delete("/meetings/{meeting_id}", status_code=204)
async def delete_meeting(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    # Decrement project meeting count
    project = await get_project(db, meeting.project_id)
    if project and project.meeting_count > 0:
        project.meeting_count -= 1

    await db.delete(meeting)
    await db.commit()


@router.get("/meetings/{meeting_id}/status", response_model=ProcessingStatusResponse)
async def get_processing_status(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    job = meeting.processing_job
    if not job:
        return ProcessingStatusResponse(
            meeting_id=meeting.id,
            status=meeting.status.value,
            current_step=None,
            progress=0.0,
            step_details={},
        )

    return ProcessingStatusResponse(
        meeting_id=meeting.id,
        status=meeting.status.value,
        current_step=job.current_step.value if job.current_step else None,
        progress=job.progress,
        step_details=job.step_details or {},
    )


@router.get("/meetings/{meeting_id}/audio")
async def get_meeting_audio(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Serve the meeting's audio file for playback."""
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    if not meeting.audio_file_path:
        raise HTTPException(status_code=404, detail="Audio file not found")

    # Try converted WAV first, then original
    audio_path = app_settings.storage_path / meeting.audio_file_path
    converted_path = audio_path.parent / f"{meeting_id}_converted.wav"

    if converted_path.exists():
        return FileResponse(
            converted_path,
            media_type="audio/wav",
            filename=f"{meeting_id}.wav",
        )
    elif audio_path.exists():
        # Determine media type from extension
        ext = audio_path.suffix.lower()
        media_types = {
            ".wav": "audio/wav",
            ".mp3": "audio/mpeg",
            ".m4a": "audio/mp4",
            ".ogg": "audio/ogg",
            ".flac": "audio/flac",
            ".webm": "audio/webm",
            ".aac": "audio/aac",
        }
        media_type = media_types.get(ext, "application/octet-stream")
        return FileResponse(
            audio_path,
            media_type=media_type,
            filename=meeting.audio_file_name or f"{meeting_id}{ext}",
        )
    else:
        raise HTTPException(status_code=404, detail="Audio file not found on disk")


@router.post("/meetings/{meeting_id}/summary/retry", status_code=202)
async def retry_summary(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Retry summary generation for a transcribed or failed meeting.

    Re-runs AI summary + task extraction + embedding + comparison
    without re-processing audio/transcription.
    """
    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    if meeting.status not in ("transcribed", "failed"):
        raise HTTPException(
            status_code=400,
            detail=f"요약 재시도는 '변환 완료' 또는 '실패' 상태의 회의에서만 가능합니다. 현재 상태: {meeting.status}",
        )

    # Check that transcript segments exist
    from sqlalchemy import select, func
    from app.models.transcript_segment import TranscriptSegment
    count_q = select(func.count()).select_from(TranscriptSegment).where(
        TranscriptSegment.meeting_id == meeting_id
    )
    result = await db.execute(count_q)
    seg_count = result.scalar()

    if not seg_count:
        raise HTTPException(
            status_code=400,
            detail="트랜스크립트 데이터가 없습니다. 오디오를 다시 업로드해주세요.",
        )

    from app.tasks.audio_processing import start_summary_pipeline_background
    start_summary_pipeline_background(meeting.id)

    return {"meeting_id": str(meeting.id), "status": "retrying", "message": "요약을 다시 생성합니다."}


@router.get("/meetings/{meeting_id}/comparable")
async def list_comparable_meetings(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """List meetings that can be compared with this meeting."""
    from app.services import comparison_service
    return await comparison_service.list_comparable_meetings(db, meeting_id)


@router.post("/meetings/{meeting_id}/compare")
async def compare_meetings(
    meeting_id: UUID,
    data: dict,
    db: AsyncSession = Depends(get_db),
):
    """Compare this meeting with another meeting."""
    compare_with_id = data.get("compare_with_meeting_id")
    if not compare_with_id:
        raise HTTPException(status_code=400, detail="compare_with_meeting_id is required")

    meeting = await meeting_service.get_meeting(db, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    from app.services import comparison_service
    try:
        result = await comparison_service.get_or_create_comparison(
            db, UUID(compare_with_id), meeting_id
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

    # Build full response
    compare_meeting = await meeting_service.get_meeting(db, UUID(compare_with_id))
    return {
        "comparison_id": result.get("comparison_id"),
        "meeting_a": {
            "id": compare_with_id,
            "title": compare_meeting.title if compare_meeting else "Unknown",
            "date": compare_meeting.meeting_date.isoformat() if compare_meeting and compare_meeting.meeting_date else None,
        },
        "meeting_b": {
            "id": str(meeting_id),
            "title": meeting.title,
            "date": meeting.meeting_date.isoformat() if meeting.meeting_date else None,
        },
        "changes": result.get("changes", {}),
        "change_summary": result.get("change_summary", ""),
    }
