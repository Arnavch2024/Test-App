import {
  FEEDBACK_AREAS,
  type EndResponse,
  type Line,
  type Moment,
  type Mood,
  type Rating,
  type Worry,
} from '../../shared/api.ts';
import { Portrait } from '../Portrait.tsx';
import { PageLink, type Go } from '../router.tsx';
import { AREAS, Notice, ScreenHeading, Transcript } from '../ui.tsx';

const RATING: Record<Rating, string> = {
  strong: 'Strong',
  developing: 'Developing',
  needs_work: 'Needs work',
  not_enough_evidence: 'Not enough to judge',
};

const WORRY: Record<Worry, string> = {
  told: 'She is tired of being told what to do.',
  cold: 'The bathroom is cold, and she feels it in her bones.',
  fall: 'She slipped in a shower last winter, and it frightened her.',
  undressed: 'She hates being undressed in front of someone she doesn\u2019t know.',
};

type Shown = Pick<Moment, 'said' | 'reply' | 'mood'>;

/** The same moment, handled twice. */
export interface SecondTry {
  before: Moment;
  after: Shown | null;
}

const CHANGE: Record<Moment['shift'], Record<Mood, string>> = {
  away: {
    upset: 'She turned away and folded her arms',
    guarded: 'She drew back',
    settled: 'She drew back a little',
    warm: 'She went a little quiet',
  },
  closer: {
    upset: 'She softened a little',
    guarded: 'She unfolded her arms',
    settled: 'She relaxed and listened',
    warm: 'She leaned in and smiled',
  },
};

function Said({ said, reply }: Shown) {
  return (
    <>
      <p>You said: &ldquo;{said}&rdquo;</p>
      <p className="her-reply">&ldquo;{reply}&rdquo;</p>
    </>
  );
}

function Moments(props: {
  moments: Moment[];
  busy: boolean;
  onTryAgain: ((moment: Moment) => void) | null;
}) {
  const { onTryAgain } = props;
  return (
    <section className="moments">
      <h2>Moments that changed things</h2>
      <ol>
        {props.moments.map((moment) => (
          <li key={moment.turn} data-shift={moment.shift}>
            <Portrait mood={moment.mood} />
            <div>
              <h3>{CHANGE[moment.shift][moment.mood]}</h3>
              <Said {...moment} />
              {moment.shift === 'away' && onTryAgain && (
                <button onClick={() => onTryAgain(moment)} disabled={props.busy}>
                  Try this moment again
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Worries({ found }: { found: Worry[] }) {
  return (
    <section className="worries">
      <h2>What Margaret told you</h2>
      {found.length > 0 ? (
        <>
          <ul>
            {found.map((worry) => (
              <li key={worry}>{WORRY[worry]}</li>
            ))}
          </ul>
          <p>There may be more she hasn&rsquo;t said.</p>
        </>
      ) : (
        <p>She didn&rsquo;t share what worries her this time. Asking gently may help.</p>
      )}
    </section>
  );
}

function Compared({ before, after }: { before: Shown; after: Shown }) {
  return (
    <section className="compared">
      <h2>The same moment, twice</h2>
      <div>
        {[
          { title: 'Last time', shown: before },
          { title: 'This time', shown: after },
        ].map(({ title, shown }) => (
          <article key={title}>
            <h3>{title}</h3>
            <Portrait mood={shown.mood} />
            <Said {...shown} />
          </article>
        ))}
      </div>
    </section>
  );
}

export function Feedback(props: {
  result: EndResponse | null;
  lines: Line[];
  mood: Mood;
  busy: boolean;
  notice: string;
  go: Go;
  secondTry: SecondTry | null;
  /** Null while another visit is open. */
  onTryAgain: ((moment: Moment) => void) | null;
  onAgain(): void;
}) {
  const { result, lines, secondTry } = props;
  if (!result) {
    return (
      <section className="results">
        <ScreenHeading>No feedback yet</ScreenHeading>
        <p className="lead">
          Your feedback appears here after you visit Margaret. It isn&rsquo;t saved, so it goes when
          you reload or close the page.
        </p>
        <PageLink to="/" go={props.go} className="button primary">
          Go to the home page
        </PageLink>
      </section>
    );
  }
  return (
    <section className="results">
      <div className="verdict">
        <Portrait mood={props.mood} />
        <div>
          <ScreenHeading>
            {result.kind === 'feedback' ? 'Your feedback' : 'Session finished'}
          </ScreenHeading>
          <p className="lead">{result.kind === 'feedback' ? result.summary : result.message}</p>
        </div>
      </div>

      {secondTry?.after && <Compared before={secondTry.before} after={secondTry.after} />}

      {result.kind === 'feedback' && (
        <>
          <div className="areas">
            {FEEDBACK_AREAS.map((name) => {
              const area = result[name];
              return (
                <article key={name} data-rating={area.rating}>
                  <h2>{AREAS[name].title}</h2>
                  <p className="rating">{RATING[area.rating]}</p>
                  <p>{area.observation}</p>
                  {area.quote && <blockquote>You said: &ldquo;{area.quote}&rdquo;</blockquote>}
                  <p className="next">
                    <strong>Next time:</strong> {area.nextStep}
                  </p>
                </article>
              );
            })}
          </div>
          <p className="try">
            <span>You could try saying</span>
            &ldquo;{result.trySaying}&rdquo;
          </p>
          <Worries found={result.worries} />
          {result.moments.length > 0 && (
            <Moments moments={result.moments} busy={props.busy} onTryAgain={props.onTryAgain} />
          )}
        </>
      )}

      {lines.length > 1 && (
        <details className="reread">
          <summary>Read your conversation again</summary>
          <ol className="transcript">
            <Transcript lines={lines} />
          </ol>
        </details>
      )}

      {props.notice && <Notice text={props.notice} />}
      <div className="actions">
        <button className="primary" onClick={props.onAgain} disabled={props.busy}>
          {props.busy ? 'Opening the door…' : 'Practise again'}
        </button>
        <PageLink to="/" go={props.go} className="button">
          Back to home
        </PageLink>
      </div>
      <p className="caveat">
        {result.kind === 'feedback' &&
          'Written by AI from your words only. It can be wrong, and it isn\u2019t an assessment. Talk it over with your trainer. '}
        This page isn&rsquo;t saved. It goes when you start a new visit, or reload or close the
        page.
      </p>
    </section>
  );
}
