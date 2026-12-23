import { describe, expect, it, vi } from 'vitest';
import { CreatorRequestError } from '@hummingbird/providers/commerce';
import {
  CreatorEndpointInUseError,
  CreatorEndpointNotFoundError,
  CreatorServiceSecretRejectedError,
  CreatorEndpointUnreachableError,
  classifyAvailability,
  classifyCheckout,
  createCreatorEndpointUseCases,
} from './creator-endpoints.js';

function noTest() {
  return vi.fn(async () => ({
    availability: { outcome: 'not_answering' as const },
    checkoutUrls: [],
  }));
}

function store(overrides: Record<string, unknown> = {}) {
  return {
    forCreatorEndpoint: vi.fn(async () => ({
      endpointUrl: 'https://old.example/api',
      serviceSecret: 'old-secret',
    })),
    saveCreatorEndpoint: vi.fn(async () => 'connection-1'),
    regenerateCreatorServiceSecret: vi.fn(async () => 'connection-1'),
    removeCreatorEndpoint: vi.fn(async () => ({ outcome: 'removed' as const })),
    setDisplayName: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('creator endpoint guard', () => {
  it('generates a service secret, probes with it and stores it once', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, testEndpoint: noTest() },
      newSecret: () => 'generated-secret-1',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).resolves.toEqual({
      id: 'connection-1',
      serviceSecret: 'generated-secret-1',
    });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'generated-secret-1',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      actorId: 'creator-1',
      endpointUrl: 'https://new.example/api',
      serviceSecret: 'generated-secret-1',
    });
  });

  it('stores nothing when the candidate is unreachable', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {
      throw new Error('creator request timed out');
    });
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, testEndpoint: noTest() },
      newSecret: () => 'generated-secret-1',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointUnreachableError);

    // The candidate is asked once, with the stored service secret because
    // the creator does not type one on replace, and nothing is written.
    expect(probeEndpoint).toHaveBeenCalledTimes(1);
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-secret',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('refuses a save whose candidate rejects the service secret and writes nothing', async () => {
    for (const status of [401, 403]) {
      const endpointStore = store();
      const probeEndpoint = vi.fn(async () => {
        throw new CreatorRequestError(
          'http_status',
          'creator endpoint rejected the service secret',
          status,
        );
      });
      const useCases = createCreatorEndpointUseCases({
        store: endpointStore,
        creator: { probeEndpoint, testEndpoint: noTest() },
        newSecret: () => 'generated-secret-1',
      });

      const error = await useCases
        .save({
          creatorId: 'creator-1',
          projectId: 'project-1',
          actorId: 'creator-1',
          connectionId: 'connection-1',
          endpointUrl: 'https://new.example/api',
        })
        .catch((failure: unknown) => failure);

      expect(error).toBeInstanceOf(CreatorServiceSecretRejectedError);
      expect(error).toMatchObject({ message: 'service secret rejected' });
      expect(probeEndpoint).toHaveBeenCalledTimes(1);
      expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
      expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
    }
  });

  it('replaces the URL with the stored secret and returns no secret', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, testEndpoint: noTest() },
      newSecret: () => 'must-not-be-used',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).resolves.toEqual({ id: 'connection-1' });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-secret',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      actorId: 'creator-1',
      connectionId: 'connection-1',
      endpointUrl: 'https://new.example/api',
    });
  });

  it('regenerates the service secret in place without a probe', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, testEndpoint: noTest() },
      newSecret: () => 'generated-secret-2',
    });

    await expect(
      useCases.regenerateSecret({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
        actorId: 'creator-1',
      }),
    ).resolves.toEqual({
      id: 'connection-1',
      serviceSecret: 'generated-secret-2',
    });
    expect(probeEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.regenerateCreatorServiceSecret).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      connectionId: 'connection-1',
      actorId: 'creator-1',
      serviceSecret: 'generated-secret-2',
    });
  });

  it('answers not found when regenerating another tenant endpoint', async () => {
    const endpointStore = store({
      regenerateCreatorServiceSecret: vi.fn(async () => null),
    });
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, testEndpoint: noTest() },
    });

    await expect(
      useCases.regenerateSecret({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-of-creator-2',
        actorId: 'creator-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(probeEndpoint).not.toHaveBeenCalled();
  });

  it('tests the stored endpoint with its secret, mode context and checkout URLs', async () => {
    const endpointStore = store({
      projectContext: vi.fn(async () => ({
        mode: 'sandbox' as const,
        params: { env: 'test' },
        serviceUrl: 'https://sandbox.example/api',
        checkoutUrls: [
          {
            mode: 'sandbox' as const,
            url: 'https://pay.example/sandbox',
            params: { env: 'sandbox' },
          },
          {
            mode: 'live' as const,
            url: 'https://pay.example/live',
            params: { env: 'live' },
          },
        ],
      })),
    });
    const testEndpoint = vi.fn(async () => ({
      availability: { outcome: 'answered' as const, body: { available: true } },
      checkoutUrls: [
        { outcome: 'answered' as const, status: 200 },
        { outcome: 'answered' as const, status: 404 },
      ],
    }));
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        testEndpoint,
      },
      platformBaseUrl: 'https://hub.example',
    });

    await expect(
      useCases.test({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
      }),
    ).resolves.toEqual({
      checks: [
        {
          kind: 'availability',
          mode: 'sandbox',
          passed: true,
          outcome: 'available',
          message: 'The service answered available.',
        },
        {
          kind: 'checkout',
          mode: 'sandbox',
          passed: true,
          outcome: 'answered',
          status: 200,
          message:
            'The sandbox checkout page accepted the handoff parameters and opened checkout for a test order.',
        },
        {
          kind: 'checkout',
          mode: 'live',
          passed: false,
          outcome: 'wrong_status',
          status: 404,
          message: 'The live checkout URL returned status 404.',
          diagnosis:
            "No checkout page exists at this URL. Check the checkout URL in the project's mode settings.",
        },
      ],
    });
    expect(testEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://old.example/api',
      bearerToken: 'old-secret',
      creatorId: 'creator-1',
      mode: 'sandbox',
      params: { env: 'test' },
      serviceUrl: 'https://sandbox.example/api',
      checkoutUrls: [
        {
          mode: 'sandbox',
          url: 'https://pay.example/sandbox',
          params: { env: 'sandbox' },
        },
        {
          mode: 'live',
          url: 'https://pay.example/live',
          params: { env: 'live' },
        },
      ],
      platformBaseUrl: 'https://hub.example',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('answers not found when the test names another tenant endpoint', async () => {
    const testEndpoint = vi.fn();
    const useCases = createCreatorEndpointUseCases({
      store: store({ forCreatorEndpoint: vi.fn(async () => null) }),
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        testEndpoint,
      },
    });

    await expect(
      useCases.test({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-of-creator-2',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(testEndpoint).not.toHaveBeenCalled();
  });

  it('stores a blank display name as no name', async () => {
    const endpointStore = store();
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        testEndpoint: noTest(),
      },
    });

    await expect(
      useCases.setDisplayName({ creatorId: 'creator-1', displayName: '   ' }),
    ).resolves.toEqual({ display_name: null });
    expect(endpointStore.setDisplayName).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      displayName: null,
    });

    await expect(
      useCases.setDisplayName({
        creatorId: 'creator-1',
        displayName: ' Acme ',
      }),
    ).resolves.toEqual({ display_name: 'Acme' });
  });

  it('answers not found for an endpoint another tenant owns', async () => {
    const endpointStore = store({
      forCreatorEndpoint: vi.fn(async () => null),
    });
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        testEndpoint: noTest(),
      },
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-of-creator-2',
        endpointUrl: 'https://new.example/api',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('names the items that still hold an endpoint instead of removing it', async () => {
    const useCases = createCreatorEndpointUseCases({
      store: store({
        removeCreatorEndpoint: vi.fn(async () => ({
          outcome: 'referenced' as const,
          itemSlugs: ['stg-paid-500'],
        })),
      }),
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        testEndpoint: noTest(),
      },
    });

    await expect(
      useCases.remove({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
        actorId: 'creator-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointInUseError);
  });
});

describe('endpoint test classifier', () => {
  it.each([
    [
      'available',
      { outcome: 'answered' as const, body: { available: true } },
      'available',
      true,
    ],
    [
      'unavailable with reason',
      {
        outcome: 'answered' as const,
        body: { available: false, reason: ' Sold out ' },
      },
      'unavailable',
      false,
    ],
    [
      'unavailable without reason',
      { outcome: 'answered' as const, body: { available: false } },
      'unavailable',
      false,
    ],
    [
      'not answering',
      { outcome: 'not_answering' as const },
      'not_answering',
      false,
    ],
    [
      'secret rejected 401',
      { outcome: 'status' as const, status: 401 },
      'service_secret_rejected',
      false,
    ],
    [
      'secret rejected 403',
      { outcome: 'status' as const, status: 403 },
      'service_secret_rejected',
      false,
    ],
    [
      'wrong status 404',
      { outcome: 'status' as const, status: 404 },
      'wrong_status',
      false,
    ],
    [
      'wrong status 500',
      { outcome: 'status' as const, status: 500 },
      'wrong_status',
      false,
    ],
    [
      'invalid provider response',
      { outcome: 'invalid_response' as const },
      'invalid_response',
      false,
    ],
    [
      'invalid JSON body',
      { outcome: 'answered' as const, body: { available: 'yes' } },
      'invalid_response',
      false,
    ],
  ])('classifies availability: %s', (_name, outcome, expected, passed) => {
    const check = classifyAvailability('live', outcome);
    expect(check).toMatchObject({
      kind: 'availability',
      mode: 'live',
      passed,
      outcome: expected,
    });
  });

  it('keeps the seller reason and names common status failures', () => {
    const unavailable = classifyAvailability('live', {
      outcome: 'answered',
      body: { available: false, reason: ' Sold out ' },
    });
    expect(unavailable.reason).toBe('Sold out');
    expect(unavailable.message).toContain('Sold out');
    expect(unavailable.diagnosis).toContain('endpoint is reachable');
    expect(unavailable.diagnosis).toContain('not on sale');

    const rejected = classifyAvailability('sandbox', {
      outcome: 'status',
      status: 401,
      serviceMessage: 'Bearer secret-token https://x.test/p?token=abc',
    });
    expect(rejected.message).toContain('Service secret rejected (401)');
    expect(rejected.diagnosis).toContain('HUMMINGBIRD_SERVICE_SECRET');
    expect(rejected.diagnosis).toContain('regenerate the service secret');
    expect(rejected.serviceMessage).not.toContain('secret-token');
    expect(rejected.serviceMessage).not.toContain('token=abc');
    expect(rejected.serviceMessage).not.toContain('?token');

    const missing = classifyAvailability('sandbox', {
      outcome: 'status',
      status: 404,
    });
    expect(missing.message).toContain('no availability route');
    expect(missing.diagnosis).toContain('endpoint URL path');

    const failed = classifyAvailability('sandbox', {
      outcome: 'status',
      status: 500,
    });
    expect(failed.message).toContain('service error');
    expect(failed.diagnosis).toContain('server error');
  });

  it.each([
    ['timeout', 'timed out', 'The service did not answer in time.'],
    ['dns', 'DNS lookup', 'The service host could not be found.'],
    ['connection', 'connection failed', 'The service could not be reached.'],
    ['tls', 'TLS certificate', 'The service HTTPS connection failed.'],
    ['unsafe_host', 'private or unsafe', 'The endpoint host is blocked.'],
  ] as const)(
    'names the not-answering cause: %s',
    (cause, diagnosisText, message) => {
      const check = classifyAvailability('live', {
        outcome: 'not_answering',
        cause,
      });
      expect(check.message).toBe(message);
      expect(check.diagnosis).toContain(diagnosisText);
      expect(check.cause).toBe(cause);
    },
  );

  it('explains an invalid availability answer with the service words', () => {
    const check = classifyAvailability('live', {
      outcome: 'answered',
      body: { available: 'yes' },
      serviceMessage: 'not an availability answer',
    });
    expect(check.outcome).toBe('invalid_response');
    expect(check.diagnosis).toContain(
      'answered 200, but the body is not an availability answer',
    );
    expect(check.serviceMessage).toBe('not an availability answer');
  });

  it.each([
    [
      'answered 200',
      { outcome: 'answered' as const, status: 200 },
      true,
      'answered',
    ],
    [
      'answered 302',
      { outcome: 'answered' as const, status: 302 },
      true,
      'answered',
    ],
    [
      'answered 404',
      { outcome: 'answered' as const, status: 404 },
      false,
      'wrong_status',
    ],
    [
      'answered 500',
      { outcome: 'answered' as const, status: 500 },
      false,
      'wrong_status',
    ],
    [
      'not answering',
      { outcome: 'not_answering' as const },
      false,
      'not_answering',
    ],
  ])('classifies checkout: %s', (_name, outcome, passed, expected) => {
    const check = classifyCheckout('live', outcome);
    expect(check).toMatchObject({
      kind: 'checkout',
      mode: 'live',
      passed,
      outcome: expected,
    });
    expect(check.message).toContain('live checkout');
  });

  it('fails a checkout page that asks for the order details or handoff parameters', () => {
    const check = classifyCheckout('sandbox', {
      outcome: 'answered',
      status: 400,
      serviceMessage:
        'Open this page from the store The link was missing the order details.',
    });
    expect(check).toMatchObject({
      kind: 'checkout',
      mode: 'sandbox',
      passed: false,
      outcome: 'wrong_status',
      status: 400,
      serviceMessage:
        'Open this page from the store The link was missing the order details.',
    });
    expect(check.message).toContain('did not accept the handoff parameters');
    expect(check.diagnosis).toContain('does not read the handoff parameters');
    expect(check.diagnosis).toContain('query parameters');
  });

  it.each([
    "The order's details are required",
    "The order's details are missing",
    "Please provide the order's details",
    'The order’s details are required',
    'The order’s details are missing',
    'Please provide the order’s details',
  ])('fails a 400 asking for the possessive details: %s', (message) => {
    const check = classifyCheckout('sandbox', {
      outcome: 'answered',
      status: 400,
      serviceMessage: message,
    });
    expect(check).toMatchObject({
      kind: 'checkout',
      mode: 'sandbox',
      passed: false,
      outcome: 'wrong_status',
      status: 400,
      serviceMessage: message,
    });
    expect(check.message).toContain('did not accept the handoff parameters');
  });

  it.each([
    'order_id is required',
    'Missing checkout_key parameter',
    'Unknown parameter offer_id',
    'Invalid params value',
  ])('fails a 4xx about missing or invalid parameters: %s', (message) => {
    const check = classifyCheckout('live', {
      outcome: 'answered',
      status: 400,
      serviceMessage: message,
    });
    expect(check).toMatchObject({
      passed: false,
      outcome: 'wrong_status',
      status: 400,
      serviceMessage: message,
    });
    expect(check.message).toContain('did not accept the handoff parameters');
    expect(check.diagnosis).toContain('query parameters');
  });

  it.each([
    'Order not found',
    'Order 00000000-0000-4000-8000-000000000001 does not exist',
    'Unknown order',
    'No such order',
    'Could not find order',
    'Invalid order',
  ])(
    'passes when the page read the handoff and rejected only the test order: %s',
    (message) => {
      const check = classifyCheckout('sandbox', {
        outcome: 'answered',
        status: 400,
        serviceMessage: message,
      });
      expect(check).toMatchObject({
        kind: 'checkout',
        mode: 'sandbox',
        passed: true,
        outcome: 'answered',
        status: 400,
        serviceMessage: message,
      });
      expect(check.message).toContain('read the handoff parameters');
      expect(check.message).toContain('rejected only the fake test order');
      expect(check.diagnosis).toContain('test order');
    },
  );

  it('passes a 404 that says the test order does not exist', () => {
    const check = classifyCheckout('live', {
      outcome: 'answered',
      status: 404,
      serviceMessage: 'Order not found',
    });
    expect(check.passed).toBe(true);
    expect(check.message).toContain('fake test order');
  });

  it('fails a login wall even when the body names the order', () => {
    const check = classifyCheckout('live', {
      outcome: 'answered',
      status: 403,
      serviceMessage: 'Order not found until you sign in',
    });
    expect(check.passed).toBe(false);
    expect(check.message).toContain('requires a login');
    expect(check.diagnosis).toContain('does not require a login');
  });

  it('keeps checkout 404 and 5xx as failures with a diagnosis', () => {
    const missing = classifyCheckout('live', {
      outcome: 'answered',
      status: 404,
      serviceMessage: 'checkout page missing',
    });
    expect(missing.passed).toBe(false);
    expect(missing.diagnosis).toContain('No checkout page exists');
    expect(missing.serviceMessage).toBe('checkout page missing');

    const serverError = classifyCheckout('live', {
      outcome: 'answered',
      status: 503,
    });
    expect(serverError.passed).toBe(false);
    expect(serverError.diagnosis).toContain('server error');

    const refused = classifyCheckout('sandbox', {
      outcome: 'answered',
      status: 403,
    });
    expect(refused.passed).toBe(false);
    expect(refused.diagnosis).toContain('does not require a login');
  });

  it('names checkout not-answering causes', () => {
    for (const cause of [
      'timeout',
      'dns',
      'connection',
      'tls',
      'unsafe_host',
    ] as const) {
      const check = classifyCheckout('live', {
        outcome: 'not_answering',
        cause,
      });
      expect(check.passed).toBe(false);
      expect(check.cause).toBe(cause);
      expect(check.diagnosis).toBeDefined();
    }
  });
});
