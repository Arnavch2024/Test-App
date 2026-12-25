import type { Page } from '@playwright/test';

declare global {
  interface Window {
    spoken: { text: string; voice: string }[];
    hear(text: string): void;
    speechError: string | null;
    holdSpeech: boolean;
  }
}

/** Replaces the browser's microphone and voice. Real audio needs a person to check. */
export async function fakeSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.spoken = [];
    window.speechError = null;
    window.holdSpeech = false;
    let active: Pick<FakeRecognition, 'onresult'> | null = null;

    class FakeRecognition {
      onresult: ((e: object) => void) | null = null;
      onerror: ((e: object) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        active = this;
        if (window.speechError) {
          setTimeout(() => {
            this.onerror?.({ error: window.speechError });
            this.onend?.();
          }, 10);
        }
      }
      stop() {
        setTimeout(() => this.onend?.(), 0);
      }
      abort() {
        this.stop();
      }
    }
    window.hear = (text) =>
      active?.onresult?.({ results: [{ 0: { transcript: text }, isFinal: true }] });

    const define = (name: string, value: unknown) =>
      Object.defineProperty(window, name, { value, configurable: true });
    define('SpeechRecognition', FakeRecognition);
    define(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    const pending: { onend?: () => void }[] = [];
    define('speechSynthesis', {
      getVoices: () => [
        { name: 'Sonia (Natural)', lang: 'en-GB' },
        { name: 'Jenny (Natural)', lang: 'en-US' },
      ],
      addEventListener() {},
      cancel: () => pending.splice(0).forEach((u) => u.onend?.()),
      speak(u: { text: string; voice?: { name: string }; onend?: () => void }) {
        window.spoken.push({ text: u.text, voice: u.voice?.name ?? '' });
        if (window.holdSpeech) pending.push(u);
        else setTimeout(() => u.onend?.(), 5);
      },
    });
  });
}
