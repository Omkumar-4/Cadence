import { useEffect, useState } from 'react';
import { Check, Play, Trash2, X } from 'lucide-react';
import type {
  EventCategory,
  EventPriority,
  EventStatus,
  ScheduleEvent,
  ScheduleEventInput,
} from '../types/scheduler';
import {
  CONSTRAINTS,
  EVENT_CATEGORIES,
  EVENT_PRIORITIES,
  REMINDER_OPTIONS,
} from '../types/scheduler';
import { formatDuration, timeToMinutes } from '../lib/scheduleUtils';

interface EventModalProps {
  isOpen: boolean;
  initialEvent: ScheduleEvent | null;
  defaultDate: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  defaultReminderMinutes: number;
  onClose: () => void;
  onSave: (input: ScheduleEventInput, existingId?: string) => Promise<void>;
  onDelete: (eventId: string) => Promise<void>;
  onStartFocus: (event: ScheduleEvent) => void;
}

export function EventModal({
  isOpen,
  initialEvent,
  defaultDate,
  defaultStartTime = '10:00',
  defaultEndTime = '11:00',
  defaultReminderMinutes,
  onClose,
  onSave,
  onDelete,
  onStartFocus,
}: EventModalProps) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState(defaultStartTime);
  const [endTime, setEndTime] = useState(defaultEndTime);
  const [category, setCategory] = useState<EventCategory>('Deep Work');
  const [priority, setPriority] = useState<EventPriority>('medium');
  const [status, setStatus] = useState<EventStatus>('scheduled');
  const [reminderMinutes, setReminderMinutes] = useState<number>(defaultReminderMinutes);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialEvent) {
      setTitle(initialEvent.title);
      setDate(initialEvent.date);
      setStartTime(initialEvent.startTime);
      setEndTime(initialEvent.endTime);
      setCategory(initialEvent.category);
      setPriority(initialEvent.priority);
      setStatus(initialEvent.status);
      setReminderMinutes(initialEvent.reminderMinutes);
      setNotes(initialEvent.notes || '');
    } else {
      setTitle('');
      setDate(defaultDate);
      setStartTime(defaultStartTime);
      setEndTime(defaultEndTime);
      setCategory('Deep Work');
      setPriority('medium');
      setStatus('scheduled');
      setReminderMinutes(defaultReminderMinutes);
      setNotes('');
    }
  }, [isOpen, initialEvent, defaultDate, defaultStartTime, defaultEndTime, defaultReminderMinutes]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Please enter a title for this work block.');
      return;
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      setError('End time must be after start time.');
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          date,
          startTime,
          endTime,
          category,
          priority,
          status,
          notes: notes.trim(),
          reminderMinutes,
          createdBy: initialEvent?.createdBy ?? 'user',
        },
        initialEvent?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save work block.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialEvent) return;
    setSaving(true);
    try {
      await onDelete(initialEvent.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete work block.');
    } finally {
      setSaving(false);
    }
  };

  const durationLabel =
    timeToMinutes(endTime) > timeToMinutes(startTime) ? formatDuration(startTime, endTime) : 'Invalid range';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#121720] border border-white/10 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-base font-semibold text-[#F1F5F9] truncate">
              {initialEvent ? 'Edit work block' : 'New work block'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#94A3B8] shrink-0">
              {durationLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="event-title" className="block text-xs font-medium text-[#94A3B8]">
              Title
            </label>
            <input
              id="event-title"
              type="text"
              autoFocus
              maxLength={CONSTRAINTS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Ship API auth specs"
              className="w-full h-10 px-3.5 rounded-lg bg-[#0D1117] border border-white/10 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#7C8CFF] focus:outline-none transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="event-date" className="block text-xs font-medium text-[#94A3B8]">
                Date
              </label>
              <input
                id="event-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#0D1117] border border-white/10 text-sm font-mono tabular-nums text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="event-start" className="block text-xs font-medium text-[#94A3B8]">
                Start
              </label>
              <input
                id="event-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#0D1117] border border-white/10 text-sm font-mono tabular-nums text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="event-end" className="block text-xs font-medium text-[#94A3B8]">
                End
              </label>
              <input
                id="event-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#0D1117] border border-white/10 text-sm font-mono tabular-nums text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#94A3B8]">Category</span>
            <div className="flex flex-wrap gap-1.5 p-1 bg-[#0D1117] rounded-lg border border-white/8">
              {EVENT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`flex-1 min-w-fit px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    category === cat
                      ? 'bg-[#1C2536] text-[#F1F5F9] border border-white/12'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#94A3B8]">Priority</span>
              <div className="flex gap-1 p-1 bg-[#0D1117] rounded-lg border border-white/8">
                {EVENT_PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`flex-1 py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                      priority === p
                        ? p === 'high'
                          ? 'bg-[#D97706]/20 text-[#FDE68A]'
                          : 'bg-[#1C2536] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="event-reminder" className="block text-xs font-medium text-[#94A3B8]">
                Reminder alert
              </label>
              <select
                id="event-reminder"
                value={reminderMinutes}
                onChange={(e) => setReminderMinutes(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg bg-[#0D1117] border border-white/10 text-xs text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="event-notes" className="block text-xs font-medium text-[#94A3B8]">
              Notes
            </label>
            <textarea
              id="event-notes"
              rows={2}
              maxLength={CONSTRAINTS.NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context, checklist, or meeting link"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D1117] border border-white/10 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#7C8CFF] focus:outline-none resize-none"
            />
          </div>

          {error && (
            <div className="text-xs text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/28 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
            <div className="flex items-center gap-2">
              {initialEvent && (
                <>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="h-9 px-3 rounded-lg text-xs font-medium text-[#FCA5A5] hover:bg-[#DC2626]/12 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setStatus((prev) => (prev === 'completed' ? 'scheduled' : 'completed'))
                    }
                    className="h-9 px-3 rounded-lg text-xs font-medium text-[#CBD5E1] hover:bg-white/6 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {status === 'completed' ? 'Reopen' : 'Mark done'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartFocus(initialEvent);
                      onClose();
                    }}
                    className="h-9 px-3 rounded-lg text-xs font-medium text-[#B5BEFF] hover:bg-[#7C8CFF]/12 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Focus
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] disabled:opacity-60 text-[#090C10] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {saving ? 'Saving...' : initialEvent ? 'Save changes' : 'Add block'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
