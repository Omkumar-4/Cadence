import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { CONSTRAINTS } from '../types/scheduler';
import type {
  MessageRole,
  MessageSource,
  PaMessage,
  ScheduleEvent,
  ScheduleEventInput,
  UserSettings,
} from '../types/scheduler';
import { validateEventInput } from './scheduleUtils';

export function getDefaultSettings(uid: string, displayName: string): UserSettings {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    ownerId: uid,
    displayName: (displayName || 'User').slice(0, CONSTRAINTS.DISPLAY_NAME_MAX),
    timezone: tz.slice(0, CONSTRAINTS.TIMEZONE_MAX),
    workingHoursStart: '09:00',
    workingHoursEnd: '18:00',
    defaultReminderMinutes: 10,
    browserNotificationsEnabled: false,
    soundEnabled: true,
    chimeTone: 'glass',
    autoSpeakReplies: false,
    paVoiceName: 'Zephyr',
  };
}

export async function ensureUserSettings(uid: string, displayName: string): Promise<UserSettings> {
  const path = `users/${uid}/settings/preferences`;
  try {
    const ref = doc(db, 'users', uid, 'settings', 'preferences');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserSettings;
    }
    const defaults = getDefaultSettings(uid, displayName);
    await setDoc(ref, {
      ...defaults,
      updatedAt: serverTimestamp(),
    });
    return defaults;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserSettings(
  uid: string,
  partial: Partial<Omit<UserSettings, 'ownerId' | 'updatedAt'>>,
  current: UserSettings
): Promise<UserSettings> {
  const path = `users/${uid}/settings/preferences`;
  const next: UserSettings = {
    ownerId: uid,
    displayName: (partial.displayName ?? current.displayName).trim().slice(0, CONSTRAINTS.DISPLAY_NAME_MAX) || 'User',
    timezone: (partial.timezone ?? current.timezone).trim().slice(0, CONSTRAINTS.TIMEZONE_MAX) || 'UTC',
    workingHoursStart: CONSTRAINTS.TIME_PATTERN.test(partial.workingHoursStart ?? '')
      ? (partial.workingHoursStart as string)
      : current.workingHoursStart,
    workingHoursEnd: CONSTRAINTS.TIME_PATTERN.test(partial.workingHoursEnd ?? '')
      ? (partial.workingHoursEnd as string)
      : current.workingHoursEnd,
    defaultReminderMinutes: Math.max(
      -1,
      Math.min(180, Math.round(partial.defaultReminderMinutes ?? current.defaultReminderMinutes))
    ),
    browserNotificationsEnabled: Boolean(
      partial.browserNotificationsEnabled ?? current.browserNotificationsEnabled
    ),
    soundEnabled: Boolean(partial.soundEnabled ?? current.soundEnabled),
    chimeTone: partial.chimeTone ?? current.chimeTone,
    autoSpeakReplies: Boolean(partial.autoSpeakReplies ?? current.autoSpeakReplies),
    paVoiceName: partial.paVoiceName ?? current.paVoiceName,
  };
  try {
    const ref = doc(db, 'users', uid, 'settings', 'preferences');
    await updateDoc(ref, {
      ...next,
      updatedAt: serverTimestamp(),
    });
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createScheduleEvent(
  uid: string,
  input: ScheduleEventInput
): Promise<ScheduleEvent> {
  const { valid, error, sanitized } = validateEventInput(input);
  if (!valid) {
    throw new Error(error || 'Invalid schedule block.');
  }
  const colPath = `users/${uid}/events`;
  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'events'), {
      ownerId: uid,
      title: sanitized.title,
      date: sanitized.date,
      startTime: sanitized.startTime,
      endTime: sanitized.endTime,
      category: sanitized.category,
      priority: sanitized.priority,
      status: sanitized.status,
      notes: sanitized.notes,
      reminderMinutes: sanitized.reminderMinutes,
      createdBy: sanitized.createdBy ?? 'user',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: docRef.id,
      ownerId: uid,
      ...sanitized,
      createdBy: sanitized.createdBy ?? 'user',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colPath);
  }
}

export async function updateScheduleEvent(
  uid: string,
  eventId: string,
  patch: Partial<Pick<
    ScheduleEvent,
    | 'title'
    | 'date'
    | 'startTime'
    | 'endTime'
    | 'category'
    | 'priority'
    | 'status'
    | 'notes'
    | 'reminderMinutes'
    | 'snoozedUntil'
    | 'notifiedKey'
  >>
): Promise<void> {
  const path = `users/${uid}/events/${eventId}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.title !== undefined) {
    const t = patch.title.trim().slice(0, CONSTRAINTS.TITLE_MAX);
    if (!t) throw new Error('Title cannot be empty.');
    cleanPatch.title = t;
  }
  if (patch.date !== undefined && CONSTRAINTS.DATE_PATTERN.test(patch.date)) {
    cleanPatch.date = patch.date;
  }
  if (patch.startTime !== undefined && CONSTRAINTS.TIME_PATTERN.test(patch.startTime)) {
    cleanPatch.startTime = patch.startTime;
  }
  if (patch.endTime !== undefined && CONSTRAINTS.TIME_PATTERN.test(patch.endTime)) {
    cleanPatch.endTime = patch.endTime;
  }
  if (patch.category !== undefined) cleanPatch.category = patch.category;
  if (patch.priority !== undefined) cleanPatch.priority = patch.priority;
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if (patch.notes !== undefined) {
    cleanPatch.notes = patch.notes.trim().slice(0, CONSTRAINTS.NOTES_MAX);
  }
  if (patch.reminderMinutes !== undefined) {
    cleanPatch.reminderMinutes = Math.max(-1, Math.min(180, Math.round(patch.reminderMinutes)));
  }
  if (patch.snoozedUntil !== undefined) {
    cleanPatch.snoozedUntil = patch.snoozedUntil.slice(0, CONSTRAINTS.SNOOZE_MAX);
  }
  if (patch.notifiedKey !== undefined) {
    cleanPatch.notifiedKey = patch.notifiedKey.slice(0, CONSTRAINTS.NOTIFIED_KEY_MAX);
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'events', eventId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteScheduleEvent(uid: string, eventId: string): Promise<void> {
  const path = `users/${uid}/events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'events', eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addPaMessage(
  uid: string,
  payload: {
    role: MessageRole;
    text: string;
    source: MessageSource;
    actionCount?: number;
    actionSummary?: string;
  }
): Promise<PaMessage> {
  const colPath = `users/${uid}/messages`;
  const text = payload.text.trim().slice(0, CONSTRAINTS.MESSAGE_MAX);
  if (!text) {
    throw new Error('Empty message cannot be saved.');
  }
  const docData: Record<string, unknown> = {
    ownerId: uid,
    role: payload.role,
    text,
    source: payload.source,
    createdAt: serverTimestamp(),
  };
  if (typeof payload.actionCount === 'number' && payload.actionCount >= 0) {
    docData.actionCount = Math.round(payload.actionCount);
  }
  if (payload.actionSummary && payload.actionSummary.trim()) {
    docData.actionSummary = payload.actionSummary.trim().slice(0, CONSTRAINTS.ACTION_SUMMARY_MAX);
  }

  try {
    const ref = await addDoc(collection(db, 'users', uid, 'messages'), docData);
    return {
      id: ref.id,
      ownerId: uid,
      role: payload.role,
      text,
      source: payload.source,
      actionCount: payload.actionCount,
      actionSummary: payload.actionSummary,
      localTimestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colPath);
  }
}

export async function clearPaMessages(uid: string): Promise<void> {
  const colPath = `users/${uid}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, colPath);
  }
}
