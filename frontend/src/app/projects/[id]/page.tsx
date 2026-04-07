"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { projectsApi, meetingsApi } from "@/lib/api";
import type { Project, Meeting } from "@/lib/types";

const statusLabels: Record<string, { text: string; color: string }> = {
  uploaded: { text: "업로드됨", color: "bg-gray-200 text-gray-700" },
  processing: { text: "처리 중", color: "bg-blue-100 text-blue-700" },
  transcribed: { text: "변환 완료", color: "bg-yellow-100 text-yellow-700" },
  summarized: { text: "요약 완료", color: "bg-green-100 text-green-700" },
  completed: { text: "완료", color: "bg-green-200 text-green-800" },
  failed: { text: "실패", color: "bg-red-100 text-red-700" },
};

function formatDuration(sec: number | null): string {
  if (!sec) return "-";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}분 ${s}초`;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return "-";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProjectDetailPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);

  // Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [perPage, setPerPage] = useState(15);

  const fetchPage = useCallback(async (p: number) => {
    try {
      const meetRes = await meetingsApi.list(projectId, p, perPage);
      setMeetings(meetRes.items);
      setPage(meetRes.page);
      setTotalPages(meetRes.pages);
      setTotalCount(meetRes.total);
    } catch (err) {
      console.error(err);
    }
  }, [projectId, perPage]);

  useEffect(() => {
    const init = async () => {
      try {
        const [proj, meetRes] = await Promise.all([
          projectsApi.get(projectId),
          meetingsApi.list(projectId, 1, perPage),
        ]);
        setProject(proj);
        setMeetings(meetRes.items);
        setPage(meetRes.page);
        setTotalPages(meetRes.pages);
        setTotalCount(meetRes.total);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [projectId, perPage]);

  const handleDeleteMeeting = async (e: React.MouseEvent, meetingId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm("이 회의를 삭제하시겠습니까?")) return;
    setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
    setTotalCount((prev) => prev - 1);
    try {
      await meetingsApi.delete(meetingId);
    } catch (err) {
      console.error(err);
      fetchPage(page);
    }
  };

  if (loading) {
    return <div className="p-8 text-[var(--muted-foreground)]">불러오는 중...</div>;
  }

  if (!project) {
    return <div className="p-8 text-[var(--destructive)]">프로젝트를 찾을 수 없습니다.</div>;
  }

  // Generate page numbers to show (max 7 around current)
  const pageNumbers: number[] = [];
  const maxVisible = 7;
  let startP = Math.max(1, page - Math.floor(maxVisible / 2));
  const endP = Math.min(totalPages, startP + maxVisible - 1);
  if (endP - startP + 1 < maxVisible) startP = Math.max(1, endP - maxVisible + 1);
  for (let i = startP; i <= endP; i++) pageNumbers.push(i);

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="mb-2">
        <a href="/" className="text-sm text-[var(--primary)] hover:underline">
          &larr; 대시보드
        </a>
      </div>

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold">{project.name}</h1>
          {project.description && (
            <p className="text-[var(--muted-foreground)] mt-1">{project.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <a
            href={`/projects/${projectId}/board`}
            className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition text-sm"
          >
            보드
          </a>
          <a
            href={`/projects/${projectId}/calendar`}
            className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition text-sm"
          >
            캘린더
          </a>
          <a
            href={`/upload?project=${projectId}`}
            className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 transition text-sm"
          >
            + 회의 업로드
          </a>
        </div>
      </div>

      {/* Meeting count + per page selector */}
      {totalCount > 0 && (
        <div className="flex items-center justify-between mb-4">
          <span className="text-sm text-[var(--muted-foreground)]">
            총 {totalCount}개 회의
            {totalPages > 1 && ` | ${page}/${totalPages} 페이지`}
          </span>
          <select
            value={perPage}
            onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}
            className="text-xs px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)]"
          >
            <option value={15}>15개씩</option>
            <option value={30}>30개씩</option>
            <option value={50}>50개씩</option>
            <option value={100}>100개씩</option>
          </select>
        </div>
      )}

      {meetings.length === 0 && totalCount === 0 ? (
        <div className="text-center py-12 border border-dashed border-[var(--border)] rounded-lg">
          <p className="text-[var(--muted-foreground)] mb-4">아직 회의가 없습니다.</p>
          <a
            href={`/upload?project=${projectId}`}
            className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 inline-block"
          >
            첫 회의 오디오 업로드
          </a>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {meetings.map((meeting) => {
              const badge = statusLabels[meeting.status] || statusLabels.uploaded;
              return (
                <a
                  key={meeting.id}
                  href={`/projects/${projectId}/meetings/${meeting.id}`}
                  className="flex items-center justify-between p-4 rounded-lg border border-[var(--border)] hover:border-[var(--primary)] transition"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <h3 className="font-medium">{meeting.title}</h3>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${badge.color}`}>
                        {badge.text}
                      </span>
                    </div>
                    <div className="flex gap-4 mt-1 text-xs text-[var(--muted-foreground)]">
                      {meeting.meeting_date && (
                        <span>{new Date(meeting.meeting_date).toLocaleDateString("ko-KR")}</span>
                      )}
                      <span>{formatDuration(meeting.audio_duration_sec)}</span>
                      <span>{formatFileSize(meeting.audio_file_size)}</span>
                      {meeting.status === "transcribed" && meeting.error_message && (
                        <span className="text-orange-600">요약 재시도 필요</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[var(--muted-foreground)] text-sm">
                      #{meeting.sequence_number || "-"}
                    </span>
                    <button
                      onClick={(e) => handleDeleteMeeting(e, meeting.id)}
                      className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] text-xs px-2 py-1 rounded hover:bg-red-50 transition"
                    >
                      삭제
                    </button>
                  </div>
                </a>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-6">
              <button
                onClick={() => fetchPage(page - 1)}
                disabled={page <= 1}
                className="px-3 py-1.5 text-sm rounded border border-[var(--border)] hover:bg-[var(--accent)] disabled:opacity-30 disabled:cursor-not-allowed transition"
              >
                이전
              </button>
              {pageNumbers.map((p) => (
                <button
                  key={p}
                  onClick={() => fetchPage(p)}
                  className={`w-8 h-8 text-sm rounded transition ${
                    p === page
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "border border-[var(--border)] hover:bg-[var(--accent)]"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                onClick={() => fetchPage(page + 1)}
                disabled={page >= totalPages}
                className="px-3 py-1.5 text-sm rounded border border-[var(--border)] hover:bg-[var(--accent)] disabled:opacity-30 disabled:cursor-not-allowed transition"
              >
                다음
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
