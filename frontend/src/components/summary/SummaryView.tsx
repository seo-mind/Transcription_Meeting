"use client";

import { useEffect, useState } from "react";
import { meetingsApi } from "@/lib/api";
import type { MeetingSummary } from "@/lib/types";

export default function SummaryView({ meetingId }: { meetingId: string }) {
  const [summary, setSummary] = useState<MeetingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchSummary = () => {
    setLoading(true);
    meetingsApi
      .getSummary(meetingId)
      .then(setSummary)
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchSummary();
  }, [meetingId]);

  const handleStartEdit = () => {
    if (summary) {
      // Convert current summary back to text for editing
      const s = summary.summary;
      const lines: string[] = [];
      if (s.key_points?.length) {
        lines.push(...s.key_points);
      }
      if (s.decisions?.length) {
        lines.push("", "[결정 사항]", ...s.decisions);
      }
      if (s.action_items?.length) {
        lines.push("", "[액션 아이템]", ...s.action_items.map(
          (item) => `${item.assignee ? item.assignee + ": " : ""}${item.task}${item.deadline ? " (기한: " + item.deadline + ")" : ""}`
        ));
      }
      if (s.next_steps?.length) {
        lines.push("", "[다음 단계]", ...s.next_steps);
      }
      setEditText(lines.join("\n"));
    }
    setEditing(true);
  };

  const handleSave = async () => {
    const text = editText.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      const updated = await meetingsApi.saveManualSummary(meetingId, text);
      setSummary(updated);
      setEditing(false);
      setEditText("");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "요약 저장에 실패했습니다.";
      alert(message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-[var(--muted-foreground)]">요약 불러오는 중...</div>;
  if (!summary) return <div className="text-[var(--muted-foreground)]">요약이 없습니다.</div>;

  if (editing) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">요약 수정</h2>
          <button
            onClick={() => setEditing(false)}
            className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition"
          >
            취소
          </button>
        </div>
        <p className="text-xs text-[var(--muted-foreground)]">
          요약 내용을 자유롭게 수정할 수 있습니다. 줄바꿈으로 항목이 구분됩니다.
        </p>
        <textarea
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          className="w-full h-64 px-4 py-3 text-sm rounded-lg border border-[var(--border)] bg-[var(--background)] focus:ring-2 focus:ring-[var(--primary)] focus:outline-none resize-y"
          disabled={saving}
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setEditing(false)}
            disabled={saving}
            className="px-4 py-2 text-sm rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition"
          >
            취소
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !editText.trim()}
            className="px-5 py-2 text-sm font-medium rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
          >
            {saving ? "저장 중..." : "저장"}
          </button>
        </div>
      </div>
    );
  }

  const s = summary.summary;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">{s.title}</h2>
        <div className="flex items-center gap-3">
          <button
            onClick={handleStartEdit}
            className="text-xs px-3 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--accent)] transition text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            텍스트로 수정
          </button>
          <span className="text-xs text-[var(--muted-foreground)]">
            {summary.provider} ({summary.model})
          </span>
        </div>
      </div>

      {s.attendees?.length > 0 && (
        <div>
          <span className="text-sm font-medium">참석자: </span>
          <span className="text-sm">{s.attendees.join(", ")}</span>
        </div>
      )}

      {s.key_points?.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold mb-2">주요 논의 사항</h3>
          <ul className="space-y-1">
            {s.key_points.map((point, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span className="text-[var(--primary)] font-medium">{i + 1}.</span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {s.decisions?.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold mb-2">결정 사항</h3>
          <ul className="space-y-1">
            {s.decisions.map((d, i) => (
              <li key={i} className="text-sm flex gap-2">
                <span className="text-[var(--success)]">&#10003;</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {s.action_items?.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold mb-2">액션 아이템</h3>
          <div className="rounded-lg border border-[var(--border)] overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[var(--muted)]">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">담당자</th>
                  <th className="text-left px-4 py-2 font-medium">내용</th>
                  <th className="text-left px-4 py-2 font-medium">기한</th>
                </tr>
              </thead>
              <tbody>
                {s.action_items.map((item, i) => (
                  <tr key={i} className="border-t border-[var(--border)]">
                    <td className="px-4 py-2">{item.assignee || "-"}</td>
                    <td className="px-4 py-2">{item.task}</td>
                    <td className="px-4 py-2 text-[var(--muted-foreground)]">
                      {item.deadline || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {s.next_steps?.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold mb-2">다음 단계</h3>
          <ul className="space-y-1">
            {s.next_steps.map((step, i) => (
              <li key={i} className="text-sm flex gap-2">
                <span className="text-[var(--primary)]">&rarr;</span>
                <span>{step}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
