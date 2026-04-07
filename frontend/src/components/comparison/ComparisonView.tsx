"use client";

import { useEffect, useState } from "react";
import { meetingsApi } from "@/lib/api";
import type { MeetingComparisonResult, ComparisonChange } from "@/lib/types";

const changeTypeLabels: Record<string, { text: string; color: string }> = {
  new: { text: "신규", color: "bg-green-100 text-green-700" },
  modified: { text: "변경", color: "bg-yellow-100 text-yellow-700" },
  resolved: { text: "해결", color: "bg-blue-100 text-blue-700" },
  dropped: { text: "삭제", color: "bg-red-100 text-red-700" },
};

interface Props {
  meetingId: string;
}

interface ComparableMeeting {
  id: string;
  title: string;
  meeting_date: string | null;
  sequence_number: number | null;
}

export default function ComparisonView({ meetingId }: Props) {
  const [comparables, setComparables] = useState<ComparableMeeting[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [comparison, setComparison] = useState<MeetingComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchComparables = async () => {
      try {
        const res = await fetch(`/api/v1/meetings/${meetingId}/comparable`);
        if (res.ok) {
          const data = await res.json();
          setComparables(data);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingList(false);
      }
    };
    fetchComparables();
  }, [meetingId]);

  const handleCompare = async () => {
    if (!selectedId) return;
    setLoading(true);
    setError("");
    setComparison(null);

    try {
      const result = await meetingsApi.compare(meetingId, selectedId);
      setComparison(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "비교에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  if (loadingList) {
    return <div className="text-[var(--muted-foreground)]">비교 가능한 회의 목록을 불러오는 중...</div>;
  }

  if (comparables.length === 0) {
    return (
      <div className="text-center py-8 text-[var(--muted-foreground)]">
        같은 프로젝트에서 비교할 수 있는 다른 회의가 없습니다.
      </div>
    );
  }

  return (
    <div>
      {/* Meeting selector */}
      <div className="flex gap-3 items-end mb-6">
        <div className="flex-1">
          <label className="block text-sm font-medium mb-1">비교할 이전 회의 선택</label>
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
          >
            <option value="">회의를 선택하세요</option>
            {comparables.map((m) => (
              <option key={m.id} value={m.id}>
                #{m.sequence_number || "-"} {m.title}
                {m.meeting_date ? ` (${new Date(m.meeting_date).toLocaleDateString("ko-KR")})` : ""}
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={handleCompare}
          disabled={!selectedId || loading}
          className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-md text-sm hover:opacity-90 disabled:opacity-50"
        >
          {loading ? "비교 중..." : "비교 분석"}
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-md bg-red-50 text-[var(--destructive)] text-sm">
          {error}
        </div>
      )}

      {/* Comparison results */}
      {comparison && comparison.changes && (
        <div className="space-y-6">
          {/* Header */}
          <div className="p-4 rounded-lg bg-[var(--muted)] border border-[var(--border)]">
            <div className="flex items-center gap-2 text-sm mb-2">
              <span className="font-medium">{comparison.meeting_a.title}</span>
              <span className="text-[var(--muted-foreground)]">&rarr;</span>
              <span className="font-medium">{comparison.meeting_b.title}</span>
            </div>
            {comparison.change_summary && (
              <p className="text-sm text-[var(--muted-foreground)]">{comparison.change_summary}</p>
            )}
          </div>

          {/* New topics */}
          {comparison.changes.new_topics?.length > 0 && (
            <Section title="새로운 주제" color="green">
              {comparison.changes.new_topics.map((topic, i) => (
                <li key={i} className="text-sm">{topic}</li>
              ))}
            </Section>
          )}

          {/* Resolved items */}
          {comparison.changes.resolved_items?.length > 0 && (
            <Section title="해결된 항목" color="blue">
              {comparison.changes.resolved_items.map((item, i) => (
                <li key={i} className="text-sm line-through text-[var(--muted-foreground)]">{item}</li>
              ))}
            </Section>
          )}

          {/* Modified items */}
          {comparison.changes.modified_items?.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-yellow-500" />
                변경된 항목
              </h3>
              <div className="space-y-2">
                {comparison.changes.modified_items.map((item: ComparisonChange, i: number) => (
                  <div key={i} className="p-3 rounded-lg border border-[var(--border)] text-sm">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="font-medium">{item.topic}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded ${changeTypeLabels[item.change_type]?.color || "bg-gray-100"}`}>
                        {changeTypeLabels[item.change_type]?.text || item.change_type}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-2 rounded bg-red-50">
                        <span className="text-xs text-[var(--muted-foreground)] block mb-1">이전</span>
                        {item.previous}
                      </div>
                      <div className="p-2 rounded bg-green-50">
                        <span className="text-xs text-[var(--muted-foreground)] block mb-1">현재</span>
                        {item.current}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ongoing items */}
          {comparison.changes.ongoing_items?.length > 0 && (
            <Section title="진행 중인 항목" color="gray">
              {comparison.changes.ongoing_items.map((item, i) => (
                <li key={i} className="text-sm">{item}</li>
              ))}
            </Section>
          )}

          {/* Dropped items */}
          {comparison.changes.dropped_items?.length > 0 && (
            <Section title="삭제된 항목" color="red">
              {comparison.changes.dropped_items.map((item, i) => (
                <li key={i} className="text-sm text-[var(--muted-foreground)]">{item}</li>
              ))}
            </Section>
          )}

          {/* No changes */}
          {!comparison.changes.new_topics?.length &&
           !comparison.changes.resolved_items?.length &&
           !comparison.changes.modified_items?.length &&
           !comparison.changes.ongoing_items?.length &&
           !comparison.changes.dropped_items?.length && (
            <div className="text-center py-4 text-[var(--muted-foreground)]">
              비교 결과가 없습니다.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  color,
  children,
}: {
  title: string;
  color: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full bg-${color}-500`} />
        {title}
      </h3>
      <ul className="list-disc list-inside space-y-1 pl-4">
        {children}
      </ul>
    </div>
  );
}
