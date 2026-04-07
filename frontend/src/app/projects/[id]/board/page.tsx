"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { projectsApi, tasksApi } from "@/lib/api";
import type { Project, Task, TaskStatus, TaskPriority } from "@/lib/types";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
  useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

const columns: { key: TaskStatus; label: string; color: string }[] = [
  { key: "backlog", label: "Backlog", color: "bg-gray-100" },
  { key: "todo", label: "To Do", color: "bg-blue-50" },
  { key: "in_progress", label: "In Progress", color: "bg-yellow-50" },
  { key: "in_review", label: "Review", color: "bg-purple-50" },
  { key: "done", label: "Done", color: "bg-green-50" },
];

const priorityColors: Record<string, string> = {
  critical: "bg-red-100 text-red-700",
  high: "bg-orange-100 text-orange-700",
  medium: "bg-blue-100 text-blue-700",
  low: "bg-gray-100 text-gray-600",
};

const priorityLabels: Record<string, string> = {
  critical: "긴급",
  high: "높음",
  medium: "보통",
  low: "낮음",
};

// --- Deadline helpers ---
function getDeadlineBadge(deadline: string | null, status: string) {
  if (!deadline) return null;
  if (status === "done" || status === "cancelled") {
    return { text: formatDeadlineShort(deadline), className: "bg-gray-100 text-gray-400 line-through" };
  }

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const dl = new Date(deadline);
  dl.setHours(0, 0, 0, 0);
  const diff = Math.ceil((dl.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

  if (diff < 0) {
    return { text: `D+${Math.abs(diff)}`, className: "bg-red-100 text-red-700" };
  } else if (diff === 0) {
    return { text: "오늘", className: "bg-red-100 text-red-700 animate-pulse" };
  } else if (diff <= 3) {
    return { text: `D-${diff}`, className: "bg-orange-100 text-orange-700" };
  } else if (diff <= 7) {
    return { text: `D-${diff}`, className: "bg-yellow-100 text-yellow-700" };
  } else {
    return { text: formatDeadlineShort(deadline), className: "bg-gray-100 text-gray-500" };
  }
}

function formatDeadlineShort(deadline: string): string {
  const d = new Date(deadline);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// --- Sortable Task Card ---
function SortableTaskCard({
  task,
  onDelete,
  onClick,
}: {
  task: Task;
  onDelete: (id: string) => void;
  onClick: (task: Task) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="bg-white rounded-lg p-3 shadow-sm border border-[var(--border)] cursor-grab active:cursor-grabbing hover:shadow-md transition touch-none"
      onClick={(e) => {
        // Only open detail if not dragging and not clicking delete
        if (!isDragging) onClick(task);
      }}
    >
      <TaskCardContent task={task} onDelete={onDelete} />
    </div>
  );
}

// --- Task Card Content (shared by card and drag overlay) ---
function TaskCardContent({
  task,
  onDelete,
}: {
  task: Task;
  onDelete?: (id: string) => void;
}) {
  const badge = getDeadlineBadge(task.deadline, task.status);

  return (
    <>
      <div className="flex items-start justify-between mb-1">
        <h4 className="text-sm font-medium flex-1 pr-2">{task.title}</h4>
        {onDelete && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete(task.id);
            }}
            className="text-gray-300 hover:text-red-500 text-xs flex-shrink-0 transition"
            title="삭제"
          >
            ✕
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className={`text-xs px-1.5 py-0.5 rounded ${priorityColors[task.priority]}`}
        >
          {priorityLabels[task.priority]}
        </span>
        {badge && (
          <span className={`text-xs px-1.5 py-0.5 rounded inline-flex items-center gap-1 ${badge.className}`}>
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            {badge.text}
          </span>
        )}
        {task.assignee && (
          <span className="text-xs text-[var(--muted-foreground)]">
            {task.assignee}
          </span>
        )}
        {task.story_points && (
          <span className="text-xs bg-gray-200 rounded-full px-1.5 py-0.5">
            {task.story_points}pt
          </span>
        )}
        {task.source_meeting_id && (
          <span
            className="text-xs text-[var(--primary)]"
            title="회의에서 추출됨"
          >
            회의
          </span>
        )}
      </div>
    </>
  );
}

// --- Task Detail Modal ---
function TaskDetailModal({
  task,
  onClose,
  onSave,
  onDelete,
}: {
  task: Task;
  onClose: () => void;
  onSave: (taskId: string, data: Partial<Task>) => Promise<void>;
  onDelete: (taskId: string) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || "");
  const [deadline, setDeadline] = useState(task.deadline ? task.deadline.split("T")[0] : "");
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [assignee, setAssignee] = useState(task.assignee || "");
  const [storyPoints, setStoryPoints] = useState(task.story_points?.toString() || "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      await onSave(task.id, {
        title: title.trim(),
        description: description.trim() || null,
        deadline: deadline || null,
        priority,
        assignee: assignee.trim() || null,
        story_points: storyPoints ? parseInt(storyPoints) : null,
      } as Partial<Task>);
      onClose();
    } catch (err) {
      console.error(err);
      alert("저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const deadlineBadge = getDeadlineBadge(deadline || null, task.status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-[var(--background)] rounded-xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6">
          {/* Header */}
          <div className="flex items-start justify-between mb-5">
            <h2 className="text-lg font-bold">태스크 상세</h2>
            <button
              onClick={onClose}
              className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition text-xl leading-none"
            >
              ✕
            </button>
          </div>

          {/* Fields */}
          <div className="space-y-4">
            {/* Title */}
            <div>
              <label className="block text-sm font-medium mb-1">제목</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
              />
            </div>

            {/* Description */}
            <div>
              <label className="block text-sm font-medium mb-1">설명</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="태스크 설명을 입력하세요..."
                className="w-full h-24 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none resize-y"
              />
            </div>

            {/* Deadline */}
            <div>
              <label className="block text-sm font-medium mb-1">
                마감일
                {deadlineBadge && (
                  <span className={`ml-2 text-xs px-1.5 py-0.5 rounded ${deadlineBadge.className}`}>
                    {deadlineBadge.text}
                  </span>
                )}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                />
                {deadline && (
                  <button
                    onClick={() => setDeadline("")}
                    className="px-2 py-2 text-xs text-[var(--muted-foreground)] hover:text-[var(--destructive)] transition"
                    title="마감일 삭제"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Priority + Assignee row */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">우선순위</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                >
                  <option value="critical">긴급</option>
                  <option value="high">높음</option>
                  <option value="medium">보통</option>
                  <option value="low">낮음</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">담당자</label>
                <input
                  type="text"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  placeholder="이름 입력"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                />
              </div>
            </div>

            {/* Story Points */}
            <div>
              <label className="block text-sm font-medium mb-1">스토리 포인트</label>
              <input
                type="number"
                min="0"
                value={storyPoints}
                onChange={(e) => setStoryPoints(e.target.value)}
                placeholder="0"
                className="w-32 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
              />
            </div>

            {/* Meta info */}
            <div className="text-xs text-[var(--muted-foreground)] space-y-0.5 pt-2 border-t border-[var(--border)]">
              <p>상태: {columns.find((c) => c.key === task.status)?.label || task.status}</p>
              <p>생성: {new Date(task.created_at).toLocaleString("ko-KR")}</p>
              {task.source_meeting_id && <p>회의에서 추출됨</p>}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between mt-6 pt-4 border-t border-[var(--border)]">
            <button
              onClick={() => {
                if (confirm("이 태스크를 삭제하시겠습니까?")) {
                  onDelete(task.id);
                  onClose();
                }
              }}
              className="text-sm text-[var(--destructive)] hover:underline"
            >
              삭제
            </button>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 text-sm rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition"
              >
                취소
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !title.trim()}
                className="px-5 py-2 text-sm font-medium rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition"
              >
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Droppable Column ---
function DroppableColumn({
  column,
  tasks,
  onDelete,
  onClickTask,
}: {
  column: (typeof columns)[number];
  tasks: Task[];
  onDelete: (id: string) => void;
  onClickTask: (task: Task) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });

  return (
    <div
      ref={setNodeRef}
      className={`flex-shrink-0 w-72 rounded-lg ${column.color} p-3 transition-all ${
        isOver ? "ring-2 ring-[var(--primary)] ring-opacity-50" : ""
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-sm">{column.label}</h3>
        <span className="text-xs text-[var(--muted-foreground)] bg-white rounded-full px-2 py-0.5">
          {tasks.length}
        </span>
      </div>
      <SortableContext
        items={tasks.map((t) => t.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-2 min-h-[60px]">
          {tasks.map((task) => (
            <SortableTaskCard
              key={task.id}
              task={task}
              onDelete={onDelete}
              onClick={onClickTask}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}

// --- Main Board ---
export default function BoardPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDeadline, setNewTaskDeadline] = useState("");
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [detailTask, setDetailTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  const fetchTasks = useCallback(async () => {
    try {
      const [proj, taskRes] = await Promise.all([
        projectsApi.get(projectId),
        tasksApi.list(projectId, {}),
      ]);
      setProject(proj);
      setTasks(taskRes.items);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const handleCreateTask = async () => {
    if (!newTaskTitle.trim()) return;
    try {
      await tasksApi.create(projectId, {
        title: newTaskTitle,
        deadline: newTaskDeadline || null,
      } as Partial<Task>);
      setNewTaskTitle("");
      setNewTaskDeadline("");
      setShowCreate(false);
      fetchTasks();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!detailTask && !confirm("이 태스크를 삭제하시겠습니까?")) return;
    try {
      await tasksApi.delete(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateTask = async (taskId: string, data: Partial<Task>) => {
    await tasksApi.update(taskId, data);
    // Optimistic: update local state
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, ...data } : t))
    );
  };

  // --- Drag handlers ---
  const handleDragStart = (event: DragStartEvent) => {
    const task = tasks.find((t) => t.id === event.active.id);
    if (task) setActiveTask(task);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    const taskId = active.id as string;
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    // Determine target column
    let targetStatus: TaskStatus | null = null;

    const isColumn = columns.some((c) => c.key === over.id);
    if (isColumn) {
      targetStatus = over.id as TaskStatus;
    } else {
      const overTask = tasks.find((t) => t.id === over.id);
      if (overTask) {
        targetStatus = overTask.status;
      }
    }

    if (!targetStatus || targetStatus === task.status) return;

    // Optimistic update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, status: targetStatus as TaskStatus } : t
      )
    );

    try {
      await tasksApi.update(taskId, {
        status: targetStatus,
      } as Partial<Task>);
    } catch (err) {
      console.error("Failed to update task status:", err);
      fetchTasks();
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-[var(--muted-foreground)]">불러오는 중...</div>
    );
  }

  return (
    <div className="p-8">
      <div className="mb-2">
        <a
          href={`/projects/${projectId}`}
          className="text-sm text-[var(--primary)] hover:underline"
        >
          &larr; 프로젝트
        </a>
      </div>

      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{project?.name} - 보드</h1>
        <div className="flex gap-2">
          <a
            href={`/projects/${projectId}/calendar`}
            className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition text-sm"
          >
            캘린더
          </a>
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 text-sm"
          >
            + 새 태스크
          </button>
        </div>
      </div>

      {showCreate && (
        <div className="mb-6 p-4 rounded-lg border border-[var(--border)] bg-[var(--muted)]">
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="태스크 제목"
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                autoFocus
                onKeyDown={(e) => e.key === "Enter" && handleCreateTask()}
              />
            </div>
            <div>
              <input
                type="date"
                value={newTaskDeadline}
                onChange={(e) => setNewTaskDeadline(e.target.value)}
                className="px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                title="마감일 (선택)"
              />
            </div>
            <button
              onClick={handleCreateTask}
              className="px-4 py-2 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-md text-sm"
            >
              만들기
            </button>
            <button
              onClick={() => { setShowCreate(false); setNewTaskDeadline(""); }}
              className="px-4 py-2 rounded-md border border-[var(--border)] text-sm"
            >
              취소
            </button>
          </div>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex gap-4 overflow-x-auto pb-4">
          {columns.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.key);
            return (
              <DroppableColumn
                key={col.key}
                column={col}
                tasks={colTasks}
                onDelete={handleDeleteTask}
                onClickTask={setDetailTask}
              />
            );
          })}
        </div>

        <DragOverlay>
          {activeTask ? (
            <div className="bg-white rounded-lg p-3 shadow-lg border-2 border-[var(--primary)] w-72 rotate-2 opacity-90">
              <TaskCardContent task={activeTask} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Task Detail Modal */}
      {detailTask && (
        <TaskDetailModal
          task={detailTask}
          onClose={() => setDetailTask(null)}
          onSave={handleUpdateTask}
          onDelete={handleDeleteTask}
        />
      )}
    </div>
  );
}
