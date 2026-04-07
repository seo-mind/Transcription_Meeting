"use client";

import { useEffect, useState } from "react";
import { speakersApi } from "@/lib/api";

interface Speaker {
  id: string;
  label: string;
  display_name: string | null;
  has_segments?: boolean;
}

interface Props {
  projectId: string;
  meetingId?: string;
}

export default function SpeakerManageView({ projectId, meetingId }: Props) {
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);

  // Add speaker state
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (meetingId) {
      // Meeting speakers + unassigned (newly added) speakers
      speakersApi.listByMeeting(meetingId, true)
        .then(setSpeakers)
        .catch(console.error)
        .finally(() => setLoading(false));
    } else {
      speakersApi.list(projectId)
        .then(setSpeakers)
        .catch(console.error)
        .finally(() => setLoading(false));
    }
  }, [projectId, meetingId]);

  const handleStartEdit = (speaker: Speaker) => {
    setEditingId(speaker.id);
    setEditName(speaker.display_name || "");
  };

  const handleSave = async (speaker: Speaker) => {
    const trimmed = editName.trim();
    if (!trimmed || trimmed === speaker.display_name) {
      setEditingId(null);
      return;
    }

    setSaving(true);
    try {
      if (meetingId) {
        // Per-meeting display name override
        await speakersApi.updateForMeeting(meetingId, speaker.id, trimmed);
      } else {
        // Project-level fallback
        await speakersApi.update(speaker.id, trimmed);
      }
      setSpeakers((prev) =>
        prev.map((s) => (s.id === speaker.id ? { ...s, display_name: trimmed } : s))
      );
      setEditingId(null);
    } catch (err) {
      console.error(err);
      alert("이름 변경에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setEditingId(null);
    setEditName("");
  };

  const handleDelete = async (speaker: Speaker) => {
    if (!confirm(`"${speaker.display_name || speaker.label}" 화자를 삭제하시겠습니까?`)) return;
    try {
      await speakersApi.delete(speaker.id);
      setSpeakers((prev) => prev.filter((s) => s.id !== speaker.id));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "화자 삭제에 실패했습니다.";
      alert(message);
    }
  };

  const handleAddSpeaker = async () => {
    const trimmed = newName.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    try {
      const created = await speakersApi.create(projectId, trimmed, meetingId);
      // Also create per-meeting name override so it's linked to this meeting
      if (meetingId) {
        await speakersApi.updateForMeeting(meetingId, created.id, trimmed);
      }
      setSpeakers((prev) => [...prev, { ...created, display_name: trimmed }]);
      setNewName("");
      setShowAdd(false);
    } catch (err) {
      console.error(err);
      alert("화자 추가에 실패했습니다.");
    } finally {
      setAdding(false);
    }
  };

  if (loading)
    return <div className="text-[var(--muted-foreground)]">화자 목록 불러오는 중...</div>;

  const speakerColors = [
    "border-blue-400 bg-blue-50",
    "border-green-400 bg-green-50",
    "border-purple-400 bg-purple-50",
    "border-orange-400 bg-orange-50",
    "border-pink-400 bg-pink-50",
    "border-teal-400 bg-teal-50",
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-[var(--muted-foreground)]">
          화자 이름을 클릭하여 변경할 수 있습니다. 변경된 이름은 트랜스크립트에 즉시 반영됩니다.
        </p>
        <button
          onClick={() => setShowAdd(true)}
          className="flex-shrink-0 px-3 py-1.5 text-xs rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition"
        >
          + 화자 추가
        </button>
      </div>

      {/* Add speaker form */}
      {showAdd && (
        <div className="mb-4 p-4 rounded-lg border border-dashed border-[var(--border)] bg-[var(--muted)]">
          <p className="text-xs text-[var(--muted-foreground)] mb-2">
            새로운 화자를 추가합니다. 추가 후 트랜스크립트에서 세그먼트의 화자를 변경할 수 있습니다.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="화자 이름 (예: 김철수)"
              className="flex-1 px-3 py-1.5 text-sm rounded border border-[var(--border)] bg-[var(--background)] focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
              autoFocus
              disabled={adding}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !adding) handleAddSpeaker();
                if (e.key === "Escape") { setShowAdd(false); setNewName(""); }
              }}
            />
            <button
              onClick={handleAddSpeaker}
              disabled={adding || !newName.trim()}
              className="px-3 py-1.5 text-xs rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
            >
              {adding ? "추가 중..." : "추가"}
            </button>
            <button
              onClick={() => { setShowAdd(false); setNewName(""); }}
              disabled={adding}
              className="px-3 py-1.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--accent)] transition"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {speakers.length === 0 && !showAdd ? (
        <div className="text-[var(--muted-foreground)]">등록된 화자가 없습니다.</div>
      ) : (
        <div className="space-y-3">
          {speakers.map((speaker, idx) => {
            const color = speakerColors[idx % speakerColors.length];
            const isEditing = editingId === speaker.id;
            const displayName = speaker.display_name || speaker.label;

            return (
              <div
                key={speaker.id}
                className={`flex items-center gap-4 p-4 rounded-lg border-l-4 ${color}`}
              >
                {/* Original label */}
                <div className="w-32 flex-shrink-0">
                  <span className="text-xs text-[var(--muted-foreground)]">원본</span>
                  <p className="text-sm font-mono">{speaker.label}</p>
                </div>

                {/* Arrow */}
                <svg className="w-5 h-5 text-[var(--muted-foreground)] flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>

                {/* Display name (editable) */}
                <div className="flex-1">
                  <span className="text-xs text-[var(--muted-foreground)]">표시 이름</span>
                  {isEditing ? (
                    <div className="flex items-center gap-2 mt-0.5">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !saving) handleSave(speaker);
                          if (e.key === "Escape") handleCancel();
                        }}
                        placeholder={speaker.label}
                        className="flex-1 px-3 py-1.5 text-sm rounded border border-[var(--border)] bg-[var(--background)] focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                        autoFocus
                        disabled={saving}
                      />
                      <button
                        onClick={() => handleSave(speaker)}
                        disabled={saving || !editName.trim()}
                        className="px-3 py-1.5 text-xs rounded bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
                      >
                        {saving ? "저장..." : "저장"}
                      </button>
                      <button
                        onClick={handleCancel}
                        disabled={saving}
                        className="px-3 py-1.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--accent)] transition"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <p
                      className="text-sm font-semibold cursor-pointer hover:text-[var(--primary)] hover:underline mt-0.5"
                      onClick={() => handleStartEdit(speaker)}
                      title="클릭하여 이름 변경"
                    >
                      {displayName}
                      {!speaker.display_name && (
                        <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">(미설정)</span>
                      )}
                    </p>
                  )}
                </div>

                {/* Delete button - only for speakers not used in transcript */}
                {speaker.has_segments === false && (
                  <button
                    onClick={() => handleDelete(speaker)}
                    className="flex-shrink-0 text-xs px-2 py-1.5 rounded text-[var(--muted-foreground)] hover:text-[var(--destructive)] hover:bg-red-50 transition"
                    title="사용되지 않는 화자 삭제"
                  >
                    삭제
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
