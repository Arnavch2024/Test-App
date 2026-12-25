export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** US dollars per million tokens: [input, output, cache read]. Checked December 2026. */
const PRICES: Record<string, readonly [number, number, number]> = {
  'gemini-3.5-flash-lite': [0.3, 2.5, 0.03],
  'gemini-3.1-flash-lite': [0.25, 1.5, 0.025],
  'gemini-helium': [1.5, 7.5, 0.075],
  'gemini-4-hydrogen': [1.5, 7.5, 0.075],
  'gpt-6-luna': [0.1, 0.5, 0.01],
  'gpt-6.1-terra': [1, 5, 0.05],
  'gpt-6.2-sol': [2, 10, 0.1],
  'claude-opus-5-6': [4, 20, 0.2],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-sonnet-5-6': [2, 10, 0.1],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
};
const CACHE_WRITE_MULTIPLIER = 1.25;

export function isPriced(model: string): boolean {
  return model in PRICES;
}

export function costOf(model: string, tokens: Tokens): number {
  // An unknown model is billed at the highest known rate so the budget cap still works.
  const [input, output, cacheRead] = PRICES[model] ?? [5, 25, 0.5];
  return (
    (tokens.input * input +
      tokens.output * output +
      tokens.cacheRead * cacheRead +
      tokens.cacheWrite * input * CACHE_WRITE_MULTIPLIER) /
    1_000_000
  );
}

/** Stops new sessions once the day's estimated spend reaches the cap (UTC days). */
export class DailyBudget {
  private day = '';
  private spent = 0;
  private readonly capUsd: number;
  private readonly now: () => number;

  constructor(capUsd: number, now: () => number = Date.now) {
    this.capUsd = capUsd;
    this.now = now;
  }

  private roll(): void {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.spent = 0;
    }
  }

  add(usd: number): void {
    this.roll();
    this.spent += usd;
  }

  get exhausted(): boolean {
    this.roll();
    return this.spent >= this.capUsd;
  }
}
