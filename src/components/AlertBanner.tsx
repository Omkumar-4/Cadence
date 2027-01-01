import { Bell, Check, Clock, Play, X } from 'lucide-react';
import type { ActiveAlert } from '../types/scheduler';

interface AlertBannerProps {
  alert: ActiveAlert | null;
  onStartFocus: () => void;
  onSnooze: () => void;
  onMarkDone: () => void;
  onDismiss: () => void;
}

export function AlertBanner({
  alert,
  onStartFocus,
  onSnooze,
  onMarkDone,
  onDismiss,
}: AlertBannerProps) {
  if (!alert) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-5 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm rounded-xl bg-[#141B26] border border-[#7C8CFF]/45 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Bell className="w-4 h-4 text-[#7C8CFF] mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] text-[#B5BEFF] font-medium">
              {alert.label}
            </div>
            <div className="text-sm font-semibold text-[#F1F5F9] truncate">
              {alert.event.title}
            </div>
            <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
              {alert.event.startTime}–{alert.event.endTime} · {alert.event.category}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="p-1 rounded-md text-[#64748B] hover:text-[#F1F5F9] hover:bg-white/6 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onStartFocus}
          className="flex-1 h-8 px-2.5 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] text-[#090C10] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Play className="w-3 h-3" />
          Focus
        </button>
        <button
          type="button"
          onClick={onSnooze}
          className="h-8 px-2.5 rounded-lg bg-white/6 hover:bg-white/10 text-[#F1F5F9] text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Clock className="w-3 h-3" />
          5m
        </button>
        <button
          type="button"
          onClick={onMarkDone}
          className="h-8 px-2.5 rounded-lg bg-[#16A34A]/15 hover:bg-[#16A34A]/25 text-[#BBF7D0] text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Check className="w-3 h-3" />
          Done
        </button>
      </div>
    </div>
  );
}
