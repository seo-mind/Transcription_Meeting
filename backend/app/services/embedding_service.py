"""Embedding generation for semantic search using OpenAI or local models."""
import logging
from typing import Optional

from app.config import settings

logger = logging.getLogger(__name__)

_local_model = None


async def generate_embedding(text: str) -> Optional[list[float]]:
    """Generate a 1536-dimension embedding for the given text."""
    if settings.openai_api_key:
        return await _generate_openai_embedding(text)
    else:
        return _generate_local_embedding(text)


async def generate_embeddings_batch(texts: list[str]) -> list[Optional[list[float]]]:
    """Generate embeddings for a batch of texts."""
    if settings.openai_api_key:
        return await _generate_openai_embeddings_batch(texts)
    else:
        return [_generate_local_embedding(t) for t in texts]


async def _generate_openai_embedding(text: str) -> Optional[list[float]]:
    """Generate embedding using OpenAI text-embedding-3-small."""
    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(api_key=settings.openai_api_key)
        response = await client.embeddings.create(
            model="text-embedding-3-small",
            input=text[:8000],  # Truncate to model limit
        )
        return response.data[0].embedding
    except Exception as e:
        logger.warning(f"OpenAI embedding failed: {e}")
        return None


async def _generate_openai_embeddings_batch(texts: list[str]) -> list[Optional[list[float]]]:
    """Generate embeddings for a batch using OpenAI."""
    try:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(api_key=settings.openai_api_key)
        truncated = [t[:8000] for t in texts]
        response = await client.embeddings.create(
            model="text-embedding-3-small",
            input=truncated,
        )
        return [item.embedding for item in response.data]
    except Exception as e:
        logger.warning(f"OpenAI batch embedding failed: {e}")
        return [None] * len(texts)


def _generate_local_embedding(text: str) -> Optional[list[float]]:
    """Generate embedding using a local sentence-transformers model.
    Falls back to None if sentence-transformers is not installed."""
    global _local_model
    try:
        from sentence_transformers import SentenceTransformer
        import numpy as np

        if _local_model is None:
            _local_model = SentenceTransformer("all-MiniLM-L6-v2")

        embedding = _local_model.encode(text, convert_to_numpy=True)
        # Pad to 1536 dimensions (model produces 384)
        padded = np.zeros(1536, dtype=np.float32)
        padded[: len(embedding)] = embedding
        return padded.tolist()
    except ImportError:
        logger.warning("sentence-transformers not installed, skipping local embedding")
        return None
    except Exception as e:
        logger.warning(f"Local embedding failed: {e}")
        return None
