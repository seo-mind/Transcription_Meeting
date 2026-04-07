import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import String, Text, Float, Enum, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class JobStep(str, enum.Enum):
    AUDIO_CONVERSION = "audio_conversion"
    TRANSCRIPTION = "transcription"
    DIARIZATION = "diarization"
    SPEAKER_ASSIGNMENT = "speaker_assignment"
    SUMMARY_GENERATION = "summary_generation"
    TASK_EXTRACTION = "task_extraction"
    FILE_EXPORT = "file_export"
    EMBEDDING = "embedding"
    COMPARISON = "comparison"


class ProcessingJob(Base):
    __tablename__ = "processing_jobs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    meeting_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False
    )
    current_step: Mapped[JobStep | None] = mapped_column(Enum(JobStep))
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    step_details: Mapped[dict] = mapped_column(JSONB, default=dict)
    error_step: Mapped[JobStep | None] = mapped_column(Enum(JobStep))
    error_message: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    meeting = relationship("Meeting", back_populates="processing_job")
