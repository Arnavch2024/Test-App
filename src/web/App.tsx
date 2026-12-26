import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAX_TEXT_LENGTH,
  type AppInfo,
  type EndResponse,
  type Line,
  type Moment,
  type Mood,
  type StepOut,
  type TurnRequest,
} from '../shared/api.ts';
import type { ScenarioId } from '../shared/scenarios.ts';
import { RequestError, api } from './api.ts';
import { Feedback, type SecondTry } from './pages/Feedback.tsx';
import { Home, type OpenVisit } from './pages/Home.tsx';
import { Room } from './pages/Room.tsx';
import { SteppedOut } from './pages/SteppedOut.tsx';
import { usePath, type Path } from './router.tsx';
import { TopBar, type Activity } from './ui.tsx';
import { listen, speak, stopSpeaking, type ListenProblem, type Listening } from './voice.ts';

const LISTEN_PROBLEM: Record<ListenProblem, string> = {
  blocked: 'Your microphone is blocked. Allow it in the address bar, or type below.',
  no_microphone: 'No microphone found. Plug one in, or type below.',
  nothing_heard: "I didn't hear anything. Tap the button and try again.",
  network: 'Speech recognition lost its connection. Try again, or type below.',
  failed: "Speech recognition isn't working here. You can type below instead.",
};

const messageOf = (error: unknown) =>
  error instanceof RequestError ? error.message : 'Something went wrong. Please try again.';

const TITLE: Record<Path, string> = {
  '/': 'Meet Margaret: care conversation practice',
  '/room': 'Margaret\u2019s room',
  '/feedback': 'Your feedback',
};

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  /** True from knocking until feedback, even while the student is on another page. */
  const [visiting, setVisiting] = useState(false);
  const [stepOut, setStepOut] = useState<StepOut | null>(null);
  const [result, setResult] = useState<EndResponse | null>(null);
  const [activity, setActivity] = useState<Activity>('idle');
  const [lines, setLines] = useState<Line[]>([]);
  const [mood, setMood] = useState<Mood>('guarded');
  const [interim, setInterim] = useState('');
  const [notice, setNotice] = useState('');
  const [turnsLeft, setTurnsLeft] = useState(Infinity);
  const sessionId = useRef('');
  /** The moment being tried again, and how it went this time. */
  const [secondTry, setSecondTry] = useState<SecondTry | null>(null);
  const lastCode = useRef('');
  const [scenario, setScenario] = useState<ScenarioId>('shower');
  const endedId = useRef('');
  const listening = useRef<Listening | null>(null);
  const here = useRef<Path>('/');
  /** Goes up on a break or a new visit, so a reply already on its way is ignored. */
  const breaks = useRef(0);

  useEffect(() => {
    api.info().then(setInfo, (error: unknown) => setNotice(messageOf(error)));
    return () => {
      listening.current?.cancel();
      stopSpeaking();
    };
  }, []);

  const say = useCallback(async (text: string) => {
    setActivity('speaking');
    await speak(text, 'margaret');
    setActivity((now) => (now === 'speaking' ? 'idle' : now));
  }, []);

  const quiet = useCallback(() => {
    listening.current?.cancel();
    listening.current = null;
    stopSpeaking();
    setInterim('');
    setNotice('');
  }, []);

  /** Leaving a page stops the microphone and the voice. The visit itself is kept. */
  const arrive = useCallback(
    (next: Path) => {
      here.current = next;
      quiet();
      setActivity((now) => (now === 'speaking' || now === 'listening' ? 'idle' : now));
    },
    [quiet],
  );
  const [path, go] = usePath(arrive);

  // After a reload there is no visit to show.
  useEffect(() => {
    if (path === '/room' && !visiting) go('/', { replace: true });
  }, [path, visiting, go]);

  useEffect(() => {
    document.title = TITLE[path];
  }, [path]);

  const showStepOut = (response: StepOut) => {
    // Wherever the student is by now, they need to see this.
    go('/room');
    setActivity('idle');
    setStepOut(response);
    void speak(response.text, 'assistant');
  };

  const begin = async (accessCode: string) => {
    quiet();
    breaks.current += 1;
    setActivity('opening');
    try {
      const { sessionId: id, opening } = await api.start(accessCode || undefined, scenario);
      sessionId.current = id;
      lastCode.current = accessCode;
      setLines([{ who: 'margaret', text: opening.text }]);
      setMood(opening.mood);
      setTurnsLeft(opening.turnsLeft);
      setStepOut(null);
      setResult(null);
      setSecondTry(null);
      endedId.current = '';
      setVisiting(true);
      go('/room');
      void say(opening.text);
    } catch (error) {
      setNotice(messageOf(error));
      setActivity('idle');
    }
  };

  const tryAgain = async (moment: Moment) => {
    quiet();
    setActivity('opening');
    try {
      const back = await api.retry(endedId.current, moment.turn);
      sessionId.current = endedId.current;
      setLines(back.lines);
      setMood(back.mood);
      setTurnsLeft(back.turnsLeft);
      setSecondTry({ before: moment, after: null });
      setVisiting(true);
      go('/room');
      void say(back.lines.at(-1)!.text);
    } catch (error) {
      setNotice(messageOf(error));
      setActivity('idle');
    }
  };

  const sendTurn = async (turn: TurnRequest) => {
    setInterim('');
    setNotice('');
    setActivity('thinking');
    setLines((now) => [...now, { who: 'student', text: turn.text }]);
    const breaksBefore = breaks.current;
    try {
      const response = await api.turn(sessionId.current, turn);
      if (breaks.current !== breaksBefore) return;
      if (response.kind === 'step_out') {
        // Margaret never heard this line, and the server has dropped it.
        setLines((now) => now.slice(0, -1));
        return showStepOut(response);
      }
      const { text: reply, mood: felt } = response;
      setSecondTry(
        (now) => now && { ...now, after: now.after ?? { said: turn.text, reply, mood: felt } },
      );
      setLines((now) => [...now, { who: 'margaret', text: response.text }]);
      setMood(response.mood);
      setTurnsLeft(response.turnsLeft);
      if (here.current === '/room') void say(response.text);
      else setActivity('idle');
    } catch (error) {
      if (breaks.current !== breaksBefore) return;
      // The server did not record this turn, so the screen must not show it either.
      setLines((now) => now.slice(0, -1));
      setNotice(messageOf(error));
      setActivity('idle');
    }
  };

  const toggleMicrophone = () => {
    if (activity === 'listening') return listening.current?.finish();
    const interrupted = activity === 'speaking';
    quiet();
    setActivity('listening');
    listening.current = listen({
      onInterim: setInterim,
      onDone: ({ text, wordsPerMinute }) => {
        listening.current = null;
        void sendTurn({
          text: text.slice(0, MAX_TEXT_LENGTH),
          ...(wordsPerMinute && { wordsPerMinute }),
          ...(interrupted && { interrupted }),
        });
      },
      onProblem: (problem) => {
        listening.current = null;
        setActivity('idle');
        setNotice(LISTEN_PROBLEM[problem]);
      },
    });
  };

  const typed = (text: string) => {
    quiet();
    void sendTurn({ text });
  };

  const pause = async () => {
    quiet();
    breaks.current += 1;
    // Margaret never answered this line, and the server has dropped it.
    if (activity === 'thinking') setLines((now) => now.slice(0, -1));
    try {
      showStepOut(await api.pause(sessionId.current));
    } catch (error) {
      setActivity('idle');
      setNotice(messageOf(error));
    }
  };

  const resume = async () => {
    quiet();
    try {
      await api.resume(sessionId.current);
      setStepOut(null);
    } catch (error) {
      setNotice(messageOf(error));
    }
  };

  const end = async () => {
    quiet();
    setActivity('ending');
    const id = sessionId.current;
    try {
      const response = await api.end(id);
      if (sessionId.current !== id) return;
      leave();
      endedId.current = id;
      setResult(response);
      if (here.current === '/room') {
        // Replaced, so that going back from feedback leads home and not to a finished visit.
        go('/feedback', { replace: true });
        if (response.kind === 'feedback') void speak(response.summary, 'assistant');
      }
    } catch (error) {
      if (sessionId.current !== id) return;
      setNotice(messageOf(error));
    }
    setActivity('idle');
  };

  const leave = () => {
    sessionId.current = '';
    setVisiting(false);
    setStepOut(null);
  };

  const stopHere = () => {
    leave();
    setLines([]);
    go('/', { replace: true });
  };

  const inStepOut = path === '/room' && stepOut !== null;
  const visit: OpenVisit = !visiting
    ? null
    : !stepOut
      ? 'talking'
      : stepOut.canResume
        ? 'paused'
        : 'stopped';

  return (
    <div className="app" data-screen={inStepOut ? 'stepped_out' : undefined}>
      {info?.mode === 'mock' && (
        <aside className="mock-banner" aria-label="Demo mode">
          Offline demo: Margaret is following a simple script, not the live AI.
        </aside>
      )}
      {!inStepOut && <TopBar path={path} go={go} />}
      <main>
        {path === '/' && (
          <Home
            {...{ info, visit, notice, go }}
            hasFeedback={result !== null}
            busy={activity === 'opening' || activity === 'ending'}
            scenario={scenario}
            onChoose={setScenario}
            onBegin={begin}
          />
        )}
        {path === '/room' && visiting && !stepOut && (
          <Room
            {...{ activity, lines, mood, interim, notice, turnsLeft }}
            lastTime={secondTry && !secondTry.after ? secondTry.before.said : null}
            onMicrophone={toggleMicrophone}
            onTyped={typed}
            onPause={pause}
            onEnd={end}
          />
        )}
        {inStepOut && (
          <SteppedOut
            stepOut={stepOut}
            trainer={info?.trainer}
            busy={activity !== 'idle'}
            notice={notice}
            onResume={resume}
            onEnd={end}
            onLeave={stopHere}
          />
        )}
        {path === '/feedback' && (
          <Feedback
            {...{ result, lines, mood, notice, go }}
            secondTry={visiting ? null : secondTry}
            onTryAgain={visiting ? null : tryAgain}
            busy={activity !== 'idle'}
            onAgain={() => void begin(lastCode.current)}
          />
        )}
      </main>
    </div>
  );
}
