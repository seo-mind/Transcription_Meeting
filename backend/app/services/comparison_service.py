"""Meeting comparison service."""
import logging
from uuid import UUID
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.meeting import Meeting, MeetingStatus
from app.models.meeting_comparison import MeetingComparison
from app.services import file_service, summary_service

logger = logging.getLogger(__name__)


async def get_or_create_comparison(
    db: AsyncSession,
    meeting_a_id: UUID,
    meeting_b_id: UUID,
) -> dict:
    """Get existing comparison or generate a new one."""
    # Check for cached comparison
    q = select(MeetingComparison).where(
        MeetingComparison.meeting_a_id == meeting_a_id,
        MeetingComparison.meeting_b_id == meeting_b_id,
    )
    result = await db.execute(q)
    existing = result.scalar_one_or_none()

    if existing and existing.diff_json_path:
        try:
            data = await file_service.read_json(
                settings.storage_path / existing.diff_json_path
            )
            return {
                "comparison_id": str(existing.id),
                "changes": data,
                "change_summary": existing.change_summary or data.get("change_summary", ""),
            }
        except Exception:
            pass

    # Also check file-based comparison from pipeline
    meeting_b = await db.get(Meeting, meeting_b_id)
    if meeting_b:
        meeting_dir = file_service.get_meeting_dir(meeting_b.project_id, meeting_b_id)
        pipeline_file = meeting_dir / "comparison" / f"diff_{meeting_a_id}.json"
        if pipeline_file.exists():
            data = await file_service.read_json(pipeline_file)
            # Cache in DB
            comp = MeetingComparison(
                meeting_a_id=meeting_a_id,
                meeting_b_id=meeting_b_id,
                diff_json_path=str(pipeline_file.relative_to(settings.storage_path)),
                change_summary=data.get("change_summary", ""),
            )
            db.add(comp)
            await db.commit()
            await db.refresh(comp)
            return {
                "comparison_id": str(comp.id),
                "changes": data,
                "change_summary": data.get("change_summary", ""),
            }

    # Generate new comparison
    return await _generate_comparison(db, meeting_a_id, meeting_b_id)


async def _generate_comparison(
    db: AsyncSession,
    meeting_a_id: UUID,
    meeting_b_id: UUID,
) -> dict:
    """Generate a new comparison between two meetings."""
    meeting_a = await db.get(Meeting, meeting_a_id)
    meeting_b = await db.get(Meeting, meeting_b_id)

    if not meeting_a or not meeting_b:
        raise ValueError("One or both meetings not found")

    # Load summaries
    summary_a = {}
    summary_b = {}

    if meeting_a.summary_json_path:
        data = await file_service.read_json(
            settings.storage_path / meeting_a.summary_json_path
        )
        summary_a = data.get("summary", {})

    if meeting_b.summary_json_path:
        data = await file_service.read_json(
            settings.storage_path / meeting_b.summary_json_path
        )
        summary_b = data.get("summary", {})

    if not summary_a and not summary_b:
        return {
            "comparison_id": None,
            "changes": {},
            "change_summary": "두 회의 모두 요약이 없어 비교할 수 없습니다.",
        }

    # Generate via AI
    provider = settings.default_ai_provider
    if provider == "claude" and settings.claude_api_key:
        comparison = await summary_service.generate_comparison_claude(
            summary_a, summary_b, settings.claude_api_key, settings.claude_model
        )
    elif provider == "openai" and settings.openai_api_key:
        comparison = await summary_service.generate_comparison_openai(
            summary_a, summary_b, settings.openai_api_key, settings.openai_model
        )
    else:
        return {
            "comparison_id": None,
            "changes": {},
            "change_summary": "API 키가 설정되지 않아 비교를 수행할 수 없습니다.",
        }

    # Save to file
    meeting_dir = file_service.get_meeting_dir(meeting_b.project_id, meeting_b_id)
    comparison_dir = meeting_dir / "comparison"
    comparison_dir.mkdir(parents=True, exist_ok=True)
    diff_path = comparison_dir / f"diff_{meeting_a_id}.json"
    await file_service.write_json(comparison, diff_path)

    # Cache in DB
    comp = MeetingComparison(
        meeting_a_id=meeting_a_id,
        meeting_b_id=meeting_b_id,
        diff_json_path=str(diff_path.relative_to(settings.storage_path)),
        change_summary=comparison.get("change_summary", ""),
    )
    db.add(comp)
    await db.commit()
    await db.refresh(comp)

    return {
        "comparison_id": str(comp.id),
        "changes": comparison,
        "change_summary": comparison.get("change_summary", ""),
    }


async def list_comparable_meetings(
    db: AsyncSession,
    meeting_id: UUID,
) -> list[dict]:
    """List meetings in the same project that can be compared with."""
    meeting = await db.get(Meeting, meeting_id)
    if not meeting:
        return []

    q = (
        select(Meeting)
        .where(
            Meeting.project_id == meeting.project_id,
            Meeting.id != meeting_id,
            Meeting.status.in_([
                MeetingStatus.COMPLETED,
                MeetingStatus.SUMMARIZED,
                MeetingStatus.TRANSCRIBED,
            ]),
        )
        .order_by(Meeting.created_at.desc())
    )
    result = await db.execute(q)
    meetings = result.scalars().all()

    return [
        {
            "id": str(m.id),
            "title": m.title,
            "meeting_date": m.meeting_date.isoformat() if m.meeting_date else None,
            "sequence_number": m.sequence_number,
        }
        for m in meetings
    ]
