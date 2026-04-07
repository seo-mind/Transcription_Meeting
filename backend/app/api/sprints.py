from uuid import UUID
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.sprint import Sprint, SprintStatus
from app.models.task import Task, TaskStatus

router = APIRouter()


class SprintCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    goal: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    status: SprintStatus = SprintStatus.PLANNING


class SprintUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=255)
    goal: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    status: SprintStatus | None = None


class SprintResponse(BaseModel):
    id: str
    project_id: str
    name: str
    goal: str | None
    start_date: str | None
    end_date: str | None
    status: str
    velocity: int | None
    created_at: str
    updated_at: str


def _sprint_to_response(sprint: Sprint) -> SprintResponse:
    return SprintResponse(
        id=str(sprint.id),
        project_id=str(sprint.project_id),
        name=sprint.name,
        goal=sprint.goal,
        start_date=sprint.start_date.isoformat() if sprint.start_date else None,
        end_date=sprint.end_date.isoformat() if sprint.end_date else None,
        status=sprint.status.value,
        velocity=sprint.velocity,
        created_at=sprint.created_at.isoformat(),
        updated_at=sprint.updated_at.isoformat(),
    )


@router.get("/projects/{project_id}/sprints")
async def list_sprints(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    q = select(Sprint).where(Sprint.project_id == project_id).order_by(Sprint.created_at.desc())
    result = await db.execute(q)
    sprints = result.scalars().all()
    return [_sprint_to_response(s) for s in sprints]


@router.post("/projects/{project_id}/sprints", status_code=201)
async def create_sprint(
    project_id: UUID,
    data: SprintCreate,
    db: AsyncSession = Depends(get_db),
):
    sprint = Sprint(
        project_id=project_id,
        name=data.name,
        goal=data.goal,
        start_date=data.start_date,
        end_date=data.end_date,
        status=data.status,
    )
    db.add(sprint)
    await db.commit()
    await db.refresh(sprint)
    return _sprint_to_response(sprint)


@router.get("/sprints/{sprint_id}")
async def get_sprint(
    sprint_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    sprint = await db.get(Sprint, sprint_id)
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    return _sprint_to_response(sprint)


@router.put("/sprints/{sprint_id}")
async def update_sprint(
    sprint_id: UUID,
    data: SprintUpdate,
    db: AsyncSession = Depends(get_db),
):
    sprint = await db.get(Sprint, sprint_id)
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(sprint, key, value)

    # Auto-calculate velocity when completing a sprint
    if data.status == SprintStatus.COMPLETED:
        q = select(func.coalesce(func.sum(Task.story_points), 0)).where(
            Task.sprint_id == sprint_id,
            Task.status == TaskStatus.DONE,
        )
        result = await db.execute(q)
        sprint.velocity = result.scalar() or 0

    await db.commit()
    await db.refresh(sprint)
    return _sprint_to_response(sprint)


@router.delete("/sprints/{sprint_id}", status_code=204)
async def delete_sprint(
    sprint_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    sprint = await db.get(Sprint, sprint_id)
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    await db.delete(sprint)
    await db.commit()


@router.get("/sprints/{sprint_id}/burndown")
async def get_burndown(
    sprint_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    sprint = await db.get(Sprint, sprint_id)
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")

    # Get total story points for this sprint
    total_q = select(func.coalesce(func.sum(Task.story_points), 0)).where(
        Task.sprint_id == sprint_id,
    )
    total_result = await db.execute(total_q)
    total_points = total_result.scalar() or 0

    # Get completed story points
    done_q = select(func.coalesce(func.sum(Task.story_points), 0)).where(
        Task.sprint_id == sprint_id,
        Task.status == TaskStatus.DONE,
    )
    done_result = await db.execute(done_q)
    done_points = done_result.scalar() or 0

    # Build simple burndown data
    if sprint.start_date and sprint.end_date:
        from datetime import timedelta
        days = (sprint.end_date - sprint.start_date).days + 1
        dates = [(sprint.start_date + timedelta(days=i)).isoformat() for i in range(days)]
        ideal = [round(total_points * (1 - i / max(days - 1, 1)), 1) for i in range(days)]
        remaining = total_points - done_points
        actual = [total_points] * max(len(dates) - 1, 0) + [remaining]
    else:
        dates = []
        ideal = []
        actual = []

    return {
        "dates": dates,
        "ideal": ideal,
        "actual": actual,
        "total_points": total_points,
        "done_points": done_points,
    }
