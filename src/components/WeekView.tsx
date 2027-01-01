import { format, parseISO } from 'date-fns';
import { AlertTriangle, Plus } from 'lucide-react';
import type { ScheduleEvent } from '../types/scheduler';
import {
  findConflictsForDate,
  formatDuration,
  getCategoryStyles,
  getWeekDates,
  todayIsoDate,
} from '../lib/scheduleUtils';

interface WeekViewProps {
  anchorDate: string;
  events: ScheduleEvent[];
  highlightedIds: Set<string>;
  onSelectDate: (isoDate: string) => void;
  onAddEvent: (isoDate: string) => void;
  onEventClick: (event: ScheduleEvent) => void;
}

export function WeekView({
  anchorDate,
  events,
  highlightedIds,
  onSelectDate,
  onAddEvent,
  onEventClick,
}: WeekViewProps) {
  const weekDates = getWeekDates(anchorDate);
  const today = todayIsoDate();

  return (
    <div className="flex-1 overflow-auto p-4 sm:p-6">
      <div className="grid grid-cols-1 md:grid-cols-7 gap-3 min-h-[540px]">
        {weekDates.map((isoDate) => {
          const dayEvents = events
            .filter((e) => e.date === isoDate)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const conflicts = findConflictsForDate(events, isoDate);
          const isToday = isoDate === today;
          const parsed = parseISO(isoDate);

          return (
            <div
              key={isoDate}
              className={`flex flex-col rounded-xl border min-w-0 ${
                isToday
                  ? 'bg-[#121720] border-[#7C8CFF]/40'
                  : 'bg-[#0D1117] border-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => onSelectDate(isoDate)}
                  className="text-left group cursor-pointer min-w-0"
                >
                  <div className="text-[11px] font-medium text-[#94A3B8] group-hover:text-[#F1F5F9]">
                    {format(parsed, 'EEE')}
                  </div>
                  <div
                    className={`text-sm font-mono tabular-nums font-semibold ${
                      isToday ? 'text-[#B5BEFF]' : 'text-[#F1F5F9]'
                    }`}
                  >
                    {format(parsed, 'MMM d')}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onAddEvent(isoDate)}
                  aria-label={`Add block on ${isoDate}`}
                  className="p-1.5 rounded-lg text-[#64748B] hover:text-[#F1F5F9] hover:bg-white/6 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 p-2 space-y-2 overflow-y-auto">
                {dayEvents.length === 0 ? (
                  <div className="py-8 text-center text-[11px] text-[#64748B]">Free</div>
                ) : (
                  dayEvents.map((ev) => {
                    const style = getCategoryStyles(ev.category);
                    const isConflict = conflicts.has(ev.id);
                    const isHighlighted = highlightedIds.has(ev.id);
                    const isCompleted = ev.status === 'completed';

                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => onEventClick(ev)}
                        className={`w-full text-left rounded-lg border px-2.5 py-2 space-y-1 transition-colors cursor-pointer ${
                          isConflict
                            ? 'bg-[#DC2626]/12 border-[#DC2626]/45'
                            : `${style.bg} ${style.border}`
                        } ${isHighlighted ? 'ring-1 ring-[#7C8CFF]' : ''} ${
                          isCompleted ? 'opacity-45' : 'hover:brightness-110'
                        }`}
                      >
                        <div
                          className={`text-xs font-medium leading-snug line-clamp-2 ${
                            isCompleted ? 'line-through text-[#94A3B8]' : 'text-[#F1F5F9]'
                          }`}
                        >
                          {ev.title}
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[10px] text-[#94A3B8] font-mono tabular-nums">
                          <span>{ev.startTime}</span>
                          <span>{formatDuration(ev.startTime, ev.endTime)}</span>
                        </div>
                        {isConflict && (
                          <div className="inline-flex items-center gap-1 text-[10px] text-[#FCA5A5]">
                            <AlertTriangle className="w-3 h-3" />
                            Overlap
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
