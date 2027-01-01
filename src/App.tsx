import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ListTodo,
  LogOut,
  Mic,
  Pause,
  Play,
  Plus,
  Square,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  addPaMessage,
  clearPaMessages,
  createScheduleEvent,
  deleteScheduleEvent,
  ensureUserSettings,
  getDefaultSettings,
  saveUserSettings,
  updateScheduleEvent,
} from './lib/firestoreService';
import {
  buildScheduleSummary,
  findFreeSlotsForDate,
  formatCountdown,
  getEventStartTimestamp,
  sanitizeCategory,
  sanitizePriority,
  sanitizeStatus,
  timeToMinutes,
  todayIsoDate,
} from './lib/scheduleUtils';
import { playChime, showBrowserNotification } from './lib/audio';
import { useLivePa } from './hooks/useLivePa';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { TimelineView } from './components/TimelineView';
import { WeekView } from './components/WeekView';
import { UpcomingView } from './components/UpcomingView';
import { RemindersView } from './components/RemindersView';
import { EventModal } from './components/EventModal';
import { PaStudioPanel } from './components/PaStudioPanel';
import { AlertBanner } from './components/AlertBanner';
import type {
  ActiveAlert,
  CalendarView,
  FocusSession,
  PaActionReceipt,
  PaMessage,
  ScheduleEvent,
  ScheduleEventInput,
  UserSettings,
} from './types/scheduler';

function CadenceWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<CalendarView>('today');
  const [activeDate, setActiveDate] = useState<string>(() => todayIsoDate());
  const [paMode, setPaMode] = useState<'voice' | 'chat'>('voice');
  const [mobilePaOpen, setMobilePaOpen] = useState(false);

  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [messages, setMessages] = useState<PaMessage[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [recentActions, setRecentActions] = useState<PaActionReceipt[]>([]);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ScheduleEvent | null>(null);
  const [slotDefaults, setSlotDefaults] = useState<{ date: string; start: string; end: string }>({
    date: todayIsoDate(),
    start: '10:00',
    end: '11:00',
  });

  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [activeAlert, setActiveAlert] = useState<ActiveAlert | null>(null);
  const [focusSession, setFocusSession] = useState<FocusSession | null>(null);
  const [clockTick, setClockTick] = useState(Date.now());

  const eventsRef = useRef<ScheduleEvent[]>([]);
  const settingsRef = useRef<UserSettings | null>(null);
  const firedAlertKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    eventsRef.current = events;
  }, [events]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Boot connection check & auth listener
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const prefs = await ensureUserSettings(u.uid, u.displayName || u.email || 'User');
          setSettings(prefs);
        } catch {
          setSettings(getDefaultSettings(u.uid, u.displayName || 'User'));
        }
      } else {
        setEvents([]);
        setMessages([]);
        setSettings(null);
        setEventsLoading(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to user's scheduled work blocks (bounded real-time query)
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    setEventsLoading(true);
    const uid = user.uid;
    const eventsQuery = query(
      collection(db, 'users', uid, 'events'),
      where('ownerId', '==', uid),
      limit(150)
    );
    const unsubscribe = onSnapshot(
      eventsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ScheduleEvent, 'id'>),
          }))
          .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
        setEvents(list);
        setEventsLoading(false);
      },
      (err) => {
        setEventsLoading(false);
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/events`);
      }
    );
    return unsubscribe;
  }, [authReady, user?.uid]);

  // Subscribe to user's PA chat history
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const uid = user.uid;
    const msgQuery = query(
      collection(db, 'users', uid, 'messages'),
      where('ownerId', '==', uid),
      limit(80)
    );
    const unsubscribe = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data() as Omit<PaMessage, 'id'> & {
              createdAt?: { toDate?: () => Date; seconds?: number };
            };
            let localTimestamp = '';
            let sortMs = 0;
            if (raw.createdAt && typeof raw.createdAt.toDate === 'function') {
              const dt = raw.createdAt.toDate();
              sortMs = dt.getTime();
              localTimestamp = dt.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
            }
            return {
              id: d.id,
              ...raw,
              localTimestamp,
              _sortMs: sortMs,
            };
          })
          .sort((a, b) => a._sortMs - b._sortMs)
          .map(({ _sortMs: _ignored, ...rest }) => rest);
        setMessages(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/messages`);
      }
    );
    return unsubscribe;
  }, [authReady, user?.uid]);

  // Flash-highlight recently mutated PA blocks
  const highlightEvent = useCallback((id: string) => {
    setHighlightedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    window.setTimeout(() => {
      setHighlightedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 3500);
  }, []);

  const pushReceipt = useCallback((receipt: Omit<PaActionReceipt, 'id' | 'timestamp'>) => {
    setRecentActions((prev) => [
      {
        ...receipt,
        id: crypto.randomUUID(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev.slice(0, 9),
    ]);
  }, []);

  // Reminder engine + focus timer tick
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      setClockTick(now);

      const uid = user?.uid;
      const prefs = settingsRef.current;
      if (!uid || !prefs) return;

      for (const ev of eventsRef.current) {
        if (ev.status !== 'scheduled') continue;
        if (ev.reminderMinutes < 0) continue;

        // Check snoozed alert first
        if (ev.snoozedUntil) {
          const snoozeMs = Date.parse(ev.snoozedUntil);
          const snoozeKey = `snooze_${ev.id}_${ev.snoozedUntil}`;
          if (
            !Number.isNaN(snoozeMs) &&
            now >= snoozeMs &&
            now - snoozeMs < 5 * 60_000 &&
            !firedAlertKeysRef.current.has(snoozeKey)
          ) {
            firedAlertKeysRef.current.add(snoozeKey);
            setActiveAlert({ event: ev, label: 'Snoozed reminder', triggeredAt: now, isSnooze: true });
            if (prefs.soundEnabled) playChime(prefs.chimeTone);
            if (prefs.browserNotificationsEnabled) {
              showBrowserNotification(`Reminder: ${ev.title}`, `${ev.startTime}–${ev.endTime} · ${ev.category}`, snoozeKey);
            }
            break;
          }
          continue;
        }

        const startMs = getEventStartTimestamp(ev);
        const notifyAtMs = startMs - ev.reminderMinutes * 60_000;
        const dedupKey = `${ev.date}_${ev.startTime}_${ev.reminderMinutes}`;

        if (
          now >= notifyAtMs &&
          now < startMs + 2 * 60_000 &&
          ev.notifiedKey !== dedupKey &&
          !firedAlertKeysRef.current.has(`${ev.id}_${dedupKey}`)
        ) {
          firedAlertKeysRef.current.add(`${ev.id}_${dedupKey}`);
          const label =
            now >= startMs
              ? 'Starting now'
              : ev.reminderMinutes === 0
              ? 'Starting now'
              : `Starts in ${Math.max(1, Math.round((startMs - now) / 60_000))} min`;

          setActiveAlert({ event: ev, label, triggeredAt: now });
          if (prefs.soundEnabled) playChime(prefs.chimeTone);
          if (prefs.browserNotificationsEnabled) {
            showBrowserNotification(`${label}: ${ev.title}`, `${ev.startTime}–${ev.endTime} · ${ev.category}`, ev.id);
          }
          void updateScheduleEvent(uid, ev.id, { notifiedKey: dedupKey });
          break;
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [user?.uid]);

  // Execute PA tool calls directly against user's authenticated Firestore
  const executePaToolCalls = useCallback(
    async (
      calls: Array<{ id: string; name: string; args: Record<string, unknown> }>
    ): Promise<{
      responses: Array<{ id: string; name: string; response: Record<string, unknown> }>;
      summaries: string[];
    }> => {
      const uid = user?.uid;
      if (!uid) return { responses: [], summaries: [] };

      const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      const summaries: string[] = [];
      const prefs = settingsRef.current;

      for (const call of calls) {
        const a = call.args ?? {};
        try {
          if (call.name === 'create_event') {
            const title = String(a.title || 'Scheduled block').trim();
            const date = typeof a.date === 'string' ? a.date : activeDate;
            const startTime = typeof a.startTime === 'string' ? a.startTime : '10:00';
            const endTime = typeof a.endTime === 'string' ? a.endTime : '11:00';
            const reminderMinutes =
              typeof a.reminderMinutes === 'number'
                ? a.reminderMinutes
                : prefs?.defaultReminderMinutes ?? 10;

            const overlapping = eventsRef.current.filter(
              (ev) =>
                ev.date === date &&
                ev.status !== 'completed' &&
                timeToMinutes(startTime) < timeToMinutes(ev.endTime) &&
                timeToMinutes(ev.startTime) < timeToMinutes(endTime)
            );

            const created = await createScheduleEvent(uid, {
              title,
              date,
              startTime,
              endTime,
              category: sanitizeCategory(a.category),
              priority: sanitizePriority(a.priority),
              status: 'scheduled',
              notes: typeof a.notes === 'string' ? a.notes : '',
              reminderMinutes,
              createdBy: 'pa',
            });

            highlightEvent(created.id);
            const summary = `Added “${created.title}” (${created.date} ${created.startTime})`;
            summaries.push(summary);
            pushReceipt({
              type: 'create',
              summary,
              eventId: created.id,
              eventTitle: created.title,
              before: null,
              after: created,
            });
            setActiveDate(date);
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: true,
                eventId: created.id,
                created,
                conflictsDetected: overlapping.map((o) => `${o.title} (${o.startTime}-${o.endTime})`),
              },
            });
          } else if (call.name === 'update_event') {
            const eventId = String(a.eventId || '');
            const existing = eventsRef.current.find((e) => e.id === eventId);
            if (!existing) {
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: false, error: `Event id "${eventId}" not found in current schedule.` },
              });
              continue;
            }
            const patch: Partial<ScheduleEvent> = {};
            if (typeof a.title === 'string') patch.title = a.title;
            if (typeof a.date === 'string') patch.date = a.date;
            if (typeof a.startTime === 'string') patch.startTime = a.startTime;
            if (typeof a.endTime === 'string') patch.endTime = a.endTime;
            if (typeof a.category === 'string') patch.category = sanitizeCategory(a.category);
            if (typeof a.priority === 'string') patch.priority = sanitizePriority(a.priority);
            if (typeof a.status === 'string') patch.status = sanitizeStatus(a.status);
            if (typeof a.notes === 'string') patch.notes = a.notes;
            if (typeof a.reminderMinutes === 'number') patch.reminderMinutes = a.reminderMinutes;

            await updateScheduleEvent(uid, eventId, patch);
            highlightEvent(eventId);
            const afterState = { ...existing, ...patch };
            const summary = `Updated “${afterState.title}” → ${afterState.date} ${afterState.startTime}`;
            summaries.push(summary);
            pushReceipt({
              type: 'update',
              summary,
              eventId,
              eventTitle: afterState.title,
              before: existing,
              after: afterState,
            });
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: true, updated: afterState },
            });
          } else if (call.name === 'delete_event') {
            const eventId = String(a.eventId || '');
            const existing = eventsRef.current.find((e) => e.id === eventId);
            if (!existing) {
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: false, error: `Event id "${eventId}" not found.` },
              });
              continue;
            }
            await deleteScheduleEvent(uid, eventId);
            const summary = `Removed “${existing.title}” (${existing.date} ${existing.startTime})`;
            summaries.push(summary);
            pushReceipt({
              type: 'delete',
              summary,
              eventId,
              eventTitle: existing.title,
              before: existing,
              after: null,
            });
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: true, deletedTitle: existing.title },
            });
          } else if (call.name === 'find_free_slots') {
            const date = typeof a.date === 'string' ? a.date : activeDate;
            const duration = typeof a.durationMinutes === 'number' ? a.durationMinutes : 60;
            const slots = findFreeSlotsForDate(
              eventsRef.current,
              date,
              duration,
              prefs?.workingHoursStart || '09:00',
              prefs?.workingHoursEnd || '18:00'
            );
            responses.push({
              id: call.id,
              name: call.name,
              response: { date, durationMinutes: duration, openSlots: slots },
            });
          } else if (call.name === 'list_schedule') {
            const dateFilter = typeof a.date === 'string' && a.date ? a.date : null;
            const matched = dateFilter
              ? eventsRef.current.filter((e) => e.date === dateFilter)
              : eventsRef.current;
            responses.push({
              id: call.id,
              name: call.name,
              response: { schedule: buildScheduleSummary(matched) },
            });
          } else {
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, error: `Unknown tool: ${call.name}` },
            });
          }
        } catch (err) {
          responses.push({
            id: call.id,
            name: call.name,
            response: { ok: false, error: err instanceof Error ? err.message : String(err) },
          });
        }
      }

      return { responses, summaries };
    },
    [user?.uid, activeDate, highlightEvent, pushReceipt]
  );

  const getPaContext = useCallback(() => {
    const prefs = settingsRef.current;
    return {
      displayName: prefs?.displayName || user?.displayName || 'User',
      currentDateTime: format(new Date(), 'yyyy-MM-dd HH:mm (EEEE)'),
      timezone: prefs?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      workingHoursStart: prefs?.workingHoursStart || '09:00',
      workingHoursEnd: prefs?.workingHoursEnd || '18:00',
      defaultReminderMinutes: prefs?.defaultReminderMinutes ?? 10,
      scheduleSummary: buildScheduleSummary(eventsRef.current),
    };
  }, [user?.displayName]);

  const livePa = useLivePa({
    voiceName: settings?.paVoiceName || 'Zephyr',
    getContext: getPaContext,
    onToolCalls: async (calls) => {
      const { responses } = await executePaToolCalls(calls);
      return responses;
    },
    onTurnTranscript: (role, text) => {
      if (!user?.uid || !text.trim()) return;
      void addPaMessage(user.uid, { role, text, source: 'voice' });
    },
  });

  // Sync updated schedule into an active live voice session
  useEffect(() => {
    if (livePa.status === 'listening' || livePa.status === 'speaking') {
      livePa.sendContextUpdate();
    }
  }, [events.length]);

  const handleSendChat = useCallback(
    async (text: string, source: 'text' | 'voice-note') => {
      const uid = user?.uid;
      if (!uid || !text.trim()) return;
      setChatError(null);
      setChatBusy(true);

      try {
        await addPaMessage(uid, { role: 'user', text, source });
        const historyPayload = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
        const context = getPaContext();

        const res1 = await fetch('/api/pa/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: text, history: historyPayload, context }),
        });
        const data1 = await res1.json();
        if (!res1.ok) throw new Error(data1.error || 'Assistant request failed.');

        let finalReply = data1.reply || '';
        const allSummaries: string[] = [];

        if (Array.isArray(data1.toolCalls) && data1.toolCalls.length > 0) {
          const { responses, summaries } = await executePaToolCalls(data1.toolCalls);
          allSummaries.push(...summaries);

          const res2 = await fetch('/api/pa/chat/continue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userPrompt: text,
              history: historyPayload,
              priorSteps: data1.steps ?? [],
              toolResults: responses.map((r) => ({
                callId: r.id,
                name: r.name,
                result: r.response,
              })),
              context: getPaContext(),
            }),
          });
          const data2 = await res2.json();
          if (res2.ok && data2.reply) {
            finalReply = data2.reply;
          } else if (!finalReply && summaries.length > 0) {
            finalReply = `Done — ${summaries.join('; ')}.`;
          }
        }

        if (finalReply.trim()) {
          await addPaMessage(uid, {
            role: 'assistant',
            text: finalReply.trim(),
            source,
            actionCount: allSummaries.length,
            actionSummary: allSummaries.join(' · ') || undefined,
          });

          if (settingsRef.current?.autoSpeakReplies) {
            try {
              const tts = await fetch('/api/pa/speak', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: finalReply.trim(),
                  voice: settingsRef.current.paVoiceName,
                }),
              });
              const ttsData = await tts.json();
              if (tts.ok && ttsData.audioBase64) {
                const audio = new Audio(
                  `data:${ttsData.mimeType || 'audio/wav'};base64,${ttsData.audioBase64}`
                );
                void audio.play();
              }
            } catch {
              // ignore optional TTS error
            }
          }
        }
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to reach your assistant.');
      } finally {
        setChatBusy(false);
      }
    },
    [user?.uid, messages, getPaContext, executePaToolCalls]
  );

  const handleUndoAction = useCallback(
    async (receipt: PaActionReceipt) => {
      const uid = user?.uid;
      if (!uid || receipt.undone) return;
      try {
        if (receipt.type === 'create' && receipt.eventId) {
          await deleteScheduleEvent(uid, receipt.eventId);
        } else if (receipt.type === 'update' && receipt.eventId && receipt.before) {
          await updateScheduleEvent(uid, receipt.eventId, {
            title: receipt.before.title,
            date: receipt.before.date,
            startTime: receipt.before.startTime,
            endTime: receipt.before.endTime,
            category: receipt.before.category,
            priority: receipt.before.priority,
            status: receipt.before.status,
            notes: receipt.before.notes,
            reminderMinutes: receipt.before.reminderMinutes,
          });
          highlightEvent(receipt.eventId);
        } else if (receipt.type === 'delete' && receipt.before) {
          const restored = await createScheduleEvent(uid, {
            title: receipt.before.title,
            date: receipt.before.date,
            startTime: receipt.before.startTime,
            endTime: receipt.before.endTime,
            category: receipt.before.category,
            priority: receipt.before.priority,
            status: receipt.before.status,
            notes: receipt.before.notes,
            reminderMinutes: receipt.before.reminderMinutes,
            createdBy: receipt.before.createdBy,
          });
          highlightEvent(restored.id);
        }
        setRecentActions((prev) =>
          prev.map((r) => (r.id === receipt.id ? { ...r, undone: true } : r))
        );
      } catch (err) {
        console.error('Undo failed:', err);
      }
    },
    [user?.uid, highlightEvent]
  );

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign in with Google right now.'
      );
    }
  };

  const handleSaveEvent = async (input: ScheduleEventInput, existingId?: string) => {
    if (!user?.uid) return;
    if (existingId) {
      await updateScheduleEvent(user.uid, existingId, input);
      highlightEvent(existingId);
    } else {
      const created = await createScheduleEvent(user.uid, input);
      highlightEvent(created.id);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!user?.uid) return;
    await deleteScheduleEvent(user.uid, eventId);
  };

  const handleToggleComplete = async (ev: ScheduleEvent) => {
    if (!user?.uid) return;
    await updateScheduleEvent(user.uid, ev.id, {
      status: ev.status === 'completed' ? 'scheduled' : 'completed',
    });
  };

  const handleStartFocus = (ev: ScheduleEvent) => {
    const durationMin = Math.max(15, timeToMinutes(ev.endTime) - timeToMinutes(ev.startTime));
    const now = Date.now();
    setFocusSession({
      eventId: ev.id,
      title: ev.title,
      category: ev.category,
      startedAt: now,
      endsAt: now + durationMin * 60_000,
      paused: false,
    });
  };

  const nextUpcoming = useMemo(() => {
    const now = clockTick;
    return events
      .filter((e) => e.status === 'scheduled' && getEventStartTimestamp(e) >= now - 15 * 60_000)
      .sort((a, b) => getEventStartTimestamp(a) - getEventStartTimestamp(b))[0] ?? null;
  }, [events, clockTick]);

  const focusRemainingMs = useMemo(() => {
    if (!focusSession) return 0;
    if (focusSession.paused) return focusSession.remainingMsWhenPaused ?? 0;
    return Math.max(0, focusSession.endsAt - clockTick);
  }, [focusSession, clockTick]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090C10] flex items-center justify-center">
        <div className="text-sm text-[#94A3B8] font-display">Loading Cadence...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate onSignIn={handleSignIn} error={authError} />;
  }

  const navItems: Array<{ id: CalendarView; label: string; icon: typeof Calendar }> = [
    { id: 'today', label: 'Today', icon: Calendar },
    { id: 'week', label: 'Week', icon: CalendarDays },
    { id: 'upcoming', label: 'Upcoming', icon: ListTodo },
    { id: 'reminders', label: 'Reminders', icon: Bell },
  ];

  const displayHeaderDate =
    view === 'today'
      ? format(parseISO(activeDate), 'EEEE, MMM d')
      : view === 'week'
      ? `Week of ${format(parseISO(activeDate), 'MMM d')}`
      : view === 'upcoming'
      ? 'Upcoming agenda'
      : 'Reminders & studio';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#090C10] text-[#F1F5F9]">
      {/* Left Navigation Sidebar */}
      <nav className="hidden md:flex flex-col justify-between w-[236px] shrink-0 bg-[#0D1117] border-r border-white/8 p-4">
        <div className="space-y-6">
          <div className="px-2 pt-1 font-display text-lg font-semibold tracking-tight text-[#F1F5F9]">
            Cadence
          </div>

          <div className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#171E2A] text-[#F1F5F9]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#7C8CFF]' : ''}`} />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Up Next compact summary */}
          <div className="border-t border-white/8 pt-5 px-2 space-y-2">
            <div className="text-[11px] font-medium text-[#64748B]">Next scheduled</div>
            {nextUpcoming ? (
              <button
                type="button"
                onClick={() => {
                  setEditingEvent(nextUpcoming);
                  setModalOpen(true);
                }}
                className="w-full text-left space-y-0.5 hover:opacity-85 transition-opacity cursor-pointer"
              >
                <div className="text-xs font-medium text-[#F1F5F9] truncate">
                  {nextUpcoming.title}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                  {nextUpcoming.date === todayIsoDate() ? 'Today' : nextUpcoming.date} ·{' '}
                  {nextUpcoming.startTime}
                </div>
              </button>
            ) : (
              <div className="text-xs text-[#64748B]">Nothing upcoming</div>
            )}
          </div>
        </div>

        {/* Account footer */}
        <div className="border-t border-white/8 pt-4 px-1 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#F1F5F9] truncate">
              {user.displayName || 'Workspace'}
            </div>
            <div className="text-[11px] text-[#64748B] truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            title="Sign out"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#F1F5F9] hover:bg-white/6 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </nav>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 px-4 sm:px-6 border-b border-white/8 flex items-center justify-between gap-4 shrink-0 bg-[#090C10]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="md:hidden font-display text-base font-semibold text-[#F1F5F9] shrink-0">
              Cadence
            </span>
            <h1 className="text-sm sm:text-base font-semibold text-[#F1F5F9] truncate">
              {displayHeaderDate}
            </h1>
            {(view === 'today' || view === 'week') && (
              <div className="hidden sm:flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setActiveDate(
                      format(addDays(parseISO(activeDate), view === 'week' ? -7 : -1), 'yyyy-MM-dd')
                    )
                  }
                  aria-label="Previous"
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDate(todayIsoDate())}
                  className="px-2.5 py-1 rounded-md text-xs text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6 cursor-pointer whitespace-nowrap"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveDate(
                      format(addDays(parseISO(activeDate), view === 'week' ? 7 : 1), 'yyyy-MM-dd')
                    )
                  }
                  aria-label="Next"
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Active focus timer */}
            {focusSession && (
              <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121720] border border-[#7C8CFF]/35">
                <span className="text-xs text-[#CBD5E1] max-w-[130px] truncate">
                  {focusSession.title}
                </span>
                <span className="text-xs font-mono tabular-nums text-[#B5BEFF]">
                  {formatCountdown(focusRemainingMs)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFocusSession((prev) => {
                      if (!prev) return null;
                      if (prev.paused) {
                        return {
                          ...prev,
                          paused: false,
                          endsAt: Date.now() + (prev.remainingMsWhenPaused ?? 0),
                        };
                      }
                      return {
                        ...prev,
                        paused: true,
                        remainingMsWhenPaused: Math.max(0, prev.endsAt - Date.now()),
                      };
                    })
                  }
                  aria-label={focusSession.paused ? 'Resume focus' : 'Pause focus'}
                  className="p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                >
                  {focusSession.paused ? (
                    <Play className="w-3.5 h-3.5" />
                  ) : (
                    <Pause className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setFocusSession(null)}
                  aria-label="Stop focus"
                  className="p-0.5 text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setPaMode('voice');
                setMobilePaOpen(true);
              }}
              className="lg:hidden h-8 px-3 rounded-lg bg-[#121720] border border-white/10 text-xs font-medium text-[#B5BEFF] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Mic className="w-3.5 h-3.5" />
              PA
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingEvent(null);
                setSlotDefaults({ date: activeDate, start: '10:00', end: '11:00' });
                setModalOpen(true);
              }}
              className="h-8 px-3.5 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] text-[#090C10] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New block
            </button>
          </div>
        </header>

        {/* Mobile bottom-style view selector */}
        <div className="md:hidden flex items-center border-b border-white/8 bg-[#0D1117] px-2 py-1 gap-1 overflow-x-auto shrink-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                view === item.id ? 'bg-[#171E2A] text-[#F1F5F9]' : 'text-[#94A3B8]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Active View */}
        {view === 'today' && (
          <TimelineView
            date={activeDate}
            events={events}
            loading={eventsLoading}
            highlightedIds={highlightedIds}
            onSlotClick={(date, start, end) => {
              setEditingEvent(null);
              setSlotDefaults({ date, start, end });
              setModalOpen(true);
            }}
            onEventClick={(ev) => {
              setEditingEvent(ev);
              setModalOpen(true);
            }}
            onToggleComplete={handleToggleComplete}
            onStartFocus={handleStartFocus}
            onMoveOrResize={async (eventId, startTime, endTime) => {
              if (!user?.uid) return;
              await updateScheduleEvent(user.uid, eventId, { startTime, endTime });
            }}
            onOpenVoicePa={() => {
              setPaMode('voice');
              setMobilePaOpen(true);
              void livePa.startSession();
            }}
          />
        )}

        {view === 'week' && (
          <WeekView
            anchorDate={activeDate}
            events={events}
            highlightedIds={highlightedIds}
            onSelectDate={(iso) => {
              setActiveDate(iso);
              setView('today');
            }}
            onAddEvent={(iso) => {
              setEditingEvent(null);
              setSlotDefaults({ date: iso, start: '09:00', end: '10:00' });
              setModalOpen(true);
            }}
            onEventClick={(ev) => {
              setEditingEvent(ev);
              setModalOpen(true);
            }}
          />
        )}

        {view === 'upcoming' && (
          <UpcomingView
            events={events}
            onEventClick={(ev) => {
              setEditingEvent(ev);
              setModalOpen(true);
            }}
            onToggleComplete={handleToggleComplete}
            onStartFocus={handleStartFocus}
            onAddNew={() => {
              setEditingEvent(null);
              setSlotDefaults({ date: activeDate, start: '10:00', end: '11:00' });
              setModalOpen(true);
            }}
          />
        )}

        {view === 'reminders' && settings && (
          <RemindersView
            settings={settings}
            onUpdateSettings={async (partial) => {
              if (!user?.uid || !settings) return;
              const updated = await saveUserSettings(user.uid, partial, settings);
              setSettings(updated);
            }}
          />
        )}
      </div>

      {/* Desktop Right Docked PA Studio Panel */}
      <div className="hidden lg:flex w-[360px] xl:w-[392px] shrink-0 h-full">
        <PaStudioPanel
          mode={paMode}
          onModeChange={setPaMode}
          liveStatus={livePa.status}
          liveError={livePa.error}
          liveMuted={livePa.muted}
          onToggleMute={() => livePa.setMuted((m) => !m)}
          onStartLive={() => void livePa.startSession()}
          onStopLive={livePa.stopSession}
          onClearLiveError={livePa.clearError}
          inputTranscript={livePa.inputTranscript}
          outputTranscript={livePa.outputTranscript}
          levelRef={livePa.levelRef}
          messages={messages}
          chatBusy={chatBusy}
          chatError={chatError}
          onSendChat={handleSendChat}
          onClearHistory={async () => {
            if (!user?.uid) return;
            await clearPaMessages(user.uid);
          }}
          recentActions={recentActions}
          onUndoAction={handleUndoAction}
          paVoiceName={settings?.paVoiceName || 'Zephyr'}
        />
      </div>

      {/* Mobile Slide-Over PA Studio Panel */}
      {mobilePaOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/65 flex justify-end"
          onClick={() => setMobilePaOpen(false)}
        >
          <div className="w-full max-w-sm h-full" onClick={(e) => e.stopPropagation()}>
            <PaStudioPanel
              mode={paMode}
              onModeChange={setPaMode}
              liveStatus={livePa.status}
              liveError={livePa.error}
              liveMuted={livePa.muted}
              onToggleMute={() => livePa.setMuted((m) => !m)}
              onStartLive={() => void livePa.startSession()}
              onStopLive={livePa.stopSession}
              onClearLiveError={livePa.clearError}
              inputTranscript={livePa.inputTranscript}
              outputTranscript={livePa.outputTranscript}
              levelRef={livePa.levelRef}
              messages={messages}
              chatBusy={chatBusy}
              chatError={chatError}
              onSendChat={handleSendChat}
              onClearHistory={async () => {
                if (!user?.uid) return;
                await clearPaMessages(user.uid);
              }}
              recentActions={recentActions}
              onUndoAction={handleUndoAction}
              paVoiceName={settings?.paVoiceName || 'Zephyr'}
              onCloseMobile={() => setMobilePaOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Event create/edit modal */}
      <EventModal
        isOpen={modalOpen}
        initialEvent={editingEvent}
        defaultDate={slotDefaults.date}
        defaultStartTime={slotDefaults.start}
        defaultEndTime={slotDefaults.end}
        defaultReminderMinutes={settings?.defaultReminderMinutes ?? 10}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        onStartFocus={handleStartFocus}
      />

      {/* Actionable reminder alert banner */}
      <AlertBanner
        alert={activeAlert}
        onStartFocus={() => {
          if (!activeAlert) return;
          handleStartFocus(activeAlert.event);
          setActiveAlert(null);
        }}
        onSnooze={async () => {
          if (!activeAlert || !user?.uid) return;
          const snoozeIso = new Date(Date.now() + 5 * 60_000).toISOString();
          await updateScheduleEvent(user.uid, activeAlert.event.id, { snoozedUntil: snoozeIso });
          setActiveAlert(null);
        }}
        onMarkDone={async () => {
          if (!activeAlert || !user?.uid) return;
          await updateScheduleEvent(user.uid, activeAlert.event.id, { status: 'completed' });
          setActiveAlert(null);
        }}
        onDismiss={() => setActiveAlert(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CadenceWorkspace />
    </ErrorBoundary>
  );
}
