import { describe, expect, it } from 'vitest';
import { ApiError, errorMessage } from './api';

function apiError(message: string, requestId?: string): ApiError {
  return new ApiError({
    status: 400,
    code: 'invalid_request',
    message,
    requestId,
  });
}

describe('errorMessage', () => {
  it('shows the API message and request id for an API error', () => {
    expect(errorMessage(apiError('Offer name is required.', 'req-1'))).toBe(
      'Offer name is required. (request req-1)',
    );
  });

  it('shows the API message when there is no request id', () => {
    expect(errorMessage(apiError('Service unavailable'))).toBe(
      'Service unavailable',
    );
  });

  it('falls back to an error message or a generic request failure', () => {
    expect(errorMessage(new Error('network'))).toBe('network');
    expect(errorMessage('unexpected')).toBe('Request failed');
  });
});
