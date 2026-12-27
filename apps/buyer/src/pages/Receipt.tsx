import { useState, type ReactNode } from 'react';
import { formatDate } from '@hummingbird/buyer-ui';

export function endpointHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function receiptDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
}

export function maskSecret(secret: string): string {
  return `${secret.slice(0, 8)}••••••${secret.slice(-4)}`;
}

export function CopySecret({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="secondary copy-secret"
      onClick={() => {
        void navigator.clipboard.writeText(secret).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function endpointFact(url: string) {
  return (
    <div>
      <dt>Endpoint</dt>
      <dd className="mono">{endpointHost(url)}</dd>
    </div>
  );
}

export function ReceiptAccess({
  hasServiceUrl,
  offerName,
  quota,
  quotaUnit,
  useLink,
  accessSecret,
  expiresAt,
  endpointUrl,
}: {
  hasServiceUrl: boolean;
  offerName: string;
  quota: number;
  quotaUnit: string;
  useLink: string | null;
  accessSecret?: string | null | undefined;
  expiresAt?: string | null | undefined;
  endpointUrl?: string | null | undefined;
}) {
  return (
    <section className="receipt-access" data-receipt-access>
      <span className="label">{hasServiceUrl ? 'USE LINK' : 'ACCESS KEY'}</span>
      {useLink ? (
        <>
          <div className="receipt-secret" data-receipt-use-link>
            <span className="mono">{useLink}</span>
            <span className="receipt-secret-actions">
              <CopySecret secret={useLink} />
              <a
                className="button"
                href={useLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open
              </a>
            </span>
          </div>
          <p className="receipt-note">
            Open this link to use {offerName}. Copy and save it now. The browser
            reminder is not a copy of this link. Keep it private; it works while
            your access is active.
          </p>
          <dl className="receipt-facts">
            <div>
              <dt>Included</dt>
              <dd className="mono">
                {quota} {quotaUnit}
              </dd>
            </div>
            {expiresAt ? (
              <div>
                <dt>Expires</dt>
                <dd className="mono">{formatDate(expiresAt)}</dd>
              </div>
            ) : null}
          </dl>
        </>
      ) : accessSecret ? (
        <>
          <div className="receipt-secret">
            <span className="mono">{maskSecret(accessSecret)}</span>
            <CopySecret secret={accessSecret} />
          </div>
          <dl className="receipt-facts">
            {endpointUrl ? endpointFact(endpointUrl) : null}
            <div>
              <dt>Included</dt>
              <dd className="mono">
                {quota} {quotaUnit}
              </dd>
            </div>
            {expiresAt ? (
              <div>
                <dt>Expires</dt>
                <dd className="mono">{formatDate(expiresAt)}</dd>
              </div>
            ) : null}
          </dl>
        </>
      ) : hasServiceUrl ? (
        <p className="receipt-note">
          Your order is paid. The use link is shown only while your access is
          active. Ask the seller for support if you need it.
        </p>
      ) : (
        <p className="receipt-note">
          This key was shown once when you claimed it. It cannot be shown again.
          Ask the seller for support if you lost it.
        </p>
      )}
    </section>
  );
}

export type ReceiptFact = {
  label: string;
  value: ReactNode;
  mono?: boolean;
};

export function ReceiptShell({
  paid,
  expired = false,
  stampDate,
  title,
  subtitle,
  facts,
  stateDetail,
  lost,
  actions,
  redeem,
  children,
}: {
  paid: boolean;
  expired?: boolean;
  stampDate: string;
  title: string;
  subtitle: string;
  facts: ReceiptFact[];
  stateDetail: string;
  lost: string;
  actions: ReactNode;
  redeem?: boolean;
  children?: ReactNode;
}) {
  return (
    <article
      className="receipt"
      data-receipt
      {...(redeem ? { 'data-redeem-receipt': '' } : {})}
    >
      <header className="receipt-head">
        <span className="label">RECEIPT</span>
        {paid ? (
          <span className="receipt-stamp">PAID · {receiptDate(stampDate)}</span>
        ) : null}
      </header>

      <h1 className="receipt-title">{title}</h1>
      <p className="receipt-sub">{subtitle}</p>

      {children}

      <dl className="receipt-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className={fact.mono ? 'mono' : undefined}>{fact.value}</dd>
          </div>
        ))}
      </dl>

      <div className="receipt-state">
        <span className={paid ? 'receipt-state-paid' : ''}>
          {paid ? 'Paid' : expired ? 'Expired' : 'Awaiting payment'}
        </span>
        <span>{stateDetail}</span>
      </div>

      <p className="receipt-lost">{lost}</p>

      <div className="receipt-actions">{actions}</div>
    </article>
  );
}
