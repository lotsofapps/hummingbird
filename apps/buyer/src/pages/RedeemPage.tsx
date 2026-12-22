import { useState } from 'react';
import type {
  ClaimPreview,
  ClaimRedemptionResponse,
} from '@hummingbird/contracts';
import {
  api,
  ApiError,
  BuyerShell,
  ErrorBanner,
  errorMessage,
  formatDuration,
  formatMoney,
} from '@hummingbird/buyer-ui';
import {
  endpointHost,
  ReceiptAccess,
  ReceiptShell,
  type ReceiptFact,
} from './Receipt';

function refusal(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.code === 'not_found' || failure.status === 404)
      return 'No unredeemed claim matches that code. Check the code and try again.';
    if (failure.code === 'conflict')
      return 'This code has already been claimed.';
    if (failure.code === 'locked')
      return 'This code is locked after too many failed attempts. Ask the seller for a new code.';
    if (failure.code === 'rate_limited' || failure.status === 429)
      return 'Too many attempts. Wait a minute and try again.';
  }
  return errorMessage(failure);
}

function useClaimFields() {
  const [code, setCode] = useState('');
  const [previewCode, setPreviewCode] = useState('');
  const [preview, setPreview] = useState<ClaimPreview | null>(null);
  const [imageBroken, setImageBroken] = useState(false);
  const [redemption, setRedemption] = useState<ClaimRedemptionResponse | null>(
    null,
  );
  const [busy, setBusy] = useState<'preview' | 'redeem' | null>(null);
  const [error, setError] = useState<string | null>(null);
  function reset() {
    setCode('');
    setPreviewCode('');
    setPreview(null);
    setImageBroken(false);
    setRedemption(null);
    setError(null);
    setBusy(null);
  }
  return {
    code,
    setCode,
    previewCode,
    setPreviewCode,
    preview,
    setPreview,
    imageBroken,
    setImageBroken,
    redemption,
    setRedemption,
    busy,
    setBusy,
    error,
    setError,
    reset,
  };
}

type ClaimFields = ReturnType<typeof useClaimFields>;

async function runClaimAction(
  mode: 'preview' | 'redeem',
  fields: ClaimFields,
  action: () => Promise<void>,
) {
  fields.setBusy(mode);
  fields.setError(null);
  try {
    await action();
  } catch (failure) {
    fields.setError(refusal(failure));
  } finally {
    fields.setBusy(null);
  }
}

function useClaimEntry() {
  const fields = useClaimFields();

  async function check() {
    const entered = fields.code.trim();
    if (!entered) return;
    await runClaimAction('preview', fields, async () => {
      const found = await api.previewClaim(entered);
      fields.setPreviewCode(entered);
      fields.setImageBroken(false);
      fields.setPreview(found);
    });
  }

  async function confirm() {
    if (!fields.preview || !fields.previewCode) return;
    await runClaimAction('redeem', fields, async () => {
      fields.setRedemption(await api.redeemClaim(fields.previewCode));
    });
  }

  return {
    code: fields.code,
    setCode: fields.setCode,
    preview: fields.preview,
    imageBroken: fields.imageBroken,
    setImageBroken: fields.setImageBroken,
    redemption: fields.redemption,
    busy: fields.busy,
    error: fields.error,
    reset: fields.reset,
    check,
    confirm,
  };
}

function previewFacts(preview: ClaimPreview): ReceiptFact[] {
  return [
    { label: 'Offer', value: preview.name },
    { label: 'Quota', value: `${preview.quota} ${preview.quota_unit}` },
    {
      label: 'Price',
      value: formatMoney(preview.price_minor, preview.currency),
      mono: true,
    },
    {
      label: 'Endpoint',
      value: endpointHost(preview.endpoint_url),
      mono: true,
    },
  ];
}

function RedeemedActions({ onReset }: { onReset: () => void }) {
  return (
    <>
      <button className="secondary" type="button" onClick={onReset}>
        Redeem another code
      </button>
      <a href="/purchases">Your purchases</a>
      <a href="/recover">Recover purchase</a>
    </>
  );
}

function RedeemedReceipt({
  preview,
  redemption,
  onReset,
}: {
  preview: ClaimPreview;
  redemption: ClaimRedemptionResponse;
  onReset: () => void;
}) {
  const useLink = redemption.use_link;
  return (
    <ReceiptShell
      redeem
      paid
      stampDate={preview.created_at}
      title="Your access is live."
      subtitle={
        useLink
          ? 'Your order is paid. Use the link below to open the service.'
          : 'Use this key with the endpoint.'
      }
      facts={previewFacts(preview)}
      stateDetail="Claimed"
      lost={
        useLink
          ? 'Copy and save this link now. This browser is only a reminder; it is not a copy of the link. The claim code cannot be used again. Ask the seller for support if you lose it.'
          : 'Copy and save this key now. It is shown only now, and the claim code cannot be used again. Ask the seller for support if you lose it.'
      }
      actions={<RedeemedActions onReset={onReset} />}
    >
      <ReceiptAccess
        hasServiceUrl={useLink !== null}
        offerName={preview.name}
        quota={preview.quota}
        quotaUnit={preview.quota_unit}
        useLink={useLink}
        accessSecret={redemption.access_secret}
        expiresAt={redemption.expires_at}
        endpointUrl={preview.endpoint_url}
      />
    </ReceiptShell>
  );
}

function PreviewSummary({
  preview,
  imageBroken,
  onImageError,
}: {
  preview: ClaimPreview;
  imageBroken: boolean;
  onImageError: () => void;
}) {
  return (
    <>
      {preview.image_url && !imageBroken ? (
        <div className="buyer-hero">
          <img
            className="buyer-hero-image"
            src={preview.image_url}
            alt=""
            onError={onImageError}
          />
        </div>
      ) : null}
      <p className="buyer-seller">
        Sold by <b>{preview.seller_name}</b>
      </p>
      <h1 className="buyer-title">{preview.name}</h1>
      <p className="buyer-description">{preview.description}</p>
      <div className="buyer-price-panel">
        <span className="label">Price</span>
        <span className="mono buyer-amount">
          {formatMoney(preview.price_minor, preview.currency)}
        </span>
        <span className="buyer-price-note">Claim code · works once</span>
      </div>
      <ul className="buyer-benefits">
        <li>
          {preview.quota} {preview.quota_unit}
        </li>
        <li>
          Access lasts {formatDuration(preview.validity_seconds)} from the
          moment you claim
        </li>
        <li>One code, one buyer, no account</li>
        <li>
          <span className="mono">{endpointHost(preview.endpoint_url)}</span> ·
          Docs, limits and error codes
        </li>
      </ul>
    </>
  );
}

function PreviewActions({
  busy,
  error,
  onConfirm,
  onReset,
}: {
  busy: 'preview' | 'redeem' | null;
  error: string | null;
  onConfirm: () => void;
  onReset: () => void;
}) {
  return (
    <>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button
          type="button"
          className="buyer-buy"
          disabled={busy !== null}
          aria-busy={busy === 'redeem' || undefined}
          onClick={onConfirm}
        >
          {busy === 'redeem' ? 'Claiming…' : 'Claim this code'}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy !== null}
          onClick={onReset}
        >
          Use a different code
        </button>
        <p className="buyer-fine">
          Check the item above before you claim. The code works once and cannot
          be undone.
        </p>
      </div>
    </>
  );
}

function ConfirmView({
  preview,
  imageBroken,
  busy,
  error,
  onImageError,
  onConfirm,
  onReset,
}: {
  preview: ClaimPreview;
  imageBroken: boolean;
  busy: 'preview' | 'redeem' | null;
  error: string | null;
  onImageError: () => void;
  onConfirm: () => void;
  onReset: () => void;
}) {
  return (
    <BuyerShell>
      <article className="buyer-offer" data-redeem-page data-redeem-confirm>
        <PreviewSummary
          preview={preview}
          imageBroken={imageBroken}
          onImageError={onImageError}
        />
        <PreviewActions
          busy={busy}
          error={error}
          onConfirm={onConfirm}
          onReset={onReset}
        />
        <footer className="buyer-foot">
          <span>Sold by {preview.seller_name}</span>
          <a href="/recover">Recover purchase</a>
        </footer>
      </article>
    </BuyerShell>
  );
}

function ClaimCodeForm({
  code,
  busy,
  onCode,
  onCheck,
}: {
  code: string;
  busy: 'preview' | 'redeem' | null;
  onCode: (value: string) => void;
  onCheck: () => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onCheck();
      }}
    >
      <label>
        Claim code
        <input
          className="mono"
          value={code}
          onChange={(event) => onCode(event.target.value)}
          maxLength={255}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </label>
      <div className="actions">
        <button
          type="submit"
          disabled={busy !== null || code.trim() === ''}
          aria-busy={busy === 'preview' || undefined}
        >
          {busy === 'preview' ? 'Checking…' : 'Check code'}
        </button>
      </div>
    </form>
  );
}

function CodeEntry({
  code,
  busy,
  error,
  onCode,
  onCheck,
}: {
  code: string;
  busy: 'preview' | 'redeem' | null;
  error: string | null;
  onCode: (value: string) => void;
  onCheck: () => void;
}) {
  return (
    <BuyerShell>
      <section className="card" data-redeem-page>
        <h1>Redeem a claim code</h1>
        <p className="muted">
          Enter the claim code the seller gave you. Check the item before you
          claim; the code works once.
        </p>
        {error ? <ErrorBanner message={error} /> : null}
        <ClaimCodeForm
          code={code}
          busy={busy}
          onCode={onCode}
          onCheck={onCheck}
        />
        <p className="muted">
          Already claimed? <a href="/purchases">See your purchases</a>. Only
          have your purchase email? <a href="/recover">Recover a purchase</a>.
        </p>
      </section>
    </BuyerShell>
  );
}

/**
 * A standalone claim-code page. The code alone identifies the item; the buyer
 * confirms it before claiming, then sees the same receipt as the purchase page.
 */
export function RedeemPage() {
  const entry = useClaimEntry();
  if (entry.preview && entry.redemption)
    return (
      <BuyerShell>
        <RedeemedReceipt
          preview={entry.preview}
          redemption={entry.redemption}
          onReset={entry.reset}
        />
      </BuyerShell>
    );
  if (entry.preview)
    return (
      <ConfirmView
        preview={entry.preview}
        imageBroken={entry.imageBroken}
        busy={entry.busy}
        error={entry.error}
        onImageError={() => entry.setImageBroken(true)}
        onConfirm={() => void entry.confirm()}
        onReset={entry.reset}
      />
    );
  return (
    <CodeEntry
      code={entry.code}
      busy={entry.busy}
      error={entry.error}
      onCode={entry.setCode}
      onCheck={() => void entry.check()}
    />
  );
}
