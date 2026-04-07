from fastapi import APIRouter

from app.api import projects, meetings, transcripts, summaries, tasks, sprints, calendar, search, speakers, settings_api

api_router = APIRouter()
api_router.include_router(projects.router, prefix="/projects", tags=["projects"])
api_router.include_router(meetings.router, tags=["meetings"])
api_router.include_router(transcripts.router, tags=["transcripts"])
api_router.include_router(summaries.router, tags=["summaries"])
api_router.include_router(tasks.router, tags=["tasks"])
api_router.include_router(sprints.router, tags=["sprints"])
api_router.include_router(calendar.router, tags=["calendar"])
api_router.include_router(search.router, tags=["search"])
api_router.include_router(speakers.router, tags=["speakers"])
api_router.include_router(settings_api.router, tags=["settings"])
