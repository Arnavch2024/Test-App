import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chooseVoice,
  listen,
  paceOf,
  sentences,
  speak,
  stopSpeaking,
} from '../../src/web/voice.ts';

const voice = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;

describe('chooseVoice', () => {
  const edge = [
    voice('Microsoft Guy Online (Natural)', 'en-US'),
    voice('Microsoft Ryan Online (Natural)', 'en-GB'),
    voice('Microsoft Sonia Online (Natural)', 'en-GB'),
    voice('Microsoft Denise Online (Natural)', 'fr-FR'),
  ];
  it("picks a natural British woman's voice for Margaret", () => {
    expect(chooseVoice(edge, 'margaret')?.name).toContain('Sonia');
  });
  it('gives the assistant a different voice', () => {
    expect(chooseVoice(edge, 'assistant')?.name).not.toContain('Sonia');
    expect(chooseVoice(edge, 'assistant')?.lang).toMatch(/^en/);
  });
  it('does not mistake "Female" for male', () => {
    const chrome = [
      voice('Google UK English Male', 'en-GB'),
      voice('Google UK English Female', 'en-GB'),
    ];
    expect(chooseVoice(chrome, 'margaret')?.name).toContain('Female');
  });
  it('copes with one voice or none', () => {
    expect(chooseVoice([edge[0]!], 'assistant')?.name).toContain('Guy');
    expect(chooseVoice([], 'margaret')).toBeUndefined();
  });
});

it('splits speech into sentences without losing words', () => {
  expect(sentences("No. I'm all right! Are you new?")).toEqual([
    'No.',
    "I'm all right!",
    'Are you new?',
  ]);
  expect(sentences('no punctuation here')).toEqual(['no punctuation here']);
});

it('measures pace only when there is enough speech', () => {
  expect(paceOf('one two three four five six seven eight', 4000)).toBe(120);
  expect(paceOf('hello there', 4000)).toBeUndefined();
  expect(paceOf('one two three four five six seven', 200)).toBeUndefined();
});

describe('listen', () => {
  class FakeRecognition {
    static latest: FakeRecognition;
    onresult: ((e: object) => void) | null = null;
    onerror: ((e: object) => void) | null = null;
    onend: (() => void) | null = null;
    constructor() {
      FakeRecognition.latest = this;
    }
    start() {}
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
    hear(...parts: string[]) {
      this.onresult?.({ results: parts.map((p) => ({ 0: { transcript: p }, isFinal: true })) });
    }
  }
  const handlers = () => ({ onInterim: vi.fn(), onDone: vi.fn(), onProblem: vi.fn() });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      SpeechRecognition: FakeRecognition,
      setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
      clearTimeout: (t: number) => clearTimeout(t),
    });
    vi.stubGlobal('navigator', { language: 'en-AU' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends once the student pauses, not before', () => {
    const h = handlers();
    listen(h);
    FakeRecognition.latest.hear('hello');
    vi.advanceTimersByTime(1500);
    FakeRecognition.latest.hear('hello', ' Margaret');
    vi.advanceTimersByTime(1500);
    expect(h.onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(h.onDone).toHaveBeenCalledExactlyOnceWith({
      text: 'hello Margaret',
      wordsPerMinute: undefined,
    });
  });

  it('reports a blocked microphone', () => {
    const h = handlers();
    listen(h);
    FakeRecognition.latest.onerror?.({ error: 'not-allowed' });
    FakeRecognition.latest.onend?.();
    expect(h.onProblem).toHaveBeenCalledWith('blocked');
  });

  it('gives up politely on silence', () => {
    const h = handlers();
    listen(h);
    vi.advanceTimersByTime(12_000);
    expect(h.onProblem).toHaveBeenCalledWith('nothing_heard');
  });

  it('says nothing after being cancelled', () => {
    const h = handlers();
    const listening = listen(h);
    FakeRecognition.latest.hear('hello');
    listening.cancel();
    expect(h.onDone).not.toHaveBeenCalled();
    expect(h.onProblem).not.toHaveBeenCalled();
  });
});

describe('speak', () => {
  let spoken: { text: string; rate: number; onend?: () => void }[];
  beforeEach(() => {
    vi.useFakeTimers();
    spoken = [];
    const speechSynthesis = {
      getVoices: () => [voice('Sonia', 'en-GB')],
      cancel: () => spoken.at(-1)?.onend?.(),
      speak: (u: (typeof spoken)[number]) => spoken.push(u),
    };
    vi.stubGlobal('speechSynthesis', speechSynthesis);
    vi.stubGlobal('window', {
      speechSynthesis,
      setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
      clearTimeout: (t: number) => clearTimeout(t),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('carries on if the browser never says a sentence has ended', async () => {
    const done = speak('One. Two.', 'margaret');
    await vi.advanceTimersByTimeAsync(20_000);
    await done;
    expect(spoken.map((u) => u.text)).toEqual(['One.', 'Two.']);
    expect(spoken[0]!.rate).toBeLessThan(1);
  });

  it('stops at once when interrupted', async () => {
    const done = speak('One. Two.', 'margaret');
    await vi.advanceTimersByTimeAsync(1);
    stopSpeaking();
    await done;
    expect(spoken).toHaveLength(1);
  });
});
