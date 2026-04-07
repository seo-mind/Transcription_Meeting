"use client";

import { useState } from "react";
import { searchApi } from "@/lib/api";
import type { Meeting, Task } from "@/lib/types";

interface SegmentResult {
  id: string;
  meeting_id: string;
  project_id: string;
  meeting_title: string;
  speaker: { label: string; display_name: string | null } | null;
  start_time: number;
  end_time: number;
  text: string;
  segment_index: number;
}

interface SearchResults {
  meetings: (Meeting & { project_id: string })[];
  segments: SegmentResult[];
  tasks: (Task & { project_id: string })[];
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const res = await searchApi.search(query.trim());
      setResults(res as unknown as SearchResults);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const totalResults = results
    ? results.meetings.length + results.segments.length + results.tasks.length
    : 0;

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-2">
        <a href="/" className="text-sm text-[var(--primary)] hover:underline">
          &larr; 대시보드
        </a>
      </div>

      <h1 className="text-2xl font-bold mb-6">검색</h1>

      {/* Search bar */}
      <div className="flex gap-2 mb-6">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          placeholder="회의 내용, 주제, 할 일을 검색하세요..."
          className="flex-1 px-4 py-3 rounded-lg border border-[var(--border)] bg-[var(--background)] text-base"
          autoFocus
        />
        <button
          onClick={handleSearch}
          disabled={loading || !query.trim()}
          className="px-6 py-3 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 disabled:opacity-50"
        >
          {loading ? "검색 중..." : "검색"}
        </button>
      </div>

      {/* Results */}
      {searched && !loading && results && (
        <div>
          <p className="text-sm text-[var(--muted-foreground)] mb-4">
            총 {totalResults}개 결과
          </p>

          {totalResults === 0 && (
            <div className="text-center py-12 text-[var(--muted-foreground)]">
              검색 결과가 없습니다.
            </div>
          )}

          {/* Meeting results */}
          {results.meetings.length > 0 && (
            <div className="mb-8">
              <h2 className="text-lg font-semibold mb-3">회의</h2>
              <div className="space-y-2">
                {results.meetings.map((m) => (
                  <a
                    key={m.id}
                    href={`/projects/${m.project_id}/meetings/${m.id}`}
                    className="block p-3 rounded-lg border border-[var(--border)] hover:border-[var(--primary)] transition"
                  >
                    <div className="font-medium">{m.title}</div>
                    <div className="text-xs text-[var(--muted-foreground)] mt-1">
                      {m.meeting_date
                        ? new Date(m.meeting_date).toLocaleDateString("ko-KR")
                        : "날짜 미정"}
                      {" · "}
                      {m.status}
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Transcript segments */}
          {results.segments.length > 0 && (
            <div className="mb-8">
              <h2 className="text-lg font-semibold mb-3">회의 발화</h2>
              <div className="space-y-2">
                {results.segments.map((seg) => (
                  <a
                    key={seg.id}
                    href={`/projects/${seg.project_id}/meetings/${seg.meeting_id}?segment=${seg.id}`}
                    className="block p-3 rounded-lg border border-[var(--border)] hover:border-[var(--primary)] transition"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700">
                        {seg.speaker?.display_name || seg.speaker?.label || "Unknown"}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {formatTime(seg.start_time)}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)] ml-auto">
                        {seg.meeting_title}
                      </span>
                    </div>
                    <p className="text-sm">{seg.text}</p>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Task results */}
          {results.tasks.length > 0 && (
            <div className="mb-8">
              <h2 className="text-lg font-semibold mb-3">할 일</h2>
              <div className="space-y-2">
                {results.tasks.map((t) => (
                  <a
                    key={t.id}
                    href={`/projects/${t.project_id}/board`}
                    className="block p-3 rounded-lg border border-[var(--border)] hover:border-[var(--primary)] transition"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{t.title}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded ${
                        t.status === "done"
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-100 text-gray-600"
                      }`}>
                        {t.status}
                      </span>
                    </div>
                    {t.description && (
                      <p className="text-sm text-[var(--muted-foreground)] mt-1 line-clamp-2">
                        {t.description}
                      </p>
                    )}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
