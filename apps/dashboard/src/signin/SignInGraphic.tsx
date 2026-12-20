import { useEffect, useId, useRef } from 'react';
import { graphicStillTime, mountSignInGraphic } from './graphic';

const PHONE_QUERY = '(max-width: 760px)';
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

/** Decorative world-map graphic for the sign-in page. Hidden from assistive technology. */
export function SignInGraphic() {
  const hostRef = useRef<HTMLDivElement>(null);
  const clipId = `signin-map-${useId().replaceAll(':', '')}`;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let frame = 0;
    let mounted: ReturnType<typeof mountSignInGraphic> | null = null;

    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    const start = () => {
      stop();
      mounted?.dispose();
      const phone = window.matchMedia(PHONE_QUERY).matches;
      const reduced = window.matchMedia(REDUCED_QUERY).matches;
      mounted = mountSignInGraphic(host, phone, clipId);
      if (reduced) {
        mounted.update(graphicStillTime(phone));
        return;
      }
      const origin = performance.now();
      const tick = (now: number) => {
        mounted?.update((now - origin) / 1000);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    start();
    const phoneMedia = window.matchMedia(PHONE_QUERY);
    const reducedMedia = window.matchMedia(REDUCED_QUERY);
    phoneMedia.addEventListener('change', start);
    reducedMedia.addEventListener('change', start);

    return () => {
      phoneMedia.removeEventListener('change', start);
      reducedMedia.removeEventListener('change', start);
      stop();
      mounted?.dispose();
    };
  }, [clipId]);

  return (
    <aside className="entry-side" aria-hidden="true">
      <div className="signin-graphic" ref={hostRef} />
    </aside>
  );
}
