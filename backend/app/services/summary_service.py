"""AI-powered meeting summary generation using Claude or OpenAI."""
import json
import logging

logger = logging.getLogger(__name__)

SUMMARY_SYSTEM_PROMPT = """당신은 전문 회의록 작성자입니다. 주어진 회의 녹취록을 분석하여 구조화된 회의록을 한국어로 작성하세요.

다음 JSON 형식으로 출력하세요:
{
  "title": "회의 제목 (내용에서 추론)",
  "attendees": ["참석자 목록 (화자 이름들)"],
  "key_points": ["핵심 논의 사항 목록"],
  "action_items": [
    {"assignee": "담당자", "task": "업무 내용", "deadline": "기한 (있으면)"}
  ],
  "decisions": ["결정 사항 목록"],
  "next_steps": ["후속 조치 목록"]
}

주의사항:
- 회의 내용을 정확히 반영하세요
- 액션 아이템은 구체적으로 작성하세요
- 담당자가 명확하지 않으면 "미정"으로 표시하세요
- 기한이 명시되지 않았으면 null로 설정하세요
- 반드시 유효한 JSON만 출력하세요"""

COMPARISON_SYSTEM_PROMPT = """두 회의록을 비교하여 변경 사항을 분석하세요.

다음 JSON 형식으로 출력하세요:
{
  "new_topics": ["B에서 새로 논의된 주제"],
  "resolved_items": ["A의 액션 아이템 중 B에서 완료된 것"],
  "modified_items": [
    {"topic": "주제", "previous": "이전 내용", "current": "현재 내용", "change_type": "modified"}
  ],
  "ongoing_items": ["계속 진행 중인 것"],
  "dropped_items": ["A에 있었지만 B에서 사라진 것"],
  "change_summary": "전체 변경 요약 (1-2문장)"
}

반드시 유효한 JSON만 출력하세요."""


async def generate_summary_claude(
    transcript: str,
    api_key: str,
    model: str = "claude-sonnet-4-20250514",
) -> dict:
    """Generate meeting summary using Claude API."""
    import anthropic

    client = anthropic.AsyncAnthropic(api_key=api_key)
    response = await client.messages.create(
        model=model,
        max_tokens=4096,
        system=SUMMARY_SYSTEM_PROMPT,
        messages=[
            {"role": "user", "content": f"회의 녹취록:\n\n{transcript}"},
        ],
    )
    text = response.content[0].text
    return _parse_json_response(text)


async def generate_summary_openai(
    transcript: str,
    api_key: str,
    model: str = "gpt-4o",
) -> dict:
    """Generate meeting summary using OpenAI API."""
    from openai import AsyncOpenAI

    client = AsyncOpenAI(api_key=api_key)
    response = await client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": SUMMARY_SYSTEM_PROMPT},
            {"role": "user", "content": f"회의 녹취록:\n\n{transcript}"},
        ],
        max_tokens=4096,
        response_format={"type": "json_object"},
    )
    text = response.choices[0].message.content or "{}"
    return _parse_json_response(text)


async def generate_comparison_claude(
    summary_a: dict,
    summary_b: dict,
    api_key: str,
    model: str = "claude-sonnet-4-20250514",
) -> dict:
    """Compare two meeting summaries using Claude."""
    import anthropic

    client = anthropic.AsyncAnthropic(api_key=api_key)
    prompt = f"이전 회의 (A):\n{json.dumps(summary_a, ensure_ascii=False)}\n\n최신 회의 (B):\n{json.dumps(summary_b, ensure_ascii=False)}"
    response = await client.messages.create(
        model=model,
        max_tokens=4096,
        system=COMPARISON_SYSTEM_PROMPT,
        messages=[{"role": "user", "content": prompt}],
    )
    text = response.content[0].text
    return _parse_json_response(text)


async def generate_comparison_openai(
    summary_a: dict,
    summary_b: dict,
    api_key: str,
    model: str = "gpt-4o",
) -> dict:
    """Compare two meeting summaries using OpenAI."""
    from openai import AsyncOpenAI

    client = AsyncOpenAI(api_key=api_key)
    prompt = f"이전 회의 (A):\n{json.dumps(summary_a, ensure_ascii=False)}\n\n최신 회의 (B):\n{json.dumps(summary_b, ensure_ascii=False)}"
    response = await client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": COMPARISON_SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=4096,
        response_format={"type": "json_object"},
    )
    text = response.choices[0].message.content or "{}"
    return _parse_json_response(text)


def _parse_json_response(text: str) -> dict:
    """Parse JSON from AI response, handling markdown code blocks."""
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1]) if lines[-1].strip() == "```" else "\n".join(lines[1:])
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        logger.warning(f"Failed to parse JSON from AI response: {text[:200]}")
        return {"error": "Failed to parse AI response", "raw": text}
