import { useMemo, useState } from 'react';
import { Check, Play, Plus, Search } from 'lucide-react';
import type { EventCategory, ScheduleEvent } from '../types/scheduler';
import { EVENT_CATEGORIES } from '../types/scheduler';
import {
  formatDuration,
  formatEventDateLabel,
  getCategoryStyles,
} from '../lib/scheduleUtils';

interface UpcomingViewProps {
  events: ScheduleEvent[];
  onEventClick: (event: ScheduleEvent) => void;
  onToggleComplete: (event: ScheduleEvent) => void;
  onStartFocus: (event: ScheduleEvent) => void;
  onAddNew: () => void;
}

export function UpcomingView({
  events,
  onEventClick,
  onToggleComplete,
  onStartFocus,
  onAddNew,
}: UpcomingViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | EventCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed' | 'all'>('active');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events
      .filter((e) => {
        if (statusFilter === 'active' && e.status === 'completed') return false;
        if (statusFilter === 'completed' && e.status !== 'completed') return false;
        if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
        if (q && !`${e.title} ${e.notes} ${e.category}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [events, searchQuery, categoryFilter, statusFilter]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search blocks or notes"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#121720] border border-white/8 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#7C8CFF] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-[#121720] border border-white/8">
            {(['active', 'completed', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[#1D2636] text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | EventCategory)}
            aria-label="Filter by category"
            className="h-8 px-2.5 rounded-lg bg-[#121720] border border-white/8 text-xs text-[#CBD5E1] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
          >
            <option value="all">All categories</option>
            {EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Dense agenda table */}
      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#121720] border border-white/8 p-10 text-center space-y-3">
          <div className="text-sm font-medium text-[#F1F5F9]">No matching work blocks</div>
          <div className="text-xs text-[#94A3B8]">
            Adjust your filters or add a new scheduled block to build out your agenda.
          </div>
          <button
            type="button"
            onClick={onAddNew}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#7C8CFF] text-[#090C10] text-xs font-semibold hover:bg-[#96A3FF] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New block
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-white/8 overflow-hidden bg-[#0D1117]">
          <div className="hidden sm:grid grid-cols-12 gap-3 px-4 py-2.5 text-[11px] font-medium text-[#64748B] border-b border-white/8 bg-[#121720]">
            <div className="col-span-4">Work block</div>
            <div className="col-span-3">Date & time</div>
            <div className="col-span-2">Category</div>
            <div className="col-span-2">Alert</div>
            <div className="col-span-1 text-right">Action</div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {filtered.map((ev) => {
              const style = getCategoryStyles(ev.category);
              const isCompleted = ev.status === 'completed';
              return (
                <div
                  key={ev.id}
                  onClick={() => onEventClick(ev)}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-3 items-center px-4 py-3 hover:bg-[#121720] transition-colors cursor-pointer"
                >
                  <div className="sm:col-span-4 flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleComplete(ev);
                      }}
                      aria-label={isCompleted ? 'Reopen block' : 'Mark completed'}
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isCompleted
                          ? 'bg-[#16A34A]/20 border-[#16A34A] text-[#16A34A]'
                          : 'border-white/20 hover:border-[#7C8CFF]'
                      }`}
                    >
                      {isCompleted && <Check className="w-3 h-3" />}
                    </button>
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium truncate ${
                          isCompleted ? 'line-through text-[#64748B]' : 'text-[#F1F5F9]'
                        }`}
                      >
                        {ev.title}
                      </div>
                      {ev.priority === 'high' && !isCompleted && (
                        <div className="text-[11px] text-[#FDE68A]">High priority</div>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-3 text-xs text-[#CBD5E1] font-mono tabular-nums">
                    {formatEventDateLabel(ev.date)} · {ev.startTime}–{ev.endTime}
                    <span className="text-[#64748B] ml-1.5">
                      ({formatDuration(ev.startTime, ev.endTime)})
                    </span>
                  </div>

                  <div className={`sm:col-span-2 text-xs ${style.text}`}>{ev.category}</div>

                  <div className="sm:col-span-2 text-xs text-[#94A3B8]">
                    {ev.reminderMinutes < 0
                      ? 'Off'
                      : ev.reminderMinutes === 0
                      ? 'At start'
                      : `${ev.reminderMinutes} min before`}
                  </div>

                  <div className="sm:col-span-1 flex sm:justify-end">
                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartFocus(ev);
                        }}
                        title="Start focus timer"
                        className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#B5BEFF] hover:bg-[#7C8CFF]/12 transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
