import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The staging fixture scripts hold two safety rules that unit coverage can
// pin without staging: the plan seed refuses unsafe targets before opening a
// database connection, and the HTTP fixture reuses one project while --reset
// archives only legacy stg-fixture-* projects.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

type ScriptResult = { code: number; stdout: string; stderr: string };
type MockRequest = {
  method: string;
  path: string;
  body: unknown;
  authorization: string | undefined;
};
type MockReply = { status?: number; body?: unknown };

function runScript(
  name: string,
  args: string[],
  env: Record<string, string | undefined>,
): Promise<ScriptResult> {
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [`${repoRoot}scripts/${name}`, ...args],
      { cwd: repoRoot, env: merged, timeout: 20_000 },
      (error, stdout, stderr) => {
        const code =
          error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

async function startMock(
  handler: (request: MockRequest) => MockReply,
): Promise<{
  url: string;
  requests: MockRequest[];
  close: () => Promise<void>;
}> {
  const requests: MockRequest[] = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    const text = Buffer.concat(chunks).toString('utf8');
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    const recorded: MockRequest = {
      method: request.method ?? 'GET',
      path: request.url ?? '/',
      body,
      authorization: request.headers.authorization,
    };
    requests.push(recorded);
    const reply = handler(recorded);
    response.writeHead(reply.status ?? 200, {
      'content-type': 'application/json',
    });
    response.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('mock server has no port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function pathOf(request: MockRequest): string {
  return new URL(request.path, 'http://mock').pathname;
}

describe('stg-fixture-seed', () => {
  it('refuses unsafe targets, tiers and URLs before connecting', async () => {
    const creatorId = '11111111-1111-4111-8111-111111111111';
    const projectId = '22222222-2222-4222-8222-222222222222';
    const cases: {
      args: string[];
      env: Record<string, string | undefined>;
      error: string;
    }[] = [
      {
        args: [],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: 'pass exactly one of --creator-id or --project-id',
      },
      {
        args: [`--creator-id`, creatorId, `--project-id`, projectId],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: 'pass exactly one of --creator-id or --project-id',
      },
      {
        args: ['--creator-id', 'not-a-uuid'],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: '--creator-id needs a creator id',
      },
      {
        args: ['--project-id', 'not-a-uuid'],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: '--project-id needs a project id',
      },
      {
        args: ['--creator-id', creatorId, '--tier', 'free'],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: '--tier must be one of starter, builder, studio',
      },
      {
        args: ['--creator-id', creatorId, '--studio-extra-blocks', '2'],
        env: { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        error: '--studio-extra-blocks needs --tier studio',
      },
      {
        args: ['--creator-id', creatorId],
        env: { DATABASE_URL: undefined },
        error: 'missing DATABASE_URL',
      },
      {
        args: ['--creator-id', creatorId],
        env: { DATABASE_URL: 'mysql://u:p@127.0.0.1:1/db' },
        error: 'DATABASE_URL must be a postgres URL',
      },
    ];
    for (const testCase of cases) {
      const result = await runScript(
        'stg-fixture-seed.mjs',
        testCase.args,
        testCase.env,
      );
      expect(result.code, testCase.error).toBe(1);
      expect(result.stderr).toContain(testCase.error);
      expect(result.stdout).toBe('');
    }
  });
});

type FixtureMockOptions = {
  connections?: {
    id: string;
    project_id: string;
    endpoint_url: string;
  }[];
};

async function startFixtureMock(options: FixtureMockOptions = {}) {
  const projectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const connectionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const serviceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const oldPlanId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const newVersionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const itemId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const linkId = 'link-fixture';
  const generatedEndpointSecret = 'generated-endpoint-secret';
  const project = {
    id: projectId,
    name: 'stg-fixture',
    status: 'sandbox',
  };
  let connections = options.connections ?? [];
  let services = [
    {
      id: serviceId,
      project_id: projectId,
      name: 'Use',
      path: '/use',
      normalized_path: '/use',
    },
  ];
  let plans = [
    {
      id: oldPlanId,
      project_id: projectId,
      name: 'stg-fixture',
      version: 1,
      price_minor: 900,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { answer: 1, maximum: 100, over_budget: 101 },
      current: true,
    },
  ];
  let items: {
    id: string;
    project_id: string;
    slug: string;
    link_id: string;
    stage: string;
    published_at: string | null;
  }[] = [
    {
      id: itemId,
      project_id: projectId,
      slug: 'stg-fixture',
      link_id: linkId,
      stage: 'archived',
      published_at: null,
    },
  ];
  const mock = await startMock((request) => {
    const url = new URL(request.path, 'http://mock');
    const path = url.pathname;
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (request.method === 'GET' && path === '/v1/projects')
      return { body: [project] };
    if (request.method === 'PUT' && path.startsWith('/v1/projects/'))
      return { body: { id: projectId } };
    if (request.method === 'GET' && path === '/v1/connections') {
      return {
        body: {
          display_name: null,
          creator_connections: connections,
        },
      };
    }
    if (request.method === 'POST' && path === '/v1/connections') {
      connections = [
        {
          id: connectionId,
          project_id: projectId,
          endpoint_url: String(body.endpoint_url),
        },
      ];
      return {
        status: 201,
        body: {
          connection_id: connectionId,
          endpoint_secret: generatedEndpointSecret,
        },
      };
    }
    if (request.method === 'PUT' && path === `/v1/connections/${connectionId}`)
      return { body: { connection_id: connectionId } };
    if (
      request.method === 'POST' &&
      /^\/v1\/operator\/creators\/[^/]+\/keys$/.test(path)
    )
      return { status: 201, body: { key_id: 'key-id', api_key: 'issued-key' } };
    if (
      request.method === 'POST' &&
      /^\/v1\/operator\/creators\/[^/]+\/endpoint$/.test(path)
    )
      return { status: 201, body: { connection_id: connectionId } };
    if (request.method === 'GET' && path === '/v1/services')
      return { body: services };
    if (request.method === 'PUT' && path === `/v1/services/${serviceId}`) {
      services = [{ ...services[0]!, ...body }];
      return { body: services[0] };
    }
    if (request.method === 'GET' && path === '/v1/plans')
      return { body: plans };
    if (
      request.method === 'POST' &&
      path === '/v1/plans/stg-fixture/versions'
    ) {
      const next = {
        ...body,
        id: newVersionId,
        project_id: projectId,
        name: 'stg-fixture',
        version: 2,
        current: true,
      };
      plans = plans.map((entry) => ({ ...entry, current: false }));
      plans.push(next as (typeof plans)[number]);
      return { status: 201, body: next };
    }
    if (request.method === 'GET' && path === '/v1/items')
      return { body: items };
    if (request.method === 'POST' && path === `/v1/items/${itemId}/unarchive`) {
      items = items.map((entry) => ({ ...entry, stage: 'draft' }));
      return { body: items[0] };
    }
    if (request.method === 'PATCH' && path === `/v1/items/${itemId}`) {
      items = items.map((entry) => ({ ...entry, ...body }));
      return { body: items[0] };
    }
    if (
      request.method === 'PUT' &&
      path === `/v1/items/${itemId}/provider-price`
    )
      return { body: { provider_price_id: body.provider_price_id } };
    if (request.method === 'POST' && path === `/v1/items/${itemId}/publish`) {
      items = items.map((entry) => ({
        ...entry,
        stage: 'published',
        published_at: '2026-01-01T00:00:00.000Z',
      }));
      return { body: items[0] };
    }
    if (
      request.method === 'POST' &&
      path === `/v1/projects/${projectId}/promote`
    )
      return { body: { ...project, status: 'live' } };
    return { status: 404, body: { message: `unexpected ${path}` } };
  });
  return {
    mock,
    projectId,
    connectionId,
    serviceId,
    newVersionId,
    itemId,
    generatedEndpointSecret,
  };
}

describe('stg-fixtures', () => {
  it('--reset archives only stg-fixture-* projects and refuses other names', async () => {
    const ids = {
      default: '11111111-1111-4111-8111-111111111111',
      test: '22222222-2222-4222-8222-222222222222',
      exact: '33333333-3333-4333-8333-333333333333',
      legacyA: '44444444-4444-4444-8444-444444444444',
      legacyB: '55555555-5555-4555-8555-555555555555',
      near: '66666666-6666-4666-8666-666666666666',
    };
    const projects = [
      { id: ids.default, name: 'Default' },
      { id: ids.test, name: 'test' },
      { id: ids.exact, name: 'stg-fixture' },
      { id: ids.legacyA, name: 'stg-fixture-old' },
      { id: ids.legacyB, name: 'stg-fixture-' },
      { id: ids.near, name: 'stg-fixturex' },
    ];
    const mock = await startMock((request) => {
      const path = pathOf(request);
      if (request.method === 'GET' && path === '/v1/projects')
        return { body: projects };
      const match = /^\/v1\/projects\/([^/]+)\/archive$/.exec(path);
      if (request.method === 'POST' && match) {
        const project = projects.find((entry) => entry.id === match[1]);
        if (!project) return { status: 404, body: { message: 'not found' } };
        return { body: { ...project, status: 'archived' } };
      }
      return { status: 404, body: { message: 'unexpected route' } };
    });
    try {
      const result = await runScript('stg-fixtures.mjs', ['--reset'], {
        DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
        HUMMINGBIRD_SERVER_KEY: 'creator-key',
        BASE_URL: mock.url,
        CREATOR_ENDPOINT: undefined,
        FAKE_CHECKOUT_URL: undefined,
        OPERATOR_TOKEN: undefined,
      });
      expect(result.stderr).toBe('');
      expect(result.code).toBe(0);
      expect(result.stdout.trim().split('\n')).toEqual([
        `archived   ${ids.legacyA} stg-fixture-old`,
        `archived   ${ids.legacyB} stg-fixture-`,
      ]);
      expect(
        mock.requests.map((request) => `${request.method} ${pathOf(request)}`),
      ).toEqual([
        'GET /v1/projects',
        `POST /v1/projects/${ids.legacyA}/archive`,
        `POST /v1/projects/${ids.legacyB}/archive`,
      ]);
      expect(
        mock.requests.every(
          (request) => request.authorization === 'Bearer creator-key',
        ),
      ).toBe(true);

      const missingKey = await runScript('stg-fixtures.mjs', ['--reset'], {
        DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
        HUMMINGBIRD_SERVER_KEY: undefined,
        BASE_URL: mock.url,
      });
      expect(missingKey.code).toBe(1);
      expect(missingKey.stderr).toContain('missing HUMMINGBIRD_SERVER_KEY');
      expect(mock.requests).toHaveLength(3);
    } finally {
      await mock.close();
    }
  });

  it('reuses the stg-fixture project and updates its endpoint, service, plan and item', async () => {
    const { mock, projectId, connectionId, serviceId, newVersionId, itemId } =
      await startFixtureMock({
        connections: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            project_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            endpoint_url: 'https://creator.example/api',
          },
        ],
      });
    try {
      const result = await runScript('stg-fixtures.mjs', [], {
        DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
        CREATOR_ENDPOINT: 'https://creator.example/api',
        FAKE_CHECKOUT_URL: 'https://fake.example/checkout',
        HUMMINGBIRD_SERVER_KEY: 'server-key',
        BASE_URL: mock.url,
        OPERATOR_TOKEN: undefined,
        PRODUCT_REF: 'stg-fixture',
      });
      expect(result.stderr).toBe('');
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`project    ${projectId}`);
      expect(result.stdout).toContain(`connection ${connectionId}`);
      expect(result.stdout).toContain('item       stg-fixture');
      expect(
        mock.requests.map(
          (request) =>
            `${request.method} ${request.path.replace(mock.url, '')}`,
        ),
      ).toEqual([
        'GET /v1/projects',
        `PUT /v1/projects/${projectId}/config/sandbox`,
        `PUT /v1/projects/${projectId}/config/live`,
        `GET /v1/connections?project_id=${projectId}`,
        `PUT /v1/connections/${connectionId}`,
        `GET /v1/services?project_id=${projectId}`,
        `PUT /v1/services/${serviceId}`,
        `GET /v1/plans?project_id=${projectId}`,
        'POST /v1/plans/stg-fixture/versions',
        `GET /v1/items?project_id=${projectId}`,
        `POST /v1/items/${itemId}/unarchive?project_id=${projectId}`,
        `PATCH /v1/items/${itemId}`,
        `PUT /v1/items/${itemId}/provider-price`,
        `POST /v1/items/${itemId}/publish?project_id=${projectId}`,
        `POST /v1/projects/${projectId}/promote`,
      ]);
      const connectionPut = mock.requests[4]!;
      expect(connectionPut.body).toEqual({
        project_id: projectId,
        endpoint_url: 'https://creator.example/api',
      });
      expect(mock.requests[6]!.body).toEqual({
        project_id: projectId,
        name: 'stg-fixture',
        path: '/use',
      });
      expect(mock.requests[8]!.body).toEqual({
        project_id: projectId,
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { answer: 1, maximum: 100, over_budget: 101 },
      });
      expect(mock.requests[11]!.body).toMatchObject({
        project_id: projectId,
        plan_version_id: newVersionId,
        provider: 'paddle',
        product_ref: 'stg-fixture',
        service_id: serviceId,
        creator_connection_id: connectionId,
      });
      expect(mock.requests[12]!.body).toEqual({
        plan_version_id: newVersionId,
        provider_price_id: 'pri_stg-fixture',
      });
      expect(
        mock.requests.some(
          (request) =>
            request.method === 'POST' && pathOf(request) === '/v1/projects',
        ),
      ).toBe(false);
      expect(result.stdout).toContain(
        'the existing connection keeps its stored endpoint secret',
      );
      expect(result.stdout).not.toContain('generated-endpoint-secret');
      expect(result.stdout).not.toContain('endpoint   ');
    } finally {
      await mock.close();
    }
  });

  it('prints the generated endpoint secret once when creating the connection', async () => {
    const { mock, projectId, connectionId, generatedEndpointSecret } =
      await startFixtureMock();
    try {
      const result = await runScript('stg-fixtures.mjs', [], {
        DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
        CREATOR_ENDPOINT: 'https://creator.example/api',
        FAKE_CHECKOUT_URL: 'https://fake.example/checkout',
        HUMMINGBIRD_SERVER_KEY: 'server-key',
        BASE_URL: mock.url,
        OPERATOR_TOKEN: undefined,
        HUMMINGBIRD_ENDPOINT_SECRET: undefined,
        PRODUCT_REF: 'stg-fixture',
      });
      expect(result.stderr).toBe('');
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`connection ${connectionId}`);
      const connectionPost = mock.requests.find(
        (request) =>
          request.method === 'POST' && pathOf(request) === '/v1/connections',
      );
      expect(connectionPost?.body).toEqual({
        project_id: projectId,
        endpoint_url: 'https://creator.example/api',
      });
      expect(
        mock.requests.some(
          (request) =>
            request.method === 'PUT' &&
            pathOf(request).startsWith('/v1/connections/'),
        ),
      ).toBe(false);
      expect(
        result.stdout
          .split('\n')
          .filter((line) => line.includes(generatedEndpointSecret)),
      ).toEqual([`endpoint   ${generatedEndpointSecret}`]);
      expect(result.stdout).toContain(
        "set the fake's HUMMINGBIRD_ENDPOINT_SECRET to this generated secret",
      );
      expect(result.stdout).toContain('HUMMINGBIRD_ENDPOINT_SECRET');
    } finally {
      await mock.close();
    }
  });

  it('sends HUMMINGBIRD_ENDPOINT_SECRET as the operator attach bearer', async () => {
    const creatorId = '11111111-1111-4111-8111-111111111111';
    const { mock, projectId, connectionId } = await startFixtureMock();
    try {
      const result = await runScript(
        'stg-fixtures.mjs',
        ['--creator', creatorId],
        {
          DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
          CREATOR_ENDPOINT: 'https://creator.example/api',
          FAKE_CHECKOUT_URL: 'https://fake.example/checkout',
          HUMMINGBIRD_SERVER_KEY: undefined,
          OPERATOR_TOKEN: 'operator-token',
          HUMMINGBIRD_ENDPOINT_SECRET: 'fake-endpoint-secret',
          BASE_URL: mock.url,
          PRODUCT_REF: 'stg-fixture',
        },
      );
      expect(result.stderr).toBe('');
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`connection ${connectionId}`);
      const attach = mock.requests.find(
        (request) =>
          request.method === 'POST' &&
          pathOf(request) === `/v1/operator/creators/${creatorId}/endpoint`,
      );
      expect(attach?.body).toEqual({
        project_id: projectId,
        url: 'https://creator.example/api',
        bearer_token: 'fake-endpoint-secret',
      });
      expect(
        mock.requests.some((request) => pathOf(request) === '/v1/connections'),
      ).toBe(false);
      expect(result.stdout).not.toContain('fake-endpoint-secret');
      expect(result.stdout).not.toContain('issued-key');
    } finally {
      await mock.close();
    }
  });

  it('requires HUMMINGBIRD_ENDPOINT_SECRET on the operator path', async () => {
    const result = await runScript('stg-fixtures.mjs', [], {
      DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
      CREATOR_ENDPOINT: 'https://creator.example/api',
      FAKE_CHECKOUT_URL: 'https://fake.example/checkout',
      HUMMINGBIRD_SERVER_KEY: undefined,
      OPERATOR_TOKEN: 'operator-token',
      HUMMINGBIRD_ENDPOINT_SECRET: undefined,
      BASE_URL: 'http://127.0.0.1:1',
      PRODUCT_REF: 'stg-fixture',
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('missing HUMMINGBIRD_ENDPOINT_SECRET');
    expect(result.stdout).toBe('');
  });
});
