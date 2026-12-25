import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';

export const PATHS = ['/', '/room', '/feedback'] as const;
export type Path = (typeof PATHS)[number];

const currentPath = (): Path => PATHS.find((path) => path === window.location.pathname) ?? '/';

export type Go = (path: Path, options?: { replace?: boolean }) => void;

/** Three pages with real addresses, so the browser's own back button works. */
export function usePath(onArrive: (path: Path) => void): [Path, Go] {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onPop = () => {
      onArrive(currentPath());
      setPath(currentPath());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [onArrive]);

  const go = useCallback<Go>(
    (next, options) => {
      if (options?.replace) window.history.replaceState(null, '', next);
      else if (next !== currentPath()) window.history.pushState(null, '', next);
      window.scrollTo(0, 0);
      onArrive(next);
      setPath(next);
    },
    [onArrive],
  );
  return [path, go];
}

export function PageLink(props: { to: Path; go: Go; className?: string; children: ReactNode }) {
  const follow = (event: MouseEvent) => {
    // Let the browser handle "open in new tab" and the like.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    props.go(props.to);
  };
  return (
    <a href={props.to} className={props.className} onClick={follow}>
      {props.children}
    </a>
  );
}
