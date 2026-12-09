import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EGEN_MODULE_NAME, currentPath, resolveOwnPath, startEgenIntegration, watchAddress } from './egen-integration';

const HOST = 'https://core.example.org';

function stubHostOrigins(hostOrigins: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ hostOrigins })));
}

function fakeClient(overrides: Record<string, unknown> = {}) {
  const stopNavigation = vi.fn();
  const client = {
    connected: true,
    has: (id: string) => id === 'locale' || id === 'navigation',
    close: vi.fn(),
    locale: {
      get: vi.fn().mockResolvedValue('fr'),
      onChange: vi.fn().mockResolvedValue(() => {}),
    },
    navigation: { bind: vi.fn().mockResolvedValue(stopNavigation) },
    ...overrides,
  };
  return { client, stopNavigation, connect: vi.fn().mockResolvedValue(client) };
}

beforeEach(() => {
  document.documentElement.lang = 'en';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startEgenIntegration', () => {
  it('does nothing outside an iframe', async () => {
    const { connect } = fakeClient();
    stubHostOrigins([HOST]);
    startEgenIntegration({ connect: connect as never, embedded: false })();
    await Promise.resolve();
    expect(connect).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not connect when no Shell origin is published', async () => {
    const { connect } = fakeClient();
    stubHostOrigins([]);
    startEgenIntegration({ connect: connect as never, embedded: true });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/egen-host-origins.json', expect.anything()));
    expect(connect).not.toHaveBeenCalled();
  });

  it('connects with its identity and capabilities, follows the Core language and binds navigation', async () => {
    const { client, connect } = fakeClient();
    stubHostOrigins([HOST]);
    const go = vi.fn();
    startEgenIntegration({ connect: connect as never, embedded: true, go });

    await vi.waitFor(() => expect(client.navigation.bind).toHaveBeenCalled());
    expect(connect).toHaveBeenCalledWith({
      moduleName: EGEN_MODULE_NAME,
      hostOrigins: [HOST],
      capabilities: ['locale', 'navigation'],
    });
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('fr'));

    const binding = client.navigation.bind.mock.calls[0]?.[0] as { go: (path: string) => void; current: () => string };
    binding.go('/?workflowId=abc');
    expect(go).toHaveBeenCalledWith('/?workflowId=abc');
    expect(binding.current()).toBe(currentPath());
  });

  it('stays standalone when the Core refuses the connection', async () => {
    const { client, connect } = fakeClient({ connected: false });
    stubHostOrigins([HOST]);
    startEgenIntegration({ connect: connect as never, embedded: true });
    await vi.waitFor(() => expect(connect).toHaveBeenCalled());
    await Promise.resolve();
    expect(client.navigation.bind).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe('en');
  });

  it('closes the client and stops navigation on cleanup, even if cleanup came first', async () => {
    const { client, connect, stopNavigation } = fakeClient();
    stubHostOrigins([HOST]);
    const stop = startEgenIntegration({ connect: connect as never, embedded: true });
    await vi.waitFor(() => expect(client.navigation.bind).toHaveBeenCalled());
    await Promise.resolve();
    stop();
    expect(stopNavigation).toHaveBeenCalled();
    expect(client.close).toHaveBeenCalled();

    const late = fakeClient();
    const stopEarly = startEgenIntegration({ connect: late.connect as never, embedded: true });
    stopEarly();
    await Promise.resolve();
    await Promise.resolve();
    expect(late.client.navigation.bind).not.toHaveBeenCalled();
  });
});

describe('watchAddress', () => {
  it('announces every address change of this window and restores history on stop', () => {
    const notify = vi.fn();
    const { pushState, replaceState } = history;
    const stop = watchAddress(notify);

    history.replaceState(history.state, '', '/?executionId=run-1');
    history.pushState(null, '', '/?workflowId=abc');
    globalThis.dispatchEvent(new PopStateEvent('popstate'));
    expect(notify).toHaveBeenCalledTimes(3);

    stop();
    expect(history.pushState).toBe(pushState);
    expect(history.replaceState).toBe(replaceState);
    history.replaceState(null, '', '/');
    expect(notify).toHaveBeenCalledTimes(3);
  });
});

describe('resolveOwnPath', () => {
  const origin = 'https://studio.example.org';

  it('accepts paths of the app itself', () => {
    expect(resolveOwnPath('/?workflowId=abc', origin)?.href).toBe(`${origin}/?workflowId=abc`);
  });

  it.each(['https://evil.example.org/', '//evil.example.org/x', 'javascript:alert(1)'])('refuses %s', (path) =>
    expect(resolveOwnPath(path, origin)).toBeNull(),
  );
});
