import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import String, Text, Float, BigInteger, Integer, Enum, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class MeetingStatus(str, enum.Enum):
    UPLOADED = "uploaded"
    PROCESSING = "processing"
    TRANSCRIBED = "transcribed"
    SUMMARIZED = "summarized"
    COMPLETED = "completed"
    FAILED = "failed"


class Meeting(Base):
    __tablename__ = "meetings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    meeting_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Audio file metadata
    audio_file_path: Mapped[str | None] = mapped_column(String(1000))
    audio_file_name: Mapped[str | None] = mapped_column(String(500))
    audio_duration_sec: Mapped[float | None] = mapped_column(Float)
    audio_file_size: Mapped[int | None] = mapped_column(BigInteger)

    # Processing state
    status: Mapped[MeetingStatus] = mapped_column(
        Enum(MeetingStatus), default=MeetingStatus.UPLOADED
    )
    error_message: Mapped[str | None] = mapped_column(Text)

    # File paths for generated outputs
    transcript_json_path: Mapped[str | None] = mapped_column(String(1000))
    transcript_md_path: Mapped[str | None] = mapped_column(String(1000))
    summary_json_path: Mapped[str | None] = mapped_column(String(1000))
    summary_md_path: Mapped[str | None] = mapped_column(String(1000))
    minutes_md_path: Mapped[str | None] = mapped_column(String(1000))

    # AI provider used
    ai_provider: Mapped[str | None] = mapped_column(String(50))
    ai_model: Mapped[str | None] = mapped_column(String(100))

    num_speakers: Mapped[int] = mapped_column(Integer, default=2)
    sequence_number: Mapped[int | None] = mapped_column(Integer)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    project = relationship("Project", back_populates="meetings")
    segments = relationship("TranscriptSegment", back_populates="meeting", cascade="all, delete-orphan")
    processing_job = relationship("ProcessingJob", back_populates="meeting", uselist=False, cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="source_meeting", foreign_keys="Task.source_meeting_id")
