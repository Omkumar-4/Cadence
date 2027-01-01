import { useState } from 'react';
import { Bell, Volume2 } from 'lucide-react';
import type { ChimeTone, PaVoiceName, UserSettings } from '../types/scheduler';
import { PA_VOICE_OPTIONS, REMINDER_OPTIONS } from '../types/scheduler';
import { playChime, requestNotificationPermission } from '../lib/audio';

interface RemindersViewProps {
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<Omit<UserSettings, 'ownerId' | 'updatedAt'>>) => Promise<void>;
}

export function RemindersView({ settings, onUpdateSettings }: RemindersViewProps) {
  const [permission, setPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const flashSaved = (msg = 'Preferences saved') => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleEnableBrowserAlerts = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      await onUpdateSettings({ browserNotificationsEnabled: true });
      flashSaved('Browser notifications enabled');
    } else {
      await onUpdateSettings({ browserNotificationsEnabled: false });
      flashSaved('Permission was not granted by browser');
    }
  };

  const handleToneSelect = async (tone: ChimeTone) => {
    playChime(tone);
    await onUpdateSettings({ chimeTone: tone });
    flashSaved();
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8">
      <div className="max-w-2xl space-y-8">
        <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[#F1F5F9]">Reminders & assistant studio</h2>
            <p className="text-xs text-[#94A3B8]">
              Control how Cadence notifies you, your working hours, and your PA voice persona.
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs text-[#BBF7D0] whitespace-nowrap shrink-0">{savedNotice}</span>
          )}
        </div>

        {/* Notifications section */}
        <section className="space-y-4 border-b border-white/8 pb-8">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Alert channels</h3>

          <div className="flex flex-wrap items-center justify-between gap-4 py-2">
            <div className="space-y-0.5">
              <div className="text-sm text-[#F1F5F9]">Browser desktop notifications</div>
              <div className="text-xs text-[#94A3B8]">
                {permission === 'unsupported'
                  ? 'Not supported in this browser window. In-app banners still fire.'
                  : permission === 'granted'
                  ? 'Granted by browser — desktop popups will appear on schedule.'
                  : permission === 'denied'
                  ? 'Blocked in browser site settings. Re-enable there to receive desktop alerts.'
                  : 'Prompt your browser to display native alerts when blocks approach.'}
              </div>
            </div>

            {permission === 'granted' ? (
              <button
                type="button"
                onClick={async () => {
                  await onUpdateSettings({
                    browserNotificationsEnabled: !settings.browserNotificationsEnabled,
                  });
                  flashSaved();
                }}
                className={`h-8 px-3.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  settings.browserNotificationsEnabled
                    ? 'bg-[#16A34A]/15 border-[#16A34A]/40 text-[#BBF7D0]'
                    : 'bg-[#121720] border-white/10 text-[#CBD5E1]'
                }`}
              >
                {settings.browserNotificationsEnabled ? 'Enabled' : 'Paused'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEnableBrowserAlerts}
                disabled={permission === 'unsupported'}
                className="h-8 px-3.5 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] disabled:opacity-40 text-[#090C10] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bell className="w-3.5 h-3.5" />
                Enable alerts
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 py-2">
            <div className="space-y-0.5">
              <div className="text-sm text-[#F1F5F9]">Sound chime</div>
              <div className="text-xs text-[#94A3B8]">
                Play a subtle studio chime alongside every in-app reminder banner.
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => playChime(settings.chimeTone)}
                className="h-8 px-3 rounded-lg bg-[#121720] border border-white/10 hover:bg-white/6 text-xs text-[#CBD5E1] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Test chime
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onUpdateSettings({ soundEnabled: !settings.soundEnabled });
                  flashSaved();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  settings.soundEnabled
                    ? 'bg-[#7C8CFF]/15 border-[#7C8CFF]/40 text-[#B5BEFF]'
                    : 'bg-[#121720] border-white/10 text-[#94A3B8]'
                }`}
              >
                {settings.soundEnabled ? 'On' : 'Muted'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            {([
              { id: 'glass', name: 'Glass Ping', desc: 'Crisp high harmonic' },
              { id: 'bell', name: 'Warm Bell', desc: 'Gentle resonant chord' },
              { id: 'pulse', name: 'Focus Pulse', desc: 'Rising three-note cue' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleToneSelect(t.id)}
                className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                  settings.chimeTone === t.id
                    ? 'bg-[#7C8CFF]/12 border-[#7C8CFF]/45'
                    : 'bg-[#121720] border-white/8 hover:border-white/16'
                }`}
              >
                <div className="text-xs font-semibold text-[#F1F5F9]">{t.name}</div>
                <div className="text-[11px] text-[#94A3B8] mt-0.5">{t.desc}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label htmlFor="default-lead" className="text-sm text-[#F1F5F9]">
              Default reminder lead time
            </label>
            <select
              id="default-lead"
              value={settings.defaultReminderMinutes}
              onChange={async (e) => {
                await onUpdateSettings({ defaultReminderMinutes: Number(e.target.value) });
                flashSaved();
              }}
              className="h-9 px-3 rounded-lg bg-[#121720] border border-white/10 text-xs text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
            >
              {REMINDER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Working hours section */}
        <section className="space-y-4 border-b border-white/8 pb-8">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Working hours</h3>
          <p className="text-xs text-[#94A3B8]">
            Your PA prioritizes these hours when suggesting or auto-placing open slots.
          </p>

          <div className="grid grid-cols-2 gap-4 max-w-sm">
            <div className="space-y-1.5">
              <label htmlFor="work-start" className="block text-xs text-[#94A3B8]">
                Start of day
              </label>
              <input
                id="work-start"
                type="time"
                value={settings.workingHoursStart}
                onChange={async (e) => {
                  await onUpdateSettings({ workingHoursStart: e.target.value });
                  flashSaved();
                }}
                className="w-full h-9 px-3 rounded-lg bg-[#121720] border border-white/10 text-sm font-mono tabular-nums text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="work-end" className="block text-xs text-[#94A3B8]">
                End of day
              </label>
              <input
                id="work-end"
                type="time"
                value={settings.workingHoursEnd}
                onChange={async (e) => {
                  await onUpdateSettings({ workingHoursEnd: e.target.value });
                  flashSaved();
                }}
                className="w-full h-9 px-3 rounded-lg bg-[#121720] border border-white/10 text-sm font-mono tabular-nums text-[#F1F5F9] focus:border-[#7C8CFF] focus:outline-none [color-scheme:dark]"
              />
            </div>
          </div>
        </section>

        {/* PA voice section */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Voice PA persona</h3>
              <p className="text-xs text-[#94A3B8]">
                Applies to live voice sessions and optional spoken replies in chat mode.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await onUpdateSettings({ autoSpeakReplies: !settings.autoSpeakReplies });
                flashSaved();
              }}
              className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                settings.autoSpeakReplies
                  ? 'bg-[#7C8CFF]/15 border-[#7C8CFF]/40 text-[#B5BEFF]'
                  : 'bg-[#121720] border-white/10 text-[#94A3B8]'
              }`}
            >
              Speak chat replies: {settings.autoSpeakReplies ? 'On' : 'Off'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {PA_VOICE_OPTIONS.map((v) => (
              <button
                key={v.value}
                type="button"
                onClick={async () => {
                  await onUpdateSettings({ paVoiceName: v.value as PaVoiceName });
                  flashSaved();
                }}
                className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                  settings.paVoiceName === v.value
                    ? 'bg-[#7C8CFF]/12 border-[#7C8CFF]/45'
                    : 'bg-[#121720] border-white/8 hover:border-white/16'
                }`}
              >
                <div className="text-xs font-semibold text-[#F1F5F9]">{v.label}</div>
                <div className="text-[11px] text-[#94A3B8] mt-0.5">{v.style}</div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
