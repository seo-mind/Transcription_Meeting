import math
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.task import Task, TaskStatus, TaskPriority, TaskType

router = APIRouter()


class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    description: str | None = None
    status: TaskStatus = TaskStatus.TODO
    priority: TaskPriority = TaskPriority.MEDIUM
    task_type: TaskType = TaskType.TASK
    assignee: str | None = None
    deadline: str | None = None
    sprint_id: str | None = None
    story_points: int | None = None
    labels: list[str] = []
    source_meeting_id: str | None = None
    source_segment_id: str | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=500)
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    task_type: TaskType | None = None
    assignee: str | None = None
    deadline: str | None = None
    sprint_id: str | None = None
    story_points: int | None = None
    labels: list[str] | None = None


class TaskResponse(BaseModel):
    id: str
    project_id: str
    sprint_id: str | None
    parent_task_id: str | None
    source_meeting_id: str | None
    source_segment_id: str | None
    title: str
    description: str | None
    status: str
    priority: str
    task_type: str
    story_points: int | None
    assignee: str | None
    deadline: str | None
    labels: list | None
    created_at: str
    updated_at: str
    completed_at: str | None


def _task_to_response(task: Task) -> TaskResponse:
    return TaskResponse(
        id=str(task.id),
        project_id=str(task.project_id),
        sprint_id=str(task.sprint_id) if task.sprint_id else None,
        parent_task_id=str(task.parent_task_id) if task.parent_task_id else None,
        source_meeting_id=str(task.source_meeting_id) if task.source_meeting_id else None,
        source_segment_id=str(task.source_segment_id) if task.source_segment_id else None,
        title=task.title,
        description=task.description,
        status=task.status.value,
        priority=task.priority.value,
        task_type=task.task_type.value,
        story_points=task.story_points,
        assignee=task.assignee,
        deadline=task.deadline.isoformat() if task.deadline else None,
        labels=task.labels,
        created_at=task.created_at.isoformat(),
        updated_at=task.updated_at.isoformat(),
        completed_at=task.completed_at.isoformat() if task.completed_at else None,
    )


@router.get("/projects/{project_id}/tasks")
async def list_tasks(
    project_id: UUID,
    status: str | None = None,
    assignee: str | None = None,
    sprint_id: str | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    q = select(Task).where(Task.project_id == project_id)
    count_q = select(func.count()).select_from(Task).where(Task.project_id == project_id)

    if status:
        q = q.where(Task.status == status)
        count_q = count_q.where(Task.status == status)
    if assignee:
        q = q.where(Task.assignee == assignee)
        count_q = count_q.where(Task.assignee == assignee)
    if sprint_id:
        q = q.where(Task.sprint_id == UUID(sprint_id))
        count_q = count_q.where(Task.sprint_id == UUID(sprint_id))

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Task.created_at.desc()).offset((page - 1) * per_page).limit(per_page)
    result = await db.execute(q)
    tasks = result.scalars().all()

    return {
        "items": [_task_to_response(t) for t in tasks],
        "total": total,
        "page": page,
        "per_page": per_page,
        "pages": math.ceil(total / per_page) if total > 0 else 0,
    }


@router.post("/projects/{project_id}/tasks", status_code=201)
async def create_task(
    project_id: UUID,
    data: TaskCreate,
    db: AsyncSession = Depends(get_db),
):
    from datetime import date as date_type, datetime

    parsed_deadline = None
    if data.deadline:
        try:
            parsed_deadline = datetime.fromisoformat(data.deadline)
        except ValueError:
            parsed_deadline = datetime.combine(
                date_type.fromisoformat(data.deadline),
                datetime.min.time(),
            )

    task = Task(
        project_id=project_id,
        title=data.title,
        description=data.description,
        status=data.status,
        priority=data.priority,
        task_type=data.task_type,
        assignee=data.assignee,
        deadline=parsed_deadline,
        story_points=data.story_points,
        labels=data.labels,
        source_meeting_id=UUID(data.source_meeting_id) if data.source_meeting_id else None,
        source_segment_id=UUID(data.source_segment_id) if data.source_segment_id else None,
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return _task_to_response(task)


@router.put("/tasks/{task_id}")
async def update_task(
    task_id: UUID,
    data: TaskUpdate,
    db: AsyncSession = Depends(get_db),
):
    task = await db.get(Task, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    from datetime import date as date_type, datetime, timezone

    update_data = data.model_dump(exclude_unset=True)

    # Parse deadline string to datetime if present
    if "deadline" in update_data:
        dl = update_data["deadline"]
        if dl:
            try:
                update_data["deadline"] = datetime.fromisoformat(dl)
            except (ValueError, TypeError):
                try:
                    update_data["deadline"] = datetime.combine(
                        date_type.fromisoformat(dl),
                        datetime.min.time(),
                    )
                except (ValueError, TypeError):
                    update_data["deadline"] = None
        else:
            update_data["deadline"] = None

    for key, value in update_data.items():
        setattr(task, key, value)

    if data.status == TaskStatus.DONE and not task.completed_at:
        task.completed_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(task)
    return _task_to_response(task)


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    task = await db.get(Task, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    await db.delete(task)
    await db.commit()
