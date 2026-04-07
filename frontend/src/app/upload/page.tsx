"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { projectsApi, meetingsApi, settingsApi } from "@/lib/api";
import type { Project } from "@/lib/types";

export default function UploadPage() {
  return (
    <Suspense fallback={<div className="p-8">불러오는 중...</div>}>
      <UploadPageInner />
    </Suspense>
  );
}

function UploadPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const preselectedProject = searchParams.get("project");

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(preselectedProject || "");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [numSpeakers, setNumSpeakers] = useState(2);
  const [hasPyannote, setHasPyannote] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    projectsApi.list(1, 100).then((res) => setProjects(res.items));
    settingsApi.get().then((s) => setHasPyannote(s.has_pyannote === "true" || s.has_pyannote === true));
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) {
      setFile(dropped);
      if (!title) setTitle(dropped.name.replace(/\.[^.]+$/, ""));
    }
  }, [title]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      setFile(selected);
      if (!title) setTitle(selected.name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleUpload = async () => {
    if (!selectedProjectId || !file) return;
    setUploading(true);
    setError("");

    try {
      const res = await meetingsApi.upload(
        selectedProjectId,
        file,
        title || undefined,
        meetingDate || undefined,
        numSpeakers
      );
      router.push(`/projects/${selectedProjectId}/meetings/${res.meeting_id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "업로드에 실패했습니다.");
    } finally {
      setUploading(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="p-8 max-w-2xl mx-auto">
      <div className="mb-2">
        <a href="/" className="text-sm text-[var(--primary)] hover:underline">
          &larr; 대시보드
        </a>
      </div>

      <h1 className="text-2xl font-bold mb-8">회의 오디오 업로드</h1>

      <div className="space-y-6">
        {/* Project selector */}
        <div>
          <label className="block text-sm font-medium mb-1">프로젝트</label>
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
          >
            <option value="">프로젝트를 선택하세요</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* File drop zone */}
        <div>
          <label className="block text-sm font-medium mb-1">오디오 파일</label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-8 text-center transition cursor-pointer ${
              dragActive
                ? "border-[var(--primary)] bg-blue-50"
                : "border-[var(--border)] hover:border-[var(--primary)]"
            }`}
            onClick={() => document.getElementById("file-input")?.click()}
          >
            <input
              id="file-input"
              type="file"
              accept=".wav,.mp3,.m4a,.ogg,.flac,.webm,.mp4,.wma,.aac"
              onChange={handleFileSelect}
              className="hidden"
            />
            {file ? (
              <div>
                <p className="font-medium">{file.name}</p>
                <p className="text-sm text-[var(--muted-foreground)] mt-1">
                  {formatFileSize(file.size)}
                </p>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                  }}
                  className="mt-2 text-sm text-[var(--destructive)] hover:underline"
                >
                  파일 제거
                </button>
              </div>
            ) : (
              <div>
                <p className="text-[var(--muted-foreground)]">
                  오디오 파일을 여기에 드래그하거나 클릭하여 선택하세요
                </p>
                <p className="text-xs text-[var(--muted-foreground)] mt-2">
                  WAV, MP3, M4A, OGG, FLAC, WEBM, MP4 지원 (최대 2GB)
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Title */}
        <div>
          <label className="block text-sm font-medium mb-1">회의 제목</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="자동으로 파일명에서 추출됩니다"
            className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
          />
        </div>

        {/* Number of speakers (only shown when pyannote is not available) */}
        {!hasPyannote && (
          <div>
            <label className="block text-sm font-medium mb-1">발화자 수</label>
            <select
              value={numSpeakers}
              onChange={(e) => setNumSpeakers(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n}명
                </option>
              ))}
            </select>
            <p className="text-xs text-[var(--muted-foreground)] mt-1">
              pyannote 설정 시 자동 감지됩니다 (설정 페이지에서 HuggingFace 토큰 입력)
            </p>
          </div>
        )}

        {/* Date */}
        <div>
          <label className="block text-sm font-medium mb-1">회의 날짜</label>
          <input
            type="datetime-local"
            value={meetingDate}
            onChange={(e) => setMeetingDate(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
          />
        </div>

        {error && (
          <div className="p-3 rounded-md bg-red-50 text-[var(--destructive)] text-sm">
            {error}
          </div>
        )}

        <button
          onClick={handleUpload}
          disabled={!selectedProjectId || !file || uploading}
          className="w-full py-3 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {uploading ? "업로드 중..." : "업로드 및 처리 시작"}
        </button>
      </div>
    </div>
  );
}
