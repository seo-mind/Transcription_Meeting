import math
from uuid import UUID

from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import Project
from app.models.meeting import Meeting
from app.schemas.project import ProjectCreate, ProjectUpdate


async def list_projects(
    db: AsyncSession,
    page: int = 1,
    per_page: int = 20,
    sort_by: str = "updated_at",
    order: str = "desc",
) -> tuple[list[Project], int]:
    count_q = select(func.count()).select_from(Project)
    total = (await db.execute(count_q)).scalar() or 0

    col = getattr(Project, sort_by, Project.updated_at)
    order_col = col.desc() if order == "desc" else col.asc()

    q = (
        select(Project)
        .order_by(order_col)
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    result = await db.execute(q)
    projects = list(result.scalars().all())

    # Sync meeting_count with actual DB count
    for project in projects:
        real_count_q = select(func.count()).select_from(Meeting).where(
            Meeting.project_id == project.id
        )
        real_count = (await db.execute(real_count_q)).scalar() or 0
        if project.meeting_count != real_count:
            project.meeting_count = real_count
    await db.commit()

    return projects, total


async def get_project(db: AsyncSession, project_id: UUID) -> Project | None:
    return await db.get(Project, project_id)


async def create_project(db: AsyncSession, data: ProjectCreate) -> Project:
    project = Project(
        name=data.name,
        description=data.description,
        language=data.language,
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project


async def update_project(
    db: AsyncSession, project: Project, data: ProjectUpdate
) -> Project:
    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(project, key, value)
    await db.commit()
    await db.refresh(project)
    return project


async def delete_project(db: AsyncSession, project: Project) -> None:
    await db.delete(project)
    await db.commit()
