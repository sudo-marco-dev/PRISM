/**
 * Lightweight browser Web Speech API helper for Voice-to-Timestamp coaching notes.
 * Gracefully degrades when SpeechRecognition is unavailable.
 */

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as SpeechCtor) : null;
}

export function isVoiceNotesSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export interface VoiceNoteSession {
  stop: () => void;
}

export function startVoiceNoteCapture(callbacks: {
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): VoiceNoteSession | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.("Voice dictation is not supported in this browser.");
    return null;
  }

  try {
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let full = "";
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0]?.transcript ?? "";
      }
      if (full.trim()) {
        callbacks.onTranscript(full.trim());
      }
    };
    rec.onerror = (ev) => {
      callbacks.onError?.(
        ev.error === "not-allowed"
          ? "Microphone permission denied."
          : `Voice capture error: ${ev.error ?? "unknown"}`,
      );
    };
    rec.onend = () => {
      callbacks.onEnd?.();
    };
    rec.start();
    return {
      stop: () => {
        try {
          rec.stop();
        } catch {
          // Ignore double-stop
        }
      },
    };
  } catch (err) {
    callbacks.onError?.(err instanceof Error ? err.message : "Could not start voice dictation");
    return null;
  }
}
