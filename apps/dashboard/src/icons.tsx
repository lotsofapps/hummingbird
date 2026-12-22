/** Hummingbird icons: 24 grid, 1.5 stroke, round caps, no fill, currentColor. */
export type IconName =
  | 'sales'
  | 'offers'
  | 'setup'
  | 'project'
  | 'service'
  | 'token'
  | 'activity'
  | 'claim'
  | 'access'
  | 'delivery'
  | 'buy'
  | 'copy'
  | 'reveal'
  | 'replace'
  | 'remove'
  | 'revoke'
  | 'history'
  | 'create'
  | 'filter'
  | 'plan'
  | 'bell'
  | 'id'
  | 'name'
  | 'payment'
  | 'options'
  | 'archive'
  | 'endpoint'
  | 'guide';

export function Icon({
  name,
  size = 16,
}: {
  name: IconName;
  size?: 12 | 14 | 16;
}) {
  return (
    <svg className={`ic ic-${size}`} aria-hidden="true" focusable="false">
      <use href={`#i-${name}`} />
    </svg>
  );
}

function IconSpritePart1() {
  return (
    <>
      <symbol id="i-sales" viewBox="0 0 24 24">
        <path d="M6.3 3.5h11.4v16.7l-1.6-1-1.6 1-1.6-1-1.6 1-1.6-1-1.6 1-1.8-1.1z" />
        <path d="M9 6.4h6M9 9.4h6M9 12.4h3.6" />
        <path d="M9 15.5h6" strokeDasharray="1.2 1.8" />
      </symbol>
      <symbol id="i-offers" viewBox="0 0 24 24">
        <path d="M20.4 5.3v5.4a1.8 1.8 0 0 1-.5 1.3l-8 8a1.8 1.8 0 0 1-2.5 0l-4.7-4.7a1.8 1.8 0 0 1 0-2.5l8-8a1.8 1.8 0 0 1 1.3-.5h5.4a1 1 0 0 1 1 1z" />
        <circle cx="17.6" cy="7.6" r="1.25" />
      </symbol>
      <symbol id="i-setup" viewBox="0 0 24 24">
        <rect x="3.6" y="4.4" width="16.8" height="15.2" rx="1.4" />
        <path d="M6.2 8.3h11.6M6.2 12.1h11.6M6.2 15.9h11.6" />
        <circle cx="10.2" cy="8.3" r="1.4" />
        <circle cx="14.6" cy="12.1" r="1.4" />
        <circle cx="8.6" cy="15.9" r="1.4" />
      </symbol>
      <symbol id="i-project" viewBox="0 0 24 24">
        <path d="M3.5 8.2V6.3a1.5 1.5 0 0 1 1.5-1.5h3.6l1.8 1.9h7.6a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" />
        <path d="M3.5 9.5h17" />
        <circle cx="16.6" cy="12.6" r="1.1" />
        <path d="M8 12.6h5.8" />
      </symbol>
      <symbol id="i-service" viewBox="0 0 24 24">
        <rect x="3.9" y="4" width="16.2" height="6.8" rx="1.2" />
        <rect x="3.9" y="13.2" width="16.2" height="6.8" rx="1.2" />
        <path d="M7.2 7.4h2M12.2 7.4h2" />
        <path d="M7.2 16.6h6.6" />
        <circle cx="17" cy="16.6" r=".9" />
      </symbol>
      <symbol id="i-token" viewBox="0 0 24 24">
        <ellipse cx="12" cy="5.9" rx="3.1" ry="3.3" />
        <ellipse cx="12" cy="5.9" rx="1.1" ry="1.2" />
        <path d="M12 9.2v11.4" />
        <path d="M12 13.8h3.4v2.3H12" />
        <path d="M12 18.3h2.2v1.9H12" />
        <path d="M10.7 9.2h2.6" />
      </symbol>
      <symbol id="i-activity" viewBox="0 0 24 24">
        <path d="M3.2 4.9c5.9-.5 11.8-.5 17.6 0M3.2 19.1c5.9.5 11.8.5 17.6 0" />
        <path d="M3.2 12h3.2l2-4.4 3 8.8 2.4-5.8 1.6 3.4h5.4" />
      </symbol>
    </>
  );
}

function IconSpritePart2() {
  return (
    <>
      <symbol id="i-claim" viewBox="0 0 24 24">
        <path d="M3.4 8.4a2 2 0 0 1 2-2h13.2a2 2 0 0 1 2 2v1.4a1.6 1.6 0 0 0 0 3.2v1.4a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2v-1.4a1.6 1.6 0 0 0 0-3.2z" />
        <path d="M13.9 6.6v10.8" strokeDasharray="1.4 2" />
        <path d="M6.1 10.3h4.8M6.1 13.3h3.6" />
      </symbol>
      <symbol id="i-access" viewBox="0 0 24 24">
        <circle cx="12" cy="10.6" r="7.2" />
        <path d="M12 3.4v1.6M18.6 10.6h-1.6M5.4 10.6h1.6M16.7 5.9l-1.1 1.1M7.3 5.9l1.1 1.1" />
        <path d="M12 10.6 15.4 7.3" />
        <circle cx="12" cy="10.6" r=".9" />
        <path d="M9.8 17.8h4.4l1 2.6H8.8z" />
      </symbol>
      <symbol id="i-delivery" viewBox="0 0 24 24">
        <path d="M20.8 3.8 3.4 10.9l6.5 2.5 2.5 6.5z" />
        <path d="M20.8 3.8 9.9 13.4" />
        <path d="M2.8 20.4c1.8.2 3.3-.3 4.5-1.5" strokeDasharray="1.2 1.8" />
      </symbol>
      <symbol id="i-buy" viewBox="0 0 24 24">
        <path d="M9.4 14.6 14.7 9.3" />
        <path d="M12.3 7.6 14.2 5.7a3.5 3.5 0 0 1 4.9 4.9l-1.9 1.9" />
        <path d="M11.7 16.4l-1.9 1.9a3.5 3.5 0 0 1-4.9-4.9l1.9-1.9" />
      </symbol>
      <symbol id="i-copy" viewBox="0 0 24 24">
        <rect x="9" y="3.4" width="11" height="13" rx="1.4" />
        <path d="M5.3 6.9h8.5l3.5 3.5v9.2a1.5 1.5 0 0 1-1.5 1.5H6.8a1.5 1.5 0 0 1-1.5-1.5z" />
        <path d="M13.8 6.9v3.5h3.5" />
        <path d="M8 14.1h6M8 16.5h4.2" />
      </symbol>
      <symbol id="i-reveal" viewBox="0 0 24 24">
        <path d="M2.8 12s3.5-5.6 9.2-5.6S21.2 12 21.2 12s-3.5 5.6-9.2 5.6S2.8 12 2.8 12z" />
        <circle cx="12" cy="12" r="2.7" />
        <circle cx="12" cy="12" r=".8" />
        <path d="M5.7 7.7 4.8 6.3M9.5 6.2 9 4.7M14.5 6.2l.5-1.5M18.3 7.7l.9-1.4" />
      </symbol>
      <symbol id="i-replace" viewBox="0 0 24 24">
        <path d="M4.1 8.4c4.3-.6 8.7-.5 13.2.2" />
        <path d="M14.4 5.4l3.1 3.1-3.1 3.1" />
        <path d="M19.9 15.6c-4.3.6-8.7.5-13.2-.2" />
        <path d="M9.6 18.6l-3.1-3.1 3.1-3.1" />
      </symbol>
    </>
  );
}

function IconSpritePart3() {
  return (
    <>
      <symbol id="i-remove" viewBox="0 0 24 24">
        <path d="M12 3.5c2.2 0 4.2.8 5.7 2.3 1.5 1.5 2.3 3.5 2.3 5.7 0 2.2-.8 4.2-2.3 5.7-1.5 1.5-3.5 2.3-5.7 2.3s-4.2-.8-5.7-2.3C4.8 15.7 4 13.7 4 11.5c0-2.2.8-4.2 2.3-5.7C7.8 4.3 9.8 3.5 12 3.5z" />
        <path d="M8.6 11.5h6.8" />
        <path d="M9.6 16.4 8.2 21l3.8-1.3 3.8 1.3-1.4-4.6" />
      </symbol>
      <symbol id="i-revoke" viewBox="0 0 24 24">
        <path d="M12 3.5c2.2 0 4.2.8 5.7 2.3 1.5 1.5 2.3 3.5 2.3 5.7 0 2.2-.8 4.2-2.3 5.7-1.5 1.5-3.5 2.3-5.7 2.3s-4.2-.8-5.7-2.3C4.8 15.7 4 13.7 4 11.5c0-2.2.8-4.2 2.3-5.7C7.8 4.3 9.8 3.5 12 3.5z" />
        <path d="M6 17.5 17.8 5.7" />
        <path d="M9.6 16.4 8.2 21l3.8-1.3 3.8 1.3-1.4-4.6" />
      </symbol>
      <symbol id="i-history" viewBox="0 0 24 24">
        <circle cx="12" cy="13" r="7" />
        <path d="M10 6h4v1.7h-4z" />
        <path d="M10.7 6V4.4a1.3 1.3 0 0 1 2.6 0V6" />
        <path d="M12 9.1v3.8l2.5 1.5" />
      </symbol>
      <symbol id="i-create" viewBox="0 0 24 24">
        <path d="M12 4.3v15.4M4.3 12h15.4" />
        <path d="M10.7 4.3h2.6M10.7 19.7h2.6M4.3 10.7v2.6M19.7 10.7v2.6" />
      </symbol>
      <symbol id="i-filter" viewBox="0 0 24 24">
        <path d="M3.6 4.9h16.8l-6.6 7.7v6.6l-3.6 1.3v-7.9z" />
        <path d="M4.7 6.1c4.9 1.1 9.7 1.1 14.6 0" />
        <path d="M10 17.2h4" />
      </symbol>
      <symbol id="i-plan" viewBox="0 0 24 24">
        <rect x="3.4" y="5.2" width="17.2" height="13.6" rx="1.6" />
        <path d="M3.4 9.6h17.2" />
        <path d="M6.6 14.8h4.6" />
        <path d="M15.4 14.8h2.2" />
      </symbol>
      <symbol id="i-bell" viewBox="0 0 24 24">
        <path d="M6.2 16.4V11a5.8 5.8 0 0 1 11.6 0v5.4l1.7 1.7H4.5z" />
        <path d="M10 20.1a2.2 2.2 0 0 0 4 0" />
        <path d="M12 5.2V3.6" />
      </symbol>
      <symbol id="i-id" viewBox="0 0 24 24">
        <rect x="3.4" y="5.2" width="17.2" height="13.6" rx="1.6" />
        <circle cx="9" cy="10.9" r="2.1" />
        <path d="M6.2 15.6h5.6" />
        <path d="M13.6 10h4.2M13.6 13.4h4.2" />
      </symbol>
    </>
  );
}

function IconSpritePart4() {
  return (
    <>
      <symbol id="i-name" viewBox="0 0 24 24">
        <path d="M4.4 19.6l1.1-4.4L16.3 4.4a1.5 1.5 0 0 1 2.1 0l1.2 1.2a1.5 1.5 0 0 1 0 2.1L8.8 18.5z" />
        <path d="M14.8 5.9l3.3 3.3" />
      </symbol>
      <symbol id="i-payment" viewBox="0 0 24 24">
        <rect x="2.8" y="6.4" width="18.4" height="11.2" rx="1.4" />
        <circle cx="12" cy="12" r="2.4" />
        <path d="M6 9.6v4.8M18 9.6v4.8" />
      </symbol>
      <symbol id="i-options" viewBox="0 0 24 24">
        <circle cx="4.8" cy="6.6" r="1" />
        <circle cx="4.8" cy="12" r="1" />
        <circle cx="4.8" cy="17.4" r="1" />
        <path d="M8.6 6.6h11M8.6 12h11M8.6 17.4h11" />
      </symbol>
      <symbol id="i-archive" viewBox="0 0 24 24">
        <rect x="3.4" y="4.4" width="17.2" height="4.4" rx="1" />
        <path d="M5 8.8v9.4a1.4 1.4 0 0 0 1.4 1.4h11.2a1.4 1.4 0 0 0 1.4-1.4V8.8" />
        <path d="M9.6 12.4h4.8" />
      </symbol>
      <symbol id="i-endpoint" viewBox="0 0 24 24">
        <path d="M9 3.2v4.4M15 3.2v4.4" />
        <path d="M6.4 7.6h11.2v4.2a5.6 5.6 0 0 1-11.2 0z" />
        <path d="M12 17.4v3.4" />
      </symbol>
      <symbol id="i-guide" viewBox="0 0 24 24">
        <path d="M12 6.8C10.3 5.4 7.5 4.9 4.5 5.3v12.4c3-.4 5.8.1 7.5 1.5 1.7-1.4 4.5-1.9 7.5-1.5V5.3c-3-.4-5.8.1-7.5 1.5z" />
        <path d="M12 6.8v12.4" />
      </symbol>
    </>
  );
}

export function IconSprite() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" style={{ display: 'none' }}>
      <IconSpritePart1 />
      <IconSpritePart2 />
      <IconSpritePart3 />
      <IconSpritePart4 />
    </svg>
  );
}
