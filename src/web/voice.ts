/** Speech in and out, using what the browser provides. */

export type ListenProblem = 'blocked' | 'no_microphone' | 'nothing_heard' | 'network' | 'failed';

export interface Heard {
  text: string;
  wordsPerMinute?: number;
}

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  const w = window as unknown as Record<string, RecognitionConstructor | undefined>;
  return w['SpeechRecognition'] ?? w['webkitSpeechRecognition'];
}

export const canListen = () => recognitionConstructor() !== undefined;
export const canSpeak = () => 'speechSynthesis' in window;

const PAUSE_BEFORE_SENDING_MS = 1800;
const GIVE_UP_AFTER_MS = 12_000;
const MIN_WORDS_FOR_PACE = 6;

const PROBLEMS: Record<string, ListenProblem> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'no_microphone',
  'no-speech': 'nothing_heard',
  network: 'network',
};

/** Speaking rate, or undefined when there is too little speech to judge it. */
export function paceOf(text: string, milliseconds: number): number | undefined {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < MIN_WORDS_FOR_PACE || milliseconds < 1000) return undefined;
  return Math.min(500, Math.max(20, Math.round(words / (milliseconds / 60_000))));
}

export interface Listening {
  /** Finish now and use what has been heard so far. */
  finish(): void;
  cancel(): void;
}

/** Listens until the student pauses, then reports once through onDone or onProblem. */
export function listen(handlers: {
  onInterim(text: string): void;
  onDone(heard: Heard): void;
  onProblem(problem: ListenProblem): void;
}): Listening {
  const Constructor = recognitionConstructor();
  if (!Constructor) {
    handlers.onProblem('failed');
    return { finish() {}, cancel() {} };
  }
  const recognition = new Constructor();
  recognition.lang = navigator.language.startsWith('en') ? navigator.language : 'en-GB';
  recognition.continuous = true;
  recognition.interimResults = true;

  let text = '';
  let firstAt = 0;
  let lastAt = 0;
  let problem: ListenProblem | null = null;
  let settled = false;
  let timer = window.setTimeout(() => recognition.stop(), GIVE_UP_AFTER_MS);

  recognition.onresult = (event) => {
    const now = performance.now();
    firstAt ||= now;
    lastAt = now;
    text = Array.from(event.results, (r) => r[0].transcript.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    handlers.onInterim(text);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => recognition.stop(), PAUSE_BEFORE_SENDING_MS);
  };
  recognition.onerror = (event) => {
    problem = PROBLEMS[event.error] ?? 'failed';
  };
  recognition.onend = () => {
    window.clearTimeout(timer);
    if (settled) return;
    settled = true;
    if (text) handlers.onDone({ text, wordsPerMinute: paceOf(text, lastAt - firstAt) });
    else handlers.onProblem(problem ?? 'nothing_heard');
  };

  try {
    recognition.start();
  } catch {
    settled = true;
    window.clearTimeout(timer);
    handlers.onProblem('failed');
  }
  return {
    finish: () => recognition.stop(),
    cancel: () => {
      settled = true;
      window.clearTimeout(timer);
      recognition.abort();
    },
  };
}

export type Speaker = 'margaret' | 'assistant';

const FEMALE =
  /sonia|libby|natasha|maisie|hazel|susan|female|catherine|serena|kate|zira|aria|jenny/i;
const MALE = /\b(ryan|thomas|william|george|daniel|male|david|mark|guy|james)\b/i;

/** Prefers a natural British or Australian woman's voice for Margaret. */
export function chooseVoice(
  voices: readonly SpeechSynthesisVoice[],
  speaker: Speaker,
): SpeechSynthesisVoice | undefined {
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.replace('_', '-');
    if (!lang.startsWith('en')) return -100;
    let points = 0;
    if (/natural|neural/i.test(v.name)) points += 8;
    if (lang === 'en-GB') points += 5;
    if (lang === 'en-AU') points += 4;
    if (FEMALE.test(v.name)) points += 6;
    if (MALE.test(v.name) && !/female/i.test(v.name)) points -= 10;
    return points;
  };
  const ranked = [...voices].filter((v) => score(v) > -50).sort((a, b) => score(b) - score(a));
  const margaret = ranked[0];
  if (speaker === 'margaret') return margaret;
  // The assistant must sound like someone else.
  return ranked.find((v) => v.name !== margaret?.name) ?? margaret;
}

async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const ready = speechSynthesis.getVoices();
  if (ready.length) return ready;
  return new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    window.setTimeout(done, 1500);
  });
}

export function sentences(text: string): string[] {
  return (text.match(/[^.!?]+(?:[.!?]+["')\u2019]*|$)/g) ?? [text])
    .map((s) => s.trim())
    .filter(Boolean);
}

let currentSpeech = 0;

export function stopSpeaking(): void {
  currentSpeech += 1;
  if (canSpeak()) speechSynthesis.cancel();
}

/** Speaks sentence by sentence. Resolves when finished, stopped or unable to speak. */
export async function speak(text: string, speaker: Speaker): Promise<void> {
  if (!canSpeak()) return;
  stopSpeaking();
  const speech = currentSpeech;
  const voice = chooseVoice(await loadVoices(), speaker);

  for (const sentence of sentences(text)) {
    if (speech !== currentSpeech) return;
    await new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(sentence);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }
      utterance.rate = speaker === 'margaret' ? 0.86 : 1;
      utterance.pitch = speaker === 'margaret' ? 0.92 : 1;
      // Some browsers drop the end event, which would leave the student waiting.
      const watchdog = window.setTimeout(finish, 4000 + sentence.length * 150);
      function finish() {
        window.clearTimeout(watchdog);
        resolve();
      }
      utterance.onend = finish;
      utterance.onerror = finish;
      speechSynthesis.speak(utterance);
    });
  }
}
