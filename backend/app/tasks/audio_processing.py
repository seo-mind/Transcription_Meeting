"""Background task for audio processing pipeline."""
import asyncio
import logging
from uuid import UUID

logger = logging.getLogger(__name__)


def start_pipeline_background(meeting_id: UUID) -> None:
    """Schedule the full pipeline to run in the background."""
    from app.services.pipeline_service import run_pipeline

    async def _run():
        try:
            await run_pipeline(meeting_id)
        except Exception as e:
            logger.exception(f"Pipeline background task failed for meeting {meeting_id}: {e}")

    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_run())
        logger.info(f"Pipeline scheduled for meeting {meeting_id}")
    except RuntimeError:
        logger.error(f"No running event loop, cannot schedule pipeline for meeting {meeting_id}")


def start_summary_pipeline_background(meeting_id: UUID) -> None:
    """Schedule just the summary pipeline (retry) to run in the background."""
    from app.services.pipeline_service import run_summary_pipeline

    async def _run():
        try:
            await run_summary_pipeline(meeting_id)
        except Exception as e:
            logger.exception(f"Summary pipeline background task failed for meeting {meeting_id}: {e}")

    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_run())
        logger.info(f"Summary pipeline scheduled for meeting {meeting_id}")
    except RuntimeError:
        logger.error(f"No running event loop, cannot schedule summary pipeline for meeting {meeting_id}")
