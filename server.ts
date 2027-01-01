import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Type,
  type FunctionDeclaration,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared Gemini clients (server-only)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_VOICES = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
const SAFE_VOICE = (v: unknown): string =>
  typeof v === 'string' && ALLOWED_VOICES.has(v) ? v : 'Zephyr';

function buildPaSystemInstruction(context: {
  displayName?: string;
  currentDateTime?: string;
  timezone?: string;
  workingHoursStart?: string;
  workingHoursEnd?: string;
  defaultReminderMinutes?: number;
  scheduleSummary?: string;
}) {
  const userName = context.displayName || 'there';
  return [
    `You are Cadence, a sharp, warm, calm executive Personal Assistant managing ${userName}'s work schedule.`,
    `Current local date & time: ${context.currentDateTime || new Date().toISOString()} (${context.timezone || 'UTC'}).`,
    `User's preferred working hours: ${context.workingHoursStart || '09:00'} to ${context.workingHoursEnd || '18:00'}.`,
    `Default reminder lead time: ${typeof context.defaultReminderMinutes === 'number' ? context.defaultReminderMinutes : 10} minutes before start.`,
    ``,
    `Your job:`,
    `- Talk naturally and concisely like a real PA. Keep spoken replies crisp (1 to 3 short sentences) unless the user asks for a detailed breakdown.`,
    `- Directly execute schedule mutations with your tools whenever the user asks to add, schedule, move, reschedule, update, complete, cancel, or delete work blocks. Do NOT merely suggest edits when the user asked you to handle it—do it immediately and briefly confirm what you changed (date, time, title, reminder).`,
    `- Always check the current schedule snapshot below for time overlaps before adding or moving a block. If there is a conflict, either pick the nearest clean slot or flag the overlap clearly and offer to shift it.`,
    `- Infer reasonable durations (e.g., 30m quick call, 60m meeting, 90m deep work) when unspecified.`,
    `- Convert relative dates ("today", "tomorrow", "next Monday", "this evening") using the current local date & time above. Always use YYYY-MM-DD for date and 24-hour HH:mm for startTime/endTime.`,
    `- Never invent fake event IDs. Only pass an eventId that appears in the current schedule snapshot below.`,
    ``,
    `Current Schedule Snapshot:`,
    context.scheduleSummary || '(No events scheduled yet.)',
  ].join('\n');
}

// Interactions API tools (JSON Schema lowercase types)
const interactionTools = [
  {
    type: 'function' as const,
    name: 'create_event',
    description: 'Create and save a new scheduled work block on the user calendar.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short descriptive title of the work block (max 120 chars).' },
        date: { type: 'string', description: 'Local date in YYYY-MM-DD format.' },
        startTime: { type: 'string', description: 'Start time in 24-hour HH:mm format.' },
        endTime: { type: 'string', description: 'End time in 24-hour HH:mm format (must be after startTime).' },
        category: {
          type: 'string',
          enum: ['Deep Work', 'Meeting', 'Admin', 'Personal', 'Break'],
          description: 'Category of work block.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Task priority level.',
        },
        notes: { type: 'string', description: 'Optional brief context or agenda notes.' },
        reminderMinutes: {
          type: 'integer',
          description: 'Minutes before start time to notify the user (-1 disables, 0 = at start, 5/10/15/30 typical).',
        },
      },
      required: ['title', 'date', 'startTime', 'endTime'],
    },
  },
  {
    type: 'function' as const,
    name: 'update_event',
    description: 'Update, reschedule, rename, or mark completed an existing scheduled work block by eventId.',
    parameters: {
      type: 'object',
      properties: {
        eventId: { type: 'string', description: 'Exact ID of the event from the current schedule snapshot.' },
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        startTime: { type: 'string', description: '24-hour HH:mm' },
        endTime: { type: 'string', description: '24-hour HH:mm' },
        category: { type: 'string', enum: ['Deep Work', 'Meeting', 'Admin', 'Personal', 'Break'] },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        status: { type: 'string', enum: ['scheduled', 'completed', 'missed'] },
        notes: { type: 'string' },
        reminderMinutes: { type: 'integer' },
      },
      required: ['eventId'],
    },
  },
  {
    type: 'function' as const,
    name: 'delete_event',
    description: 'Delete/cancel an existing scheduled work block by eventId.',
    parameters: {
      type: 'object',
      properties: {
        eventId: { type: 'string', description: 'Exact ID of the event to remove.' },
        reason: { type: 'string', description: 'Short reason for canceling.' },
      },
      required: ['eventId'],
    },
  },
  {
    type: 'function' as const,
    name: 'find_free_slots',
    description: 'Find open time slots on a specific date based on working hours and existing scheduled blocks.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Local date YYYY-MM-DD to check availability.' },
        durationMinutes: { type: 'integer', description: 'Desired slot length in minutes (default 60).' },
      },
      required: ['date'],
    },
  },
  {
    type: 'function' as const,
    name: 'list_schedule',
    description: 'Fetch the user schedule for a specific date or range to answer questions accurately.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Optional YYYY-MM-DD date filter.' },
      },
    },
  },
];

// Live API tools (GenAI Type enum)
const liveToolDeclarations: FunctionDeclaration[] = [
  {
    name: 'create_event',
    description: 'Create and immediately save a new scheduled work block on the user calendar.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short title (max 120 chars).' },
        date: { type: Type.STRING, description: 'Local date YYYY-MM-DD.' },
        startTime: { type: Type.STRING, description: '24-hour HH:mm.' },
        endTime: { type: Type.STRING, description: '24-hour HH:mm.' },
        category: { type: Type.STRING, description: 'Deep Work, Meeting, Admin, Personal, or Break.' },
        priority: { type: Type.STRING, description: 'low, medium, or high.' },
        notes: { type: Type.STRING, description: 'Optional short notes.' },
        reminderMinutes: { type: Type.INTEGER, description: 'Minutes before start to remind (-1 disables).' },
      },
      required: ['title', 'date', 'startTime', 'endTime'],
    },
  },
  {
    name: 'update_event',
    description: 'Update, reschedule, rename, change reminder, or mark complete an existing work block.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventId: { type: Type.STRING, description: 'Exact ID from the schedule snapshot.' },
        title: { type: Type.STRING },
        date: { type: Type.STRING },
        startTime: { type: Type.STRING },
        endTime: { type: Type.STRING },
        category: { type: Type.STRING },
        priority: { type: Type.STRING },
        status: { type: Type.STRING, description: 'scheduled, completed, or missed.' },
        notes: { type: Type.STRING },
        reminderMinutes: { type: Type.INTEGER },
      },
      required: ['eventId'],
    },
  },
  {
    name: 'delete_event',
    description: 'Remove/cancel a scheduled work block by eventId.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventId: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['eventId'],
    },
  },
  {
    name: 'find_free_slots',
    description: 'Check open time slots on a given date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'YYYY-MM-DD' },
        durationMinutes: { type: Type.INTEGER },
      },
      required: ['date'],
    },
  },
  {
    name: 'list_schedule',
    description: 'List current schedule blocks for a date or all upcoming dates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Optional YYYY-MM-DD.' },
      },
    },
  },
];

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Please check your API key configuration in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI usage limit reached right now. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: raw.slice(0, 260) || 'Unexpected assistant error.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Turn 1 of PA text/voice-note chat
  app.post('/api/pa/chat', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      }
      const { prompt, history, context } = req.body ?? {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'A message prompt is required.' });
      }

      const systemInstruction = buildPaSystemInstruction(context ?? {});
      const priorMessages = Array.isArray(history)
        ? history
            .slice(-10)
            .filter(
              (m: { role?: string; text?: string }) =>
                (m.role === 'user' || m.role === 'assistant') &&
                typeof m.text === 'string' &&
                m.text.trim()
            )
            .map((m: { role: string; text: string }) =>
              m.role === 'user'
                ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 2000) }] }
                : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 2000) }] }
            )
        : [];

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          ...priorMessages,
          { type: 'user_input', content: [{ type: 'text', text: prompt.trim().slice(0, 4000) }] },
        ],
        system_instruction: systemInstruction,
        tools: interactionTools,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const steps = interaction.steps ?? [];
      const functionCalls = steps
        .filter((s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call')
        .map((c) => ({
          id: c.id,
          name: c.name,
          args: (c.arguments ?? {}) as Record<string, unknown>,
        }));

      res.json({
        reply: interaction.output_text ?? '',
        toolCalls: functionCalls,
        steps,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Turn 2 continuation after client executes Firestore tool calls
  app.post('/api/pa/chat/continue', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      }
      const { userPrompt, history, priorSteps, toolResults, context } = req.body ?? {};
      if (!Array.isArray(priorSteps) || !Array.isArray(toolResults)) {
        return res.status(400).json({ error: 'Missing continuation steps or tool results.' });
      }

      const systemInstruction = buildPaSystemInstruction(context ?? {});
      const priorMessages = Array.isArray(history)
        ? history
            .slice(-10)
            .filter(
              (m: { role?: string; text?: string }) =>
                (m.role === 'user' || m.role === 'assistant') &&
                typeof m.text === 'string' &&
                m.text.trim()
            )
            .map((m: { role: string; text: string }) =>
              m.role === 'user'
                ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 2000) }] }
                : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 2000) }] }
            )
        : [];

      const resultSteps = toolResults.map(
        (tr: { callId: string; name: string; result: unknown }) => ({
          type: 'function_result' as const,
          call_id: tr.callId,
          name: tr.name,
          result: typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result),
        })
      );

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          ...priorMessages,
          { type: 'user_input', content: [{ type: 'text', text: String(userPrompt ?? '').slice(0, 4000) }] },
          ...priorSteps,
          ...resultSteps,
        ],
        system_instruction: systemInstruction,
        tools: interactionTools,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const steps = interaction.steps ?? [];
      const moreToolCalls = steps
        .filter((s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call')
        .map((c) => ({
          id: c.id,
          name: c.name,
          args: (c.arguments ?? {}) as Record<string, unknown>,
        }));

      res.json({
        reply: interaction.output_text ?? '',
        toolCalls: moreToolCalls,
        steps,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Voice-note transcription using gemini-3.5-transcribe (v1beta)
  app.post('/api/pa/transcribe', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      }
      const { audioBase64, mimeType } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || !audioBase64.length) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }
      const allowedMime = typeof mimeType === 'string' && mimeType.startsWith('audio/')
        ? mimeType.split(';')[0]
        : 'audio/webm';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: allowedMime,
          },
          {
            type: 'text',
            text: 'Transcribe this audio accurately. Output only the spoken words without extra commentary.',
          },
        ],
        store: false,
      });

      res.json({ text: (interaction.output_text ?? '').trim() });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Text-to-speech reply using gemini-3.8-flash-lite-tts (v1beta)
  app.post('/api/pa/speak', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      }
      const { text, voice } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Text is required for speech generation.' });
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.trim().slice(0, 1200),
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Calm, poised, helpful executive personal assistant',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice: SAFE_VOICE(voice),
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(500).json({ error: 'No audio was returned by speech synthesis.' });
      }
      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const server = http.createServer(app);

  // Real-time bidirectional Live Voice PA WebSocket bridge (/live)
  const wss = new WebSocketServer({ server, path: '/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'init') {
          if (!process.env.GEMINI_API_KEY) {
            sendSafe({ type: 'error', message: 'Gemini API key is not configured on the server.' });
            return;
          }
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore
            }
          }

          const systemInstruction = buildPaSystemInstruction(msg.context ?? {});
          const voiceName = SAFE_VOICE(msg.voiceName);

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: liveToolDeclarations }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendSafe({ type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  sendSafe({ type: 'input_transcript', text: content.inputTranscription.text });
                }
                if (content?.outputTranscription?.text) {
                  sendSafe({ type: 'output_transcript', text: content.outputTranscription.text });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendSafe({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (content?.interrupted) {
                  sendSafe({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  sendSafe({ type: 'turn_complete' });
                }
                const calls = message.toolCall?.functionCalls ?? [];
                if (calls.length > 0) {
                  sendSafe({
                    type: 'tool_call',
                    calls: calls.map((c) => ({
                      id: c.id || crypto.randomUUID(),
                      name: c.name || '',
                      args: (c.args ?? {}) as Record<string, unknown>,
                    })),
                  });
                }
              },
              onerror: (event) => {
                const errMsg =
                  event && typeof event === 'object' && 'message' in event
                    ? String((event as { message: unknown }).message)
                    : 'Live voice connection encountered an error.';
                sendSafe({ type: 'error', message: errMsg });
              },
              onclose: () => {
                if (!isClosing) {
                  sendSafe({ type: 'closed' });
                }
              },
            },
          });
          return;
        }

        if (msg.type === 'audio' && liveSession && typeof msg.data === 'string') {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
          return;
        }

        if (msg.type === 'text' && liveSession && typeof msg.text === 'string' && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
          return;
        }

        if (msg.type === 'context_update' && liveSession) {
          const systemInstruction = buildPaSystemInstruction(msg.context ?? {});
          liveSession.sendContextUpdate({ systemInstruction });
          return;
        }

        if (msg.type === 'tool_response' && liveSession && Array.isArray(msg.responses)) {
          liveSession.sendToolResponse({
            functionResponses: msg.responses.map(
              (r: { id: string; name: string; response: Record<string, unknown> }) => ({
                id: r.id,
                name: r.name,
                response: r.response,
              })
            ),
          });
          return;
        }

        if (msg.type === 'stop' && liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
          liveSession = null;
          sendSafe({ type: 'closed' });
        }
      } catch (err) {
        const formatted = formatApiError(err);
        sendSafe({ type: 'error', message: formatted.message });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const indexCandidate = fs.existsSync(path.join(distDir, 'index.html'))
      ? distDir
      : path.resolve(__dirname, 'dist');
    app.use(express.static(indexCandidate));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(indexCandidate, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cadence server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Cadence server:', err);
  process.exit(1);
});
