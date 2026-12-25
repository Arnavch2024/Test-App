import type { AppInfo, StepOut } from '../../shared/api.ts';
import { Notice, ScreenHeading } from '../ui.tsx';

export function SteppedOut(props: {
  stepOut: StepOut;
  trainer: AppInfo['trainer'] | undefined;
  busy: boolean;
  notice: string;
  onResume(): void;
  onEnd(): void;
  onLeave(): void;
}) {
  const { stepOut, trainer } = props;
  return (
    <section className="stepped-out">
      <ScreenHeading>{stepOut.canResume ? "Let's pause here" : "Let's stop here"}</ScreenHeading>
      <p className="lead">{stepOut.text}</p>
      {trainer && (
        <p className="trainer">
          <span>Talk to</span>
          <strong>{trainer.name}</strong>
          {trainer.contact}
        </p>
      )}
      {props.notice && <Notice text={props.notice} />}
      <div className="actions">
        {stepOut.canResume ? (
          <>
            <button className="primary" onClick={props.onLeave} disabled={props.busy}>
              Stop here
            </button>
            <button onClick={props.onResume} disabled={props.busy}>
              I&rsquo;m okay, go back to Margaret
            </button>
            <button onClick={props.onEnd} disabled={props.busy}>
              {props.busy ? 'Writing your feedback…' : 'Stop and see feedback'}
            </button>
          </>
        ) : (
          <button onClick={props.onLeave}>Close this session</button>
        )}
      </div>
    </section>
  );
}
