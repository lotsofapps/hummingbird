import { formatMoney, providerName } from '../format';

/** The bundled images a creator can pick without hosting one. */
export const defaultImages = [
  { id: 'aurora', label: 'Aurora', path: '/defaults/aurora.svg' },
  { id: 'ember', label: 'Ember', path: '/defaults/ember.svg' },
  { id: 'tide', label: 'Tide', path: '/defaults/tide.svg' },
  { id: 'grove', label: 'Grove', path: '/defaults/grove.svg' },
] as const;

export function defaultImageUrl(path: string): string {
  return new URL(path, window.location.origin).toString();
}

/**
 * The editor preview loads only a bundled image or an inline data image. A
 * creator's own host is not fetched from the edit page: the buyer page loads
 * it, and the preview names the host instead of raising a network error.
 */
function previewable(url: string): boolean {
  if (url.startsWith('data:image/')) return true;
  try {
    return (
      new URL(url, window.location.origin).origin === window.location.origin
    );
  } catch {
    return false;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || 'Image URL';
  } catch {
    return 'Image URL';
  }
}

export function DefaultImagePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (imageUrl: string) => void;
}) {
  return (
    <div className="default-images" role="group" aria-label="Bundled images">
      {defaultImages.map((image) => {
        const url = defaultImageUrl(image.path);
        return (
          <button
            key={image.id}
            type="button"
            className={value === url ? 'default-image on' : 'default-image'}
            aria-pressed={value === url}
            onClick={() => onChange(url)}
          >
            <img src={url} alt="" />
            <span>{image.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A small, live copy of the buyer page for the fields as they are typed. */
export function BuyerCardPreview({
  name,
  description,
  imageUrl,
  priceMinor,
  currency,
  provider,
}: {
  name: string;
  description: string;
  imageUrl: string;
  priceMinor?: number | undefined;
  currency?: string | undefined;
  provider: string;
}) {
  const trimmed = imageUrl.trim();
  const showImage = trimmed !== '' && previewable(trimmed);
  return (
    <div className="buyer-inline" data-buyer-preview>
      <p className="label">How buyers see it</p>
      <div className="buyer-inline-card">
        {showImage ? (
          <img className="buyer-inline-image" src={trimmed} alt="" />
        ) : (
          <div className="buyer-inline-image is-empty">
            <span>{trimmed === '' ? 'No image yet' : hostOf(trimmed)}</span>
          </div>
        )}
        <div>
          <h3>{name.trim() || 'Your item name'}</h3>
          <p className="buyer-description">
            {description.trim() ||
              'A short description of what the buyer gets.'}
          </p>
          <div className="buyer-price">
            <span className="mono buyer-amount">
              {priceMinor !== undefined && currency
                ? formatMoney(priceMinor, currency)
                : '—'}
            </span>
            <span className="buyer-provider">
              {providerName(provider)} · secure
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
