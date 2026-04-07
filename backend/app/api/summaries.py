from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.meeting import Meeting, MeetingStatus
from app.services import file_service

router = APIRouter()


class ManualSummaryRequest(BaseModel):
    text: str


@router.get("/meetings/{meeting_id}/summary")
async def get_summary(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    if not meeting.summary_json_path:
        raise HTTPException(status_code=404, detail="Summary not yet generated")

    path = settings.storage_path / meeting.summary_json_path
    if not path.exists():
        raise HTTPException(status_code=404, detail="Summary file not found")

    return await file_service.read_json(path)


@router.post("/meetings/{meeting_id}/summary/manual")
async def save_manual_summary(
    meeting_id: UUID,
    body: ManualSummaryRequest,
    db: AsyncSession = Depends(get_db),
):
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Summary text is required")

    # Build summary JSON in the same format as AI-generated ones
    summary_data = {
        "meeting_id": str(meeting_id),
        "provider": "manual",
        "model": "manual",
        "summary": {
            "title": meeting.title,
            "date": meeting.meeting_date.isoformat() if meeting.meeting_date else "",
            "attendees": [],
            "key_points": [line.strip() for line in text.split("\n") if line.strip()],
            "action_items": [],
            "decisions": [],
            "next_steps": [],
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

    # Save to file
    meeting_dir = file_service.get_meeting_dir(meeting.project_id, meeting_id)
    summary_path = meeting_dir / "summary.json"
    await file_service.write_json(summary_data, summary_path)

    # Update meeting record
    rel_path = summary_path.relative_to(settings.storage_path)
    meeting.summary_json_path = str(rel_path)
    meeting.ai_provider = "manual"
    meeting.ai_model = "manual"

    # Advance status if needed
    if meeting.status in (
        MeetingStatus.UPLOADED,
        MeetingStatus.TRANSCRIBED,
        MeetingStatus.FAILED,
    ):
        meeting.status = MeetingStatus.SUMMARIZED
    meeting.error_message = None

    await db.commit()
    await db.refresh(meeting)

    return summary_data


@router.get("/meetings/{meeting_id}/minutes/download")
async def download_minutes(
    meeting_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    if not meeting.minutes_md_path:
        raise HTTPException(status_code=404, detail="Minutes not yet generated")

    path = settings.storage_path / meeting.minutes_md_path
    if not path.exists():
        raise HTTPException(status_code=404, detail="Minutes file not found")

    return FileResponse(
        path,
        filename=f"minutes_{meeting_id}.md",
        media_type="text/markdown",
    )
