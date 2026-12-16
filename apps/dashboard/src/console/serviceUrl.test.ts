import { describe, expect, it } from 'vitest';
import {
  composeServiceUrl,
  serviceOrigin,
  servicePathFromUrl,
  servicePathProblem,
  serviceUrlProblem,
} from './serviceUrl';

describe('service URL validation', () => {
  it('accepts an HTTPS URL without credentials or a fragment', () => {
    expect(serviceUrlProblem('https://creator.example/use')).toBeNull();
    expect(serviceUrlProblem('  https://creator.example/use  ')).toBeNull();
  });

  it('asks for the URL when it is blank', () => {
    expect(serviceUrlProblem('')).toBe('Enter the Service URL.');
    expect(serviceUrlProblem('   ')).toBe('Enter the Service URL.');
  });

  it('refuses a value that is not a full URL', () => {
    expect(serviceUrlProblem('creator.example/use')).toBe(
      'Service URL must be a full https:// address.',
    );
  });

  it('refuses non-HTTPS, credentials and a fragment', () => {
    for (const value of [
      'http://creator.example/use',
      'https://user:pass@creator.example/use',
      'https://creator.example/use#hb_use=secret',
    ])
      expect(serviceUrlProblem(value)).toBe(
        'Service URL must use HTTPS, with no credentials and no # fragment.',
      );
  });
});

describe('project service path validation and composition', () => {
  it('takes the fixed origin from the Creator endpoint URL', () => {
    expect(serviceOrigin('https://creator.example/api')).toBe(
      'https://creator.example',
    );
    expect(serviceOrigin('https://creator.example:8443/v1/api?x=1')).toBe(
      'https://creator.example:8443',
    );
    expect(serviceOrigin('http://creator.example/api')).toBeNull();
    expect(serviceOrigin('https://user:pass@creator.example/api')).toBeNull();
    expect(serviceOrigin('')).toBeNull();
  });

  it('accepts a path starting with / and an optional query', () => {
    expect(servicePathProblem('/use')).toBeNull();
    expect(servicePathProblem('  /use?plan=pro  ')).toBeNull();
    expect(servicePathProblem('/')).toBeNull();
  });

  it('refuses blank values, full URLs, hosts, whitespace, fragments and backslashes', () => {
    expect(servicePathProblem('')).toBe('Enter the Path.');
    expect(servicePathProblem('   ')).toBe('Enter the Path.');
    for (const value of ['use', 'https://creator.example/use'])
      expect(servicePathProblem(value)).toBe('Path must start with /.');
    expect(servicePathProblem('//evil.example/use')).toBe(
      'Path must not include a host.',
    );
    expect(servicePathProblem('/use with space')).toBe(
      'Path must not contain spaces or backslashes.',
    );
    expect(servicePathProblem('/\\evil.example/use')).toBe(
      'Path must not contain spaces or backslashes.',
    );
    expect(servicePathProblem('/use#fragment')).toBe(
      'Path must not include a # fragment.',
    );
  });

  it('composes the absolute URL on the endpoint origin and ignores the endpoint path', () => {
    expect(
      composeServiceUrl('https://creator.example/api', '/use?plan=pro'),
    ).toBe('https://creator.example/use?plan=pro');
    expect(composeServiceUrl('https://creator.example:8443/api', '/use')).toBe(
      'https://creator.example:8443/use',
    );
    expect(
      composeServiceUrl('https://creator.example/api', '//evil/use'),
    ).toBeNull();
    expect(composeServiceUrl(null, '/use')).toBeNull();
  });

  it('reads the editable path from a stored absolute service URL', () => {
    expect(servicePathFromUrl('https://creator.example/use?plan=pro')).toBe(
      '/use?plan=pro',
    );
    expect(servicePathFromUrl('https://old.example/use')).toBe('/use');
    expect(servicePathFromUrl('not a url')).toBe('');
  });
});
