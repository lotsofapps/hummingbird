import { useEffect, useId, useRef } from 'react';
import { mountSignInGraphic } from './graphic';

const PHONE_QUERY = '(max-width: 760px)';

type MediaQuery = {
  matches: boolean;
  addEventListener: (type: 'change', listener: () => void) => void;
  removeEventListener: (type: 'change', listener: () => void) => void;
};

export type GraphicWindow = {
  matchMedia: (query: string) => MediaQuery;
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame: (id: number) => void;
  performance: Pick<Performance, 'now'>;
};

/**
 * Run the world-map animation until stopped. The owner chose to animate the
 * sign-in graphic even when reduced motion is requested.
 */
export function runSignInGraphic(
  host: HTMLElement,
  clipId: string,
  win: GraphicWindow,
): () => void {
  let frame = 0;
  let mounted: ReturnType<typeof mountSignInGraphic> | null = null;

  const stop = () => {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
  };

  const start = () => {
    stop();
    mounted?.dispose();
    const phone = win.matchMedia(PHONE_QUERY).matches;
    mounted = mountSignInGraphic(host, phone, clipId);
    const origin = win.performance.now();
    const tick = (now: number) => {
      mounted?.update((now - origin) / 1000);
      frame = win.requestAnimationFrame(tick);
    };
    frame = win.requestAnimationFrame(tick);
  };

  start();
  const phoneMedia = win.matchMedia(PHONE_QUERY);
  phoneMedia.addEventListener('change', start);

  return () => {
    phoneMedia.removeEventListener('change', start);
    stop();
    mounted?.dispose();
  };
}

/** Decorative world-map graphic for the sign-in page. Hidden from assistive technology. */
export function SignInGraphic() {
  const hostRef = useRef<HTMLDivElement>(null);
  const clipId = `signin-map-${useId().replaceAll(':', '')}`;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return runSignInGraphic(host, clipId, window);
  }, [clipId]);

  return (
    <aside className="entry-side" aria-hidden="true">
      <div className="signin-graphic" ref={hostRef} />
    </aside>
  );
}
