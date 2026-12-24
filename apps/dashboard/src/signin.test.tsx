import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInOptions } from './App';
import { mountSignInGraphic } from './signin/graphic';
import { runSignInGraphic, type GraphicWindow } from './signin/SignInGraphic';

const oidc = {
  id: 'oidc',
  label: 'OIDC',
  login_path: '/auth/login/oidc',
};
const github = {
  id: 'github',
  label: 'GitHub',
  login_path: '/auth/login/github',
};

describe('dashboard sign-in options', () => {
  it('renders one primary action per provider, the first orange and the rest quiet', () => {
    const both = renderToStaticMarkup(
      <SignInOptions providers={[oidc, github]} />,
    );
    expect(both).toMatch(/class="btn"[^>]*href="\/auth\/login\/oidc"/);
    expect(both).toContain('Sign in with OIDC');
    expect(both).toMatch(/class="btn quiet"[^>]*href="\/auth\/login\/github"/);
    expect(both).toContain('Sign in with GitHub');
    expect(both).toContain('Sell a plan. We keep the books.');
    expect(both).not.toContain(
      'One creator may link several identities when each presents the same verified email.',
    );
    expect(both).not.toContain('Orders, claims and usage in one quiet place.');
    expect(both).not.toContain('What this console is');
    expect(both).toContain('class="signin-graphic"');
    expect(both).toContain('aria-hidden="true"');
  });

  it('shows one action when the API reports one provider', () => {
    const one = renderToStaticMarkup(<SignInOptions providers={[oidc]} />);
    expect(one).toContain('href="/auth/login/oidc"');
    expect(one.match(/class="btn/g)).toHaveLength(1);
    expect(one).not.toContain('Provider set');
    expect(one).toContain('class="signin-graphic"');
  });

  it('shows no provider button when the API reports sign-in disabled', () => {
    const none = renderToStaticMarkup(<SignInOptions providers={[]} />);
    expect(none).not.toContain('/auth/login');
    expect(none).toContain('No provider');
    expect(none).toContain(
      'Sign-in is not configured. Ask the platform operator.',
    );
    expect(none).toContain(
      'The console asked <b>/auth/providers</b> and got an empty list.',
    );
    expect(none).not.toContain('What is missing');
  });

  it('keeps the default sign-in link when the providers request fails', () => {
    const failed = renderToStaticMarkup(<SignInOptions providers={null} />);
    expect(failed).toContain('href="/auth/login"');
    expect(failed).not.toContain('/auth/login/github');
  });

  it.each([
    [
      'invalid_request',
      'The sign-in response was incomplete. Please start sign-in again.',
    ],
    ['signin_failed', 'Sign-in failed. Please try again.'],
    [
      'email_unverified',
      'The sign-in provider did not verify an email address. Use an account with a verified email, then sign in again.',
    ],
    [
      'unprovisioned',
      'This account has no creator access. Ask the platform operator to provision it, then sign in again.',
    ],
  ])('shows the %s callback refusal with a way back', (code, message) => {
    const refused = renderToStaticMarkup(
      <SignInOptions
        providers={[oidc, github]}
        callbackError={{ code, message }}
        backHref="/"
      />,
    );
    expect(refused).toContain(message);
    expect(refused).toContain('Sign-in error');
    expect(refused).toContain('Retry');
    expect(refused).toContain('href="/auth/login/oidc"');
    expect(refused).toContain('Back to sign in');
    expect(refused).toContain(`The callback returned <b>${code}</b>`);
    expect(refused).not.toContain('Sign in with OIDC');
    expect(refused).not.toContain('Callback messages');
    expect(refused).toContain('class="signin-graphic"');
  });
});

class FakeNode {
  attrs = new Map<string, string>();
  children: FakeNode[] = [];
  style: Record<string, string> = {};
  constructor(readonly name: string) {}

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  appendChild(child: FakeNode) {
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: FakeNode[]) {
    this.children = nodes;
  }

  serialize(): string {
    const attrs = [...this.attrs.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
      .join(' ');
    const inner = this.children.map((child) => child.serialize()).join('');
    return `<${this.name} ${attrs}>${inner}</${this.name}>`;
  }
}

describe('dashboard sign-in world-map graphic', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses design tokens and loops every 16 s', () => {
    vi.stubGlobal('document', {
      createElementNS: (_ns: string, name: string) => new FakeNode(name),
    });
    const host = new FakeNode('div');
    const graphic = mountSignInGraphic(
      host as unknown as HTMLElement,
      false,
      'map-desktop',
    );
    const svg = host.children[0]!;
    expect(svg.attrs.get('aria-hidden')).toBe('true');
    expect(host.style.aspectRatio).toBe('544 / 236');
    const markup = svg.serialize();
    expect(markup).toContain('var(--hb-ink)');
    expect(markup).toContain('var(--hb-orange)');
    expect(markup).toContain('var(--hb-muted)');
    expect(markup).not.toMatch(/#[0-9a-f]{3,8}\b/i);

    const snap = (t: number) => {
      graphic.update(t);
      return svg.serialize();
    };
    expect(snap(18)).toBe(snap(2));
    expect(snap(2)).not.toBe(snap(10));
    expect(snap(16)).toBe(snap(0));
  });

  it('keeps the 16 s loop on the phone layout', () => {
    vi.stubGlobal('document', {
      createElementNS: (_ns: string, name: string) => new FakeNode(name),
    });
    const host = new FakeNode('div');
    const graphic = mountSignInGraphic(
      host as unknown as HTMLElement,
      true,
      'map-phone',
    );
    const svg = host.children[0]!;
    expect(host.style.aspectRatio).toBe('388 / 156');
    const snap = (t: number) => {
      graphic.update(t);
      return svg.serialize();
    };
    expect(snap(18)).toBe(snap(2));
    expect(snap(2)).not.toBe(snap(10));
  });

  it('animates on desktop when reduced motion is requested', () => {
    vi.stubGlobal('document', {
      createElementNS: (_ns: string, name: string) => new FakeNode(name),
    });
    const host = new FakeNode('div');
    const frames: FrameRequestCallback[] = [];
    let nextFrame = 1;
    const win: GraphicWindow = {
      matchMedia: (query) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      requestAnimationFrame: (callback) => {
        frames.push(callback);
        return nextFrame++;
      },
      cancelAnimationFrame: () => {},
      performance: { now: () => 0 },
    };
    const stop = runSignInGraphic(
      host as unknown as HTMLElement,
      'map-desktop',
      win,
    );
    expect(host.style.aspectRatio).toBe('544 / 236');
    const svg = host.children[0]!;
    expect(frames).toHaveLength(1);
    frames.shift()?.(0);
    const first = svg.serialize();
    expect(frames).toHaveLength(1);
    frames.shift()?.(2500);
    expect(svg.serialize()).not.toBe(first);
    expect(frames).toHaveLength(1);
    stop();
  });
});
