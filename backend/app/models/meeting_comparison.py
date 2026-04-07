import uuid
from datetime import datetime, timezone

from sqlalchemy import String, Text, ForeignKey, DateTime, UniqueConstraint, CheckConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class MeetingComparison(Base):
    __tablename__ = "meeting_comparisons"
    __table_args__ = (
        UniqueConstraint("meeting_a_id", "meeting_b_id", name="uq_comparison_pair"),
        CheckConstraint("meeting_a_id != meeting_b_id", name="ck_different_meetings"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    meeting_a_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False
    )
    meeting_b_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False
    )
    diff_json_path: Mapped[str | None] = mapped_column(String(1000))
    diff_md_path: Mapped[str | None] = mapped_column(String(1000))
    change_summary: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
