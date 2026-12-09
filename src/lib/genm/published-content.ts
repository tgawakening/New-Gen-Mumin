const LESSON_PREFIX = "__GENM_LESSON__:";
const TASK_PREFIX = "__GENM_TASK__:";

type LessonPayload = {
  topic: string;
  summary: string;
  instructorName?: string | null;
  programmeFocus?: string | null;
  lessonObjective?: string | null;
  homework?: string | null;
  resourceLinks?: string[];
  parentPrompt?: string | null;
  weekLabel?: string | null;
  termId?: string | null;
  contentType?: string | null;
  materials?: string | null;
  attachments?: PublishedAttachment[];
};

type TaskPayload = {
  publishKey?: string | null;
  title: string;
  lessonId?: string | null;
  launchAt?: string | null;
  timezone?: string | null;
  instructions: string;
  instructorName?: string | null;
  programmeFocus?: string | null;
  taskCategory?: string | null;
  resourceLinks?: string[];
  evidenceMode?: string | null;
  weekLabel?: string | null;
  termId?: string | null;
  familyNote?: string | null;
  attachments?: PublishedAttachment[];
};

export type PublishedAttachment = {
  id: string;
  name: string;
  url: string | null;
  mimeType: string | null;
  thumbnailUrl?: string | null;
};

function safeJsonParse<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function buildLessonPayload(payload: LessonPayload) {
  return `${LESSON_PREFIX}${JSON.stringify(payload)}`;
}

export function parseLessonPayload(value: string, fallbackHomework?: string | null) {
  if (!value.startsWith(LESSON_PREFIX)) {
    return {
      topic: "",
      summary: value,
      instructorName: null,
      programmeFocus: null,
      lessonObjective: null,
      homework: fallbackHomework ?? null,
      resourceLinks: [] as string[],
      parentPrompt: null,
      weekLabel: null,
      termId: null,
      contentType: null,
      materials: null,
      attachments: [] as PublishedAttachment[],
    };
  }

  const parsed = safeJsonParse<LessonPayload>(value.slice(LESSON_PREFIX.length));

  if (!parsed) {
    return {
      topic: "",
      summary: value,
      instructorName: null,
      programmeFocus: null,
      lessonObjective: null,
      homework: fallbackHomework ?? null,
      resourceLinks: [] as string[],
      parentPrompt: null,
      weekLabel: null,
      termId: null,
      contentType: null,
      materials: null,
      attachments: [] as PublishedAttachment[],
    };
  }

  return {
    topic: parsed.topic ?? "",
    summary: parsed.summary ?? "",
    instructorName: parsed.instructorName ?? null,
    programmeFocus: parsed.programmeFocus ?? null,
    lessonObjective: parsed.lessonObjective ?? null,
    homework: parsed.homework ?? fallbackHomework ?? null,
    resourceLinks: Array.isArray(parsed.resourceLinks) ? parsed.resourceLinks : [],
    parentPrompt: parsed.parentPrompt ?? null,
    weekLabel: parsed.weekLabel ?? null,
    termId: parsed.termId ?? null,
    contentType: parsed.contentType ?? null,
    materials: parsed.materials ?? null,
    attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
  };
}

export function buildTaskPayload(payload: TaskPayload) {
  return `${TASK_PREFIX}${JSON.stringify(payload)}`;
}

export function parseTaskPayload(value: string | null) {
  if (!value || !value.startsWith(TASK_PREFIX)) {
    return {
      instructions: value,
      publishKey: null as string | null,
      lessonId: null as string | null,
      launchAt: null as string | null,
      timezone: null as string | null,
      instructorName: null as string | null,
      programmeFocus: null as string | null,
      taskCategory: null as string | null,
      resourceLinks: [] as string[],
      evidenceMode: null as string | null,
      weekLabel: null as string | null,
      termId: null as string | null,
      familyNote: null as string | null,
      attachments: [] as PublishedAttachment[],
    };
  }

  const parsed = safeJsonParse<TaskPayload>(value.slice(TASK_PREFIX.length));

  if (!parsed) {
    return {
      instructions: value,
      publishKey: null as string | null,
      lessonId: null as string | null,
      launchAt: null as string | null,
      timezone: null as string | null,
      instructorName: null as string | null,
      programmeFocus: null as string | null,
      taskCategory: null as string | null,
      resourceLinks: [] as string[],
      evidenceMode: null as string | null,
      weekLabel: null as string | null,
      termId: null as string | null,
      familyNote: null as string | null,
      attachments: [] as PublishedAttachment[],
    };
  }

  return {
    instructions: parsed.instructions ?? null,
    publishKey: typeof parsed.publishKey === "string" ? parsed.publishKey : null,
    lessonId: typeof parsed.lessonId === "string" ? parsed.lessonId : null,
    launchAt: typeof parsed.launchAt === "string" && Number.isFinite(Date.parse(parsed.launchAt)) ? parsed.launchAt : null,
    timezone: parsed.timezone ?? null,
    instructorName: parsed.instructorName ?? null,
    programmeFocus: parsed.programmeFocus ?? null,
    taskCategory: parsed.taskCategory ?? null,
    resourceLinks: Array.isArray(parsed.resourceLinks) ? parsed.resourceLinks : [],
    evidenceMode: parsed.evidenceMode ?? null,
    weekLabel: parsed.weekLabel ?? null,
    termId: parsed.termId ?? null,
    familyNote: parsed.familyNote ?? null,
    attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
  };
}
