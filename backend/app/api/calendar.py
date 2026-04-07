from uuid import UUID
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, extract
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.calendar_event import CalendarEvent, EventType

router = APIRouter()


class CalendarEventCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    description: str | None = None
    start_datetime: datetime
    end_datetime: datetime | None = None
    event_type: EventType = EventType.MEETING
    meeting_id: str | None = None
    recurrence_rule: str | None = None


class CalendarEventUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=500)
    description: str | None = None
    start_datetime: datetime | None = None
    end_datetime: datetime | None = None
    event_type: EventType | None = None
    recurrence_rule: str | None = None


class CalendarEventResponse(BaseModel):
    id: str
    project_id: str
    meeting_id: str | None
    title: str
    description: str | None
    start_datetime: str
    end_datetime: str | None
    event_type: str
    recurrence_rule: str | None
    created_at: str
    updated_at: str


def _event_to_response(event: CalendarEvent) -> CalendarEventResponse:
    return CalendarEventResponse(
        id=str(event.id),
        project_id=str(event.project_id),
        meeting_id=str(event.meeting_id) if event.meeting_id else None,
        title=event.title,
        description=event.description,
        start_datetime=event.start_datetime.isoformat(),
        end_datetime=event.end_datetime.isoformat() if event.end_datetime else None,
        event_type=event.event_type.value,
        recurrence_rule=event.recurrence_rule,
        created_at=event.created_at.isoformat(),
        updated_at=event.updated_at.isoformat(),
    )


@router.get("/projects/{project_id}/calendar")
async def list_calendar_events(
    project_id: UUID,
    month: str | None = Query(None, description="YYYY-MM format"),
    db: AsyncSession = Depends(get_db),
):
    q = select(CalendarEvent).where(CalendarEvent.project_id == project_id)

    if month:
        try:
            year, mon = month.split("-")
            q = q.where(
                extract("year", CalendarEvent.start_datetime) == int(year),
                extract("month", CalendarEvent.start_datetime) == int(mon),
            )
        except (ValueError, AttributeError):
            pass

    q = q.order_by(CalendarEvent.start_datetime.asc())
    result = await db.execute(q)
    events = result.scalars().all()
    return [_event_to_response(e) for e in events]


@router.post("/projects/{project_id}/calendar", status_code=201)
async def create_calendar_event(
    project_id: UUID,
    data: CalendarEventCreate,
    db: AsyncSession = Depends(get_db),
):
    event = CalendarEvent(
        project_id=project_id,
        title=data.title,
        description=data.description,
        start_datetime=data.start_datetime,
        end_datetime=data.end_datetime,
        event_type=data.event_type,
        meeting_id=UUID(data.meeting_id) if data.meeting_id else None,
        recurrence_rule=data.recurrence_rule,
    )
    db.add(event)
    await db.commit()
    await db.refresh(event)
    return _event_to_response(event)


@router.get("/calendar/{event_id}")
async def get_calendar_event(
    event_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    event = await db.get(CalendarEvent, event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Calendar event not found")
    return _event_to_response(event)


@router.put("/calendar/{event_id}")
async def update_calendar_event(
    event_id: UUID,
    data: CalendarEventUpdate,
    db: AsyncSession = Depends(get_db),
):
    event = await db.get(CalendarEvent, event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Calendar event not found")

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(event, key, value)

    await db.commit()
    await db.refresh(event)
    return _event_to_response(event)


@router.delete("/calendar/{event_id}", status_code=204)
async def delete_calendar_event(
    event_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    event = await db.get(CalendarEvent, event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Calendar event not found")
    await db.delete(event)
    await db.commit()
