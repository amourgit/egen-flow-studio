import { type EgenClient, connectToEgen } from '@egen-civitas/esm-embed-client';

/** Stable identity of the app for the EGEN Core: operator approvals and the SDK client name are keyed on it. */
export const EGEN_MODULE_NAME = '@civitas/esm-workflow-studio-app';

/** What the app asks of the Core. The operator approves a ceiling; a refusal is handled without error. */
const CAPABILITIES = ['locale', 'navigation'] as const;

/** Where the web image publishes the Shell origins allowed to embed the app (`EGEN_FRAME_ANCESTORS`). */
const HOST_ORIGINS_URL = '/egen-host-origins.json';

async function loadHostOrigins(): Promise<string[]> {
  try {
    const response = await fetch(HOST_ORIGINS_URL, { cache: 'no-store' });
    const body = (await response.json()) as { hostOrigins?: unknown };
    return Array.isArray(body.hostOrigins)
      ? body.hostOrigins.filter((origin): origin is string => typeof origin === 'string')
      : [];
  } catch {
    return [];
  }
}

export const currentPath = (location: Pick<Location, 'pathname' | 'search'> = globalThis.location) =>
  `${location.pathname}${location.search}`;

/**
 * Calls `notify` whenever this window's address changes. AI Studio has no router: it rewrites the URL itself
 * (the execution id after a run starts), and the browser fires no event for `pushState`/`replaceState`, so
 * the two are wrapped for as long as the watch lasts. Only this iframe's own `history` is touched.
 */
export function watchAddress(notify: () => void): () => void {
  const { history } = globalThis;
  const { pushState, replaceState } = history;
  history.pushState = (...arguments_) => {
    pushState.apply(history, arguments_);
    notify();
  };
  history.replaceState = (...arguments_) => {
    replaceState.apply(history, arguments_);
    notify();
  };
  globalThis.addEventListener('popstate', notify);
  return () => {
    history.pushState = pushState;
    history.replaceState = replaceState;
    globalThis.removeEventListener('popstate', notify);
  };
}

/** The URL to open for a path the Core sent, or `null` when it points outside this app's own origin. */
export function resolveOwnPath(path: string, origin: string): URL | null {
  try {
    const target = new URL(path, origin);
    return target.origin === origin ? target : null;
  } catch {
    return null;
  }
}

/** The Core asks the app to open a path; only a path of this app's own origin is ever followed. */
function goTo(path: string): void {
  const target = resolveOwnPath(path, globalThis.location.origin);
  if (target) globalThis.location.assign(target);
}

type EgenIntegrationOptions = {
  connect?: typeof connectToEgen;
  embedded?: boolean;
  go?: (path: string) => void;
};

/**
 * Connects the app to the EGEN Core through the embed SDK (protocol v2). It does nothing outside an iframe, so a
 * standalone AI Studio is unchanged. Returns a function that undoes everything.
 *
 * - language: the document follows the Core's interface language;
 * - navigation: the Core's address bar and the app's stay the same page, in both directions.
 *
 * Identity, rights and API calls deliberately do not go through the Core (doc 17 §2.0 of the Core): the app
 * authenticates to its own backend itself.
 */
export function startEgenIntegration({
  connect = connectToEgen,
  embedded = globalThis.self !== globalThis.top,
  go = goTo,
}: EgenIntegrationOptions = {}): () => void {
  if (!embedded) return () => {};

  let cancelled = false;
  let client: EgenClient | undefined;
  const offs: Array<() => void> = [];
  // `onChange` resolves to its unsubscribe function: keep it until cleanup.
  const track = (unsubscribe: Promise<() => void>) =>
    offs.push(
      () =>
        void unsubscribe.then(
          (off) => off(),
          () => {},
        ),
    );

  void (async () => {
    const hostOrigins = await loadHostOrigins();
    // Embedded without a published origin: there is no Core to talk to.
    if (cancelled || hostOrigins.length === 0) return;

    const egen = await connect({ moduleName: EGEN_MODULE_NAME, hostOrigins, capabilities: [...CAPABILITIES] });
    if (cancelled) {
      egen.close();
      return;
    }
    client = egen;
    if (!egen.connected) return;

    if (egen.has('locale')) {
      const apply = (locale: string) => {
        if (locale) document.documentElement.lang = locale;
      };
      void egen.locale.get().then(apply, () => {});
      track(egen.locale.onChange(apply));
    }

    if (egen.has('navigation')) {
      const stop = await egen.navigation.bind({
        current: () => currentPath(),
        go,
        watch: watchAddress,
        title: () => document.title,
      });
      if (cancelled) stop();
      else offs.push(stop);
    }
  })();

  return () => {
    cancelled = true;
    for (const off of offs) off();
    client?.close();
    client = undefined;
  };
}
