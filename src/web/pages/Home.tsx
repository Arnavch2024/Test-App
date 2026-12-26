import { useState, type FormEvent } from 'react';
import { FEEDBACK_AREAS, type AppInfo } from '../../shared/api.ts';
import { SCENARIO_COPY, SCENARIO_IDS, type ScenarioId } from '../../shared/scenarios.ts';
import { Portrait } from '../Portrait.tsx';
import { PageLink, type Go } from '../router.tsx';
import { AREAS, Notice, ScreenHeading } from '../ui.tsx';
import { canListen, canSpeak } from '../voice.ts';

const WHERE_TEXT_GOES: Record<AppInfo['provider'], string> = {
  gemini:
    'The text goes to Google, and people there may read it on its free plan. For students aged 18 or over.',
  claude: 'The text goes to Anthropic, which may keep it for 30 days.',
  openai: 'The text goes to OpenAI, which may keep it for 30 days.',
  other: 'The text goes to the AI service set up for this app. Ask your trainer which one.',
  mock: 'In this demo, the text stays on this server.',
};

/** A visit the student has walked away from, but can still return to. */
export type OpenVisit = 'talking' | 'paused' | 'stopped' | null;

export function Home(props: {
  info: AppInfo | null;
  visit: OpenVisit;
  hasFeedback: boolean;
  busy: boolean;
  notice: string;
  go: Go;
  scenario: ScenarioId;
  onChoose(scenario: ScenarioId): void;
  onBegin(accessCode: string): void;
}) {
  const { info, visit } = props;
  const copy = SCENARIO_COPY[props.scenario];
  const [accessCode, setAccessCode] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    props.onBegin(accessCode.trim());
  };
  return (
    <div className="home">
      <section className="briefing">
        <Portrait mood="guarded" />
        <form onSubmit={submit}>
          <ScreenHeading>Meet Margaret</ScreenHeading>
          <p className="lead">Margaret is 82 and has mild memory loss. {copy.lead}</p>
          <fieldset className="situations">
            <legend>Situation to practise</legend>
            {SCENARIO_IDS.map((id) => (
              <label key={id}>
                <input
                  type="radio"
                  name="scenario"
                  checked={props.scenario === id}
                  onChange={() => props.onChoose(id)}
                />
                {SCENARIO_COPY[id].name}
              </label>
            ))}
          </fieldset>
          <p>
            Go in and talk with her. Find out what matters to her and respect what she decides. You
            don&rsquo;t need to get a yes.
          </p>
          {!canListen() && (
            <p className="notice">
              This browser can&rsquo;t listen to speech. Use Microsoft Edge or Chrome to talk, or
              type instead.
            </p>
          )}
          {!canSpeak() && <p className="notice">This browser can&rsquo;t speak aloud.</p>}

          {visit && (
            <div className="waiting">
              <p>
                {visit === 'talking' &&
                  'You left partway through your visit. Margaret is still in her room.'}
                {visit === 'paused' &&
                  'You\u2019re taking a break. Come back when you\u2019re ready, or leave it there.'}
                {visit === 'stopped' &&
                  `Your last visit was stopped. Please talk to ${info?.trainer.name ?? 'your trainer'} before you practise again.`}
              </p>
              <PageLink to="/room" go={props.go} className="button primary">
                {visit === 'talking' ? 'Go back in' : 'Go back to that page'}
              </PageLink>
            </div>
          )}
          {info?.accessCodeRequired && (
            <label className="field">
              Class code
              <input
                value={accessCode}
                onChange={(event) => setAccessCode(event.target.value)}
                maxLength={100}
                autoComplete="off"
                required
              />
            </label>
          )}
          {props.notice && <Notice text={props.notice} />}
          <div className="actions">
            <button className={visit ? undefined : 'primary'} disabled={props.busy || !info}>
              {props.busy ? 'Opening the door…' : visit ? 'Start a new visit' : 'Knock and go in'}
            </button>
            {props.hasFeedback && (
              <PageLink to="/feedback" go={props.go} className="button">
                See your last feedback
              </PageLink>
            )}
          </div>
          <ul className="ground-rules">
            <li>Margaret is fictional, voiced by AI. Don&rsquo;t use real names or real cases.</li>
            <li>
              Your browser turns your speech into text and may send audio to its maker to do so.{' '}
              {info && WHERE_TEXT_GOES[info.provider]} This app doesn&rsquo;t save recordings or
              transcripts.
            </li>
            <li>You can stop at any time with &ldquo;I need a break&rdquo;.</li>
          </ul>
        </form>
      </section>

      <section className="before">
        <div className="door-card">
          <h2>On Margaret&rsquo;s door</h2>
          <dl>
            {copy.card.map(([term, detail]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{detail}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="looks-at">
          <h2>What your feedback looks at</h2>
          <dl>
            {FEEDBACK_AREAS.map((name) => (
              <div key={name}>
                <dt>{AREAS[name].title}</dt>
                <dd>{AREAS[name].about}</dd>
              </div>
            ))}
          </dl>
          <p>{copy.unchanged} How you treat her does.</p>
        </div>
      </section>
    </div>
  );
}
