"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "next/navigation";
import { projectsApi, meetingsApi, tasksApi } from "@/lib/api";
import type { Project, Meeting, Task } from "@/lib/types";

function getDaysInMonth(year: number, month: number): Date[] {
  const days: Date[] = [];
  const date = new Date(year, month, 1);
  while (date.getMonth() === month) {
    days.push(new Date(date));
    date.setDate(date.getDate() + 1);
  }
  return days;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatDateStr(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

type FilterKey = "meeting" | "deadline" | "overdue" | "done";

const filterConfig: { key: FilterKey; label: string; color: string; activeColor: string }[] = [
  { key: "meeting", label: "회의", color: "bg-blue-100", activeColor: "bg-blue-200 ring-2 ring-blue-400" },
  { key: "deadline", label: "기한", color: "bg-orange-100", activeColor: "bg-orange-200 ring-2 ring-orange-400" },
  { key: "overdue", label: "기한 초과", color: "bg-red-100", activeColor: "bg-red-200 ring-2 ring-red-400" },
  { key: "done", label: "완료", color: "bg-green-100", activeColor: "bg-green-200 ring-2 ring-green-400" },
];

export default function CalendarPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());

  // Drag state
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dropTargetDate, setDropTargetDate] = useState<string | null>(null);

  // All filters ON by default
  const [filters, setFilters] = useState<Record<FilterKey, boolean>>({
    meeting: true,
    deadline: true,
    overdue: true,
    done: true,
  });

  const toggleFilter = (key: FilterKey) => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [proj, meetRes, taskRes] = await Promise.all([
          projectsApi.get(projectId),
          meetingsApi.list(projectId),
          tasksApi.list(projectId, {}),
        ]);
        setProject(proj);
        setMeetings(meetRes.items);
        setTasks(taskRes.items);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [projectId]);

  const days = getDaysInMonth(year, month);
  const firstDayOfWeek = days[0].getDay();
  const weekDays = ["일", "월", "화", "수", "목", "금", "토"];

  const prevMonth = () => {
    if (month === 0) { setYear(year - 1); setMonth(11); }
    else setMonth(month - 1);
  };

  const nextMonth = () => {
    if (month === 11) { setYear(year + 1); setMonth(0); }
    else setMonth(month + 1);
  };

  const getMeetingsForDay = (day: Date) =>
    meetings.filter((m) => m.meeting_date && isSameDay(new Date(m.meeting_date), day));

  const getTasksForDay = (day: Date) =>
    tasks.filter((t) => t.deadline && isSameDay(new Date(t.deadline), day));

  const getTaskCategory = (t: Task): FilterKey => {
    const isDone = t.status === "done" || t.status === "cancelled";
    if (isDone) return "done";
    if (t.deadline && new Date(t.deadline) < today) return "overdue";
    return "deadline";
  };

  // --- Drag & Drop handlers ---
  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    setDraggingTaskId(taskId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", taskId);
    // Make ghost semi-transparent
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = "0.5";
    }
  };

  const handleDragEnd = (e: React.DragEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = "1";
    }
    setDraggingTaskId(null);
    setDropTargetDate(null);
  };

  const handleDragOver = (e: React.DragEvent, dateStr: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTargetDate(dateStr);
  };

  const handleDragLeave = (e: React.DragEvent, dateStr: string) => {
    // Only clear if actually leaving this cell (not entering a child)
    const related = e.relatedTarget as HTMLElement | null;
    const current = e.currentTarget as HTMLElement;
    if (!related || !current.contains(related)) {
      if (dropTargetDate === dateStr) setDropTargetDate(null);
    }
  };

  const handleDrop = async (e: React.DragEvent, targetDate: Date) => {
    e.preventDefault();
    setDropTargetDate(null);

    const taskId = e.dataTransfer.getData("text/plain");
    if (!taskId) return;

    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    const newDeadline = formatDateStr(targetDate);

    // Skip if same date
    if (task.deadline && isSameDay(new Date(task.deadline), targetDate)) {
      setDraggingTaskId(null);
      return;
    }

    // Optimistic update
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, deadline: newDeadline } : t))
    );
    setDraggingTaskId(null);

    // Persist
    try {
      await tasksApi.update(taskId, { deadline: newDeadline } as Partial<Task>);
    } catch (err) {
      console.error("Failed to update deadline:", err);
      // Revert
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, deadline: task.deadline } : t))
      );
    }
  };

  if (loading) {
    return <div className="p-8 text-[var(--muted-foreground)]">불러오는 중...</div>;
  }

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="mb-2">
        <a href={`/projects/${projectId}`} className="text-sm text-[var(--primary)] hover:underline">
          &larr; 프로젝트
        </a>
      </div>

      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{project?.name} - 캘린더</h1>
        <a
          href={`/projects/${projectId}/board`}
          className="px-4 py-2 rounded-lg border border-[var(--border)] hover:bg-[var(--accent)] transition text-sm"
        >
          보드
        </a>
      </div>

      <div className="flex items-center justify-between mb-4">
        <button onClick={prevMonth} className="px-3 py-1 rounded border border-[var(--border)] hover:bg-[var(--accent)]">
          &larr;
        </button>
        <h2 className="text-lg font-semibold">
          {year}년 {month + 1}월
        </h2>
        <button onClick={nextMonth} className="px-3 py-1 rounded border border-[var(--border)] hover:bg-[var(--accent)]">
          &rarr;
        </button>
      </div>

      <div className="grid grid-cols-7 border border-[var(--border)] rounded-lg overflow-hidden">
        {weekDays.map((d) => (
          <div key={d} className="text-center text-sm font-medium py-2 bg-[var(--muted)] border-b border-[var(--border)]">
            {d}
          </div>
        ))}

        {/* Empty cells before first day */}
        {Array.from({ length: firstDayOfWeek }).map((_, i) => {
          const emptyDateStr = `empty-${i}`;
          return (
            <div
              key={emptyDateStr}
              className="min-h-[100px] border-b border-r border-[var(--border)] bg-[var(--muted)]"
              onDragOver={(e) => { e.preventDefault(); }}
            />
          );
        })}

        {days.map((day) => {
          const dayMeetings = getMeetingsForDay(day);
          const dayTasks = getTasksForDay(day);
          const isToday = isSameDay(day, today);
          const dateStr = formatDateStr(day);
          const isDropTarget = draggingTaskId && dropTargetDate === dateStr;

          return (
            <div
              key={day.toISOString()}
              className={`min-h-[100px] p-1 border-b border-r border-[var(--border)] transition-colors ${
                isToday ? "bg-blue-50" : ""
              } ${isDropTarget ? "!bg-blue-100 ring-2 ring-inset ring-[var(--primary)]" : ""}`}
              onDragOver={(e) => handleDragOver(e, dateStr)}
              onDragLeave={(e) => handleDragLeave(e, dateStr)}
              onDrop={(e) => handleDrop(e, day)}
            >
              <div className={`text-xs font-medium mb-1 ${isToday ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"}`}>
                {day.getDate()}
              </div>
              <div className="space-y-0.5">
                {/* Meetings (not draggable) */}
                {filters.meeting && dayMeetings.map((m) => (
                  <a
                    key={m.id}
                    href={`/projects/${projectId}/meetings/${m.id}`}
                    className="block text-xs px-1 py-0.5 rounded bg-blue-100 text-blue-700 truncate hover:bg-blue-200"
                    title={m.title}
                  >
                    {m.title}
                  </a>
                ))}
                {/* Tasks (draggable) */}
                {dayTasks.map((t) => {
                  const category = getTaskCategory(t);
                  if (!filters[category]) return null;

                  const isDone = category === "done";
                  const isOverdue = category === "overdue";
                  const isSoon = !isDone && !isOverdue && t.deadline && (() => {
                    const dl = new Date(t.deadline!);
                    const diff = Math.ceil((dl.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                    return diff <= 3;
                  })();
                  const isDragging = draggingTaskId === t.id;

                  return (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, t.id)}
                      onDragEnd={handleDragEnd}
                      className={`text-xs px-1 py-0.5 rounded truncate cursor-grab active:cursor-grabbing select-none ${
                        isDragging ? "opacity-50" : "hover:opacity-80"
                      } ${
                        isDone
                          ? "bg-green-100 text-green-700 line-through"
                          : isOverdue
                            ? "bg-red-100 text-red-700 font-medium"
                            : isSoon
                              ? "bg-orange-100 text-orange-700 font-medium"
                              : "bg-orange-100 text-orange-700"
                      }`}
                      title={`${t.title}${t.assignee ? ` (${t.assignee})` : ""}${isOverdue ? " - 기한 초과!" : ""} — 드래그하여 날짜 변경`}
                    >
                      {t.title}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter toggles */}
      <div className="mt-4 flex items-center gap-2 text-xs">
        {filterConfig.map((f) => (
          <button
            key={f.key}
            onClick={() => toggleFilter(f.key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition select-none ${
              filters[f.key]
                ? `${f.activeColor} border-transparent text-gray-800`
                : "bg-[var(--background)] border-[var(--border)] text-[var(--muted-foreground)] opacity-50"
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${f.color} ${!filters[f.key] ? "opacity-40" : ""}`} />
            {f.label}
          </button>
        ))}
        <span className="ml-2 text-[var(--muted-foreground)]">
          | 태스크를 드래그하여 날짜를 변경할 수 있습니다
        </span>
      </div>
    </div>
  );
}
