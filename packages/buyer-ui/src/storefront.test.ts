import { describe, expect, it } from 'vitest';
import type {
  PublicItem,
  PublicProject,
  PublicProjectOffer,
} from '@hummingbird/contracts';
import {
  isValidEmail,
  renderBuyPage,
  renderProjectNotAvailablePage,
  renderProjectPage,
  renderRemovedOfferPage,
  renderUnknownOfferPage,
} from './storefront.js';

function offer(
  overrides: Partial<PublicProjectOffer> = {},
): PublicProjectOffer {
  return {
    link_id: 'offerLink1234',
    slug: 'pro',
    name: 'Northline Pro',
    cover_url: 'https://img.example/cover.svg',
    gallery_layout: null,
    offer_position: 1,
    price_minor: 2000,
    currency: 'USD',
    quota: 500,
    quota_unit: 'credits',
    validity_seconds: 2_592_000,
    availability: 'available',
    purchasable: true,
    ...overrides,
  };
}

function project(overrides: Partial<PublicProject> = {}): PublicProject {
  return {
    public_id: 'pubProject01',
    name: 'Northline Maps',
    seller_name: 'Northline',
    theme: 'slip',
    accent: 'rust',
    mark_url: 'https://img.example/mark.svg',
    cover_url: 'https://img.example/banner.svg',
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    offers: [offer()],
    ...overrides,
  };
}

function item(overrides: Partial<PublicItem> = {}): PublicItem {
  return {
    slug: 'pro',
    name: 'Northline Pro',
    description: 'Turn sketches into maps.',
    image_url: '',
    cover_url: 'https://img.example/offer.svg',
    video_url: 'https://media.example/demo.mp4',
    gallery_urls: [
      'https://img.example/g1.svg',
      'https://img.example/g2.svg',
      'https://img.example/g3.svg',
      'https://img.example/g4.svg',
      'https://img.example/g5.svg',
      'https://img.example/g6.svg',
    ],
    gallery_layout: null,
    offer_position: 1,
    price_minor: 2000,
    currency: 'USD',
    quota: 500,
    quota_unit: 'credits',
    validity_seconds: 2_592_000,
    endpoint_url: 'https://api.northline.example/maps',
    seller_name: 'Northline',
    operations: {},
    availability: 'available',
    available: true,
    unavailable_reason: null,
    purchasable: true,
    offer_state: 'published',
    project: {
      public_id: 'pubProject01',
      name: 'Northline Maps',
      status: 'live',
      theme: 'slip',
      accent: 'rust',
      mark_url: 'https://img.example/mark.svg',
      cover_url: 'https://img.example/banner.svg',
      intro_video_url: 'https://media.example/intro.mp4',
      list_layout: null,
      cover_style: null,
    },
    ...overrides,
  };
}

function imageUrls(html: string, container: string): string[] {
  const start = html.indexOf(`class="${container}"`);
  if (start < 0) return [];
  const end = html.indexOf('</div>', start);
  const part = html.slice(start, end);
  return [...part.matchAll(/<img src="([^"]+)"/g)].map(
    (match) => match[1] ?? '',
  );
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe('marketplace project page', () => {
  it('renders Slip with its cover, offers, paused row, and no Exhibit media', () => {
    const html = renderProjectPage(
      project({
        intro_video_url: 'https://media.example/intro.mp4',
        offers: [
          offer(),
          offer({
            link_id: 'pausedLink12',
            slug: 'pass',
            name: 'Starter Pass',
            availability: 'unavailable',
            purchasable: false,
          }),
        ],
      }),
    );
    expect(html).toContain('<body class="t-slip acc-rust">');
    expect(html).toContain('Northline Maps — Northline');
    expect(html).toContain('src="https://img.example/mark.svg"');
    expect(html).toContain(
      'class="cover" src="https://img.example/banner.svg"',
    );
    expect(html).toContain('2 offers');
    expect(html).toContain('class="row off"');
    expect(html).toContain('<span class="tag">Unavailable</span>');
    expect(html).toContain('<div class="meta">Paused</div>');
    expect(html).toContain('href="/buy/offerLink1234"');
    expect(html).not.toContain('href="/buy/pausedLink12"');
    expect(html).not.toContain('<video');
    expect(html).toContain('Sold by Northline');
    expect(html).toContain('href="/recover"');
  });

  it('renders an empty Slip project in the empty state', () => {
    const html = renderProjectPage(project({ offers: [] }));
    expect(html).toContain('0 offers');
    expect(html).toContain('No offers yet. Check back soon.');
    expect(html).not.toContain('class="olist"');
  });

  it('renders Exhibit hero, intro video, cards and paused card', () => {
    const html = renderProjectPage(
      project({
        theme: 'exhibit',
        accent: 'sky',
        intro_video_url: 'https://media.example/intro.webm',
        offers: [
          offer(),
          offer({
            link_id: 'pausedLink12',
            name: 'Starter Pass',
            availability: 'unavailable',
            purchasable: false,
            cover_url: null,
          }),
        ],
      }),
    );
    expect(html).toContain('<body class="t-exhibit acc-sky">');
    expect(html).toContain('class="bg" src="https://img.example/banner.svg"');
    expect(html).toContain('class="vblock videoblock"');
    expect(html).toContain('poster="https://img.example/banner.svg"');
    expect(html).toContain('src="https://media.example/intro.webm"');
    expect(html).toContain('<p class="vcap">Intro video</p>');
    expect(html).toContain('class="card"');
    expect(html).toContain('class="card off"');
    expect(html).toContain('<span class="badge">Unavailable</span>');
    expect(html).toContain('2 offers');
  });

  it('hides an intro video link that is not a direct video file', () => {
    const html = renderProjectPage(
      project({
        theme: 'exhibit',
        accent: 'lime',
        intro_video_url: 'https://video.example/watch?v=1',
        offers: [],
      }),
    );
    expect(html).not.toContain('class="vblock videoblock"');
    expect(html).not.toContain('Intro video');
    expect(html).toContain('No offers yet. Check back soon.');
  });

  it('renders Index banner, thumbs with offer art fallback, and paused row', () => {
    const html = renderProjectPage(
      project({
        theme: 'index',
        accent: 'green',
        offers: [
          offer(),
          offer({
            link_id: 'pausedLink12',
            name: 'Starter Pass',
            availability: 'unavailable',
            offer_position: 2,
            purchasable: false,
            cover_url: 'https://img.example/thumb.svg',
          }),
          offer({
            link_id: 'noThumbLink1',
            name: 'No Thumb',
            offer_position: 3,
            cover_url: null,
          }),
        ],
      }),
    );
    expect(html).toContain('<body class="t-index acc-green">');
    expect(html).toContain(
      'class="banner" src="https://img.example/banner.svg"',
    );
    expect(html).toContain('class="thumb" src="https://img.example/thumb.svg"');
    expect(html).toContain(
      'class="thumb" src="/media/defaults/index-offer-3.svg"',
    );
    expect(html).not.toContain('nothumb');
    expect(html).toContain('class="row off"');
    expect(html).toContain('3 offers');
    expect(html).toContain('Paused');
  });

  it('filters invalid media URLs and falls back on unknown theme or accent', () => {
    const html = renderProjectPage({
      ...project(),
      theme: 'unknown-theme' as PublicProject['theme'],
      accent: 'nope' as PublicProject['accent'],
      mark_url: 'http://insecure.example/mark.svg',
      cover_url: 'not-a-url',
      intro_video_url: 'javascript:alert(1)',
      offers: [
        offer({
          cover_url: 'https://img.example/' + 'a'.repeat(2100),
          name: '<b>Names & stuff</b>',
        }),
      ],
    });
    expect(html).toContain('<body class="t-slip acc-rust">');
    expect(html).not.toContain('mark.svg');
    expect(html).not.toContain('insecure.example');
    expect(html).not.toContain('not-a-url');
    expect(html).not.toContain('<video');
    expect(html).toContain('&lt;b&gt;Names &amp; stuff&lt;/b&gt;');
  });

  it('keeps an unknown offer as a normal link in every theme', () => {
    for (const theme of ['slip', 'exhibit', 'index'] as const) {
      const html = renderProjectPage(
        project({
          theme,
          offers: [
            offer({
              link_id: 'unknownLink12',
              name: 'Starter Pass',
              availability: 'unknown',
              purchasable: false,
            }),
          ],
        }),
      );
      expect(html, theme).toContain('href="/buy/unknownLink12"');
      expect(html, theme).not.toContain('Unavailable');
      expect(html, theme).not.toContain('class="row off"');
      expect(html, theme).not.toContain('class="card off"');
    }
  });

  it('escapes text in titles, names, seller lines and search data', () => {
    const html = renderProjectPage(
      project({
        name: '<script>alert("x")</script>',
        seller_name: 'A & B "Co"',
        offers: [offer({ name: 'Offer <3>' })],
      }),
    );
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).toContain('A &amp; B &quot;Co&quot;');
    expect(html).toContain('Offer &lt;3&gt;');
  });
});

describe('marketplace buy page', () => {
  const key = '11111111-1111-4111-8111-111111111111';

  it('renders Slip cover, gallery of four, buy form and price', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
    });
    expect(html).toContain('<body class="t-slip acc-rust">');
    expect(html).toContain('href="/p/pubProject01"');
    expect(html).toContain('class="cover" src="https://img.example/offer.svg"');
    expect(html).toContain('Sold by Northline');
    expect(html).toContain('<h1 class="buy-title">Northline Pro</h1>');
    expect(html).toContain('<p class="desc">Turn sketches into maps.</p>');
    expect(imageUrls(html, 'gallery')).toEqual([
      'https://img.example/g1.svg',
      'https://img.example/g2.svg',
      'https://img.example/g3.svg',
      'https://img.example/g4.svg',
    ]);
    expect(html).toContain(
      'class="buyform" action="/buy/offerLink1234" method="post" novalidate data-buy-form',
    );
    expect(html).toContain('name="idempotency_key" value="' + key + '"');
    expect(html).toContain('Email · optional, for recovery only');
    expect(html).toContain(
      'No account needed. By buying, you agree to the seller’s terms.',
    );
    expect(html).not.toContain('<video');
    expect(html).not.toContain('<footer');
  });

  it('renders Exhibit hero, video with cover poster, gallery of six, and no form when paused', () => {
    const html = renderBuyPage(
      item({
        availability: 'unavailable',
        available: false,
        purchasable: false,
        project: { ...item().project, theme: 'exhibit', accent: 'amber' },
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(html).toContain('<body class="t-exhibit acc-amber">');
    expect(html).toContain('class="bg" src="https://img.example/offer.svg"');
    expect(html).toContain('class="vframe"');
    expect(html).toContain('poster="https://img.example/offer.svg"');
    expect(html).toContain('src="https://media.example/demo.mp4"');
    expect(html).toContain('<p class="vcap">Demo</p>');
    expect(imageUrls(html, 'gal')).toHaveLength(6);
    expect(html).toContain('class="paused"');
    expect(html).toContain('<b>Not available right now</b>');
    expect(html).toContain(
      'This offer is paused by the seller. Check back later or ask Northline.',
    );
    expect(html).toContain(
      '<button class="btn" type="button" disabled>Not available</button>',
    );
    expect(html).not.toContain('<form class="buyform"');
    expect(html).not.toContain('class="email"');
    expect(html).toContain('<video');
    expect(html).not.toContain('<footer');
  });

  it.each(['slip', 'exhibit', 'index'] as const)(
    'shows the creator reason when availability is unavailable (%s)',
    (theme) => {
      const html = renderBuyPage(
        item({
          availability: 'unavailable',
          available: false,
          unavailable_reason: 'Down for maintenance',
          purchasable: false,
          project: { ...item().project, theme },
        }),
        'offerLink1234',
        { idempotencyKey: key },
      );
      expect(html).toContain('class="paused"');
      expect(html).toContain('Down for maintenance');
      expect(html).toContain('Not available');
      expect(html).not.toContain('<form class="buyform"');
    },
  );

  it.each(['slip', 'exhibit', 'index'] as const)(
    'keeps the buy form with Try again when availability is unknown (%s)',
    (theme) => {
      const html = renderBuyPage(
        item({
          availability: 'unknown',
          available: false,
          unavailable_reason: null,
          purchasable: false,
          project: { ...item().project, theme },
        }),
        'offerLink1234',
        { idempotencyKey: key },
      );
      expect(html).toContain('<form class="buyform"');
      expect(html).toContain('name="retry" value="1"');
      expect(html).toContain(
        'The seller’s service could not be reached. Try again.',
      );
      expect(html).toContain('>Try again</button>');
      expect(html).not.toContain('Not available right now');
      expect(html).not.toContain('class="paused"');
    },
  );

  it('escapes the unavailable reason text', () => {
    const html = renderBuyPage(
      item({
        availability: 'unavailable',
        available: false,
        unavailable_reason: '<b>closed</b>',
        purchasable: false,
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(html).toContain('&lt;b&gt;closed&lt;/b&gt;');
    expect(html).not.toContain('<b>closed</b>');
  });

  it('renders Index buy page gallery of four without video', () => {
    const html = renderBuyPage(
      item({
        project: { ...item().project, theme: 'index', accent: 'plum' },
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(html).toContain('<body class="t-index acc-plum">');
    expect(html).toContain('class="cover" src="https://img.example/offer.svg"');
    expect(imageUrls(html, 'gal')).toHaveLength(4);
    expect(html).not.toContain('<video');
    expect(html).toContain('data-buy-form');
  });

  it('keeps the preview coupon note when no live coupon state is passed', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
    });
    expect(html).toContain('<summary>Have a coupon?</summary>');
    expect(html).toContain('<p>Coupon codes are entered at checkout.</p>');
    expect(html).not.toContain('id="buyer-coupon"');
    expect(html).not.toContain('data-buyer-coupon-apply');
  });

  it('renders the live coupon form and shows the discounted price for a valid code', () => {
    const empty = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
      coupon: { code: '' },
    });
    expect(empty).toContain('<details class="disc buyer-coupon">');
    expect(empty).toContain('for="buyer-coupon">Coupon code</label>');
    expect(empty).toContain('id="buyer-coupon"');
    expect(empty).toContain('autocomplete="off"');
    expect(empty).toContain('maxlength="64"');
    expect(empty).toContain('data-buyer-coupon-apply disabled>Apply</button>');
    expect(empty).toContain('$20.00');

    const checking = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
      coupon: { code: 'SAVE20', checking: true },
    });
    expect(checking).toContain('<details class="disc buyer-coupon" open>');
    expect(checking).toContain('value="SAVE20"');
    expect(checking).toContain(
      'data-buyer-coupon-apply disabled>Checking…</button>',
    );

    const applied = renderBuyPage(
      item({ price_minor: 2000 }),
      'offerLink1234',
      {
        idempotencyKey: key,
        coupon: {
          code: 'SAVE20',
          appliedCode: 'SAVE20',
          discountMinor: 500,
        },
      },
    );
    expect(applied).toContain('<details class="disc buyer-coupon" open>');
    expect(applied).toContain('value="SAVE20"');
    expect(applied).toContain('Code SAVE20 applied · $5.00 off');
    expect(applied).toContain('$15.00');
    expect(applied).not.toContain('$20.00');
  });

  it('renders an invalid coupon error without changing the price', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
      coupon: {
        code: 'NOPE',
        error: 'That code is not valid for this offer.',
      },
    });
    expect(html).toContain('<details class="disc buyer-coupon" open>');
    expect(html).toContain('value="NOPE"');
    expect(html).toContain(
      '<p class="buyer-coupon-error">That code is not valid for this offer.</p>',
    );
    expect(html).not.toContain('<p class="buyer-coupon-ok">');
    expect(html).toContain('$20.00');
    expect(html).toContain('>Apply</button>');
  });

  it('shows the email error with the saved value and error accessibility attributes', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
      email: 'bad@example',
      emailError: true,
    });
    expect(html).toContain('value="bad@example"');
    expect(html).toContain(
      'aria-invalid="true" aria-describedby="email-error"',
    );
    expect(html).toContain(
      '<p class="errmsg" id="email-error">Check that email address.</p>',
    );
  });

  it('keeps media fallback handlers and renders no inline script', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
    });
    expect(html).toContain(
      'onerror="this.onerror=null;this.src=\'/media/defaults/slip-offer-1.svg\'"',
    );
    expect(html).toContain("p.closest('.gblock').remove()");
    expect(html).not.toContain('<script');
    expect(html).toContain('class="buyform"');
  });

  it('shows a checkout notice and escapes it', () => {
    const html = renderBuyPage(item(), 'offerLink1234', {
      idempotencyKey: key,
      notice: 'Payment <refused> & "closed"',
    });
    expect(html).toContain(
      '<div class="paused" data-buyer-notice><b>Checkout did not start</b>Payment &lt;refused&gt; &amp; &quot;closed&quot;</div>',
    );
  });

  it('omits empty descriptions and unsafe media, keeping a valid gallery order', () => {
    const html = renderBuyPage(
      item({
        description: '   ',
        cover_url: 'http://insecure.example/offer.svg',
        gallery_urls: [
          'http://insecure.example/one.svg',
          'https://img.example/second.svg',
          'javascript:alert(1)',
          'https://img.example/fourth.svg',
        ],
        video_url: 'https://media.example/demo.avi',
      }),
      'offer/with space',
      { idempotencyKey: key },
    );
    expect(html).not.toContain('class="desc"');
    expect(html).not.toContain('insecure.example');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('demo.avi');
    expect(imageUrls(html, 'gallery')).toEqual([
      'https://img.example/second.svg',
      'https://img.example/fourth.svg',
    ]);
    expect(html).toContain('action="/buy/offer%2Fwith%20space"');
  });

  it('renders the removed offer page from a removed item', () => {
    const html = renderBuyPage(
      item({ offer_state: 'removed' }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(html).toContain('This offer is no longer sold.');
    expect(html).toContain('href="/p/pubProject01"');
    expect(html).not.toContain('data-buy-form');
  });
});

describe('marketplace state pages and helpers', () => {
  it('renders project not available with and without a seller', () => {
    const known = renderProjectNotAvailablePage('Northline');
    expect(known).toContain('This page is not available.');
    expect(known).toContain('Check the link you were given.');
    expect(known).toContain('Sold by Northline');
    expect(known).not.toContain('img.example');

    const unknown = renderProjectNotAvailablePage();
    expect(unknown).toContain('This page is not available.');
    expect(unknown).not.toContain('Sold by');
    expect(unknown).toContain('href="/recover"');
  });

  it('renders removed offer states in each theme and the unknown offer', () => {
    for (const [theme, accent] of [
      ['slip', 'rust'],
      ['exhibit', 'amber'],
      ['index', 'cobalt'],
    ] as const) {
      const html = renderRemovedOfferPage(
        item({ project: { ...item().project, theme, accent } }),
      );
      expect(html).toContain(`<body class="t-${theme} acc-${accent}">`);
      expect(html).toContain('This offer is no longer sold.');
      expect(html).toContain('Other offers are on the project page.');
      expect(html).toContain('href="/p/pubProject01"');
      expect(html).toContain('See Northline Maps');
    }
    const unknown = renderUnknownOfferPage();
    expect(unknown).toContain('This offer is no longer sold.');
    expect(unknown).not.toContain('data-buy-form');
  });

  it('validates recovery email values', () => {
    expect(isValidEmail('buyer@example.com')).toBe(true);
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('no-at.example.com')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('a b@example.com')).toBe(false);
    expect(isValidEmail(`${'a'.repeat(315)}@b.com`)).toBe(false);
  });

  it('counts offers with singular and plural labels', () => {
    expect(renderProjectPage(project({ offers: [offer()] }))).toContain(
      '1 offer',
    );
    expect(renderProjectPage(project({ offers: [] }))).toContain('0 offers');
    expect(
      count(
        renderProjectPage(project({ offers: [offer(), offer()] })),
        'offers',
      ),
    ).toBeGreaterThan(0);
  });
});

describe('six themes, closed toggles and bundled art', () => {
  const key = '11111111-1111-4111-8111-111111111111';

  it('renders Pillow, Prompt and Stamp pages with their own markup and fonts', () => {
    const pillow = renderProjectPage(
      project({
        theme: 'pillow',
        accent: 'bubblegum',
        cover_url: null,
        offers: [
          offer({ cover_url: null }),
          offer({ link_id: 'secondLink1', offer_position: 2, cover_url: null }),
        ],
      }),
    );
    expect(pillow).toContain('<body class="t-pillow acc-bubblegum">');
    expect(pillow).toContain('Bricolage+Grotesque');
    expect(pillow).toContain('DM+Sans');
    expect(pillow).toContain('<div class="olist cards">');
    expect(pillow).toContain(
      'class="thumb" src="/media/defaults/pillow-offer-1.svg"',
    );
    expect(pillow).toContain(
      'class="cover" src="/media/defaults/pillow-cover.svg"',
    );

    const prompt = renderProjectPage(
      project({
        theme: 'prompt',
        accent: 'phosphor',
        offers: [
          offer(),
          offer({
            link_id: 'pausedLink12',
            offer_position: 2,
            purchasable: false,
          }),
        ],
      }),
    );
    expect(prompt).toContain('<body class="t-prompt acc-phosphor">');
    expect(prompt).toContain('Azeret+Mono');
    expect(prompt).toContain(
      '<span class="prompt-glyph" aria-hidden="true">&gt;</span>',
    );
    expect(prompt).toContain('<div class="olist rows">');
    expect(prompt).toContain('class="row off"');
    expect(prompt).toContain('<span class="tag">Unavailable</span>');
    expect(prompt).toContain('<div class="meta">Paused</div>');

    const stamp = renderProjectPage(
      project({ theme: 'stamp', accent: 'tomato', cover_style: 'art' }),
    );
    expect(stamp).toContain('<body class="t-stamp acc-tomato">');
    expect(stamp).toContain('Anton');
    expect(stamp).toContain('Space+Grotesk');
    expect(stamp).toContain(
      '<h1 class="title"><span>Northline Maps</span></h1>',
    );
    expect(stamp).toContain('<div class="olist cards">');
  });

  it('applies the Offer list toggle for all six themes', () => {
    const cases: {
      theme: PublicProject['theme'];
      accent: PublicProject['accent'];
      layout: PublicProject['list_layout'];
      container: string;
      rowClass: string;
    }[] = [
      {
        theme: 'slip',
        accent: 'rust',
        layout: 'cards',
        container: 'olist cards',
        rowClass: 'class="card"',
      },
      {
        theme: 'exhibit',
        accent: 'amber',
        layout: 'rows',
        container: 'olist rows',
        rowClass: 'class="row"',
      },
      {
        theme: 'index',
        accent: 'cobalt',
        layout: 'cards',
        container: 'olist cards',
        rowClass: 'class="card"',
      },
      {
        theme: 'pillow',
        accent: 'bubblegum',
        layout: 'rows',
        container: 'olist rows',
        rowClass: 'class="row"',
      },
      {
        theme: 'prompt',
        accent: 'phosphor',
        layout: 'cards',
        container: 'olist cards',
        rowClass: 'class="card"',
      },
      {
        theme: 'stamp',
        accent: 'tomato',
        layout: 'rows',
        container: 'olist rows',
        rowClass: 'class="row"',
      },
    ];
    for (const c of cases) {
      const html = renderProjectPage(
        project({ theme: c.theme, accent: c.accent, list_layout: c.layout }),
      );
      expect(html).toContain(`<div class="${c.container}">`);
      expect(html).toContain(c.rowClass);
    }
  });

  it('shows Cover style image, theme art and type covers with the saved URL kept', () => {
    const image = renderProjectPage(project({ cover_style: 'image' }));
    expect(image).toContain(
      'class="cover" src="https://img.example/banner.svg"',
    );
    expect(image).toContain("this.src='/media/defaults/slip-cover.svg'");

    const art = renderProjectPage(project({ cover_style: 'art' }));
    expect(art).toContain('class="cover" src="/media/defaults/slip-cover.svg"');
    expect(art).not.toContain('banner.svg');

    const type = renderProjectPage(project({ cover_style: 'type' }));
    expect(type).toContain(
      '<div class="cover cover-type" aria-hidden="true"><span>Northline Maps</span></div>',
    );
    expect(type).toContain('<h1 class="title">Northline Maps</h1>');
    expect(type).not.toContain('banner.svg');
    expect(type).not.toContain('/media/defaults/slip-cover.svg');

    const indexType = renderProjectPage(
      project({ theme: 'index', accent: 'cobalt', cover_style: 'type' }),
    );
    expect(indexType).toContain(
      '<div class="banner cover-type" aria-hidden="true"><span>Northline Maps</span></div>',
    );

    const exhibitType = renderProjectPage(
      project({ theme: 'exhibit', accent: 'amber', cover_style: 'type' }),
    );
    expect(exhibitType).toContain('<section class="hero">');
    expect(exhibitType).not.toContain('class="bg"');
    expect(exhibitType).not.toContain('class="cover cover-type"');
    expect(exhibitType).not.toContain('class="banner cover-type"');
    expect(exhibitType).toContain('<h1 class="title">Northline Maps</h1>');

    const exhibitArt = renderProjectPage(
      project({ theme: 'exhibit', accent: 'amber', cover_style: 'art' }),
    );
    expect(exhibitArt).toContain(
      'class="bg" src="/media/defaults/exhibit-cover.svg"',
    );
    expect(exhibitArt).not.toContain('banner.svg');
  });

  it('cycles offer cover art by 1-based position and lets a valid cover win', () => {
    const offers = [1, 2, 3, 4, 5].map((position) =>
      offer({
        link_id: `link${position}`,
        name: `Offer ${position}`,
        offer_position: position,
        cover_url: null,
      }),
    );
    offers[1] = offer({
      link_id: 'link2',
      name: 'Offer 2',
      offer_position: 2,
      cover_url: 'https://img.example/custom.svg',
    });
    const html = renderProjectPage(
      project({ theme: 'pillow', accent: 'bubblegum', offers }),
    );
    expect(html).toContain('/media/defaults/pillow-offer-1.svg');
    expect(html).toContain('src="https://img.example/custom.svg"');
    expect(html).toContain('/media/defaults/pillow-offer-3.svg');
    expect(html).toContain('/media/defaults/pillow-offer-4.svg');
    expect(count(html, '/media/defaults/pillow-offer-1.svg')).toBe(2);

    const buy = renderBuyPage(
      item({
        offer_position: 5,
        cover_url: null,
        project: { ...item().project, theme: 'exhibit', accent: 'amber' },
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(buy).toContain(
      'class="bg" src="/media/defaults/exhibit-offer-1.svg"',
    );
  });

  it('renders gallery large for all themes', () => {
    const slip = renderBuyPage(
      item({ gallery_layout: 'large' }),
      'offerLink1234',
      {
        idempotencyKey: key,
      },
    );
    expect(slip).toContain('<div class="gallery large">');
    expect(slip).not.toContain('class="gallery"');

    const exhibit = renderBuyPage(
      item({
        gallery_layout: 'large',
        project: { ...item().project, theme: 'exhibit', accent: 'amber' },
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(exhibit).toContain('<div class="gal large">');

    const index = renderBuyPage(
      item({
        gallery_layout: 'large',
        project: { ...item().project, theme: 'index', accent: 'cobalt' },
      }),
      'offerLink1234',
      { idempotencyKey: key },
    );
    expect(index).toContain('<div class="gal large">');
  });

  it('renders paused buy pages for Pillow, Prompt and Stamp without the form', () => {
    for (const [theme, accent] of [
      ['pillow', 'bubblegum'],
      ['prompt', 'phosphor'],
      ['stamp', 'tomato'],
    ] as const) {
      const html = renderBuyPage(
        item({
          purchasable: false,
          project: { ...item().project, theme, accent },
        }),
        'offerLink1234',
        { idempotencyKey: key },
      );
      expect(html).toContain(`<body class="t-${theme} acc-${accent}">`);
      expect(html).toContain('class="paused"');
      expect(html).toContain(
        '<button class="btn" type="button" disabled>Not available</button>',
      );
      expect(html).toContain('<ul class="included">');
      expect(html).not.toContain('<form class="buyform"');
      expect(html).not.toContain('class="email"');
    }
  });

  it('keeps every buyer image decorative with alt=""', () => {
    for (const theme of [
      'slip',
      'exhibit',
      'index',
      'pillow',
      'prompt',
      'stamp',
    ] as const) {
      const html = renderProjectPage(project({ theme, accent: 'rust' }));
      const images = html.match(/<img\b[^>]*>/g) ?? [];
      expect(images.length).toBeGreaterThan(0);
      for (const image of images) expect(image).toContain('alt=""');
    }
  });

  it('renders state pages for all six themes', () => {
    for (const theme of [
      'slip',
      'exhibit',
      'index',
      'pillow',
      'prompt',
      'stamp',
    ] as const) {
      const unavailable = renderProjectNotAvailablePage('Northline', theme);
      expect(unavailable).toContain(`<body class="t-${theme} `);
      expect(unavailable).toContain('This page is not available.');
      expect(unavailable).toContain('Sold by Northline');
      expect(unavailable).not.toContain('class="mark"');

      const removed = renderRemovedOfferPage(
        item({
          offer_state: 'removed',
          project: { ...item().project, theme },
        }),
      );
      expect(removed).toContain(`<body class="t-${theme} `);
      expect(removed).toContain('This offer is no longer sold.');
      expect(removed).toContain('See Northline Maps');
    }
  });
});
