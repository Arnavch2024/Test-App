import { useEffect, useRef } from 'react';
import type { FeedbackAreaName, Line } from '../shared/api.ts';
import { PageLink, type Go, type Path } from './router.tsx';

export type Activity = 'idle' | 'opening' | 'speaking' | 'listening' | 'thinking' | 'ending';

export const AREAS: Record<FeedbackAreaName, { title: string; about: string }> = {
  communication: {
    title: 'Communication',
    about: 'Saying who you are, asking open questions, and listening to the answers.',
  },
  consent: {
    title: 'Consent',
    about: 'Asking instead of telling, offering real choices, and accepting a no.',
  },
  dignity: {
    title: 'Dignity',
    about: 'Using her name, protecting her privacy, and never talking down to her.',
  },
};

/** Moves keyboard and screen-reader focus to the heading when a screen opens. */
export function ScreenHeading({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}

export function Notice({ text }: { text: string }) {
  return (
    <p className="notice" role="alert">
      {text}
    </p>
  );
}

const STAGES: { path: Path; name: string }[] = [
  { path: '/', name: 'Home' },
  { path: '/room', name: 'Margaret\u2019s room' },
  { path: '/feedback', name: 'Feedback' },
];

/** The way back, and where this page sits in the visit. */
export function TopBar({ path, go }: { path: Path; go: Go }) {
  return (
    <nav className="topbar" aria-label="Pages">
      {path !== '/' && (
        <PageLink to="/" go={go} className="back">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14.5 5.5 8 12l6.5 6.5" />
          </svg>
          Back to home
        </PageLink>
      )}
      <ol>
        {STAGES.map((stage) => (
          <li key={stage.path} aria-current={stage.path === path ? 'step' : undefined}>
            {stage.name}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Transcript({ lines }: { lines: Line[] }) {
  return lines.map((line, index) => (
    <li key={index} data-who={line.who}>
      <span className="who">{line.who === 'margaret' ? 'Margaret' : 'You'}</span>
      {line.text}
    </li>
  ));
}
