import math
from uuid import UUID

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.meeting import Meeting, MeetingStatus
from app.models.processing_job import ProcessingJob


async def list_meetings(
    db: AsyncSession,
    project_id: UUID,
    page: int = 1,
    per_page: int = 50,
) -> tuple[list[Meeting], int]:
    count_q = (
        select(func.count())
        .select_from(Meeting)
        .where(Meeting.project_id == project_id)
    )
    total = (await db.execute(count_q)).scalar() or 0

    q = (
        select(Meeting)
        .options(selectinload(Meeting.processing_job))
        .where(Meeting.project_id == project_id)
        .order_by(Meeting.created_at.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    result = await db.execute(q)
    return list(result.scalars().all()), total


async def get_meeting(db: AsyncSession, meeting_id: UUID) -> Meeting | None:
    q = (
        select(Meeting)
        .options(selectinload(Meeting.processing_job))
        .where(Meeting.id == meeting_id)
    )
    result = await db.execute(q)
    return result.scalar_one_or_none()


async def create_meeting(
    db: AsyncSession,
    project_id: UUID,
    title: str,
    audio_file_path: str,
    audio_file_name: str,
    audio_file_size: int,
    audio_duration_sec: float | None = None,
    meeting_date=None,
    num_speakers: int = 2,
) -> tuple[Meeting, ProcessingJob]:
    # Get next sequence number
    seq_q = (
        select(func.coalesce(func.max(Meeting.sequence_number), 0) + 1)
        .where(Meeting.project_id == project_id)
    )
    seq_num = (await db.execute(seq_q)).scalar()

    meeting = Meeting(
        project_id=project_id,
        title=title,
        meeting_date=meeting_date,
        audio_file_path=audio_file_path,
        audio_file_name=audio_file_name,
        audio_file_size=audio_file_size,
        audio_duration_sec=audio_duration_sec,
        num_speakers=num_speakers,
        status=MeetingStatus.UPLOADED,
        sequence_number=seq_num,
    )
    db.add(meeting)
    await db.flush()

    job = ProcessingJob(meeting_id=meeting.id)
    db.add(job)
    await db.commit()
    await db.refresh(meeting)
    await db.refresh(job)

    return meeting, job


async def update_meeting_status(
    db: AsyncSession,
    meeting: Meeting,
    status: MeetingStatus,
    error_message: str | None = None,
) -> None:
    meeting.status = status
    if error_message:
        meeting.error_message = error_message
    await db.commit()
