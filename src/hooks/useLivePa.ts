import { useCallback, useEffect, useRef, useState } from 'react';
import { base64Pcm16ToFloat32, computeRms, float32ToBase64Pcm16 } from '../lib/audio';
import type { PaVoiceName } from '../types/scheduler';

export type LiveStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

interface LiveContext {
  displayName: string;
  currentDateTime: string;
  timezone: string;
  workingHoursStart: string;
  workingHoursEnd: string;
  defaultReminderMinutes: number;
  scheduleSummary: string;
}

interface UseLivePaOptions {
  voiceName: PaVoiceName;
  getContext: () => LiveContext;
  onToolCalls: (calls: Array<{ id: string; name: string; args: Record<string, unknown> }>) => Promise<Array<{ id: string; name: string; response: Record<string, unknown> }>>;
  onTurnTranscript: (role: 'user' | 'assistant', text: string) => void;
}

export function useLivePa({
  voiceName,
  getContext,
  onToolCalls,
  onTurnTranscript,
}: UseLivePaOptions) {
  const [status, setStatus] = useState<LiveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [inputTranscript, setInputTranscript] = useState('');
  const [outputTranscript, setOutputTranscript] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef(false);
  const levelRef = useRef(0);
  const inputBufferTextRef = useRef('');
  const outputBufferTextRef = useRef('');
  const onToolCallsRef = useRef(onToolCalls);
  const onTurnTranscriptRef = useRef(onTurnTranscript);
  const getContextRef = useRef(getContext);

  useEffect(() => {
    onToolCallsRef.current = onToolCalls;
    onTurnTranscriptRef.current = onTurnTranscript;
    getContextRef.current = getContext;
  }, [onToolCalls, onTurnTranscript, getContext]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    });
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  }, []);

  const stopSession = useCallback(() => {
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    stopPlaybackQueue();
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }

    if (inputBufferTextRef.current.trim()) {
      onTurnTranscriptRef.current('user', inputBufferTextRef.current.trim());
      inputBufferTextRef.current = '';
    }
    if (outputBufferTextRef.current.trim()) {
      onTurnTranscriptRef.current('assistant', outputBufferTextRef.current.trim());
      outputBufferTextRef.current = '';
    }
    setInputTranscript('');
    setOutputTranscript('');
    levelRef.current = 0;
    setStatus('idle');
  }, [stopPlaybackQueue]);

  const playPcm24k = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const samples = base64Pcm16ToFloat32(base64Audio);
    if (!samples.length) return;
    levelRef.current = Math.max(levelRef.current * 0.6, computeRms(samples));

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.add(src);
    setStatus('speaking');

    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setStatus('listening');
      }
    };
  }, []);

  const startSession = useCallback(async () => {
    if (status === 'connecting' || status === 'listening' || status === 'speaking') return;
    setError(null);
    setInputTranscript('');
    setOutputTranscript('');
    inputBufferTextRef.current = '';
    outputBufferTextRef.current = '';
    setStatus('connecting');

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = mediaStream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            voiceName,
            context: getContextRef.current(),
          })
        );
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            setStatus('listening');
            // Begin streaming 16kHz PCM mic frames
            const source = inputCtx.createMediaStreamSource(mediaStream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            source.connect(processor);
            processor.connect(inputCtx.destination);

            processor.onaudioprocess = (e) => {
              if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
              const channel = e.inputBuffer.getChannelData(0);
              const rms = computeRms(channel);
              if (activeSourcesRef.current.size === 0) {
                levelRef.current = levelRef.current * 0.65 + rms * 0.35;
              }
              const base64 = float32ToBase64Pcm16(channel);
              ws.send(JSON.stringify({ type: 'audio', data: base64 }));
            };
          } else if (msg.type === 'audio' && typeof msg.data === 'string') {
            playPcm24k(msg.data);
          } else if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
            inputBufferTextRef.current += msg.text;
            setInputTranscript(inputBufferTextRef.current.trim());
          } else if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
            outputBufferTextRef.current += msg.text;
            setOutputTranscript(outputBufferTextRef.current.trim());
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
            if (outputBufferTextRef.current.trim()) {
              onTurnTranscriptRef.current('assistant', outputBufferTextRef.current.trim());
              outputBufferTextRef.current = '';
              setOutputTranscript('');
            }
            setStatus('listening');
          } else if (msg.type === 'turn_complete') {
            if (inputBufferTextRef.current.trim()) {
              onTurnTranscriptRef.current('user', inputBufferTextRef.current.trim());
              inputBufferTextRef.current = '';
              setInputTranscript('');
            }
            if (outputBufferTextRef.current.trim()) {
              onTurnTranscriptRef.current('assistant', outputBufferTextRef.current.trim());
              outputBufferTextRef.current = '';
              setOutputTranscript('');
            }
          } else if (msg.type === 'tool_call' && Array.isArray(msg.calls)) {
            const responses = await onToolCallsRef.current(msg.calls);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'tool_response', responses }));
            }
          } else if (msg.type === 'error') {
            setError(msg.message || 'Voice PA error.');
            setStatus('error');
          } else if (msg.type === 'closed') {
            setStatus('idle');
          }
        } catch (err) {
          console.error('Live PA message handling error:', err);
        }
      };

      ws.onerror = () => {
        setError('Unable to connect to the live voice assistant. Please retry.');
        setStatus('error');
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          stopSession();
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone access was denied. Enable mic permission in your browser to talk to your PA.'
          : err instanceof Error
          ? err.message
          : 'Could not start microphone session.';
      setError(msg);
      setStatus('error');
      stopSession();
      setStatus('error');
      setError(msg);
    }
  }, [playPcm24k, status, stopPlaybackQueue, stopSession, voiceName]);

  const sendContextUpdate = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'context_update',
          context: getContextRef.current(),
        })
      );
    }
  }, []);

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (inputCtxRef.current) void inputCtxRef.current.close();
      if (outputCtxRef.current) void outputCtxRef.current.close();
    };
  }, []);

  return {
    status,
    error,
    muted,
    setMuted,
    inputTranscript,
    outputTranscript,
    levelRef,
    startSession,
    stopSession,
    sendContextUpdate,
    clearError: () => setError(null),
  };
}
