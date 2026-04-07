from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models.meeting import Meeting
from app.models.speaker import Speaker
from app.models.transcript_segment import TranscriptSegment

router = APIRouter()


def _seg_to_dict(seg: TranscriptSegment) -> dict:
    return {
        "id": str(seg.id),
        "speaker": {
            "id": str(seg.speaker.id),
            "label": seg.speaker.label,
            "display_name": seg.speaker.display_name,
        } if seg.speaker else None,
        "start_time": seg.start_time,
        "end_time": seg.end_time,
        "text": seg.text,
        "confidence": seg.confidence,
        "segment_index": seg.segment_index,
    }


@router.get("/meetings/{meeting_id}/transcript")
async def get_transcript(
    meeting_id: UUID,
    page: int = Query(1, ge=1),
    per_page: int = Query(1000, ge=1, le=5000),
    db: AsyncSession = Depends(get_db),
):
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    # Total count
    count_q = (
        select(func.count())
        .select_from(TranscriptSegment)
        .where(TranscriptSegment.meeting_id == meeting_id)
    )
    total = (await db.execute(count_q)).scalar() or 0

    # Paginated query
    offset = (page - 1) * per_page
    q = (
        select(TranscriptSegment)
        .where(TranscriptSegment.meeting_id == meeting_id)
        .options(selectinload(TranscriptSegment.speaker))
        .order_by(TranscriptSegment.segment_index)
        .offset(offset)
        .limit(per_page)
    )
    result = await db.execute(q)
    segments = result.scalars().all()

    import math
    return {
        "meeting_id": str(meeting_id),
        "segments": [_seg_to_dict(seg) for seg in segments],
        "total_duration_sec": meeting.audio_duration_sec,
        "segment_count": total,
        "page": page,
        "per_page": per_page,
        "pages": math.ceil(total / per_page) if total > 0 else 0,
    }


@router.get("/meetings/{meeting_id}/transcript/download")
async def download_transcript(
    meeting_id: UUID,
    format: str = "md",
    db: AsyncSession = Depends(get_db),
):
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    if format == "json" and meeting.transcript_json_path:
        path = settings.storage_path / meeting.transcript_json_path
    elif format == "md" and meeting.transcript_md_path:
        path = settings.storage_path / meeting.transcript_md_path
    else:
        raise HTTPException(status_code=404, detail="Transcript file not found")

    if not path.exists():
        raise HTTPException(status_code=404, detail="Transcript file not found")

    return FileResponse(
        path,
        filename=f"transcript_{meeting_id}.{format}",
        media_type="application/json" if format == "json" else "text/markdown",
    )


class SegmentMergeRequest(BaseModel):
    segment_ids: list[str]


@router.post("/segments/merge")
async def merge_segments(
    data: SegmentMergeRequest,
    db: AsyncSession = Depends(get_db),
):
    """Merge multiple segments into one. Returns merged result + undo data."""
    if len(data.segment_ids) < 2:
        raise HTTPException(status_code=400, detail="At least 2 segments required")

    segments = []
    for sid in data.segment_ids:
        seg = await db.get(TranscriptSegment, UUID(sid), options=[selectinload(TranscriptSegment.speaker)])
        if not seg:
            raise HTTPException(status_code=404, detail=f"Segment {sid} not found")
        segments.append(seg)

    segments.sort(key=lambda s: s.start_time)

    # Save original data for undo
    undo_data = []
    for seg in segments:
        undo_data.append({
            "id": str(seg.id),
            "meeting_id": str(seg.meeting_id),
            "speaker_id": str(seg.speaker_id) if seg.speaker_id else None,
            "start_time": seg.start_time,
            "end_time": seg.end_time,
            "text": seg.text,
            "confidence": seg.confidence,
            "segment_index": seg.segment_index,
        })

    # Merge into first segment
    target = segments[0]
    target.text = " ".join(s.text for s in segments)
    target.end_time = segments[-1].end_time

    confidences = [s.confidence for s in segments if s.confidence is not None]
    target.confidence = sum(confidences) / len(confidences) if confidences else None

    deleted_ids = [str(seg.id) for seg in segments[1:]]
    for seg in segments[1:]:
        await db.delete(seg)

    await db.commit()
    await db.refresh(target, ["speaker"])

    return {
        "merged": _seg_to_dict(target),
        "deleted_ids": deleted_ids,
        "undo": undo_data,
    }


class SegmentUndoRequest(BaseModel):
    segments: list[dict]  # original segment data from undo


@router.post("/segments/undo-merge")
async def undo_merge(
    data: SegmentUndoRequest,
    db: AsyncSession = Depends(get_db),
):
    """Restore segments to their pre-merge state."""
    if len(data.segments) < 2:
        raise HTTPException(status_code=400, detail="At least 2 segments required")

    restored = []

    for i, seg_data in enumerate(data.segments):
        seg_id = UUID(seg_data["id"])

        if i == 0:
            # First segment still exists (was the merge target) — restore its original values
            seg = await db.get(TranscriptSegment, seg_id, options=[selectinload(TranscriptSegment.speaker)])
            if not seg:
                raise HTTPException(status_code=404, detail=f"Target segment {seg_id} not found")
            seg.text = seg_data["text"]
            seg.start_time = seg_data["start_time"]
            seg.end_time = seg_data["end_time"]
            seg.confidence = seg_data["confidence"]
            seg.segment_index = seg_data["segment_index"]
            if seg_data["speaker_id"]:
                seg.speaker_id = UUID(seg_data["speaker_id"])
        else:
            # Re-create deleted segments
            seg = TranscriptSegment(
                id=seg_id,
                meeting_id=UUID(seg_data["meeting_id"]),
                speaker_id=UUID(seg_data["speaker_id"]) if seg_data["speaker_id"] else None,
                start_time=seg_data["start_time"],
                end_time=seg_data["end_time"],
                text=seg_data["text"],
                confidence=seg_data["confidence"],
                segment_index=seg_data["segment_index"],
            )
            db.add(seg)

    await db.commit()

    # Re-fetch all restored segments with speaker info
    for seg_data in data.segments:
        seg = await db.get(
            TranscriptSegment, UUID(seg_data["id"]),
            options=[selectinload(TranscriptSegment.speaker)]
        )
        if seg:
            restored.append(_seg_to_dict(seg))

    return {"segments": restored}


class SegmentSpeakerUpdate(BaseModel):
    speaker_id: str | None = None


@router.put("/segments/{segment_id}/speaker")
async def update_segment_speaker(
    segment_id: UUID,
    data: SegmentSpeakerUpdate,
    db: AsyncSession = Depends(get_db),
):
    segment = await db.get(TranscriptSegment, segment_id)
    if not segment:
        raise HTTPException(status_code=404, detail="Segment not found")

    if data.speaker_id is not None:
        speaker = await db.get(Speaker, UUID(data.speaker_id))
        if not speaker:
            raise HTTPException(status_code=404, detail="Speaker not found")

        meeting = await db.get(Meeting, segment.meeting_id)
        if meeting and speaker.project_id != meeting.project_id:
            raise HTTPException(
                status_code=400,
                detail="Speaker does not belong to this project",
            )

        segment.speaker_id = speaker.id
    else:
        segment.speaker_id = None

    await db.commit()
    await db.refresh(segment, ["speaker"])

    return {
        "id": str(segment.id),
        "speaker": {
            "id": str(segment.speaker.id),
            "label": segment.speaker.label,
            "display_name": segment.speaker.display_name,
        } if segment.speaker else None,
    }
