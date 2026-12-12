import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SignInOptions } from './App';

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
    expect(both).toContain(
      'One creator may link several identities when each presents the same verified email.',
    );
    expect(both).toContain('What this console is');
  });

  it('shows one action when the API reports one provider', () => {
    const one = renderToStaticMarkup(<SignInOptions providers={[oidc]} />);
    expect(one).toContain('href="/auth/login/oidc"');
    expect(one.match(/class="btn/g)).toHaveLength(1);
    expect(one).toContain('entry · one provider');
    expect(one).toContain('Provider set');
    expect(one).toContain('absent');
  });

  it('shows no provider button when the API reports sign-in disabled', () => {
    const none = renderToStaticMarkup(<SignInOptions providers={[]} />);
    expect(none).not.toContain('/auth/login');
    expect(none).toContain('No provider');
    expect(none).toContain(
      'Sign-in is not configured. Ask the platform operator.',
    );
    expect(none).toContain('What is missing');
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
    expect(refused).toContain('Callback messages');
  });
});
