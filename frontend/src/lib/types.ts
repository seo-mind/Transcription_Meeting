// Project
export interface Project {
  id: string;
  name: string;
  description: string | null;
  language: string;
  meeting_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreate {
  name: string;
  description?: string;
  language?: string;
}

// Meeting
export type MeetingStatus =
  | "uploaded"
  | "processing"
  | "transcribed"
  | "summarized"
  | "completed"
  | "failed";

export interface Meeting {
  id: string;
  project_id: string;
  title: string;
  meeting_date: string | null;
  audio_file_name: string | null;
  audio_duration_sec: number | null;
  audio_file_size: number | null;
  status: MeetingStatus;
  error_message: string | null;
  ai_provider: string | null;
  ai_model: string | null;
  sequence_number: number | null;
  created_at: string;
  updated_at: string;
}

// Speaker
export interface Speaker {
  id: string;
  project_id: string;
  label: string;
  display_name: string | null;
}

// Transcript
export interface TranscriptSegment {
  id: string;
  speaker: Speaker | null;
  start_time: number;
  end_time: number;
  text: string;
  confidence: number | null;
  segment_index: number;
}

export interface Transcript {
  meeting_id: string;
  segments: TranscriptSegment[];
  total_duration_sec: number;
  segment_count: number;
}

// Summary
export interface ActionItem {
  assignee: string;
  task: string;
  deadline: string | null;
}

export interface MeetingSummary {
  meeting_id: string;
  provider: string;
  model: string;
  summary: {
    title: string;
    date: string;
    attendees: string[];
    key_points: string[];
    action_items: ActionItem[];
    decisions: string[];
    next_steps: string[];
  };
  generated_at: string;
}

// Task
export type TaskStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "in_review"
  | "done"
  | "cancelled";

export type TaskPriority = "critical" | "high" | "medium" | "low";
export type TaskType = "action_item" | "story" | "bug" | "task" | "epic";

export interface Task {
  id: string;
  project_id: string;
  sprint_id: string | null;
  parent_task_id: string | null;
  source_meeting_id: string | null;
  source_segment_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  task_type: TaskType;
  story_points: number | null;
  assignee: string | null;
  deadline: string | null;
  labels: string[];
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

// Sprint
export type SprintStatus = "planning" | "active" | "completed";

export interface Sprint {
  id: string;
  project_id: string;
  name: string;
  goal: string | null;
  start_date: string | null;
  end_date: string | null;
  status: SprintStatus;
  velocity: number | null;
}

// Calendar
export type EventType =
  | "meeting"
  | "deadline"
  | "sprint_start"
  | "sprint_end"
  | "milestone";

export interface CalendarEvent {
  id: string;
  project_id: string;
  meeting_id: string | null;
  title: string;
  description: string | null;
  start_datetime: string;
  end_datetime: string | null;
  event_type: EventType;
  recurrence_rule: string | null;
}

// Comparison
export interface ComparisonChange {
  topic: string;
  previous: string;
  current: string;
  change_type: "new" | "modified" | "resolved" | "dropped";
}

export interface MeetingComparisonResult {
  comparison_id: string;
  meeting_a: { id: string; title: string; date: string };
  meeting_b: { id: string; title: string; date: string };
  changes: {
    new_topics: string[];
    resolved_items: string[];
    modified_items: ComparisonChange[];
    ongoing_items: string[];
    dropped_items: string[];
  };
  change_summary: string;
}

// Processing
export interface ProcessingStatus {
  meeting_id: string;
  status: MeetingStatus;
  current_step: string | null;
  progress: number;
  step_details: Record<string, { status: string; progress?: number; duration_sec?: number }>;
}

// Pagination
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
  pages: number;
}
