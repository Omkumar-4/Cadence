import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Play, Plus } from 'lucide-react';
import type { ScheduleEvent } from '../types/scheduler';
import {
  findConflictsForDate,
  formatDuration,
  formatTimeDisplay,
  getCategoryStyles,
  minutesToTime,
  timeToMinutes,
  todayIsoDate,
} from '../lib/scheduleUtils';

const START_HOUR = 6;
const END_HOUR = 23;
const HOUR_HEIGHT = 68;
const TOTAL_HEIGHT = (END_HOUR - START_HOUR + 1) * HOUR_HEIGHT;

interface TimelineViewProps {
  date: string;
  events: ScheduleEvent[];
  loading: boolean;
  highlightedIds: Set<string>;
  onSlotClick: (date: string, startTime: string, endTime: string) => void;
  onEventClick: (event: ScheduleEvent) => void;
  onToggleComplete: (event: ScheduleEvent) => void;
  onStartFocus: (event: ScheduleEvent) => void;
  onMoveOrResize: (eventId: string, startTime: string, endTime: string) => Promise<void>;
  onOpenVoicePa: () => void;
}

interface DragState {
  eventId: string;
  mode: 'move' | 'resize';
  originY: number;
  origStartMin: number;
  origEndMin: number;
  previewStartMin: number;
  previewEndMin: number;
}

export function TimelineView({
  date,
  events,
  loading,
  highlightedIds,
  onSlotClick,
  onEventClick,
  onToggleComplete,
  onStartFocus,
  onMoveOrResize,
  onOpenVoicePa,
}: TimelineViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragMovedRef = useRef(false);

  const isToday = date === todayIsoDate();

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      setNowMinutes(now.getHours() * 60 + now.getMinutes());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Scroll smoothly near working hours on initial render
  useEffect(() => {
    if (!scrollContainerRef.current) return;
    const targetHour = isToday ? Math.max(START_HOUR, new Date().getHours() - 1) : 8;
    scrollContainerRef.current.scrollTop = (targetHour - START_HOUR) * HOUR_HEIGHT;
  }, [date, isToday]);

  const dayEvents = useMemo(
    () =>
      events
        .filter((e) => e.date === date)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [events, date]
  );

  const conflicts = useMemo(() => findConflictsForDate(events, date), [events, date]);

  // Compute side-by-side layout columns for overlapping blocks
  const positioned = useMemo(() => {
    const active = dayEvents.map((ev) => {
      const s = drag?.eventId === ev.id ? drag.previewStartMin : timeToMinutes(ev.startTime);
      const e = drag?.eventId === ev.id ? drag.previewEndMin : timeToMinutes(ev.endTime);
      return { ev, startMin: s, endMin: e, col: 0, totalCols: 1 };
    });

    for (let i = 0; i < active.length; i++) {
      const group: typeof active = [active[i]];
      for (let j = 0; j < active.length; j++) {
        if (i === j) continue;
        if (active[i].startMin < active[j].endMin && active[j].startMin < active[i].endMin) {
          group.push(active[j]);
        }
      }
      group.sort((a, b) => a.startMin - b.startMin || a.ev.id.localeCompare(b.ev.id));
      const colIndex = group.indexOf(active[i]);
      active[i].col = colIndex;
      active[i].totalCols = group.length;
    }
    return active;
  }, [dayEvents, drag]);

  useEffect(() => {
    if (!drag) return;
    const handleMove = (e: PointerEvent) => {
      const deltaPx = e.clientY - drag.originY;
      if (Math.abs(deltaPx) > 4) dragMovedRef.current = true;
      const deltaMin = Math.round(((deltaPx / HOUR_HEIGHT) * 60) / 15) * 15;
      const minBound = START_HOUR * 60;
      const maxBound = (END_HOUR + 1) * 60;

      if (drag.mode === 'move') {
        const dur = drag.origEndMin - drag.origStartMin;
        const nextStart = Math.max(minBound, Math.min(maxBound - dur, drag.origStartMin + deltaMin));
        setDrag((prev) =>
          prev ? { ...prev, previewStartMin: nextStart, previewEndMin: nextStart + dur } : null
        );
      } else {
        const nextEnd = Math.max(
          drag.origStartMin + 15,
          Math.min(maxBound, drag.origEndMin + deltaMin)
        );
        setDrag((prev) => (prev ? { ...prev, previewEndMin: nextEnd } : null));
      }
    };

    const handleUp = () => {
      const current = drag;
      setDrag(null);
      if (
        current &&
        dragMovedRef.current &&
        (current.previewStartMin !== current.origStartMin ||
          current.previewEndMin !== current.origEndMin)
      ) {
        void onMoveOrResize(
          current.eventId,
          minutesToTime(current.previewStartMin),
          minutesToTime(current.previewEndMin)
        );
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [drag, onMoveOrResize]);

  const hours = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);
  const nowTop = ((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT;

  if (loading) {
    return (
      <div className="flex-1 p-6 space-y-4">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="h-[68px] flex gap-4 items-start">
            <div className="w-14 h-3 rounded bg-white/6 animate-pulse mt-1" />
            <div className="flex-1 h-14 rounded-lg bg-[#121720] border border-white/6 animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div ref={scrollContainerRef} className="flex-1 overflow-y-auto relative">
      {dayEvents.length === 0 && (
        <div className="px-6 pt-5 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 rounded-xl bg-[#121720] border border-white/8">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-[#F1F5F9]">Open day ahead</div>
              <div className="text-xs text-[#94A3B8]">
                Click any hour below to block time, or tell your voice PA what needs to happen today.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenVoicePa}
                className="h-8 px-3 rounded-lg bg-[#7C8CFF]/15 hover:bg-[#7C8CFF]/25 text-[#B5BEFF] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                Talk to PA
              </button>
              <button
                type="button"
                onClick={() => onSlotClick(date, '09:00', '10:00')}
                className="h-8 px-3 rounded-lg bg-white/6 hover:bg-white/10 text-[#F1F5F9] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add first block
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="relative px-4 sm:px-6 py-4 select-none" style={{ height: TOTAL_HEIGHT + 32 }}>
        <div className="relative ml-16" style={{ height: TOTAL_HEIGHT }}>
          {/* Hour grid lines */}
          {hours.map((hour) => {
            const top = (hour - START_HOUR) * HOUR_HEIGHT;
            const startStr = `${String(hour).padStart(2, '0')}:00`;
            const endStr = `${String(Math.min(23, hour + 1)).padStart(2, '0')}:00`;
            return (
              <div
                key={hour}
                className="absolute left-0 right-0 group"
                style={{ top, height: HOUR_HEIGHT }}
              >
                <span className="absolute -left-16 -top-2 w-13 text-right text-[11px] font-mono tabular-nums text-[#64748B]">
                  {formatTimeDisplay(startStr).replace(':00 ', ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => onSlotClick(date, startStr, endStr)}
                  aria-label={`Schedule at ${startStr}`}
                  className="w-full h-full border-t border-white/[0.06] hover:bg-white/[0.02] transition-colors cursor-crosshair text-left"
                />
              </div>
            );
          })}

          {/* Live current-time indicator */}
          {isToday && nowTop >= 0 && nowTop <= TOTAL_HEIGHT && (
            <div
              className="absolute -left-2 right-0 z-20 pointer-events-none flex items-center"
              style={{ top: nowTop }}
            >
              <span className="w-2 h-2 rounded-full bg-[#7C8CFF] shrink-0" />
              <div className="h-[1px] flex-1 bg-[#7C8CFF]/80" />
            </div>
          )}

          {/* Event blocks */}
          {positioned.map(({ ev, startMin, endMin, col, totalCols }) => {
            const clampedStart = Math.max(START_HOUR * 60, startMin);
            const clampedEnd = Math.min((END_HOUR + 1) * 60, Math.max(clampedStart + 20, endMin));
            const top = ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT;
            const height = Math.max(36, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT - 3);
            const widthPct = 100 / totalCols;
            const leftPct = col * widthPct;
            const style = getCategoryStyles(ev.category);
            const isConflict = conflicts.has(ev.id);
            const isHighlighted = highlightedIds.has(ev.id);
            const isCompleted = ev.status === 'completed';
            const displayStart = minutesToTime(startMin);
            const displayEnd = minutesToTime(endMin);
            const isCompact = height < 54;

            return (
              <div
                key={ev.id}
                style={{
                  top,
                  height,
                  left: `calc(${leftPct}% + ${col > 0 ? 4 : 0}px)`,
                  width: `calc(${widthPct}% - ${totalCols > 1 ? 4 : 0}px)`,
                }}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  dragMovedRef.current = false;
                  setDrag({
                    eventId: ev.id,
                    mode: 'move',
                    originY: e.clientY,
                    origStartMin: timeToMinutes(ev.startTime),
                    origEndMin: timeToMinutes(ev.endTime),
                    previewStartMin: timeToMinutes(ev.startTime),
                    previewEndMin: timeToMinutes(ev.endTime),
                  });
                }}
                onClick={() => {
                  if (!dragMovedRef.current) onEventClick(ev);
                }}
                className={`absolute z-10 rounded-lg border px-3 py-2 flex flex-col justify-between transition-opacity cursor-grab active:cursor-grabbing overflow-hidden group ${
                  isConflict
                    ? 'bg-[#DC2626]/12 border-[#DC2626]/50'
                    : `${style.bg} ${style.border}`
                } ${isHighlighted ? 'ring-2 ring-[#7C8CFF]' : ''} ${
                  isCompleted ? 'opacity-50' : 'hover:brightness-110'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[13px] font-medium truncate ${
                          isCompleted ? 'line-through text-[#94A3B8]' : 'text-[#F1F5F9]'
                        }`}
                      >
                        {ev.title}
                      </span>
                      {ev.priority === 'high' && !isCompleted && (
                        <span className="text-[11px] text-[#FDE68A] shrink-0">High</span>
                      )}
                      {isConflict && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#FCA5A5] shrink-0">
                          <AlertTriangle className="w-3 h-3" />
                          Overlap
                        </span>
                      )}
                    </div>
                    {!isCompact && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8] mt-0.5 truncate">
                        <span className="font-mono tabular-nums">
                          {displayStart}–{displayEnd}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDuration(displayStart, displayEnd)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={style.text}>{ev.category}</span>
                        {ev.reminderMinutes >= 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {ev.reminderMinutes === 0 ? 'At start' : `${ev.reminderMinutes}m alert`}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartFocus(ev);
                        }}
                        title="Start focus timer"
                        className="p-1 rounded hover:bg-white/10 text-[#CBD5E1] cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleComplete(ev);
                      }}
                      title={isCompleted ? 'Reopen block' : 'Mark completed'}
                      className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                        isCompleted ? 'text-[#16A34A]' : 'text-[#CBD5E1]'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Bottom resize handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragMovedRef.current = false;
                    setDrag({
                      eventId: ev.id,
                      mode: 'resize',
                      originY: e.clientY,
                      origStartMin: timeToMinutes(ev.startTime),
                      origEndMin: timeToMinutes(ev.endTime),
                      previewStartMin: timeToMinutes(ev.startTime),
                      previewEndMin: timeToMinutes(ev.endTime),
                    });
                  }}
                  className="absolute bottom-0 left-2 right-2 h-2 cursor-ns-resize opacity-0 group-hover:opacity-100"
                  title="Drag to resize duration"
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
