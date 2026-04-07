"use client";

import { useEffect, useState } from "react";
import { projectsApi } from "@/lib/api";
import type { Project, ProjectCreate } from "@/lib/types";

export default function Dashboard() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState<ProjectCreate>({
    name: "",
    description: "",
    language: "ko",
  });

  const fetchProjects = async () => {
    try {
      const res = await projectsApi.list();
      setProjects(res.items);
    } catch (err) {
      console.error("Failed to load projects:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;
    try {
      await projectsApi.create(formData);
      setFormData({ name: "", description: "", language: "ko" });
      setShowForm(false);
      fetchProjects();
    } catch (err) {
      console.error("Failed to create project:", err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("이 프로젝트를 삭제하시겠습니까?")) return;
    try {
      await projectsApi.delete(id);
      fetchProjects();
    } catch (err) {
      console.error("Failed to delete project:", err);
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold">퓨전 회의록</h1>
          <p className="text-[var(--muted-foreground)] mt-1">
            AI 기반 회의록 관리 서비스
          </p>
        </div>
        <div className="flex gap-2">
          <a
            href="/search"
            className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition"
          >
            검색
          </a>
          <a
            href="/settings"
            className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition"
          >
            설정
          </a>
          <button
            onClick={() => setShowForm(!showForm)}
            className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 transition"
          >
            + 새 프로젝트
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="mb-8 p-6 rounded-lg border border-[var(--border)] bg-[var(--muted)]"
        >
          <h2 className="text-lg font-semibold mb-4">새 프로젝트 만들기</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">프로젝트 이름</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="예: 주간 스프린트 회의"
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">설명</label>
              <textarea
                value={formData.description || ""}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="프로젝트 설명 (선택사항)"
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
                rows={2}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-md hover:opacity-90"
              >
                만들기
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-md border border-[var(--border)] hover:bg-[var(--accent)]"
              >
                취소
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-center py-12 text-[var(--muted-foreground)]">
          불러오는 중...
        </div>
      ) : projects.length === 0 ? (
        <div className="text-center py-12">
          <div className="text-[var(--muted-foreground)] mb-4">
            아직 프로젝트가 없습니다.
          </div>
          <button
            onClick={() => setShowForm(true)}
            className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90"
          >
            첫 프로젝트 만들기
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <a
              key={project.id}
              href={`/projects/${project.id}`}
              className="block rounded-lg border border-[var(--border)] p-6 hover:border-[var(--primary)] transition group"
            >
              <div className="flex items-start justify-between">
                <h2 className="text-lg font-semibold group-hover:text-[var(--primary)] transition">
                  {project.name}
                </h2>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    handleDelete(project.id);
                  }}
                  className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] text-sm"
                >
                  삭제
                </button>
              </div>
              {project.description && (
                <p className="text-sm text-[var(--muted-foreground)] mt-2 line-clamp-2">
                  {project.description}
                </p>
              )}
              <div className="flex items-center gap-4 mt-4 text-xs text-[var(--muted-foreground)]">
                <span>회의 {project.meeting_count}건</span>
                <span>{new Date(project.updated_at).toLocaleDateString("ko-KR")}</span>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
