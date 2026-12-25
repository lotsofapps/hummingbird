import type {
  MarketplaceAccent,
  MarketplaceTheme,
  PublicItem,
  PublicProject,
  PublicProjectOffer,
} from '@hummingbird/contracts';
import {
  marketplaceAccentView,
  marketplaceThemeView,
} from '@hummingbird/contracts';
import { storefrontCss } from './storefront-css.js';

export type BuyPageOptions = {
  email?: string;
  emailError?: boolean;
  idempotencyKey: string;
  notice?: string | null;
  /** Omit the client-side form behavior for the console's private preview. */
  preview?: boolean;
};

const recoveryLink = '/recover';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHttpsUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

function isVideoFileUrl(value: string): boolean {
  const valid = safeHttpsUrl(value);
  if (!valid) return false;
  try {
    const path = new URL(valid).pathname.toLowerCase();
    return path.endsWith('.mp4') || path.endsWith('.webm');
  } catch {
    return false;
  }
}

function themeOf(value: unknown): MarketplaceTheme {
  return marketplaceThemeView(value);
}

function accentOf(theme: MarketplaceTheme, value: unknown): MarketplaceAccent {
  return marketplaceAccentView(theme, value);
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return count === 1 ? singular : plural;
}

function formatDuration(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    return `${days} ${pluralize(days, 'day')}`;
  }
  if (seconds % 3_600 === 0) {
    const hours = seconds / 3_600;
    return `${hours} ${pluralize(hours, 'hour')}`;
  }
  return `${seconds} ${pluralize(seconds, 'second')}`;
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: currencyDigits(currency),
    }).format(minor / 10 ** currencyDigits(currency));
  } catch {
    return `${minor} ${currency}`;
  }
}

function offerCount(count: number): string {
  return `${count} ${pluralize(count, 'offer')}`;
}

function quotaMeta(quota: number, unit: string, validitySeconds: number) {
  return `${quota} ${unit} · valid ${formatDuration(validitySeconds)}`;
}

function endpointHost(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

function fontLinks(theme: MarketplaceTheme): string {
  const preconnect =
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>';
  if (theme === 'exhibit')
    return `${preconnect}<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Archivo:wght@500;600&family=Manrope:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">`;
  if (theme === 'index')
    return `${preconnect}<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600;700;800&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">`;
  return `${preconnect}<link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">`;
}

function documentHtml(input: {
  title: string;
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  content: string;
  script?: string;
}): string {
  const { title, theme, accent, content, script } = input;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${fontLinks(theme)}
<style>${storefrontCss}</style>
</head>
<body class="t-${theme} acc-${accent}">
${content}
${script ?? ''}
</body>
</html>`;
}

const imageErrorHandler = 'this.remove()';

function markHtml(url: string | null, className = 'mark'): string {
  const src = safeHttpsUrl(url);
  if (!src) return '';
  return `<img class="${className}" src="${escapeHtml(src)}" alt="" onerror="${imageErrorHandler}">`;
}

function coverHtml(url: string | null): string {
  const src = safeHttpsUrl(url);
  if (!src) return '';
  return `<img class="cover" src="${escapeHtml(src)}" alt="" onerror="${imageErrorHandler}">`;
}

function galleryHtml(input: {
  urls: readonly string[];
  max: number;
  containerClass: 'gallery' | 'gal';
  heading?: string;
}): string {
  const { urls, max, containerClass, heading } = input;
  const valid = urls
    .map((url) => safeHttpsUrl(url))
    .filter((url): url is string => url !== null)
    .slice(0, max);
  if (valid.length === 0) return '';
  const images = valid
    .map(
      (url) =>
        `<img src="${escapeHtml(url)}" alt="" onerror="var i=this;setTimeout(function(){var p=i.parentElement;if(!p)return;i.remove();if(!p.querySelector('img'))p.closest('.gblock').remove();},0)">`,
    )
    .join('');
  const headingHtml = heading
    ? `<h2 class="h2">${escapeHtml(heading)}</h2>`
    : '';
  return `<div class="gblock">${headingHtml}<div class="${containerClass}">${images}</div></div>`;
}

function videoHtml(input: {
  videoUrl: string | null;
  coverUrl: string | null;
  caption: 'Intro video' | 'Demo';
  heading?: string;
  blockClass?: string;
}): string {
  const video = input.videoUrl;
  if (!video || !isVideoFileUrl(video)) return '';
  const poster = safeHttpsUrl(input.coverUrl);
  const posterAttr = poster ? ` poster="${escapeHtml(poster)}"` : '';
  const heading = input.heading
    ? `<h2 class="h2">${escapeHtml(input.heading)}</h2>`
    : '';
  return `<div class="vblock${input.blockClass ? ` ${input.blockClass}` : ''}">${heading}<div class="vframe"><video class="vplayer" controls playsinline preload="metadata"${posterAttr} src="${escapeHtml(video)}" onerror="this.closest('.vblock').remove()"></video></div><p class="vcap">${escapeHtml(input.caption)}</p></div>`;
}

function descriptionHtml(description: string): string {
  const text = description.trim();
  if (!text) return '';
  return `<p class="desc">${escapeHtml(text).replaceAll('\n', '<br>')}</p>`;
}

function offerMeta(
  quota: number,
  quotaUnit: string,
  validitySeconds: number,
): string {
  return quotaMeta(quota, quotaUnit, validitySeconds);
}

function offerRowSlip(offer: PublicProjectOffer): string {
  const meta = offerMeta(offer.quota, offer.quota_unit, offer.validity_seconds);
  const price = formatMoney(offer.price_minor, offer.currency);
  if (offer.availability !== 'unknown' && !offer.purchasable) {
    return `<div class="row off">
      <div><div class="name">${escapeHtml(offer.name)}</div><div class="sub">${escapeHtml(meta)}</div><span class="tag">Unavailable</span></div>
      <div><div class="price">${escapeHtml(price)}</div><div class="meta">Paused</div></div>
    </div>`;
  }
  return `<a class="row" href="/buy/${encodeURIComponent(offer.link_id)}">
    <div><div class="name">${escapeHtml(offer.name)}</div><div class="sub">${escapeHtml(meta)}</div></div>
    <div><div class="price">${escapeHtml(price)}</div><div class="meta">One payment</div></div>
  </a>`;
}

function offerCardExhibit(offer: PublicProjectOffer): string {
  const meta = offerMeta(offer.quota, offer.quota_unit, offer.validity_seconds);
  const price = formatMoney(offer.price_minor, offer.currency);
  const cover = safeHttpsUrl(offer.cover_url);
  const image = cover
    ? `<img class="img" src="${escapeHtml(cover)}" alt="" onerror="${imageErrorHandler}">`
    : '';
  const body = `<div class="body"><div><h3>${escapeHtml(offer.name)}</h3><p class="meta">${escapeHtml(meta)}</p></div><span class="price">${escapeHtml(price)}</span></div>`;
  if (offer.availability !== 'unknown' && !offer.purchasable) {
    return `<div class="card off"><span class="badge">Unavailable</span>${image}${body}</div>`;
  }
  return `<a class="card" href="/buy/${encodeURIComponent(offer.link_id)}">${image}${body}</a>`;
}

function offerRowIndex(offer: PublicProjectOffer): string {
  const meta = offerMeta(offer.quota, offer.quota_unit, offer.validity_seconds);
  const price = formatMoney(offer.price_minor, offer.currency);
  const cover = safeHttpsUrl(offer.cover_url);
  const thumb = cover
    ? `<img class="thumb" src="${escapeHtml(cover)}" alt="" onerror="this.parentElement.classList.add('nothumb');this.remove();">`
    : '';
  const rowClass = cover ? 'row' : 'row nothumb';
  if (offer.availability !== 'unknown' && !offer.purchasable) {
    const offClass = cover ? 'row off' : 'row off nothumb';
    return `<div class="${offClass}">
      ${thumb}
      <div><div class="name">${escapeHtml(offer.name)}</div><div class="line">${escapeHtml(meta)}</div><span class="tag">Unavailable</span></div>
      <div class="right"><div class="p">${escapeHtml(price)}</div><div class="m">Paused</div></div>
    </div>`;
  }
  return `<a class="${rowClass}" href="/buy/${encodeURIComponent(offer.link_id)}">
    ${thumb}
    <div><div class="name">${escapeHtml(offer.name)}</div><div class="line">${escapeHtml(meta)}</div></div>
    <div class="right"><div class="p">${escapeHtml(price)}</div><div class="m">one payment</div></div>
  </a>`;
}

function projectHeaderSlip(
  project: PublicProject,
  count: string,
  backPath?: string,
): string {
  if (backPath) {
    return `<header class="buy-top"><a class="back" href="${backPath}">← ${escapeHtml(project.name)}</a><a class="side" href="${recoveryLink}">Recover purchase</a></header>`;
  }
  return `<header class="top"><div class="top-r">${markHtml(project.mark_url)}<span class="bname">${escapeHtml(project.seller_name)}</span></div><span class="count">${escapeHtml(count)}</span></header>`;
}

function projectHeaderExhibit(
  project: PublicProject,
  count: string,
  backPath?: string,
): string {
  if (backPath) {
    return `<header class="wrap top"><a class="brand" href="${backPath}">${markHtml(project.mark_url)}<span class="bname">← ${escapeHtml(project.name)}</span></a><a class="side" href="${recoveryLink}">Recover purchase</a></header>`;
  }
  return `<header class="wrap top"><div class="brand">${markHtml(project.mark_url)}<span class="bname">${escapeHtml(project.seller_name)}</span></div><a class="side" href="${recoveryLink}">Recover purchase</a></header>`;
}

function projectHeaderIndex(
  project: PublicProject,
  count: string,
  backPath?: string,
): string {
  if (backPath) {
    return `<header class="buy-top"><div class="wrap"><a class="back" href="${backPath}">← ${escapeHtml(project.name)}</a><a class="side" href="${recoveryLink}">Recover purchase</a></div></header>`;
  }
  return `<header class="wrap top"><div class="brand">${markHtml(project.mark_url)}<b>${escapeHtml(project.seller_name)}</b></div><span class="count">${escapeHtml(count)}</span></header>`;
}

function projectContentExhibit(project: PublicProject, count: string): string {
  const seller = escapeHtml(project.seller_name);
  const name = escapeHtml(project.name);
  const video = videoHtml({
    videoUrl: project.intro_video_url,
    coverUrl: project.cover_url,
    caption: 'Intro video',
    blockClass: 'videoblock',
  });
  const offers = project.offers.map(offerCardExhibit).join('');
  const heroCover = safeHttpsUrl(project.cover_url);
  const hero = heroCover
    ? `<img class="bg" src="${escapeHtml(heroCover)}" alt="" onerror="${imageErrorHandler}">`
    : '';
  const list =
    project.offers.length > 0
      ? `<div class="grid">${offers}</div>`
      : '<p class="empty">No offers yet. Check back soon.</p>';
  return `${projectHeaderExhibit(project, count)}
<main>
  <section class="hero">
    ${hero}
    <div class="in">
      <div class="kicker">Sold by ${seller} · ${escapeHtml(count)}</div>
      <h1 class="title">${name}</h1>
    </div>
  </section>
  ${video}
  <section class="sec" aria-label="Offers">
    <div class="sechead"><h2>Offers</h2><span>${escapeHtml(count)}</span></div>
    ${list}
  </section>
  <footer class="foot"><span>Sold by ${seller}</span><a href="${recoveryLink}">Recover purchase</a></footer>
</main>`;
}

function projectContentIndex(project: PublicProject, count: string): string {
  const seller = escapeHtml(project.seller_name);
  const name = escapeHtml(project.name);
  const offers = project.offers.map(offerRowIndex).join('');
  const banner = safeHttpsUrl(project.cover_url);
  const bannerHtml = banner
    ? `<img class="banner" src="${escapeHtml(banner)}" alt="" onerror="${imageErrorHandler}">`
    : '';
  const list =
    project.offers.length > 0
      ? `<div class="list">${offers}</div>`
      : '<p class="empty">No offers yet. Check back soon.</p>';
  return `${projectHeaderIndex(project, count)}
<main class="wrap home">
  ${bannerHtml}
  <div class="head"><h1>${name}</h1><span class="lbl">Sold by ${seller}</span></div>
  ${list}
</main>
<footer class="foot"><span>Sold by ${seller}</span><a href="${recoveryLink}">Recover purchase</a></footer>`;
}

function projectContentSlip(project: PublicProject, count: string): string {
  const seller = escapeHtml(project.seller_name);
  const name = escapeHtml(project.name);
  const offers = project.offers.map(offerRowSlip).join('');
  const cover = coverHtml(project.cover_url);
  const list =
    project.offers.length > 0
      ? `<div class="olist">${offers}</div>`
      : '<p class="empty">No offers yet. Check back soon.</p>';
  return `<div class="wrap">
  ${projectHeaderSlip(project, count)}
  <main class="home">
    ${cover}
    <h1 class="title">${name}</h1>
    <div class="listhead"><span>Offers</span><span>${escapeHtml(count)}</span></div>
    ${list}
    <footer class="foot"><span>Sold by ${seller}</span><a href="${recoveryLink}">Recover purchase</a></footer>
  </main>
</div>`;
}

export function renderProjectPage(project: PublicProject): string {
  const theme = themeOf(project.theme);
  const accent = accentOf(theme, project.accent);
  const count = offerCount(project.offers.length);
  let content: string;
  if (theme === 'exhibit') content = projectContentExhibit(project, count);
  else if (theme === 'index') content = projectContentIndex(project, count);
  else content = projectContentSlip(project, count);
  return documentHtml({
    title: `${project.name} — ${project.seller_name}`,
    theme,
    accent,
    content,
  });
}

function includedListClass(
  item: PublicItem,
  className: 'included' | 'get',
): string {
  const quota = `${item.quota} ${item.quota_unit}`;
  const host = escapeHtml(endpointHost(item.endpoint_url));
  return `<ul class="${className}">
    <li>${escapeHtml(`${quota}, counted per call`)}</li>
    <li>Starts when you claim, not when you pay</li>
    <li>One code, one buyer, no account</li>
    <li>${host} · Docs, limits and error codes</li>
  </ul>`;
}

function pausedNotice(item: PublicItem, buttonClass = 'btn'): string {
  const seller = escapeHtml(item.seller_name);
  const reason =
    item.availability === 'unavailable'
      ? (item.unavailable_reason?.trim() ?? '')
      : '';
  const line = reason
    ? `This offer is unavailable: ${escapeHtml(reason)} Check back later or ask ${seller}.`
    : `This offer is paused by the seller. Check back later or ask ${seller}.`;
  return `<div class="paused"><b>Not available right now</b>${line}</div>
<button class="${buttonClass}" type="button" disabled>Not available</button>
<p class="fine">No account needed. By buying, you agree to the seller’s terms.</p>`;
}

function emailForm(
  item: PublicItem,
  linkId: string,
  options: BuyPageOptions,
): string {
  const email = options.email ?? '';
  const hasError = options.emailError === true;
  const valueAttr = email ? ` value="${escapeHtml(email)}"` : '';
  const invalidAttrs = hasError
    ? ' aria-invalid="true" aria-describedby="email-error"'
    : '';
  const errorHtml = hasError
    ? '<p class="errmsg" id="email-error">Check that email address.</p>'
    : '';
  const unknown = item.availability === 'unknown';
  const retryInput = unknown
    ? '\n    <input type="hidden" name="retry" value="1">'
    : '';
  const retryNote = unknown
    ? '\n    <p class="fine retry-note">The seller’s service could not be reached. Try again.</p>'
    : '';
  return `<form class="buyform" action="/buy/${encodeURIComponent(linkId)}" method="post" novalidate data-buy-form>
    <input type="hidden" name="idempotency_key" value="${escapeHtml(options.idempotencyKey)}">${retryInput}
    <label class="fieldlab" for="email">Email · for recovery only</label>
    <input class="email" id="email" name="email" type="email" placeholder="you@example.com" autocomplete="email"${valueAttr}${invalidAttrs}>
    ${errorHtml}
    <details class="disc">
      <summary>Why add an email?</summary>
      <p>We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.</p>
    </details>
    <details class="disc">
      <summary>Have a coupon?</summary>
      <p>Coupon codes are entered at checkout.</p>
    </details>${retryNote}
    <button class="btn" type="submit">${unknown ? 'Try again' : 'Buy now'}</button>
    <p class="fine">No account needed. By buying, you agree to the seller’s terms.</p>
  </form>`;
}

function priceBlock(item: PublicItem, className: string): string {
  const price = formatMoney(item.price_minor, item.currency);
  const meta = `${quotaMeta(item.quota, item.quota_unit, item.validity_seconds)} from claim`;
  if (className === 'slip') {
    return `<div class="slip-row"><span class="plabel">Price</span><span class="price-lg">${escapeHtml(price)}</span></div>
    <p class="slip-meta">${escapeHtml(meta)}</p>`;
  }
  return `<div class="plabel">Price</div>
  <div class="price">${escapeHtml(price)}</div>
  <p class="bmeta">${escapeHtml(meta)}</p>`;
}

type BuyContentInput = {
  item: PublicItem;
  linkId: string;
  project: PublicProject;
  options: BuyPageOptions;
  paused: boolean;
  notice: string;
};

function buyFormOrPaused(input: BuyContentInput): string {
  return input.paused
    ? pausedNotice(input.item)
    : emailForm(input.item, input.linkId, input.options);
}

function buyContentExhibit(input: BuyContentInput): string {
  const { item, project, notice } = input;
  const projectPath = `/p/${encodeURIComponent(project.public_id)}`;
  const video = videoHtml({
    videoUrl: item.video_url,
    coverUrl: item.cover_url,
    caption: 'Demo',
    heading: 'Video',
  });
  const galleryBlock = galleryHtml({
    urls: item.gallery_urls,
    max: 6,
    containerClass: 'gal',
    heading: 'Gallery',
  });
  const heroCover = safeHttpsUrl(item.cover_url);
  const hero = heroCover
    ? `<img class="bg" src="${escapeHtml(heroCover)}" alt="" onerror="${imageErrorHandler}">`
    : '';
  return `${projectHeaderExhibit(project, '', projectPath)}
<main>
  <section class="buyhero">
    ${hero}
    <div class="in"><div class="kicker">Sold by ${escapeHtml(item.seller_name)}</div><h1>${escapeHtml(item.name)}</h1></div>
  </section>
  <div class="buygrid">
    <div class="intro">
      ${descriptionHtml(item.description)}
      <h2 class="h2">What you get</h2>
      ${includedListClass(item, 'get')}
    </div>
    <aside class="buybox" aria-label="Price and purchase">
      ${priceBlock(item, 'exhibit')}
      ${notice}
      ${buyFormOrPaused(input)}
    </aside>
    <div class="more">
      ${video}
      ${galleryBlock}
    </div>
  </div>
</main>`;
}

function buyContentIndex(input: BuyContentInput): string {
  const { item, project, notice } = input;
  const projectPath = `/p/${encodeURIComponent(project.public_id)}`;
  const cover = coverHtml(item.cover_url);
  const galleryBlock = galleryHtml({
    urls: item.gallery_urls,
    max: 4,
    containerClass: 'gal',
    heading: 'Gallery',
  });
  return `${projectHeaderIndex(project, '', projectPath)}
<main class="wrap buywrap">
  <div class="buygrid">
    <div class="intro">
      ${cover}
      <p class="seller">Sold by <b>${escapeHtml(item.seller_name)}</b></p>
      <h1 class="title">${escapeHtml(item.name)}</h1>
      ${descriptionHtml(item.description)}
    </div>
    <aside class="buybox" aria-label="Price and purchase">
      ${priceBlock(item, 'index')}
      ${notice}
      ${buyFormOrPaused(input)}
    </aside>
    <div class="more">
      <h2 class="h2">What you get</h2>
      ${includedListClass(item, 'get')}
      ${galleryBlock}
    </div>
  </div>
</main>`;
}

function buyContentSlip(input: BuyContentInput): string {
  const { item, linkId, project, options, paused, notice } = input;
  const projectPath = `/p/${encodeURIComponent(project.public_id)}`;
  const cover = coverHtml(item.cover_url);
  const gallery = galleryHtml({
    urls: item.gallery_urls,
    max: 4,
    containerClass: 'gallery',
  });
  const purchase = paused
    ? pausedNotice(item)
    : `${includedListClass(item, 'included')}${emailForm(item, linkId, options)}`;
  return `<div class="wrap">
  ${projectHeaderSlip(project, '', projectPath)}
  <main class="buy">
    ${cover}
    <p class="seller">Sold by ${escapeHtml(item.seller_name)}</p>
    <h1 class="buy-title">${escapeHtml(item.name)}</h1>
    ${descriptionHtml(item.description)}
    ${gallery}
    <section class="slipbox" aria-label="Price and purchase">
      ${priceBlock(item, 'slip')}
      ${notice}
      ${purchase}
    </section>
  </main>
</div>`;
}

export function renderBuyPage(
  item: PublicItem,
  linkId: string,
  options: BuyPageOptions,
): string {
  if (item.offer_state !== 'published') return renderRemovedOfferPage(item);
  const theme = themeOf(item.project.theme);
  const accent = accentOf(theme, item.project.accent);
  const project: PublicProject = {
    public_id: item.project.public_id,
    name: item.project.name,
    seller_name: item.seller_name,
    theme,
    accent,
    mark_url: item.project.mark_url,
    cover_url: item.project.cover_url,
    intro_video_url: item.project.intro_video_url,
    offers: [],
  };
  const notice = options.notice
    ? `<div class="paused"><b>Checkout did not start</b>${escapeHtml(options.notice)}</div>`
    : '';
  const input: BuyContentInput = {
    item,
    linkId,
    project,
    options,
    paused: item.availability !== 'unknown' && !item.purchasable,
    notice,
  };
  let content: string;
  if (theme === 'exhibit') content = buyContentExhibit(input);
  else if (theme === 'index') content = buyContentIndex(input);
  else content = buyContentSlip(input);
  return documentHtml({
    title: `${item.name} — ${item.seller_name}`,
    theme,
    accent,
    content,
    ...(options.preview ? {} : { script: `<script>${formScript()}</script>` }),
  });
}

function formScript(): string {
  return `(function(){
var forms=document.querySelectorAll('form[data-buy-form]');
for(var i=0;i<forms.length;i++){(function(form){
var email=form.querySelector('input[name="email"]');
if(!email)return;
var error=form.querySelector('.errmsg');
function clear(){if(error&&error.parentNode){error.parentNode.removeChild(error);}error=null;email.removeAttribute('aria-invalid');email.removeAttribute('aria-describedby');}
email.addEventListener('input',clear);
})(forms[i]);}
})();`;
}

function simpleHeader(theme: MarketplaceTheme, seller?: string | null): string {
  const sellerHtml = seller
    ? `<span class="bname">${escapeHtml(seller)}</span>`
    : '';
  if (theme === 'exhibit')
    return `<header class="wrap top"><div class="brand">${sellerHtml}</div></header>`;
  if (theme === 'index')
    return `<header class="wrap top"><div class="brand">${sellerHtml}</div></header>`;
  return `<header class="top"><div class="top-r">${sellerHtml}</div></header>`;
}

export function renderProjectNotAvailablePage(seller?: string | null): string {
  const theme: MarketplaceTheme = 'slip';
  const sellerHtml = seller
    ? `<span>Sold by ${escapeHtml(seller)}</span>`
    : '<span></span>';
  return documentHtml({
    title: 'This page is not available',
    theme,
    accent: 'rust',
    content: `<div class="wrap">
  ${simpleHeader(theme, seller)}
  <main class="blocked">
    <h1>This page is not available.</h1>
    <p>The seller may have closed it, or the link is wrong. Check the link you were given.</p>
  </main>
  <footer class="foot">${sellerHtml}<a href="${recoveryLink}">Recover purchase</a></footer>
</div>`,
  });
}

export function renderRemovedOfferPage(item: PublicItem): string {
  const theme = themeOf(item.project.theme);
  const accent = accentOf(theme, item.project.accent);
  const projectPath = `/p/${encodeURIComponent(item.project.public_id)}`;
  const projectName = escapeHtml(item.project.name);
  const body = `<main class="blocked">
    <h1>This offer is no longer sold.</h1>
    <p>It was removed by the seller. Other offers are on the project page.</p>
    <a class="back" href="${projectPath}">← See ${projectName}</a>
  </main>`;
  let content: string;
  if (theme === 'exhibit') {
    content = `<header class="wrap top"><a class="brand" href="${projectPath}">${markHtml(item.project.mark_url)}<span class="bname">← ${projectName}</span></a><a class="side" href="${recoveryLink}">Recover purchase</a></header>
<div class="wrap">${body}</div>`;
  } else if (theme === 'index') {
    content = `<header class="buy-top"><div class="wrap"><a class="back" href="${projectPath}">← ${projectName}</a><a class="side" href="${recoveryLink}">Recover purchase</a></div></header>
<div class="wrap">${body}</div>`;
  } else {
    content = `<div class="wrap"><header class="buy-top"><a class="back" href="${projectPath}">← ${projectName}</a><a class="side" href="${recoveryLink}">Recover purchase</a></header>${body}</div>`;
  }
  return documentHtml({
    title: `This offer is no longer sold — ${item.project.name}`,
    theme,
    accent,
    content,
  });
}

export function renderUnknownOfferPage(): string {
  return documentHtml({
    title: 'This offer is no longer sold',
    theme: 'slip',
    accent: 'rust',
    content: `<div class="wrap">
  <header class="buy-top"><span></span><a class="side" href="${recoveryLink}">Recover purchase</a></header>
  <main class="blocked">
    <h1>This offer is no longer sold.</h1>
    <p>It was removed by the seller. Other offers are on the project page.</p>
  </main>
</div>`,
  });
}

export function isValidEmail(value: string): boolean {
  if (value.length > 320) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
