"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { meetingsApi } from "@/lib/api";
import type { Meeting, ProcessingStatus } from "@/lib/types";
import TranscriptView from "@/components/transcript/TranscriptView";
import SummaryView from "@/components/summary/SummaryView";
import ComparisonView from "@/components/comparison/ComparisonView";
import SpeakerManageView from "@/components/speakers/SpeakerManageView";

const statusLabels: Record<string, { text: string; color: string }> = {
  uploaded: { text: "업로드됨", color: "bg-gray-200 text-gray-700" },
  processing: { text: "처리 중", color: "bg-blue-100 text-blue-700" },
  transcribed: { text: "변환 완료", color: "bg-yellow-100 text-yellow-700" },
  summarized: { text: "요약 완료", color: "bg-green-100 text-green-700" },
  completed: { text: "완료", color: "bg-green-200 text-green-800" },
  failed: { text: "실패", color: "bg-red-100 text-red-700" },
};

const stepLabels: Record<string, string> = {
  audio_conversion: "오디오 변환",
  diarization: "화자 분리",
  transcription: "음성 인식",
  speaker_assignment: "화자 매칭",
  summary_generation: "AI 요약",
  task_extraction: "할 일 추출",
  file_export: "파일 생성",
  embedding: "벡터 임베딩",
  comparison: "이전 회의 비교",
};

type Tab = "transcript" | "speakers" | "summary" | "tasks" | "comparison";

export default function MeetingDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = params.id as string;
  const meetingId = params.meetingId as string;
  const highlightSegmentId = searchParams.get("segment") || undefined;

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [status, setStatus] = useState<ProcessingStatus | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("transcript");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [manualSummaryText, setManualSummaryText] = useState("");
  const [savingManual, setSavingManual] = useState(false);
  const [speakerVersion, setSpeakerVersion] = useState(0);

  const fetchData = async () => {
    try {
      const [m, s] = await Promise.all([
        meetingsApi.get(meetingId),
        meetingsApi.getStatus(meetingId),
      ]);
      setMeeting(m);
      setStatus(s);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [meetingId]);

  // Poll for status updates while processing
  useEffect(() => {
    if (!meeting || meeting.status !== "processing") return;

    const interval = setInterval(async () => {
      try {
        const [m, s] = await Promise.all([
          meetingsApi.get(meetingId),
          meetingsApi.getStatus(meetingId),
        ]);
        setMeeting(m);
        setStatus(s);
        if (m.status !== "processing") {
          clearInterval(interval);
          setRetrying(false);
        }
      } catch {
        clearInterval(interval);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [meeting?.status, meetingId]);

  const handleRetrySummary = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await meetingsApi.retrySummary(meetingId);
      // Refresh to pick up 'processing' status
      const [m, s] = await Promise.all([
        meetingsApi.get(meetingId),
        meetingsApi.getStatus(meetingId),
      ]);
      setMeeting(m);
      setStatus(s);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "요약 재시도에 실패했습니다.";
      alert(message);
      setRetrying(false);
    }
  };

  const handleSaveManualSummary = async () => {
    const text = manualSummaryText.trim();
    if (!text || savingManual) return;
    setSavingManual(true);
    try {
      await meetingsApi.saveManualSummary(meetingId, text);
      // Refresh meeting to pick up new status
      const m = await meetingsApi.get(meetingId);
      setMeeting(m);
      setManualSummaryText("");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "요약 저장에 실패했습니다.";
      alert(message);
    } finally {
      setSavingManual(false);
    }
  };

  const handleTitleSave = async () => {
    const newTitle = titleDraft.trim();
    if (!newTitle || !meeting || newTitle === meeting.title) {
      setEditingTitle(false);
      return;
    }
    try {
      const updated = await meetingsApi.update(meetingId, { title: newTitle });
      setMeeting(updated);
      setEditingTitle(false);
    } catch (err) {
      console.error(err);
      alert("제목 변경에 실패했습니다.");
    }
  };

  if (loading) {
    return <div className="p-8 text-[var(--muted-foreground)]">불러오는 중...</div>;
  }

  if (!meeting) {
    return <div className="p-8 text-[var(--destructive)]">회의를 찾을 수 없습니다.</div>;
  }

  const badge = statusLabels[meeting.status] || statusLabels.uploaded;
  const canRetry = meeting.status === "transcribed" || meeting.status === "failed";
  const hasTranscript = meeting.status === "transcribed" || meeting.status === "summarized" || meeting.status === "completed";
  const hasSummary = meeting.status === "summarized" || meeting.status === "completed";

  const tabs: { key: Tab; label: string; disabled?: boolean }[] = [
    { key: "transcript", label: "트랜스크립트" },
    { key: "speakers", label: "화자정리" },
    { key: "summary", label: "요약" },
    { key: "tasks", label: "할 일" },
    { key: "comparison", label: "비교", disabled: !hasSummary },
  ];

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="mb-2">
        <a
          href={`/projects/${projectId}`}
          className="text-sm text-[var(--primary)] hover:underline"
        >
          &larr; 프로젝트로 돌아가기
        </a>
      </div>

      {/* Meeting header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3">
            {editingTitle ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleTitleSave();
                    if (e.key === "Escape") setEditingTitle(false);
                  }}
                  className="text-2xl font-bold px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                  autoFocus
                />
                <button
                  onClick={handleTitleSave}
                  className="px-3 py-1 text-sm rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition"
                >
                  저장
                </button>
                <button
                  onClick={() => setEditingTitle(false)}
                  className="px-3 py-1 text-sm rounded border border-[var(--border)] hover:bg-[var(--accent)] transition"
                >
                  취소
                </button>
              </div>
            ) : (
              <h1
                className="text-2xl font-bold cursor-pointer hover:text-[var(--primary)] transition"
                onClick={() => { setTitleDraft(meeting.title); setEditingTitle(true); }}
                title="클릭하여 제목 수정"
              >
                {meeting.title}
              </h1>
            )}
            <span className={`text-xs px-2 py-0.5 rounded-full ${badge.color}`}>
              {badge.text}
            </span>
          </div>
          <div className="flex gap-4 mt-2 text-sm text-[var(--muted-foreground)]">
            {meeting.meeting_date && (
              <span>{new Date(meeting.meeting_date).toLocaleDateString("ko-KR")}</span>
            )}
            {meeting.audio_duration_sec && (
              <span>
                {Math.floor(meeting.audio_duration_sec / 60)}분{" "}
                {Math.floor(meeting.audio_duration_sec % 60)}초
              </span>
            )}
            {meeting.ai_provider && (
              <span>
                {meeting.ai_provider} ({meeting.ai_model})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Processing status bar */}
      {(meeting.status === "uploaded" || meeting.status === "processing") && status && (
        <div className="mb-6 p-4 rounded-lg border border-[var(--border)] bg-[var(--muted)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium">
              {meeting.status === "uploaded"
                ? "처리 대기 중..."
                : `처리 중: ${stepLabels[status.current_step || ""] || status.current_step || ""}`}
            </span>
            <span className="text-sm text-[var(--muted-foreground)]">
              {Math.round(status.progress * 100)}%
            </span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div
              className="bg-[var(--primary)] h-2 rounded-full transition-all duration-500"
              style={{ width: `${status.progress * 100}%` }}
            />
          </div>
          {status.step_details && Object.keys(status.step_details).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.entries(status.step_details).map(([step, detail]) => (
                <span
                  key={step}
                  className={`text-xs px-2 py-1 rounded ${
                    detail.status === "done"
                      ? "bg-green-100 text-green-700"
                      : detail.status === "running"
                        ? "bg-blue-100 text-blue-700"
                        : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {stepLabels[step] || step}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tabs - show when we have at least a transcript */}
      {hasTranscript || meeting.status === "transcribed" ? (
        <>
          <div className="flex border-b border-[var(--border)] mb-6">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => {
                  if (tab.disabled) return;
                  if (tab.key === "tasks") {
                    router.push(`/projects/${projectId}/board`);
                    return;
                  }
                  // Bump version so TranscriptView refreshes speakers when switching back
                  if (tab.key === "transcript") {
                    setSpeakerVersion((v) => v + 1);
                  }
                  setActiveTab(tab.key);
                }}
                disabled={tab.disabled}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition ${
                  tab.disabled
                    ? "border-transparent text-gray-300 cursor-not-allowed"
                    : activeTab === tab.key
                      ? "border-[var(--primary)] text-[var(--primary)]"
                      : "border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                {tab.label}
                {tab.disabled && <span className="ml-1 text-xs">(요약 필요)</span>}
              </button>
            ))}
          </div>

          <div className="min-h-[400px]">
            {activeTab === "transcript" && (
              <TranscriptView meetingId={meetingId} projectId={projectId} speakerVersion={speakerVersion} highlightSegmentId={highlightSegmentId} />
            )}
            {activeTab === "speakers" && (
              <SpeakerManageView projectId={projectId} meetingId={meetingId} />
            )}
            {activeTab === "summary" && hasSummary && (
              <SummaryView meetingId={meetingId} />
            )}
            {activeTab === "summary" && !hasSummary && (
              <div>
                {/* Error message with retry */}
                {meeting.error_message && (meeting.status === "failed" || meeting.status === "transcribed") && (
                  <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-medium text-[var(--destructive)]">
                          {meeting.status === "transcribed" ? "요약 생성 실패" : "처리 실패"}
                        </p>
                        <p className="text-sm mt-1 text-[var(--destructive)]">{meeting.error_message}</p>
                        {meeting.status === "transcribed" && (
                          <p className="text-xs mt-2 text-gray-600">
                            음성 인식(트랜스크립트)은 정상 완료되었습니다. AI 요약만 재시도할 수 있습니다.
                          </p>
                        )}
                      </div>
                      {canRetry && (
                        <button
                          onClick={handleRetrySummary}
                          disabled={retrying}
                          className="ml-4 px-4 py-2 text-sm font-medium rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition whitespace-nowrap"
                        >
                          {retrying ? "재시도 중..." : "요약 재시도"}
                        </button>
                      )}
                    </div>
                    {meeting.status === "transcribed" && (
                      <div className="mt-3 text-xs text-gray-500">
                        <p>해결 방법:</p>
                        <ul className="list-disc ml-4 mt-1 space-y-0.5">
                          <li>OpenAI API 크레딧 충전 후 재시도</li>
                          <li>설정 페이지에서 다른 AI 제공자(Claude)로 변경 후 재시도</li>
                          <li>설정 페이지에서 API 키가 올바른지 확인</li>
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Fallback when no error message */}
                {!meeting.error_message && (
                  <div className="text-center py-8">
                    <p className="text-[var(--muted-foreground)] mb-4">
                      AI 요약이 아직 생성되지 않았습니다.
                    </p>
                    {canRetry && (
                      <button
                        onClick={handleRetrySummary}
                        disabled={retrying}
                        className="px-6 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 disabled:opacity-50 transition"
                      >
                        {retrying ? "생성 중..." : "AI 요약 생성"}
                      </button>
                    )}
                  </div>
                )}

                {/* Manual summary input */}
                <div className="mt-6 p-5 rounded-lg border border-dashed border-[var(--border)] bg-[var(--muted)]">
                  <h3 className="text-sm font-semibold mb-2">직접 요약 입력</h3>
                  <p className="text-xs text-[var(--muted-foreground)] mb-3">
                    API 없이 요약 내용을 직접 텍스트로 입력할 수 있습니다. 줄바꿈으로 항목이 구분됩니다.
                  </p>
                  <textarea
                    value={manualSummaryText}
                    onChange={(e) => setManualSummaryText(e.target.value)}
                    placeholder={"회의 요약 내용을 입력하세요...\n\n예시:\n- 프로젝트 일정 논의\n- 다음 스프린트 목표 설정\n- 디자인 리뷰 결과 공유"}
                    className="w-full h-48 px-4 py-3 text-sm rounded-lg border border-[var(--border)] bg-[var(--background)] focus:ring-2 focus:ring-[var(--primary)] focus:outline-none resize-y"
                    disabled={savingManual}
                  />
                  <div className="flex justify-end mt-3">
                    <button
                      onClick={handleSaveManualSummary}
                      disabled={savingManual || !manualSummaryText.trim()}
                      className="px-5 py-2 text-sm font-medium rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
                    >
                      {savingManual ? "저장 중..." : "요약 저장"}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* tasks tab navigates to board page directly */}
            {activeTab === "comparison" && hasSummary && (
              <ComparisonView meetingId={meetingId} />
            )}
          </div>
        </>
      ) : meeting.status !== "processing" && meeting.status !== "uploaded" ? (
        <div className="text-center py-12">
          <p className="text-[var(--muted-foreground)] mb-4">
            {meeting.status === "failed"
              ? "처리에 실패했습니다. 오디오 파일을 다시 업로드해주세요."
              : "회의 처리가 완료되면 트랜스크립트, 요약, 비교 결과를 확인할 수 있습니다."}
          </p>
        </div>
      ) : (
        <div className="text-center py-12 text-[var(--muted-foreground)]">
          회의 처리가 완료되면 트랜스크립트, 요약, 비교 결과를 확인할 수 있습니다.
        </div>
      )}
    </div>
  );
}
