"""Semantic search API endpoint."""
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, text, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.database import get_db
from app.models.meeting import Meeting
from app.models.transcript_segment import TranscriptSegment
from app.models.speaker import Speaker
from app.models.task import Task
from app.services import embedding_service

router = APIRouter()


@router.get("/search")
async def search(
    q: str = Query(..., min_length=1),
    project_id: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Search across meetings and tasks using text matching + optional vector similarity."""
    results = {
        "meetings": [],
        "segments": [],
        "tasks": [],
    }

    project_filter = UUID(project_id) if project_id else None

    # 1. Text search on meetings
    meeting_q = select(Meeting).where(
        Meeting.title.ilike(f"%{q}%")
    )
    if project_filter:
        meeting_q = meeting_q.where(Meeting.project_id == project_filter)
    meeting_q = meeting_q.limit(10)
    meeting_result = await db.execute(meeting_q)
    for m in meeting_result.scalars().all():
        results["meetings"].append({
            "id": str(m.id),
            "project_id": str(m.project_id),
            "title": m.title,
            "meeting_date": m.meeting_date.isoformat() if m.meeting_date else None,
            "status": m.status.value,
        })

    # 2. Text search on transcript segments
    seg_q = (
        select(TranscriptSegment)
        .options(joinedload(TranscriptSegment.speaker), joinedload(TranscriptSegment.meeting))
        .where(TranscriptSegment.text.ilike(f"%{q}%"))
    )
    if project_filter:
        seg_q = seg_q.join(Meeting).where(Meeting.project_id == project_filter)
    seg_q = seg_q.limit(20)
    seg_result = await db.execute(seg_q)
    for seg in seg_result.unique().scalars().all():
        results["segments"].append({
            "id": str(seg.id),
            "meeting_id": str(seg.meeting_id),
            "project_id": str(seg.meeting.project_id) if seg.meeting else "",
            "meeting_title": seg.meeting.title if seg.meeting else "",
            "speaker": {
                "label": seg.speaker.label if seg.speaker else "Unknown",
                "display_name": seg.speaker.display_name if seg.speaker else None,
            } if seg.speaker else None,
            "start_time": seg.start_time,
            "end_time": seg.end_time,
            "text": seg.text,
            "confidence": seg.confidence,
            "segment_index": seg.segment_index,
        })

    # 3. Vector similarity search (if embedding is available)
    embedding = await embedding_service.generate_embedding(q)
    if embedding:
        try:
            vector_q = (
                select(TranscriptSegment)
                .options(joinedload(TranscriptSegment.speaker), joinedload(TranscriptSegment.meeting))
                .where(TranscriptSegment.embedding.isnot(None))
            )
            if project_filter:
                vector_q = vector_q.join(Meeting).where(Meeting.project_id == project_filter)
            vector_q = vector_q.order_by(
                TranscriptSegment.embedding.cosine_distance(embedding)
            ).limit(10)

            vec_result = await db.execute(vector_q)
            existing_ids = {s["id"] for s in results["segments"]}
            for seg in vec_result.unique().scalars().all():
                seg_id = str(seg.id)
                if seg_id not in existing_ids:
                    results["segments"].append({
                        "id": seg_id,
                        "meeting_id": str(seg.meeting_id),
                        "meeting_title": seg.meeting.title if seg.meeting else "",
                        "speaker": {
                            "label": seg.speaker.label if seg.speaker else "Unknown",
                            "display_name": seg.speaker.display_name if seg.speaker else None,
                        } if seg.speaker else None,
                        "start_time": seg.start_time,
                        "end_time": seg.end_time,
                        "text": seg.text,
                        "confidence": seg.confidence,
                        "segment_index": seg.segment_index,
                    })
        except Exception as e:
            # Vector search may fail if pgvector is not available
            pass

    # 4. Text search on tasks
    task_q = select(Task).where(
        Task.title.ilike(f"%{q}%")
    )
    if project_filter:
        task_q = task_q.where(Task.project_id == project_filter)
    task_q = task_q.limit(10)
    task_result = await db.execute(task_q)
    for t in task_result.scalars().all():
        results["tasks"].append({
            "id": str(t.id),
            "project_id": str(t.project_id),
            "title": t.title,
            "description": t.description,
            "status": t.status.value,
            "priority": t.priority.value,
            "assignee": t.assignee,
        })

    return results
