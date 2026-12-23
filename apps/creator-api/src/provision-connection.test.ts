import { describe, expect, it, vi } from 'vitest';
import { ConnectionExistsError, type ConnectionStore } from '@hummingbird/db';
import {
  parseProvisionArgs,
  provisionConnection,
  type ProvisionArgs,
} from './provision-connection.js';

const validArgs: ProvisionArgs = {
  kind: 'creator',
  creatorId: 'creator_1',
  actorId: 'actor_1',
  publicArgs: ['project_1', 'https://creator.example'],
};

function setup() {
  const provisionCreator = vi.fn(async () => 'connection_1');
  const stdout = vi.fn();
  const stderr = vi.fn();
  const readSecret = vi.fn(async () => 'bearer-token');
  return {
    provisionCreator,
    stdout,
    stderr,
    readSecret,
    dependencies: {
      connections: {
        provisionCreator,
      } as unknown as Pick<ConnectionStore, 'provisionCreator'>,
      readSecret,
      stdout,
      stderr,
    },
  };
}

describe('parseProvisionArgs', () => {
  it('reads the kind, ids and public arguments', () => {
    expect(
      parseProvisionArgs(['creator', 'c1', 'a1', 'p1', 'https://x']),
    ).toEqual({
      kind: 'creator',
      creatorId: 'c1',
      actorId: 'a1',
      publicArgs: ['p1', 'https://x'],
    });
  });

  it('prints usage when the required ids are missing', () => {
    expect(() => parseProvisionArgs(['creator', 'c1'])).toThrow(
      /usage: provision-connection creator/,
    );
  });
});

describe('provisionConnection', () => {
  it('provisions the creator connection and prints its id', async () => {
    const { dependencies, provisionCreator, readSecret, stdout, stderr } =
      setup();
    await expect(provisionConnection(validArgs, dependencies)).resolves.toBe(0);
    expect(readSecret).toHaveBeenCalledWith('HUMMINGBIRD_SERVICE_SECRET');
    expect(provisionCreator).toHaveBeenCalledWith({
      creatorId: 'creator_1',
      projectId: 'project_1',
      endpointUrl: 'https://creator.example',
      bearerToken: 'bearer-token',
      actorId: 'actor_1',
    });
    expect(stdout).toHaveBeenCalledWith('connection_1\n');
    expect(stderr).not.toHaveBeenCalled();
  });

  it('reports an existing connection and returns 1', async () => {
    const { dependencies, stdout, stderr } = setup();
    dependencies.connections = {
      provisionCreator: vi.fn(async () => {
        throw new ConnectionExistsError('connection already exists', 'conn_9');
      }),
    } as unknown as Pick<ConnectionStore, 'provisionCreator'>;
    await expect(provisionConnection(validArgs, dependencies)).resolves.toBe(1);
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalledWith('connection already exists\n');
  });

  it('rethrows unexpected provisioning errors', async () => {
    const { dependencies } = setup();
    dependencies.connections = {
      provisionCreator: vi.fn(async () => {
        throw new Error('database down');
      }),
    } as unknown as Pick<ConnectionStore, 'provisionCreator'>;
    await expect(provisionConnection(validArgs, dependencies)).rejects.toThrow(
      'database down',
    );
  });

  it('refuses a non-creator kind or missing arguments', async () => {
    const cases: [ProvisionArgs, string][] = [
      [{ ...validArgs, kind: 'other' }, 'connection kind must be creator'],
      [
        { ...validArgs, publicArgs: ['project_1'] },
        'creator endpoint URL is required',
      ],
      [{ ...validArgs, publicArgs: [] }, 'creator project ID is required'],
    ];
    for (const [args, message] of cases) {
      const { dependencies } = setup();
      await expect(provisionConnection(args, dependencies)).rejects.toThrow(
        message,
      );
    }
  });

  it('refuses an empty bearer token from stdin', async () => {
    const { dependencies, provisionCreator } = setup();
    dependencies.readSecret = vi.fn(async () => '');
    await expect(provisionConnection(validArgs, dependencies)).rejects.toThrow(
      'service secret is required',
    );
    expect(provisionCreator).not.toHaveBeenCalled();
  });
});
