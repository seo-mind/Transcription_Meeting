"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { meetingsApi, tasksApi, speakersApi } from "@/lib/api";
import type { Transcript, TranscriptSegment, Speaker } from "@/lib/types";

const speakerColors = [
  "border-blue-400 bg-blue-50",
  "border-green-400 bg-green-50",
  "border-purple-400 bg-purple-50",
  "border-orange-400 bg-orange-50",
  "border-pink-400 bg-pink-50",
  "border-teal-400 bg-teal-50",
];

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

interface Props {
  meetingId: string;
  projectId?: string;
  speakerVersion?: number;
  highlightSegmentId?: string;
}

// Undo history entry
interface UndoEntry {
  undoData: unknown[];
  mergedId: string;
  deletedIds: string[];
}

export default function TranscriptView({ meetingId, projectId, speakerVersion, highlightSegmentId }: Props) {
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [perPage, setPerPage] = useState(1000);

  // Task creation state
  const [creatingSegId, setCreatingSegId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSaving, setTaskSaving] = useState(false);
  const [createdSegIds, setCreatedSegIds] = useState<Set<string>>(new Set());

  // Speaker reassignment state
  const [speakerList, setSpeakerList] = useState<{ id: string; label: string; display_name: string | null }[]>([]);
  const [allMeetingSpeakerList, setAllMeetingSpeakerList] = useState<{ id: string; label: string; display_name: string | null }[]>([]);
  const [editingSpeakerSegId, setEditingSpeakerSegId] = useState<string | null>(null);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playingSegId, setPlayingSegId] = useState<string | null>(null);
  const playingSegRef = useRef<{ id: string; endTime: number } | null>(null);
  const [audioReady, setAudioReady] = useState(false);

  // Drag-and-drop merge state
  const [dragSourceId, setDragSourceId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);

  // Multi-select merge state
  const [selectedSegIds, setSelectedSegIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);

  // Undo history stack
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoing, setUndoing] = useState(false);

  // Highlight from search
  const [highlightedId, setHighlightedId] = useState<string | null>(highlightSegmentId || null);

  // Fetch transcript with pagination
  const fetchPage = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const res = await meetingsApi.getTranscript(meetingId, p, perPage);
      setTranscript(res);
      setPage(res.page);
      setTotalPages(res.pages);
      setTotalCount(res.segment_count);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [meetingId, perPage]);

  // If highlightSegmentId is set, find the right page first
  useEffect(() => {
    if (highlightSegmentId) {
      // Fetch with large page to find the segment, then calculate correct page
      meetingsApi.getTranscript(meetingId, 1, 10000).then((res) => {
        const idx = res.segments.findIndex((s: TranscriptSegment) => s.id === highlightSegmentId);
        if (idx >= 0) {
          const targetPage = Math.floor(idx / perPage) + 1;
          fetchPage(targetPage);
        } else {
          fetchPage(1);
        }
      }).catch(() => fetchPage(1));
    } else {
      fetchPage(1);
    }
  }, [fetchPage, highlightSegmentId, meetingId, perPage]);

  // Scroll to highlighted segment after transcript loads
  useEffect(() => {
    if (!highlightedId || loading || !transcript) return;
    const el = document.getElementById(`seg-${highlightedId}`);
    if (el) {
      setTimeout(() => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
      // Clear highlight after 3 seconds
      setTimeout(() => setHighlightedId(null), 3000);
    }
  }, [highlightedId, loading, transcript]);

  // Fetch speakers: meeting segments + meeting-linked (added via 화자정리)
  const refreshSpeakers = useCallback(() => {
    speakersApi.listByMeeting(meetingId).then(setSpeakerList).catch(console.error);
    speakersApi.listByMeeting(meetingId, true).then(setAllMeetingSpeakerList).catch(console.error);
  }, [meetingId]);

  useEffect(() => {
    refreshSpeakers();
  }, [refreshSpeakers, speakerVersion]);

  // Ctrl+Z handler
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && undoStack.length > 0 && !undoing) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const handleUndo = async () => {
    if (undoStack.length === 0 || !transcript) return;
    setUndoing(true);

    const entry = undoStack[undoStack.length - 1];
    try {
      const res = await meetingsApi.undoMerge(entry.undoData);

      // Replace merged segment with restored originals
      const newSegments: TranscriptSegment[] = [];
      for (const seg of transcript.segments) {
        if (seg.id === entry.mergedId) {
          // Insert restored segments in order
          newSegments.push(...res.segments);
        } else {
          newSegments.push(seg);
        }
      }
      // Sort by start_time
      newSegments.sort((a, b) => a.start_time - b.start_time);

      setTranscript({
        ...transcript,
        segments: newSegments,
        segment_count: newSegments.length,
      });
      setUndoStack((prev) => prev.slice(0, -1));
    } catch (err) {
      console.error("Undo failed:", err);
      alert("되돌리기에 실패했습니다.");
    } finally {
      setUndoing(false);
    }
  };

  // Audio event handlers
  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    const seg = playingSegRef.current;
    if (!audio || !seg) return;
    if (audio.currentTime >= seg.endTime) {
      audio.pause();
      setPlayingSegId(null);
      playingSegRef.current = null;
    }
  }, []);

  const handleAudioEnded = useCallback(() => {
    setPlayingSegId(null);
    playingSegRef.current = null;
  }, []);

  const handlePlaySegment = (seg: TranscriptSegment) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playingSegId === seg.id) {
      audio.pause();
      setPlayingSegId(null);
      playingSegRef.current = null;
      return;
    }
    audio.currentTime = seg.start_time;
    playingSegRef.current = { id: seg.id, endTime: seg.end_time };
    setPlayingSegId(seg.id);
    audio.play().catch(console.error);
  };

  const handleStartCreate = (seg: TranscriptSegment) => {
    const truncated = seg.text.length > 50 ? seg.text.slice(0, 50) + "..." : seg.text;
    setCreatingSegId(seg.id);
    setTaskTitle(truncated);
  };

  const handleCancelCreate = () => {
    setCreatingSegId(null);
    setTaskTitle("");
  };

  const handleCreateTask = async (seg: TranscriptSegment) => {
    if (!projectId || !taskTitle.trim()) return;
    setTaskSaving(true);
    try {
      const speakerName = seg.speaker?.display_name || seg.speaker?.label || "Unknown";
      const description = `[${formatTime(seg.start_time)}] ${speakerName}: ${seg.text}`;
      await tasksApi.create(projectId, {
        title: taskTitle.trim(),
        description,
        task_type: "action_item",
        source_meeting_id: meetingId,
        source_segment_id: seg.id,
      });
      setCreatedSegIds((prev) => new Set(prev).add(seg.id));
      setCreatingSegId(null);
      setTaskTitle("");
    } catch (err) {
      console.error("Failed to create task:", err);
      alert("할 일 생성에 실패했습니다.");
    } finally {
      setTaskSaving(false);
    }
  };

  const handleSpeakerChange = async (seg: TranscriptSegment, newSpeakerId: string | null) => {
    setEditingSpeakerSegId(null);
    if (newSpeakerId === (seg.speaker?.id || null)) return;
    const newSpeaker = newSpeakerId
      ? speakerList.find((s) => s.id === newSpeakerId)
        ?? allMeetingSpeakerList.find((s) => s.id === newSpeakerId)
        ?? null
      : null;
    const originalSpeaker = seg.speaker;

    setTranscript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        segments: prev.segments.map((s) =>
          s.id === seg.id
            ? { ...s, speaker: newSpeaker ? ({ ...newSpeaker, project_id: "" } as Speaker) : null }
            : s
        ),
      };
    });

    try {
      await meetingsApi.updateSegmentSpeaker(seg.id, newSpeakerId);
      // Refresh speaker list in case a new speaker was assigned to this meeting
      refreshSpeakers();
    } catch (err) {
      console.error("Failed to update speaker:", err);
      alert("발화자 변경에 실패했습니다.");
      setTranscript((prev) => {
        if (!prev) return prev;
        return { ...prev, segments: prev.segments.map((s) => (s.id === seg.id ? { ...s, speaker: originalSpeaker } : s)) };
      });
    }
  };

  // Check if two segments are adjacent in the current list
  const areAdjacent = (idA: string, idB: string): boolean => {
    if (!transcript) return false;
    const segs = transcript.segments;
    const idxA = segs.findIndex((s) => s.id === idA);
    const idxB = segs.findIndex((s) => s.id === idB);
    return Math.abs(idxA - idxB) === 1;
  };

  // Check if selected IDs form a contiguous block
  const areContiguous = (ids: Set<string>): boolean => {
    if (!transcript || ids.size < 2) return false;
    const segs = transcript.segments;
    const indices = segs
      .map((s, i) => (ids.has(s.id) ? i : -1))
      .filter((i) => i !== -1)
      .sort((a, b) => a - b);
    for (let i = 1; i < indices.length; i++) {
      if (indices[i] - indices[i - 1] !== 1) return false;
    }
    return true;
  };

  // Drag-and-drop handlers
  const handleDragStart = (e: React.DragEvent, segId: string) => {
    setDragSourceId(segId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", segId);
  };

  const handleDragOver = (e: React.DragEvent, segId: string) => {
    e.preventDefault();
    if (segId !== dragSourceId && dragSourceId && areAdjacent(dragSourceId, segId)) {
      setDragOverId(segId);
      e.dataTransfer.dropEffect = "move";
    } else {
      e.dataTransfer.dropEffect = "none";
    }
  };

  const handleDragLeave = () => setDragOverId(null);

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    setDragOverId(null);
    const sourceId = dragSourceId;
    setDragSourceId(null);
    if (!sourceId || sourceId === targetId || !transcript) return;
    if (!areAdjacent(sourceId, targetId)) {
      alert("인접한 세그먼트만 병합할 수 있습니다.");
      return;
    }
    await doMerge([sourceId, targetId]);
  };

  const handleDragEnd = () => {
    setDragSourceId(null);
    setDragOverId(null);
  };

  const toggleSelect = (segId: string) => {
    setSelectedSegIds((prev) => {
      const next = new Set(prev);
      if (next.has(segId)) next.delete(segId);
      else next.add(segId);
      return next;
    });
  };

  // Merge segments
  const doMerge = async (ids: string[]) => {
    if (ids.length < 2 || !transcript) return;
    setMerging(true);
    try {
      const res = await meetingsApi.mergeSegments(ids);
      const idSet = new Set(ids);
      const newSegments: TranscriptSegment[] = [];
      let inserted = false;
      for (const seg of transcript.segments) {
        if (idSet.has(seg.id)) {
          if (!inserted) {
            newSegments.push(res.merged);
            inserted = true;
          }
        } else {
          newSegments.push(seg);
        }
      }
      setTranscript({
        ...transcript,
        segments: newSegments,
        segment_count: totalCount - (ids.length - 1),
      });
      setTotalCount((prev) => prev - (ids.length - 1));
      setSelectedSegIds(new Set());

      // Push undo entry
      setUndoStack((prev) => [
        ...prev,
        {
          undoData: res.undo,
          mergedId: res.merged.id,
          deletedIds: res.deleted_ids,
        },
      ]);
    } catch (err) {
      console.error("Failed to merge segments:", err);
      alert("세그먼트 병합에 실패했습니다.");
    } finally {
      setMerging(false);
    }
  };

  const handleMergeSelected = () => {
    if (selectedSegIds.size < 2 || !transcript) return;
    if (!areContiguous(selectedSegIds)) {
      alert("연속된 세그먼트만 병합할 수 있습니다. 인접한 세그먼트를 선택해주세요.");
      return;
    }
    const ordered = transcript.segments.filter((s) => selectedSegIds.has(s.id)).map((s) => s.id);
    doMerge(ordered);
  };

  if (loading)
    return <div className="text-[var(--muted-foreground)]">트랜스크립트 불러오는 중...</div>;
  if (!transcript || transcript.segments.length === 0)
    return <div className="text-[var(--muted-foreground)]">트랜스크립트가 없습니다.</div>;

  // Build speaker color map
  const speakers = new Set(transcript.segments.map((s) => s.speaker?.label || "unknown"));
  const colorMap = new Map<string, string>();
  [...speakers].forEach((s, i) => colorMap.set(s, speakerColors[i % speakerColors.length]));

  const filtered = search
    ? transcript.segments.filter((s) => s.text.toLowerCase().includes(search.toLowerCase()))
    : transcript.segments;

  return (
    <div>
      <audio
        ref={audioRef}
        src={meetingsApi.getAudioUrl(meetingId)}
        preload="metadata"
        className="hidden"
        onCanPlay={() => setAudioReady(true)}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleAudioEnded}
        onError={() => setAudioReady(false)}
      />

      {/* Header controls */}
      <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <div className="flex items-center gap-3">
          <span className="text-sm text-[var(--muted-foreground)]">
            {totalCount}개 세그먼트
            {transcript.total_duration_sec && ` | ${formatTime(transcript.total_duration_sec)}`}
            {totalPages > 1 && ` | ${page}/${totalPages} 페이지`}
          </span>

          <select
            value={perPage}
            onChange={(e) => setPerPage(Number(e.target.value))}
            className="text-xs px-1.5 py-1 rounded border border-[var(--border)] bg-[var(--background)]"
          >
            <option value={100}>100개씩</option>
            <option value={500}>500개씩</option>
            <option value={1000}>1000개씩</option>
          </select>

          <button
            onClick={() => { setSelectMode(!selectMode); setSelectedSegIds(new Set()); }}
            className={`text-xs px-2 py-1 rounded transition ${
              selectMode
                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                : "bg-[var(--accent)] text-[var(--foreground)] hover:bg-[var(--border)]"
            }`}
          >
            {selectMode ? "선택 모드 끄기" : "선택 병합"}
          </button>

          {selectMode && selectedSegIds.size >= 2 && (
            <button
              onClick={handleMergeSelected}
              disabled={merging}
              className="text-xs px-3 py-1 rounded bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50 transition"
            >
              {merging ? "병합 중..." : `${selectedSegIds.size}개 병합`}
            </button>
          )}

          {undoStack.length > 0 && (
            <button
              onClick={handleUndo}
              disabled={undoing}
              className="text-xs px-2 py-1 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 disabled:opacity-50 transition flex items-center gap-1"
              title="Ctrl+Z"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 015 5v2M3 10l4-4M3 10l4 4" />
              </svg>
              되돌리기 ({undoStack.length})
            </button>
          )}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="텍스트 검색..."
          className="px-3 py-1 text-sm rounded-md border border-[var(--border)] bg-[var(--background)] w-64"
        />
      </div>

      {!selectMode && (
        <p className="text-xs text-[var(--muted-foreground)] mb-3">
          세그먼트를 드래그하여 다른 세그먼트 위에 놓으면 병합됩니다 (Ctrl+Z로 되돌리기)
        </p>
      )}

      {/* Segment list */}
      <div className="space-y-2">
        {filtered.map((seg) => {
          const label = seg.speaker?.label || "unknown";
          // Use per-meeting display name from speakerList if available
          const meetingSpeaker = seg.speaker ? speakerList.find((s) => s.id === seg.speaker!.id) : null;
          const name = meetingSpeaker?.display_name || seg.speaker?.display_name || label;
          const color = colorMap.get(label) || speakerColors[0];
          const segKey = seg.id || String(seg.segment_index);
          const isCreating = creatingSegId === seg.id;
          const isCreated = createdSegIds.has(seg.id);
          const isPlaying = playingSegId === seg.id;
          const isDragOver = dragOverId === seg.id;
          const isDragSource = dragSourceId === seg.id;
          const isSelected = selectedSegIds.has(seg.id);
          const isHighlighted = highlightedId === seg.id;

          return (
            <div
              key={segKey}
              id={`seg-${seg.id}`}
              draggable={!selectMode && !isCreating}
              onDragStart={(e) => handleDragStart(e, seg.id)}
              onDragOver={(e) => handleDragOver(e, seg.id)}
              onDragLeave={handleDragLeave}
              onDrop={(e) => handleDrop(e, seg.id)}
              onDragEnd={handleDragEnd}
              onClick={() => selectMode && toggleSelect(seg.id)}
              className={`p-3 rounded-lg border-l-4 ${color} group relative transition-all ${
                isPlaying ? "ring-2 ring-[var(--primary)] ring-opacity-50 shadow-sm" : ""
              } ${isDragOver ? "ring-2 ring-orange-400 bg-orange-50 scale-[1.02] shadow-md" : ""
              } ${isDragSource ? "opacity-40" : ""
              } ${isSelected ? "ring-2 ring-blue-500 bg-blue-50/50" : ""
              } ${isHighlighted ? "ring-2 ring-yellow-400 bg-yellow-50 animate-pulse" : ""
              } ${selectMode ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
            >
              <div className="flex items-center gap-2 mb-1">
                {selectMode && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(seg.id)}
                    className="w-4 h-4 rounded border-[var(--border)] accent-[var(--primary)]"
                    onClick={(e) => e.stopPropagation()}
                  />
                )}

                {!selectMode && (
                  <button
                    onClick={(e) => { e.stopPropagation(); handlePlaySegment(seg); }}
                    disabled={!audioReady}
                    className={`w-6 h-6 flex items-center justify-center rounded-full transition-all ${
                      isPlaying
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] opacity-0 group-hover:opacity-100"
                    } ${!audioReady ? "opacity-30 cursor-not-allowed" : ""}`}
                    title={isPlaying ? "일시정지" : "이 구간 재생"}
                  >
                    {isPlaying ? (
                      <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                        <rect x="6" y="4" width="4" height="16" />
                        <rect x="14" y="4" width="4" height="16" />
                      </svg>
                    ) : (
                      <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>
                )}

                <span className="text-xs font-mono text-[var(--muted-foreground)]">
                  {formatTime(seg.start_time)}
                </span>
                {projectId && editingSpeakerSegId === seg.id ? (
                  <select
                    className="text-sm font-semibold px-1 py-0.5 rounded border border-[var(--border)] bg-[var(--background)]"
                    value={seg.speaker?.id || ""}
                    onChange={(e) => handleSpeakerChange(seg, e.target.value || null)}
                    onBlur={() => setEditingSpeakerSegId(null)}
                    autoFocus
                  >
                    <option value="">발화자 없음</option>
                    {speakerList.map((sp) => (
                      <option key={sp.id} value={sp.id}>{sp.display_name || sp.label}</option>
                    ))}
                    {(() => {
                      const meetingIds = new Set(speakerList.map((s) => s.id));
                      const extras = allMeetingSpeakerList.filter((s) => !meetingIds.has(s.id));
                      if (extras.length === 0) return null;
                      return (
                        <>
                          <option disabled>──── 화자정리에서 추가 ────</option>
                          {extras.map((sp) => (
                            <option key={sp.id} value={sp.id}>{sp.display_name || sp.label}</option>
                          ))}
                        </>
                      );
                    })()}
                  </select>
                ) : (
                  <span
                    className={`text-sm font-semibold ${projectId ? "cursor-pointer hover:underline hover:text-[var(--primary)]" : ""}`}
                    onClick={(e) => { e.stopPropagation(); projectId && setEditingSpeakerSegId(seg.id); }}
                    title={projectId ? "클릭하여 발화자 변경" : undefined}
                  >
                    {name}
                  </span>
                )}

                {projectId && !isCreating && !selectMode && (
                  <div className="ml-auto flex items-center gap-1">
                    {isCreated && (
                      <span className="text-xs text-green-600 flex items-center gap-1">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                        할 일 추가됨
                      </span>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleStartCreate(seg); }}
                      className="opacity-0 group-hover:opacity-100 text-xs px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition-opacity"
                      title="이 발화를 할 일로 추가"
                    >
                      + 할 일
                    </button>
                  </div>
                )}
              </div>

              <p className="text-sm">{seg.text}</p>

              {isDragOver && (
                <div className="absolute inset-0 flex items-center justify-center bg-orange-100/80 rounded-lg pointer-events-none">
                  <span className="text-sm font-medium text-orange-600">여기에 놓아서 병합</span>
                </div>
              )}

              {isCreating && (
                <div className="mt-2 p-2 rounded-md bg-white border border-[var(--border)] shadow-sm">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !taskSaving) handleCreateTask(seg);
                        if (e.key === "Escape") handleCancelCreate();
                      }}
                      placeholder="할 일 제목"
                      className="flex-1 px-2 py-1 text-sm rounded border border-[var(--border)] bg-[var(--background)]"
                      autoFocus
                      disabled={taskSaving}
                    />
                    <button
                      onClick={() => handleCreateTask(seg)}
                      disabled={taskSaving || !taskTitle.trim()}
                      className="px-3 py-1 text-xs rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
                    >
                      {taskSaving ? "저장 중..." : "추가"}
                    </button>
                    <button
                      onClick={handleCancelCreate}
                      disabled={taskSaving}
                      className="px-2 py-1 text-xs rounded border border-[var(--border)] hover:bg-[var(--accent)] transition"
                    >
                      취소
                    </button>
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)] mt-1">Enter로 추가, Esc로 취소</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-6 pb-4">
          <button
            onClick={() => fetchPage(page - 1)}
            disabled={page <= 1}
            className="px-3 py-1.5 text-sm rounded border border-[var(--border)] hover:bg-[var(--accent)] disabled:opacity-30 disabled:cursor-not-allowed transition"
          >
            이전
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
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

      {/* Floating scroll buttons */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2">
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-lg hover:opacity-90 hover:scale-105 transition-all"
          title="맨 위로"
          aria-label="맨 위로 스크롤"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
          </svg>
        </button>
        <button
          onClick={() =>
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })
          }
          className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-lg hover:opacity-90 hover:scale-105 transition-all"
          title="맨 아래로"
          aria-label="맨 아래로 스크롤"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
