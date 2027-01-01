import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { PaActionReceipt, PaMessage, PaVoiceName } from '../types/scheduler';
import type { LiveStatus } from '../hooks/useLivePa';
import { blobToBase64 } from '../lib/audio';

interface PaStudioPanelProps {
  mode: 'voice' | 'chat';
  onModeChange: (mode: 'voice' | 'chat') => void;
  liveStatus: LiveStatus;
  liveError: string | null;
  liveMuted: boolean;
  onToggleMute: () => void;
  onStartLive: () => void;
  onStopLive: () => void;
  onClearLiveError: () => void;
  inputTranscript: string;
  outputTranscript: string;
  levelRef: React.MutableRefObject<number>;
  messages: PaMessage[];
  chatBusy: boolean;
  chatError: string | null;
  onSendChat: (text: string, source: 'text' | 'voice-note') => Promise<void>;
  onClearHistory: () => Promise<void>;
  recentActions: PaActionReceipt[];
  onUndoAction: (receipt: PaActionReceipt) => Promise<void>;
  paVoiceName: PaVoiceName;
  onCloseMobile?: () => void;
}

const VOICE_PROMPTS = [
  'What does my day look like today?',
  'Block 90 minutes of deep work tomorrow morning',
  'Find me an open 1-hour slot this afternoon',
];

export function PaStudioPanel({
  mode,
  onModeChange,
  liveStatus,
  liveError,
  liveMuted,
  onToggleMute,
  onStartLive,
  onStopLive,
  onClearLiveError,
  inputTranscript,
  outputTranscript,
  levelRef,
  messages,
  chatBusy,
  chatError,
  onSendChat,
  onClearHistory,
  recentActions,
  onUndoAction,
  paVoiceName,
  onCloseMobile,
}: PaStudioPanelProps) {
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const isLiveActive =
    liveStatus === 'connecting' || liveStatus === 'listening' || liveStatus === 'speaking';

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, chatBusy]);

  // Real-time audio waveform visualizer driven by levelRef
  useEffect(() => {
    if (mode !== 'voice') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const bars = 28;
    const draw = (time: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const level = isLiveActive ? levelRef.current : 0;
      const barW = 3;
      const gap = (w - bars * barW) / (bars - 1);

      for (let i = 0; i < bars; i++) {
        const norm = (i / (bars - 1)) * 2 - 1;
        const envelope = Math.max(0.18, 1 - norm * norm * 0.85);
        const wave = isLiveActive
          ? Math.abs(Math.sin(time * 0.006 + i * 0.42)) * (0.25 + level * 1.4)
          : 0.08;
        const barH = Math.max(3, Math.min(h - 4, wave * h * envelope));
        const x = i * (barW + gap);
        const y = (h - barH) / 2;

        ctx.fillStyle =
          liveStatus === 'speaking'
            ? 'rgba(124, 140, 255, 0.95)'
            : liveStatus === 'listening'
            ? liveMuted
              ? 'rgba(148, 163, 184, 0.35)'
              : 'rgba(181, 190, 255, 0.85)'
            : 'rgba(148, 163, 184, 0.22)';
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 2);
        ctx.fill();
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mode, isLiveActive, liveStatus, liveMuted, levelRef]);

  const handleChatSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || chatBusy) return;
    setDraft('');
    await onSendChat(trimmed, 'text');
  };

  const toggleVoiceNoteRecording = async () => {
    setRecordError(null);
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;

        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/pa/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType: blob.type || 'audio/webm' }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Transcription failed.');
          if (data.text?.trim()) {
            await onSendChat(data.text.trim(), 'voice-note');
          } else {
            setRecordError('No clear speech detected. Please try again.');
          }
        } catch (err) {
          setRecordError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecording(true);
    } catch {
      setRecordError('Microphone access denied. Enable mic permission to record voice notes.');
    }
  };

  const speakMessage = async (msg: PaMessage) => {
    if (speakingId === msg.id) {
      audioPlayerRef.current?.pause();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(msg.id);
    try {
      const res = await fetch('/api/pa/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.text, voice: paVoiceName }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) throw new Error(data.error || 'Speech unavailable.');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioPlayerRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch {
      setSpeakingId(null);
    }
  };

  const statusText =
    liveStatus === 'connecting'
      ? 'Connecting...'
      : liveStatus === 'listening'
      ? liveMuted
        ? 'Mic muted'
        : 'Listening'
      : liveStatus === 'speaking'
      ? 'Speaking'
      : liveStatus === 'error'
      ? 'Connection issue'
      : 'Ready';

  return (
    <aside className="flex flex-col h-full w-full bg-[#0D1117] border-l border-white/8">
      {/* Header */}
      <div className="h-14 px-4 flex items-center justify-between gap-2 border-b border-white/8 shrink-0">
        <div className="flex items-center p-0.5 rounded-lg bg-[#121720] border border-white/8">
          <button
            type="button"
            onClick={() => onModeChange('voice')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'voice' ? 'bg-[#1D2636] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Live Voice
          </button>
          <button
            type="button"
            onClick={() => onModeChange('chat')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'chat' ? 'bg-[#1D2636] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Chat
          </button>
        </div>

        <div className="flex items-center gap-1">
          {mode === 'chat' && messages.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              title="Clear chat history"
              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#FCA5A5] hover:bg-white/6 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close assistant panel"
              className="lg:hidden p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {mode === 'voice' ? (
        <div className="flex-1 flex flex-col justify-between p-5 overflow-y-auto gap-5">
          <div className="flex flex-col items-center text-center pt-3 space-y-5">
            {/* Tactile acoustic dial */}
            <div className="relative w-36 h-36 rounded-full overflow-hidden border border-white/10 bg-[#121720]">
              <img
                src="/src/assets/images/pa_acoustic_dial_1798825981798.jpg"
                alt="Cadence voice assistant dial"
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  isLiveActive ? 'opacity-100' : 'opacity-70'
                }`}
              />
              {isLiveActive && (
                <div
                  className={`absolute inset-0 rounded-full ring-2 ring-inset ${
                    liveStatus === 'speaking' ? 'ring-[#7C8CFF]' : 'ring-[#B5BEFF]/60'
                  }`}
                />
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-center gap-2 text-sm font-medium text-[#F1F5F9]">
                {isLiveActive && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      liveStatus === 'speaking'
                        ? 'bg-[#7C8CFF]'
                        : liveMuted
                        ? 'bg-[#64748B]'
                        : 'bg-[#16A34A]'
                    }`}
                  />
                )}
                <span>{statusText}</span>
                <span className="text-[#64748B]" aria-hidden="true">·</span>
                <span className="text-xs font-normal text-[#94A3B8]">{paVoiceName}</span>
              </div>
              <p className="text-xs text-[#94A3B8] max-w-[260px] leading-relaxed">
                Speak freely to add, move, or review blocks. Changes apply automatically with undo below.
              </p>
            </div>

            {/* Real-time audio waveform */}
            <canvas
              ref={canvasRef}
              width={260}
              height={42}
              className="w-[260px] h-[42px]"
              aria-hidden="true"
            />

            {/* Voice controls */}
            <div className="flex items-center gap-2.5">
              {!isLiveActive ? (
                <button
                  type="button"
                  onClick={onStartLive}
                  className="h-10 px-5 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] text-[#090C10] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Mic className="w-4 h-4" />
                  Start Voice PA
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`h-10 px-3.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      liveMuted
                        ? 'bg-[#D97706]/15 border-[#D97706]/40 text-[#FDE68A]'
                        : 'bg-[#121720] border-white/12 text-[#F1F5F9] hover:bg-white/6'
                    }`}
                  >
                    {liveMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    {liveMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    onClick={onStopLive}
                    className="h-10 px-4 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#FCA5A5] hover:bg-[#DC2626]/25 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    End session
                  </button>
                </>
              )}
            </div>

            {liveError && (
              <div className="w-full text-left text-xs text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/28 rounded-lg px-3 py-2 flex items-start justify-between gap-2">
                <span className="leading-relaxed">{liveError}</span>
                <button
                  type="button"
                  onClick={onClearLiveError}
                  className="text-[#FCA5A5] hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Live transcripts or example prompts */}
          <div className="space-y-3">
            {(inputTranscript || outputTranscript) ? (
              <div className="space-y-2.5 border-t border-white/8 pt-4">
                {inputTranscript && (
                  <div className="space-y-0.5">
                    <div className="text-[11px] text-[#64748B]">You</div>
                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{inputTranscript}</p>
                  </div>
                )}
                {outputTranscript && (
                  <div className="space-y-0.5">
                    <div className="text-[11px] text-[#B5BEFF]">Cadence</div>
                    <p className="text-xs text-[#F1F5F9] leading-relaxed">{outputTranscript}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 border-t border-white/8 pt-4">
                <div className="text-[11px] font-medium text-[#64748B]">Try saying or asking</div>
                <div className="space-y-1.5">
                  {VOICE_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={async () => {
                        onModeChange('chat');
                        await onSendChat(p, 'text');
                      }}
                      className="w-full text-left text-xs text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#121720] px-3 py-2 rounded-lg border border-white/[0.06] transition-colors cursor-pointer"
                    >
                      “{p}”
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Messages list */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <div className="text-sm font-medium text-[#F1F5F9]">Ask your personal assistant</div>
                <p className="text-xs text-[#94A3B8] max-w-[260px] mx-auto leading-relaxed">
                  Type or record a voice note. Cadence reads your calendar and updates blocks directly.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
                      <span className={msg.role === 'assistant' ? 'text-[#B5BEFF]' : 'text-[#CBD5E1]'}>
                        {msg.role === 'assistant' ? 'Cadence' : 'You'}
                      </span>
                      {msg.source !== 'text' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{msg.source === 'voice' ? 'Live voice' : 'Voice note'}</span>
                        </>
                      )}
                      {msg.localTimestamp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{msg.localTimestamp}</span>
                        </>
                      )}
                    </div>
                    {msg.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => speakMessage(msg)}
                        title="Read reply aloud"
                        className={`p-1 rounded hover:bg-white/6 transition-colors cursor-pointer ${
                          speakingId === msg.id ? 'text-[#7C8CFF]' : 'text-[#64748B]'
                        }`}
                      >
                        <Volume2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <p
                    className={`text-[13px] leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'assistant' ? 'text-[#F1F5F9]' : 'text-[#CBD5E1]'
                    }`}
                  >
                    {msg.text}
                  </p>
                  {msg.actionSummary && (
                    <div className="text-[11px] text-[#B5BEFF]/85 pt-0.5">
                      {msg.actionSummary}
                    </div>
                  )}
                </div>
              ))
            )}
            {chatBusy && (
              <div className="text-xs text-[#94A3B8]">Updating your schedule...</div>
            )}
            {(chatError || recordError) && (
              <div className="text-xs text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/28 rounded-lg px-3 py-2">
                {chatError || recordError}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat composer */}
          <form onSubmit={handleChatSubmit} className="p-3 border-t border-white/8 space-y-2 shrink-0">
            <div className="flex items-end gap-2 bg-[#121720] border border-white/10 rounded-xl px-2.5 py-2 focus-within:border-[#7C8CFF]">
              <button
                type="button"
                onClick={toggleVoiceNoteRecording}
                disabled={transcribing || chatBusy}
                title={recording ? 'Stop recording' : 'Record voice note'}
                className={`p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
                  recording
                    ? 'bg-[#DC2626]/20 text-[#FCA5A5]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/6'
                }`}
              >
                {recording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
              </button>
              <textarea
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleChatSubmit();
                  }
                }}
                placeholder={
                  recording
                    ? 'Recording... tap stop to send'
                    : transcribing
                    ? 'Transcribing audio...'
                    : 'Tell your PA what to schedule...'
                }
                disabled={recording || transcribing}
                className="flex-1 bg-transparent text-[13px] text-[#F1F5F9] placeholder:text-[#64748B] resize-none max-h-28 py-1.5 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || chatBusy || recording || transcribing}
                aria-label="Send message"
                className="p-2 rounded-lg bg-[#7C8CFF] hover:bg-[#96A3FF] disabled:opacity-35 text-[#090C10] transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Automatic PA Action Receipts with Undo */}
      {recentActions.length > 0 && (
        <div className="border-t border-white/8 bg-[#0B0E14] px-4 py-3 space-y-2 max-h-44 overflow-y-auto shrink-0">
          <div className="text-[11px] font-medium text-[#64748B]">Recent automatic changes</div>
          <div className="space-y-1.5">
            {recentActions.slice(0, 4).map((act) => (
              <div
                key={act.id}
                className="flex items-center justify-between gap-2 text-xs py-1"
              >
                <span
                  className={`truncate ${
                    act.undone ? 'line-through text-[#64748B]' : 'text-[#CBD5E1]'
                  }`}
                >
                  {act.summary}
                </span>
                {!act.undone && (
                  <button
                    type="button"
                    onClick={() => onUndoAction(act)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#B5BEFF] hover:text-white shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Undo
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
