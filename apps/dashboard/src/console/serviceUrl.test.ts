import { describe, expect, it } from 'vitest';
import { serviceUrlProblem } from './serviceUrl';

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
