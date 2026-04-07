from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, update, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.speaker import Speaker
from app.models.transcript_segment import TranscriptSegment
from app.models.meeting_speaker_name import MeetingSpeakerName

router = APIRouter()


class SpeakerCreate(BaseModel):
    display_name: str
    meeting_id: str | None = None


class SpeakerUpdate(BaseModel):
    display_name: str


class SpeakerMerge(BaseModel):
    source_speaker_id: str
    target_speaker_id: str


def _speaker_dict(s: Speaker, override_name: str | None = None, has_segments: bool = True):
    return {
        "id": str(s.id),
        "label": s.label,
        "display_name": override_name if override_name is not None else s.display_name,
        "has_segments": has_segments,
    }


@router.get("/projects/{project_id}/speakers")
async def list_speakers(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    q = select(Speaker).where(Speaker.project_id == project_id).order_by(Speaker.label)
    result = await db.execute(q)
    speakers = result.scalars().all()
    return [
        {
            "id": str(s.id),
            "label": s.label,
            "display_name": s.display_name,
        }
        for s in speakers
    ]


@router.get("/meetings/{meeting_id}/speakers")
async def list_meeting_speakers(
    meeting_id: UUID,
    include_unassigned: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """List speakers for a meeting with per-meeting display name overrides."""
    # Speakers in this meeting's segments
    q = (
        select(Speaker)
        .join(TranscriptSegment, TranscriptSegment.speaker_id == Speaker.id)
        .where(TranscriptSegment.meeting_id == meeting_id)
        .distinct()
        .order_by(Speaker.label)
    )
    result = await db.execute(q)
    meeting_speakers = list(result.scalars().all())
    meeting_speaker_ids = {s.id for s in meeting_speakers}

    # Load per-meeting display name overrides
    override_q = select(MeetingSpeakerName).where(MeetingSpeakerName.meeting_id == meeting_id)
    override_result = await db.execute(override_q)
    overrides = {o.speaker_id: o.display_name for o in override_result.scalars().all()}

    response = [
        _speaker_dict(s, overrides.get(s.id), has_segments=True)
        for s in meeting_speakers
    ]

    if include_unassigned:
        # Also include speakers that have a MeetingSpeakerName for this meeting
        # but no segments (i.e. added via 화자 추가 for this meeting)
        for speaker_id, display_name in overrides.items():
            if speaker_id not in meeting_speaker_ids:
                speaker = await db.get(Speaker, speaker_id)
                if speaker:
                    response.append(_speaker_dict(speaker, display_name, has_segments=False))

    return response


@router.post("/projects/{project_id}/speakers", status_code=201)
async def create_speaker(
    project_id: UUID,
    data: SpeakerCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a new speaker with a display name. Label is auto-generated based on the meeting's speakers."""
    if data.meeting_id:
        # Find max speaker number in this meeting's segments
        meeting_uuid = UUID(data.meeting_id)
        q = (
            select(Speaker)
            .join(TranscriptSegment, TranscriptSegment.speaker_id == Speaker.id)
            .where(TranscriptSegment.meeting_id == meeting_uuid)
            .distinct()
        )
        result = await db.execute(q)
        existing = result.scalars().all()

        # Also check speakers added to this meeting via MeetingSpeakerName
        q2 = (
            select(Speaker)
            .join(MeetingSpeakerName, MeetingSpeakerName.speaker_id == Speaker.id)
            .where(MeetingSpeakerName.meeting_id == meeting_uuid)
        )
        result2 = await db.execute(q2)
        existing_ids = {s.id for s in existing}
        for s in result2.scalars().all():
            if s.id not in existing_ids:
                existing.append(s)
    else:
        q = select(Speaker).where(Speaker.project_id == project_id)
        result = await db.execute(q)
        existing = list(result.scalars().all())

    max_num = -1
    for s in existing:
        if s.label.startswith("SPEAKER_"):
            try:
                num = int(s.label.split("_")[1])
                if num > max_num:
                    max_num = num
            except (ValueError, IndexError):
                pass
    next_num = max_num + 1
    new_label = f"SPEAKER_{str(next_num).zfill(2)}"

    # Ensure label is unique in the project
    existing_labels_q = select(Speaker.label).where(Speaker.project_id == project_id)
    existing_labels = {r[0] for r in (await db.execute(existing_labels_q)).all()}
    while new_label in existing_labels:
        next_num += 1
        new_label = f"SPEAKER_{str(next_num).zfill(2)}"

    speaker = Speaker(
        project_id=project_id,
        label=new_label,
        display_name=data.display_name.strip() or None,
    )
    db.add(speaker)
    await db.commit()
    await db.refresh(speaker)

    return _speaker_dict(speaker, has_segments=False)


@router.put("/speakers/{speaker_id}")
async def update_speaker(
    speaker_id: UUID,
    data: SpeakerUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update speaker's project-level display name."""
    speaker = await db.get(Speaker, speaker_id)
    if not speaker:
        raise HTTPException(status_code=404, detail="Speaker not found")

    speaker.display_name = data.display_name
    await db.commit()
    return {"id": str(speaker.id), "label": speaker.label, "display_name": speaker.display_name}


@router.put("/meetings/{meeting_id}/speakers/{speaker_id}")
async def update_meeting_speaker_name(
    meeting_id: UUID,
    speaker_id: UUID,
    data: SpeakerUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Set a per-meeting display name for a speaker."""
    speaker = await db.get(Speaker, speaker_id)
    if not speaker:
        raise HTTPException(status_code=404, detail="Speaker not found")

    new_name = data.display_name.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Display name is required")

    # Upsert: find existing override or create new
    q = select(MeetingSpeakerName).where(
        and_(
            MeetingSpeakerName.meeting_id == meeting_id,
            MeetingSpeakerName.speaker_id == speaker_id,
        )
    )
    result = await db.execute(q)
    override = result.scalar_one_or_none()

    if override:
        override.display_name = new_name
    else:
        override = MeetingSpeakerName(
            meeting_id=meeting_id,
            speaker_id=speaker_id,
            display_name=new_name,
        )
        db.add(override)

    await db.commit()

    return {"id": str(speaker.id), "label": speaker.label, "display_name": new_name}


@router.delete("/speakers/{speaker_id}", status_code=204)
async def delete_speaker(
    speaker_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    speaker = await db.get(Speaker, speaker_id)
    if not speaker:
        raise HTTPException(status_code=404, detail="Speaker not found")

    count_q = select(func.count()).select_from(TranscriptSegment).where(
        TranscriptSegment.speaker_id == speaker_id
    )
    count = (await db.execute(count_q)).scalar() or 0
    if count > 0:
        raise HTTPException(
            status_code=400,
            detail="트랜스크립트에서 사용 중인 화자는 삭제할 수 없습니다.",
        )

    await db.delete(speaker)
    await db.commit()


@router.post("/speakers/merge")
async def merge_speakers(
    data: SpeakerMerge,
    db: AsyncSession = Depends(get_db),
):
    """Merge source speaker into target speaker."""
    source = await db.get(Speaker, UUID(data.source_speaker_id))
    target = await db.get(Speaker, UUID(data.target_speaker_id))

    if not source or not target:
        raise HTTPException(status_code=404, detail="Speaker not found")

    if source.project_id != target.project_id:
        raise HTTPException(status_code=400, detail="Speakers must be in the same project")

    await db.execute(
        update(TranscriptSegment)
        .where(TranscriptSegment.speaker_id == source.id)
        .values(speaker_id=target.id)
    )

    await db.delete(source)
    await db.commit()

    return {"merged": True, "target_id": str(target.id)}
