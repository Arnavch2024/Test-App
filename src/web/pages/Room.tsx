import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_TEXT_LENGTH, type Line, type Mood } from '../../shared/api.ts';
import { Portrait } from '../Portrait.tsx';
import { Notice, ScreenHeading, Transcript, type Activity } from '../ui.tsx';
import { canListen } from '../voice.ts';

const MIC_LABEL: Record<Activity, string> = {
  idle: 'Tap to speak',
  opening: 'Tap to speak',
  speaking: 'Tap to speak',
  listening: 'Listening. Tap when done',
  thinking: 'Margaret is thinking',
  ending: 'Writing your feedback',
};

export function Room(props: {
  activity: Activity;
  lines: Line[];
  mood: Mood;
  interim: string;
  notice: string;
  turnsLeft: number;
  /** What the student said here before, when trying a moment again. */
  lastTime: string | null;
  onMicrophone(): void;
  onTyped(text: string): void;
  onPause(): void;
  onEnd(): void;
}) {
  const { activity, lines } = props;
  const [draft, setDraft] = useState('');
  const log = useRef<HTMLOListElement>(null);
  const waiting = activity === 'thinking' || activity === 'ending';
  const finished = props.turnsLeft <= 0;

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, props.interim]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || waiting || finished) return;
    setDraft('');
    props.onTyped(text);
  };

  return (
    <section className="conversation">
      <header>
        <ScreenHeading>{'Margaret\u2019s room'}</ScreenHeading>
        <div className="actions">
          <button onClick={props.onPause} disabled={activity === 'ending'}>
            I need a break
          </button>
          <button onClick={props.onEnd} disabled={waiting || activity === 'listening'}>
            Finish and get feedback
          </button>
        </div>
      </header>

      <Portrait
        mood={props.mood}
        speaking={activity === 'speaking'}
        attention={activity === 'listening' || activity === 'thinking' ? activity : 'idle'}
      />

      <div className="talk">
        <ol className="log" ref={log} tabIndex={0} aria-label="Conversation" aria-live="polite">
          <Transcript lines={lines} />
        </ol>
        {props.lastTime && !props.interim && activity !== 'thinking' ? (
          <p className="interim last-time">Last time you said: &ldquo;{props.lastTime}&rdquo;</p>
        ) : (
          <p className="interim" aria-hidden="true">
            {props.interim}
          </p>
        )}
        {props.notice && <Notice text={props.notice} />}
        {finished ? (
          <p className="notice">That&rsquo;s the end of this practice. Finish to get feedback.</p>
        ) : (
          <div className="controls">
            {canListen() && (
              <button
                className="microphone"
                data-activity={activity}
                onClick={props.onMicrophone}
                disabled={waiting}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
                </svg>
                <span aria-live="polite">{MIC_LABEL[activity]}</span>
              </button>
            )}
            <form className="typing" onSubmit={submit}>
              <label className="field">
                Or type what you&rsquo;d say
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={MAX_TEXT_LENGTH}
                  autoComplete="off"
                />
              </label>
              <button disabled={waiting || !draft.trim()}>Say it</button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
