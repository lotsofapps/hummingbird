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
  it('renders one button per provider the API reports', () => {
    const both = renderToStaticMarkup(
      <SignInOptions providers={[oidc, github]} />,
    );
    expect(both).toContain('href="/auth/login/oidc"');
    expect(both).toContain('Sign in with OIDC');
    expect(both).toContain('href="/auth/login/github"');
    expect(both).toContain('Sign in with GitHub');
  });

  it('shows no provider button when the API reports sign-in disabled', () => {
    const none = renderToStaticMarkup(<SignInOptions providers={[]} />);
    expect(none).not.toContain('/auth/login');
    expect(none).toContain('Sign-in is not configured');
  });

  it('keeps the default sign-in link when the providers request fails', () => {
    const failed = renderToStaticMarkup(<SignInOptions providers={null} />);
    expect(failed).toContain('href="/auth/login"');
    expect(failed).not.toContain('/auth/login/github');
  });
});
