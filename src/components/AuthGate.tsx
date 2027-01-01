import { useState } from 'react';
import { Bell, CalendarClock, Mic } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  error: string | null;
}

export function AuthGate({ onSignIn, error }: AuthGateProps) {
  const [loading, setLoading] = useState(false);

  const handleSignIn = async () => {
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#090C10] text-[#F1F5F9] grid lg:grid-cols-12 items-stretch">
      {/* Left focal studio visual */}
      <div className="relative hidden lg:flex lg:col-span-7 overflow-hidden bg-[#0D1117]">
        <img
          src="/src/assets/images/auth_studio_backdrop_1798825981523.jpg"
          alt="Calm dark focus studio desk with analog clock and acoustic monitor"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090C10] via-[#090C10]/45 to-[#090C10]/20" />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#090C10]/90" />

        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="font-display text-xl font-semibold tracking-tight text-[#F1F5F9]">
            Cadence
          </div>

          <div className="max-w-lg space-y-4">
            <h1 className="text-4xl font-semibold tracking-tight leading-[1.12] text-balance text-white">
              Speak your plan. Let your schedule arrange itself.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#CBD5E1]/90">
              A quiet, dark focus studio where your voice personal assistant maps work blocks, resolves overlaps, and alerts you right on time.
            </p>
          </div>
        </div>
      </div>

      {/* Right clean auth column */}
      <div className="lg:col-span-5 flex flex-col justify-center px-8 py-14 sm:px-14 lg:px-16 bg-[#090C10] border-l border-white/8">
        <div className="max-w-sm w-full mx-auto space-y-10">
          <div className="space-y-3">
            <div className="lg:hidden font-display text-xl font-semibold tracking-tight text-[#F1F5F9] mb-6">
              Cadence
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              Sign in to your studio
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Your timeline, alert preferences, and assistant conversation history stay synced across every device.
            </p>
          </div>

          <div className="space-y-5 border-y border-white/8 py-6">
            <div className="flex items-start gap-3.5">
              <Mic className="w-4 h-4 text-[#7C8CFF] mt-0.5 shrink-0" />
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-[#F1F5F9]">Live voice personal assistant</div>
                <div className="text-xs text-[#94A3B8] leading-relaxed">
                  Discuss your day aloud while blocks are created, shifted, and de-conflicted automatically.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <CalendarClock className="w-4 h-4 text-[#7C8CFF] mt-0.5 shrink-0" />
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-[#F1F5F9]">Time-blocked focus workspace</div>
                <div className="text-xs text-[#94A3B8] leading-relaxed">
                  Drag, resize, and review Today, Week, and Upcoming views with one-click undo.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Bell className="w-4 h-4 text-[#7C8CFF] mt-0.5 shrink-0" />
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-[#F1F5F9]">Multi-channel reminders</div>
                <div className="text-xs text-[#94A3B8] leading-relaxed">
                  Browser alerts, synthesized studio chimes, and an actionable in-app focus banner.
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="text-xs text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3.5 py-2.5 leading-relaxed">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="w-full h-11 px-4 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] disabled:opacity-60 text-[#090C10] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.8 12.23c0-.72-.06-1.42-.18-2.1H12v3.98h5.5a4.71 4.71 0 0 1-2.04 3.09v2.57h3.3c1.93-1.78 3.04-4.4 3.04-7.54Z"
                />
                <path
                  fill="currentColor"
                  d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.57c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.65A10 10 0 0 0 12 22Z"
                />
                <path
                  fill="currentColor"
                  d="M6.3 13.73A5.97 5.97 0 0 1 5.99 12c0-.6.11-1.18.31-1.73V7.62H2.89A10 10 0 0 0 2 12c0 1.61.39 3.14 1.09 4.38l3.21-2.65Z"
                />
                <path
                  fill="currentColor"
                  d="M12 6.07c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.05 3.01 14.74 2 12 2a10 10 0 0 0-9.11 5.62l3.41 2.65c.8-2.41 3.05-4.2 5.7-4.2Z"
                />
              </svg>
              {loading ? 'Signing in...' : 'Continue with Google'}
            </button>
            <p className="text-[12px] text-[#64748B] text-center">
              Private workspace · Encrypted per-account cloud storage
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
