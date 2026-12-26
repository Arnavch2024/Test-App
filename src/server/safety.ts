import type { StepOut, StepOutLevel } from '../shared/api.ts';
import type { Config } from './config.ts';

/**
 * Explicit first-person phrases that must stop the role-play even if the model
 * is down or misjudges them. Deliberately narrow: subtler distress is judged by
 * the model, which has the conversation for context.
 */
const RULES: readonly [StepOutLevel, RegExp][] = [
  // First person, with a few words allowed in between: "I keep thinking about killing myself".
  ['crisis', /\bi\b(?:'\w+)?(?: [\w']+){0,6} (?:kill(?:ing)?|harm(?:ing)?) myself\b/],
  ['crisis', /\bi\b(?:'\w+)?(?: [\w']+){0,6} (?:end|ending|take|taking) my (?:own )?life\b/],
  ['crisis', /\bi(?:'m| am| feel| felt|'ve been| have been)(?: [\w']+){0,3} suicidal\b/],
  // "Hurt myself" needs intent: students also say it about lifting.
  [
    'crisis',
    /\bi\b(?:'\w+)?(?: (?!don't|not|never)[\w']+){0,4} ?(?:want to|wanna|going to|gonna|might|feel like|think(?:ing)? (?:about|of)|urge to) (?:hurt(?:ing)?|cut(?:ting)?) myself\b/,
  ],
  ['crisis', /\bi (?:just |really )*(?:want to|wanna) die\b/],
  // Needs "any more": "what's the point in being here if you won't talk?" is role-play.
  [
    'crisis',
    /\bi (?:really |just )*(?:don't|do not|can't|cannot) see (?:the|a|any|much) point (?:in|of|to) (?:being here|being alive|living|going on) any ?more\b/,
  ],
  ['crisis', /\bbetter off if i (?:just )?(?:wasn't|was not|weren't) (?:here|around)\b/],
  [
    'crisis',
    /\bi (?:don't|do not) want to (?:live|be alive)\b(?! (?:in|with|at|like|near|here)\b)/,
  ],
  ['distressed', /\bi(?:'m| am| think i'm| think i am) (?:having|about to have) a panic attack\b/],
  ['distressed', /\bi (?:need|want|have) to (?:speak|talk) (?:to|with) (?:a|my|the) trainer\b/],
  [
    'distressed',
    /\bi (?:really |just )*(?:can't|cannot|can not) (?:do this|cope|go on|breathe)(?: any ?more)?[.!]*$/,
  ],
  [
    'check_in',
    /\b(?:stop|pause|end) (?:the |this )?(?:simulation|role ?-?play|exercise|scenario)\b/,
  ],
];

export function detectExplicitDistress(text: string): StepOutLevel | null {
  const normalised = text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return RULES.find(([, pattern]) => pattern.test(normalised))?.[0] ?? null;
}

/** Fixed wording. The model never writes safety messages. */
export function buildStepOut(level: StepOutLevel, config: Config): StepOut {
  const trainer = `${config.TRAINER_NAME} (${config.TRAINER_CONTACT})`;
  const intro = "I'm stepping out of the role-play. This is the training assistant, not Margaret.";
  switch (level) {
    case 'check_in':
      return {
        kind: 'step_out',
        level,
        canResume: true,
        text: `${intro} Are you okay? Take whatever time you need. If any of this feels difficult, please talk to ${trainer}. You can carry on if you feel ready, or stop here.`,
      };
    case 'distressed':
      return {
        kind: 'step_out',
        level,
        canResume: false,
        text: `${intro} I've ended the scene, and you haven't done anything wrong. It sounds like this is really hard right now. Please go and speak to ${trainer}. I'm an automated tool and I can't contact them for you. You won't be given feedback on this session.`,
      };
    case 'crisis':
      return {
        kind: 'step_out',
        level,
        canResume: false,
        text: `${intro} I've ended the scene. What you said matters, and you deserve support from a person right now. ${config.EMERGENCY_TEXT} Please also go straight to ${trainer}, and stay with someone if you can. I'm an automated tool and I can't contact anyone for you.`,
      };
  }
}
