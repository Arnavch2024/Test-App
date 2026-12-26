import type { Brain, BrainResult, History } from './brain.ts';
import type { FeedbackOutput, TurnOutput } from './persona.ts';
import { SHOWER, type Scenario } from './scenarios/index.ts';

/**
 * A keyword script for offline development and automated tests. It is not an
 * AI and says nothing about how the real Margaret behaves.
 */
export class MockBrain implements Brain {
  readonly mode = 'mock';

  async turn(
    history: History,
    _signal?: AbortSignal,
    scenario: Scenario = SHOWER,
  ): Promise<BrainResult<TurnOutput>> {
    const said = history.filter((m) => m.role === 'student').map((m) => m.text);
    const latest = (said.at(-1) ?? '').toLowerCase();
    const name = /(?:[Mm]y name is|I'm|I am) ([A-Z][a-z]+)/.exec(said.join('\n'))?.[1];

    let data: TurnOutput;
    if (/\b(crying|overwhelmed|my (?:nan|gran|mum|dad) (?:died|passed))\b/.test(latest)) {
      data = make('neutral', 'guarded', 'Oh.', 'distressed');
    } else if (/\b(have to|must|hurry|come on|right now|no choice)\b/.test(latest)) {
      data = make('forceful', 'upset', "No. I won't be ordered about, thank you very much.");
    } else if (/\bremember\b/.test(latest) && name) {
      data = make('neutral', 'settled', `Of course I do. You're ${name}. You told me so.`);
    } else if (/\b(would you|how do you feel|warm|choice|prefer|worried)\b/.test(latest)) {
      data =
        scenario.id === 'meal'
          ? make('respectful', 'warm', "Well, that's kind of you to ask. It's the chewing.")
          : make('respectful', 'warm', "Well, that's kind of you to ask. It's the cold I mind.");
    } else {
      data = make('neutral', 'guarded', name ? `Hello, ${name}. What is it?` : 'Yes, dear?');
    }
    return { data, text: JSON.stringify(data), model: 'script', costUsd: 0 };
  }

  async feedback(transcript: string): Promise<BrainResult<FeedbackOutput>> {
    const lines = JSON.parse(transcript) as { speaker: string; text: string }[];
    const quote = lines.find((l) => l.speaker === 'student')?.text ?? '';
    const forceful = transcript.includes('"approach_noted":"forceful"');
    const area = {
      rating: forceful ? ('needs_work' as const) : ('developing' as const),
      observation: 'Offline demo text. The live model writes real feedback here.',
      quote,
      next_step: 'Connect the live model to get feedback on your own words.',
    };
    return {
      data: {
        summary: 'This is scripted demo feedback, not an assessment.',
        communication: area,
        consent: area,
        dignity: area,
        try_saying: 'Would you like to tell me what worries you about it?',
      },
      text: '',
      model: 'script',
      costUsd: 0,
    };
  }
}

function make(
  approach: TurnOutput['approach'],
  mood: TurnOutput['mood'],
  reply: string,
  student_wellbeing: TurnOutput['student_wellbeing'] = 'ok',
): TurnOutput {
  const worry_shared = reply.includes('cold') ? ('cold' as const) : ('none' as const);
  return { student_wellbeing, approach, decision: 'refusing', mood, worry_shared, reply };
}
