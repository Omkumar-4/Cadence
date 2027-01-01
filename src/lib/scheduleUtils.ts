import { format, addDays, startOfWeek, parseISO } from 'date-fns';
import type {
  EventCategory,
  EventPriority,
  EventStatus,
  ScheduleEvent,
  ScheduleEventInput,
} from '../types/scheduler';
import { CONSTRAINTS, EVENT_CATEGORIES, EVENT_PRIORITIES } from '../types/scheduler';

export function todayIsoDate(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

export function formatTimeDisplay(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDuration(startTime: string, endTime: string): string {
  const diff = Math.max(0, timeToMinutes(endTime) - timeToMinutes(startTime));
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs && mins) return `${hrs}h ${mins}m`;
  if (hrs) return `${hrs}h`;
  return `${mins}m`;
}

export function formatEventDateLabel(isoDate: string): string {
  const today = todayIsoDate();
  const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
  if (isoDate === today) return 'Today';
  if (isoDate === tomorrow) return 'Tomorrow';
  try {
    return format(parseISO(isoDate), 'EEE, MMM d');
  } catch {
    return isoDate;
  }
}

export function getWeekDates(anchorIsoDate: string): string[] {
  const base = parseISO(anchorIsoDate);
  const monday = startOfWeek(base, { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, i) => format(addDays(monday, i), 'yyyy-MM-dd'));
}

export function eventsOverlap(a: Pick<ScheduleEvent, 'date' | 'startTime' | 'endTime'>, b: Pick<ScheduleEvent, 'date' | 'startTime' | 'endTime'>): boolean {
  if (a.date !== b.date) return false;
  const aStart = timeToMinutes(a.startTime);
  const aEnd = timeToMinutes(a.endTime);
  const bStart = timeToMinutes(b.startTime);
  const bEnd = timeToMinutes(b.endTime);
  return aStart < bEnd && bStart < aEnd;
}

export function findConflictsForDate(events: ScheduleEvent[], date: string): Set<string> {
  const dayEvents = events.filter((e) => e.date === date && e.status !== 'completed');
  const conflictIds = new Set<string>();
  for (let i = 0; i < dayEvents.length; i++) {
    for (let j = i + 1; j < dayEvents.length; j++) {
      if (eventsOverlap(dayEvents[i], dayEvents[j])) {
        conflictIds.add(dayEvents[i].id);
        conflictIds.add(dayEvents[j].id);
      }
    }
  }
  return conflictIds;
}

export function findFreeSlotsForDate(
  events: ScheduleEvent[],
  date: string,
  durationMinutes: number,
  workStart = '09:00',
  workEnd = '18:00'
): Array<{ startTime: string; endTime: string }> {
  const needed = Math.max(15, Math.min(240, durationMinutes || 60));
  const startMin = timeToMinutes(workStart);
  const endMin = timeToMinutes(workEnd);
  const occupied = events
    .filter((e) => e.date === date && e.status !== 'completed')
    .map((e) => ({ s: timeToMinutes(e.startTime), e: timeToMinutes(e.endTime) }))
    .sort((a, b) => a.s - b.s);

  const slots: Array<{ startTime: string; endTime: string }> = [];
  let cursor = startMin;

  for (const block of occupied) {
    if (block.e <= cursor) continue;
    if (block.s - cursor >= needed) {
      slots.push({
        startTime: minutesToTime(cursor),
        endTime: minutesToTime(Math.min(block.s, cursor + needed)),
      });
    }
    cursor = Math.max(cursor, block.e);
    if (cursor >= endMin) break;
  }

  if (endMin - cursor >= needed) {
    slots.push({
      startTime: minutesToTime(cursor),
      endTime: minutesToTime(cursor + needed),
    });
  }
  return slots.slice(0, 6);
}

/** Build a compact, token-efficient snapshot for the AI PA context. */
export function buildScheduleSummary(events: ScheduleEvent[]): string {
  const sorted = [...events].sort((a, b) =>
    `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
  );
  if (sorted.length === 0) return '(No work blocks scheduled yet.)';
  return sorted
    .slice(0, 60)
    .map(
      (e) =>
        `[id=${e.id}] ${e.date} ${e.startTime}-${e.endTime} | "${e.title}" | ${e.category} | priority:${e.priority} | status:${e.status} | reminder:${e.reminderMinutes}m`
    )
    .join('\n');
}

export function sanitizeCategory(raw: unknown): EventCategory {
  if (typeof raw === 'string') {
    const match = EVENT_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'Deep Work';
}

export function sanitizePriority(raw: unknown): EventPriority {
  if (typeof raw === 'string') {
    const match = EVENT_PRIORITIES.find((p) => p.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'medium';
}

export function sanitizeStatus(raw: unknown): EventStatus {
  if (raw === 'completed' || raw === 'missed' || raw === 'scheduled') return raw;
  return 'scheduled';
}

export function validateEventInput(input: ScheduleEventInput): { valid: boolean; error?: string; sanitized: ScheduleEventInput } {
  const title = input.title.trim().slice(0, CONSTRAINTS.TITLE_MAX);
  if (!title) {
    return { valid: false, error: 'Please enter a title for the work block.', sanitized: input };
  }
  if (!CONSTRAINTS.DATE_PATTERN.test(input.date)) {
    return { valid: false, error: 'Date must be in YYYY-MM-DD format.', sanitized: input };
  }
  if (!CONSTRAINTS.TIME_PATTERN.test(input.startTime) || !CONSTRAINTS.TIME_PATTERN.test(input.endTime)) {
    return { valid: false, error: 'Times must be in HH:mm format.', sanitized: input };
  }
  if (timeToMinutes(input.endTime) <= timeToMinutes(input.startTime)) {
    return { valid: false, error: 'End time must be after start time.', sanitized: input };
  }
  const reminder = Number.isFinite(input.reminderMinutes)
    ? Math.max(-1, Math.min(180, Math.round(input.reminderMinutes)))
    : 10;

  return {
    valid: true,
    sanitized: {
      title,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      category: sanitizeCategory(input.category),
      priority: sanitizePriority(input.priority),
      status: sanitizeStatus(input.status),
      notes: (input.notes ?? '').trim().slice(0, CONSTRAINTS.NOTES_MAX),
      reminderMinutes: reminder,
      createdBy: input.createdBy === 'pa' ? 'pa' : 'user',
    },
  };
}

export function getCategoryStyles(category: EventCategory): {
  bg: string;
  border: string;
  text: string;
  dot: string;
} {
  switch (category) {
    case 'Deep Work':
      return {
        bg: 'bg-[#7C8CFF]/12',
        border: 'border-[#7C8CFF]/30',
        text: 'text-[#B5BEFF]',
        dot: 'bg-[#7C8CFF]',
      };
    case 'Meeting':
      return {
        bg: 'bg-[#38BDF8]/10',
        border: 'border-[#38BDF8]/25',
        text: 'text-[#BAE6FD]',
        dot: 'bg-[#38BDF8]',
      };
    case 'Admin':
      return {
        bg: 'bg-[#D97706]/10',
        border: 'border-[#D97706]/28',
        text: 'text-[#FDE68A]',
        dot: 'bg-[#D97706]',
      };
    case 'Personal':
      return {
        bg: 'bg-[#16A34A]/10',
        border: 'border-[#16A34A]/28',
        text: 'text-[#BBF7D0]',
        dot: 'bg-[#16A34A]',
      };
    case 'Break':
      return {
        bg: 'bg-[#94A3B8]/10',
        border: 'border-[#94A3B8]/25',
        text: 'text-[#CBD5E1]',
        dot: 'bg-[#94A3B8]',
      };
  }
}

export function getEventStartTimestamp(event: Pick<ScheduleEvent, 'date' | 'startTime'>): number {
  const [y, m, d] = event.date.split('-').map(Number);
  const [hh, mm] = event.startTime.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

export function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
