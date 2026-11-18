import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SignInOptions } from './App';

describe('dashboard sign-in options', () => {
  it('shows the GitHub button only when the API reports GitHub configured', () => {
    const withGithub = renderToStaticMarkup(
      <SignInOptions providers={['oidc', 'github']} />,
    );
    expect(withGithub).toContain('href="/auth/login/github"');
    expect(withGithub).toContain('Sign in with GitHub');

    const withoutGithub = renderToStaticMarkup(
      <SignInOptions providers={['oidc']} />,
    );
    expect(withoutGithub).not.toContain('/auth/login/github');
  });

  it('keeps the existing sign-in link when the providers request fails', () => {
    const failed = renderToStaticMarkup(<SignInOptions providers={null} />);
    expect(failed).toContain('href="/auth/login"');
    expect(failed).not.toContain('/auth/login/github');
  });
});
