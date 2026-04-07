import type {
  Project,
  ProjectCreate,
  Meeting,
  Transcript,
  MeetingSummary,
  Task,
  Sprint,
  CalendarEvent,
  ProcessingStatus,
  MeetingComparisonResult,
  PaginatedResponse,
  Speaker,
} from "./types";

const API_BASE = "/api/v1";

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(error.detail || `Request failed: ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

// Projects
export const projectsApi = {
  list: (page = 1, perPage = 20) =>
    request<PaginatedResponse<Project>>(`/projects?page=${page}&per_page=${perPage}`),

  get: (id: string) => request<Project>(`/projects/${id}`),

  create: (data: ProjectCreate) =>
    request<Project>("/projects", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (id: string, data: Partial<ProjectCreate>) =>
    request<Project>(`/projects/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<void>(`/projects/${id}`, { method: "DELETE" }),
};

// Meetings
export const meetingsApi = {
  list: (projectId: string, page = 1, perPage = 50) =>
    request<PaginatedResponse<Meeting>>(`/projects/${projectId}/meetings?page=${page}&per_page=${perPage}`),

  get: (meetingId: string) => request<Meeting>(`/meetings/${meetingId}`),

  upload: async (projectId: string, file: File, title?: string, meetingDate?: string, numSpeakers?: number) => {
    const formData = new FormData();
    formData.append("file", file);
    if (title) formData.append("title", title);
    if (meetingDate) formData.append("meeting_date", meetingDate);
    formData.append("num_speakers", String(numSpeakers || 2));

    const res = await fetch(`${API_BASE}/projects/${projectId}/meetings/upload`, {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(error.detail || "Upload failed");
    }

    return res.json() as Promise<{ meeting_id: string; status: string; job_id: string }>;
  },

  update: (meetingId: string, data: { title?: string }) =>
    request<Meeting>(`/meetings/${meetingId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  delete: (meetingId: string) =>
    request<void>(`/meetings/${meetingId}`, { method: "DELETE" }),

  getStatus: (meetingId: string) =>
    request<ProcessingStatus>(`/meetings/${meetingId}/status`),

  getTranscript: (meetingId: string, page = 1, perPage = 1000) =>
    request<Transcript & { page: number; per_page: number; pages: number }>(
      `/meetings/${meetingId}/transcript?page=${page}&per_page=${perPage}`
    ),

  getSummary: (meetingId: string) =>
    request<MeetingSummary>(`/meetings/${meetingId}/summary`),

  regenerateSummary: (meetingId: string, provider: string, model: string) =>
    request<{ job_id: string }>(`/meetings/${meetingId}/summary/regenerate`, {
      method: "POST",
      body: JSON.stringify({ provider, model }),
    }),

  retrySummary: (meetingId: string) =>
    request<{ meeting_id: string; status: string; message: string }>(
      `/meetings/${meetingId}/summary/retry`,
      { method: "POST" }
    ),

  saveManualSummary: (meetingId: string, text: string) =>
    request<MeetingSummary>(`/meetings/${meetingId}/summary/manual`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  compare: (meetingId: string, compareWithId: string) =>
    request<MeetingComparisonResult>(`/meetings/${meetingId}/compare`, {
      method: "POST",
      body: JSON.stringify({ compare_with_meeting_id: compareWithId }),
    }),

  updateSegmentSpeaker: (segmentId: string, speakerId: string | null) =>
    request<{ id: string; speaker: Speaker | null }>(`/segments/${segmentId}/speaker`, {
      method: "PUT",
      body: JSON.stringify({ speaker_id: speakerId }),
    }),

  mergeSegments: (segmentIds: string[]) =>
    request<{ merged: TranscriptSegment; deleted_ids: string[]; undo: unknown[] }>("/segments/merge", {
      method: "POST",
      body: JSON.stringify({ segment_ids: segmentIds }),
    }),

  undoMerge: (segments: unknown[]) =>
    request<{ segments: TranscriptSegment[] }>("/segments/undo-merge", {
      method: "POST",
      body: JSON.stringify({ segments }),
    }),

  getAudioUrl: (meetingId: string) => `${API_BASE}/meetings/${meetingId}/audio`,
};

// Tasks
export const tasksApi = {
  list: (projectId: string, params?: Record<string, string>) => {
    const query = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<PaginatedResponse<Task>>(`/projects/${projectId}/tasks${query}`);
  },

  create: (projectId: string, data: Partial<Task>) =>
    request<Task>(`/projects/${projectId}/tasks`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (taskId: string, data: Partial<Task>) =>
    request<Task>(`/tasks/${taskId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  delete: (taskId: string) =>
    request<void>(`/tasks/${taskId}`, { method: "DELETE" }),
};

// Sprints
export const sprintsApi = {
  list: (projectId: string) =>
    request<Sprint[]>(`/projects/${projectId}/sprints`),

  create: (projectId: string, data: Partial<Sprint>) =>
    request<Sprint>(`/projects/${projectId}/sprints`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (sprintId: string, data: Partial<Sprint>) =>
    request<Sprint>(`/sprints/${sprintId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  getBurndown: (sprintId: string) =>
    request<{ dates: string[]; ideal: number[]; actual: number[] }>(
      `/sprints/${sprintId}/burndown`
    ),
};

// Calendar
export const calendarApi = {
  list: (projectId: string, month?: string) => {
    const query = month ? `?month=${month}` : "";
    return request<CalendarEvent[]>(`/projects/${projectId}/calendar${query}`);
  },

  create: (projectId: string, data: Partial<CalendarEvent>) =>
    request<CalendarEvent>(`/projects/${projectId}/calendar`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (eventId: string, data: Partial<CalendarEvent>) =>
    request<CalendarEvent>(`/calendar/${eventId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  delete: (eventId: string) =>
    request<void>(`/calendar/${eventId}`, { method: "DELETE" }),
};

// Search
export const searchApi = {
  search: (query: string, projectId?: string) => {
    const params = new URLSearchParams({ q: query });
    if (projectId) params.set("project_id", projectId);
    return request<{
      meetings: Meeting[];
      segments: (Transcript["segments"][0] & { meeting_id: string; meeting_title: string })[];
      tasks: Task[];
    }>(`/search?${params}`);
  },
};

// Speakers
export const speakersApi = {
  list: (projectId: string) =>
    request<{ id: string; label: string; display_name: string | null }[]>(
      `/projects/${projectId}/speakers`
    ),

  listByMeeting: (meetingId: string, includeUnassigned = false) =>
    request<{ id: string; label: string; display_name: string | null }[]>(
      `/meetings/${meetingId}/speakers${includeUnassigned ? "?include_unassigned=true" : ""}`
    ),

  create: (projectId: string, displayName: string, meetingId?: string) =>
    request<{ id: string; label: string; display_name: string | null }>(
      `/projects/${projectId}/speakers`,
      {
        method: "POST",
        body: JSON.stringify({ display_name: displayName, meeting_id: meetingId }),
      }
    ),

  update: (speakerId: string, displayName: string) =>
    request<void>(`/speakers/${speakerId}`, {
      method: "PUT",
      body: JSON.stringify({ display_name: displayName }),
    }),

  updateForMeeting: (meetingId: string, speakerId: string, displayName: string) =>
    request<{ id: string; label: string; display_name: string }>(
      `/meetings/${meetingId}/speakers/${speakerId}`,
      {
        method: "PUT",
        body: JSON.stringify({ display_name: displayName }),
      }
    ),

  delete: (speakerId: string) =>
    request<void>(`/speakers/${speakerId}`, { method: "DELETE" }),

  merge: (sourceId: string, targetId: string) =>
    request<void>("/speakers/merge", {
      method: "POST",
      body: JSON.stringify({ source_speaker_id: sourceId, target_speaker_id: targetId }),
    }),
};

// Settings
export const settingsApi = {
  get: () => request<Record<string, string>>("/settings"),

  update: (data: Record<string, string>) =>
    request<{ updated: string[] }>("/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  testConnection: (provider: string) =>
    request<{ success: boolean; message: string }>("/settings/test-connection", {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),
};
