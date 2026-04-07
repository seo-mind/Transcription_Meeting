from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class MeetingResponse(BaseModel):
    id: UUID
    project_id: UUID
    title: str
    meeting_date: datetime | None
    audio_file_name: str | None
    audio_duration_sec: float | None
    audio_file_size: int | None
    status: str
    error_message: str | None
    ai_provider: str | None
    ai_model: str | None
    sequence_number: int | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class MeetingListResponse(BaseModel):
    items: list[MeetingResponse]
    total: int
    page: int
    per_page: int
    pages: int


class MeetingUploadResponse(BaseModel):
    meeting_id: UUID
    status: str
    job_id: UUID


class MeetingUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=500)
    meeting_date: datetime | None = None


class ProcessingStatusResponse(BaseModel):
    meeting_id: UUID
    status: str
    current_step: str | None
    progress: float
    step_details: dict

    model_config = {"from_attributes": True}
