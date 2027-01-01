export type EventCategory = 'Deep Work' | 'Meeting' | 'Admin' | 'Personal' | 'Break';
export type EventPriority = 'low' | 'medium' | 'high';
export type EventStatus = 'scheduled' | 'completed' | 'missed';
export type EventOrigin = 'user' | 'pa';
export type MessageRole = 'user' | 'assistant';
export type MessageSource = 'voice' | 'text' | 'voice-note';
export type ChimeTone = 'glass' | 'bell' | 'pulse';
export type PaVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
export type CalendarView = 'today' | 'week' | 'upcoming' | 'reminders';

export const EVENT_CATEGORIES: EventCategory[] = [
  'Deep Work',
  'Meeting',
  'Admin',
  'Personal',
  'Break',
];

export const EVENT_PRIORITIES: EventPriority[] = ['low', 'medium', 'high'];

export const REMINDER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: -1, label: 'No alert' },
  { value: 0, label: 'At start time' },
  { value: 5, label: '5 min before' },
  { value: 10, label: '10 min before' },
  { value: 15, label: '15 min before' },
  { value: 30, label: '30 min before' },
];

export const PA_VOICE_OPTIONS: Array<{ value: PaVoiceName; label: string; style: string }> = [
  { value: 'Zephyr', label: 'Zephyr', style: 'Calm & composed' },
  { value: 'Kore', label: 'Kore', style: 'Clear & executive' },
  { value: 'Puck', label: 'Puck', style: 'Warm & energetic' },
  { value: 'Charon', label: 'Charon', style: 'Deep & steady' },
  { value: 'Fenrir', label: 'Fenrir', style: 'Crisp & direct' },
];

// Blueprint validation constants (mirrored verbatim in firestore.rules)
export const CONSTRAINTS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  TIME_PATTERN: /^\d{2}:\d{2}$/,
  TITLE_MAX: 120,
  NOTES_MAX: 1000,
  MESSAGE_MAX: 4000,
  ACTION_SUMMARY_MAX: 500,
  DISPLAY_NAME_MAX: 80,
  TIMEZONE_MAX: 64,
  SNOOZE_MAX: 40,
  NOTIFIED_KEY_MAX: 64,
} as const;

export interface ScheduleEvent {
  id: string;
  ownerId: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  category: EventCategory;
  priority: EventPriority;
  status: EventStatus;
  notes: string;
  reminderMinutes: number; // -1 disabled, else 0..180
  snoozedUntil?: string;
  notifiedKey?: string;
  createdBy: EventOrigin;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScheduleEventInput {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  category: EventCategory;
  priority: EventPriority;
  status: EventStatus;
  notes: string;
  reminderMinutes: number;
  createdBy?: EventOrigin;
}

export interface PaActionReceipt {
  id: string;
  type: 'create' | 'update' | 'delete' | 'batch_clear';
  summary: string;
  eventId?: string;
  eventTitle?: string;
  before?: ScheduleEvent | null;
  after?: ScheduleEvent | null;
  undone?: boolean;
  timestamp: string;
}

export interface PaMessage {
  id: string;
  ownerId: string;
  role: MessageRole;
  text: string;
  source: MessageSource;
  actionCount?: number;
  actionSummary?: string;
  createdAt?: unknown;
  localTimestamp?: string;
}

export interface UserSettings {
  ownerId: string;
  displayName: string;
  timezone: string;
  workingHoursStart: string;
  workingHoursEnd: string;
  defaultReminderMinutes: number;
  browserNotificationsEnabled: boolean;
  soundEnabled: boolean;
  chimeTone: ChimeTone;
  autoSpeakReplies: boolean;
  paVoiceName: PaVoiceName;
  updatedAt?: unknown;
}

export interface ActiveAlert {
  event: ScheduleEvent;
  label: string;
  triggeredAt: number;
  isSnooze?: boolean;
}

export interface FocusSession {
  eventId: string;
  title: string;
  category: EventCategory;
  startedAt: number;
  endsAt: number;
  paused: boolean;
  remainingMsWhenPaused?: number;
}

export interface PaToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}
