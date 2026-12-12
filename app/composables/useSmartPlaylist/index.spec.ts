import { mockNuxtImport } from '@nuxt/test-utils/runtime';

import type { SmartCatalogTrack } from '../useSmartPlaylistCatalog';
import type { SmartPlaylistInput } from './storage';

import { useSmartPlaylist } from './index';

const loadCatalogMock = vi.hoisted(() => vi.fn());

mockNuxtImport('useSmartPlaylistCatalog', () => () => ({
  loadCatalog: loadCatalogMock,
}));

const server = 'https://music.example.test';
const storageKey = `smart-playlists:v1:${encodeURIComponent(server)}:alice`;

function draft(autoRefresh = true) {
  return {
    autoRefresh,
    description: 'Rule-based',
    name: 'Favorites',
    query: {
      rules: { match: 'and' as const, rules: [], type: 'group' as const },
    },
  };
}

function login(username = 'alice', address = server) {
  useUser().setUser(
    new URLSearchParams({ server: address, username }).toString(),
  );
}

function releaseDateDraft(): SmartPlaylistInput {
  return {
    ...draft(),
    query: {
      rules: {
        match: 'and',
        rules: [
          {
            match: 'or',
            rules: [
              {
                field: 'releaseDate',
                operator: 'after',
                type: 'condition',
                value: '2022',
              },
            ],
            type: 'group',
          },
        ],
        type: 'group',
      },
    },
  };
}

function track(id: string): SmartCatalogTrack {
  return { id, song: { id, isDir: false, title: id }, title: id };
}

describe('useSmartPlaylist', () => {
  beforeEach(() => {
    useUser().clearUser();
    globalThis.localStorage.clear();
    loadCatalogMock.mockReset();
    login();
  });

  afterEach(() => {
    useUser().clearUser();
  });

  it('creates, restores, updates and removes configurations across consumers', () => {
    const first = useSmartPlaylist();
    const created = first.createPlaylist({ ...draft(), name: '  Favorites  ' });
    const second = useSmartPlaylist();

    expect(created.name).toBe('Favorites');
    expect(second.playlists.value).toEqual([created]);
    useUser().clearUser();
    expect(second.playlists.value).toEqual([]);
    login('alice', 'https://MUSIC.example.test:443/');
    expect(first.playlists.value).toEqual([created]);

    const updated = second.updatePlaylist(created.id, {
      ...draft(false),
      name: 'New Name',
    });
    expect(updated).toMatchObject({
      autoRefresh: false,
      id: created.id,
      name: 'New Name',
    });
    expect(first.playlists.value).toEqual([updated]);
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(
      JSON.parse(JSON.stringify({ playlists: [updated], version: 1 })),
    );

    expect(first.deletePlaylist(created.id)).toBe(true);
    expect(second.playlists.value).toEqual([]);
  });

  it('isolates configurations by both server and username', () => {
    const service = useSmartPlaylist();
    const alice = service.createPlaylist(draft());
    login('bob');
    expect(service.playlists.value).toEqual([]);
    const bob = service.createPlaylist(draft());
    login('alice', 'https://backup.example.test');
    expect(service.playlists.value).toEqual([]);
    login('bob');
    expect(service.playlists.value).toEqual([bob]);
    login();
    expect(service.playlists.value).toEqual([alice]);
  });

  it('stores only configuration fields and leaves out session values', () => {
    login(
      'alice',
      'https://auth-user:auth-password@music.example.test/?token=hidden',
    );
    const service = useSmartPlaylist();
    const setup = draft();
    const input = {
      ...setup,
      apiKey: 'secret-key',
      query: {
        ...setup.query,
        rules: { ...setup.query.rules, token: 'secret-token' },
      },
    };

    service.createPlaylist(input);

    const saved = localStorage.getItem(storageKey);
    expect(saved).toBeTruthy();
    expect(saved).not.toMatch(/secret-key|secret-token|auth-password|hidden/);
    expect(localStorage.key(0)).toBe(storageKey);
  });

  it('reports corrupt storage and never exposes another session while restoring', () => {
    const service = useSmartPlaylist();
    service.createPlaylist(draft());
    useUser().clearUser();
    localStorage.setItem(storageKey, '{');

    login();
    expect(service.playlists.value).toEqual([]);
    expect(service.storageError.value).toBeTruthy();
    expect(localStorage.getItem(storageKey)).toBe('{');
  });

  it('keeps the previous configuration if persistence fails', () => {
    const service = useSmartPlaylist();
    const previous = service.createPlaylist(draft());
    const storage = globalThis.localStorage;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      },
    });

    try {
      expect(() =>
        service.updatePlaylist(previous.id, { ...draft(), name: 'Unsaved' }),
      ).toThrow();
      expect(service.playlists.value).toEqual([previous]);
      expect(service.storageError.value).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reloads a newer storage value and refuses to overwrite it with an older list', () => {
    const service = useSmartPlaylist();
    const original = service.createPlaylist(draft());
    const external = { ...original, name: 'Updated elsewhere' };
    const saved = JSON.stringify({ playlists: [external], version: 1 });
    localStorage.setItem(storageKey, saved);

    expect(() => service.deletePlaylist(original.id)).toThrow();
    expect(service.playlists.value).toEqual([external]);
    expect(localStorage.getItem(storageKey)).toBe(saved);
    expect(service.storageError.value).toBeTruthy();

    expect(service.deletePlaylist(original.id)).toBe(true);
    expect(service.storageError.value).toBeNull();
  });

  it('shares an in-flight catalog and returns the last result after a failed refresh', async () => {
    const service = useSmartPlaylist();
    const first = service.createPlaylist(draft());
    const second = service.createPlaylist(draft());
    const pending = Promise.withResolvers<SmartCatalogTrack[]>();
    loadCatalogMock.mockReturnValueOnce(pending.promise);

    const firstResult = service.openPlaylist(first.id);
    const secondResult = service.openPlaylist(second.id);
    await vi.waitFor(() => expect(loadCatalogMock).toHaveBeenCalledTimes(1));
    expect(service.loading.value).toBe(true);
    pending.resolve([track('previous')]);
    expect(await firstResult).toEqual([track('previous')]);
    expect(await secondResult).toEqual([track('previous')]);

    loadCatalogMock.mockRejectedValueOnce(new Error('Server unavailable'));
    expect(await service.refreshPlaylist(first.id)).toEqual([
      track('previous'),
    ]);
    expect(service.getResult(first.id)).toEqual([track('previous')]);
    expect(service.catalogError.value).toBeTruthy();

    loadCatalogMock.mockResolvedValueOnce([track('fresh')]);
    expect(await service.refreshPlaylist(first.id)).toEqual([track('fresh')]);
    expect(service.catalogError.value).toBeNull();
  });

  it('keeps the last manual playlist snapshot when another playlist refreshes', async () => {
    const service = useSmartPlaylist();
    const manual = service.createPlaylist(draft(false));
    const automatic = service.createPlaylist(draft());
    loadCatalogMock
      .mockResolvedValueOnce([track('first')])
      .mockResolvedValueOnce([track('second')])
      .mockResolvedValueOnce([track('manual')]);

    expect(await service.openPlaylist(manual.id)).toEqual([track('first')]);
    expect(await service.openPlaylist(automatic.id)).toEqual([track('second')]);
    expect(await service.openPlaylist(manual.id)).toEqual([track('first')]);
    expect(loadCatalogMock).toHaveBeenCalledTimes(2);
    expect(await service.refreshPlaylist(manual.id)).toEqual([track('manual')]);
  });

  it('only reuses a fresh catalog for new manual playlist results', async () => {
    const service = useSmartPlaylist();
    const first = service.createPlaylist(draft(false));
    const second = service.createPlaylist(draft(false));
    const third = service.createPlaylist(draft(false));
    const revision = useState(STATE_KEYS.smartPlaylistCatalogRevision, () => 0);
    loadCatalogMock
      .mockResolvedValueOnce([track('first')])
      .mockResolvedValueOnce([track('fresh')]);

    expect(await service.openPlaylist(first.id)).toEqual([track('first')]);
    expect(await service.openPlaylist(second.id)).toEqual([track('first')]);
    expect(loadCatalogMock).toHaveBeenCalledTimes(1);
    revision.value++;
    expect(await service.openPlaylist(first.id)).toEqual([track('first')]);
    expect(await service.openPlaylist(third.id)).toEqual([track('fresh')]);
    expect(loadCatalogMock).toHaveBeenCalledTimes(2);
  });

  it('requests album release dates for a nested date rule', async () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(releaseDateDraft());
    const match = { ...track('dated'), releaseDate: '2023' };
    loadCatalogMock.mockResolvedValueOnce([match, track('unknown')]);

    expect(await service.openPlaylist(playlist.id)).toEqual([match]);
    expect(loadCatalogMock).toHaveBeenCalledWith(
      expect.objectContaining({ includeReleaseDates: true }),
    );
  });

  it('does not expose results of the old query after a new criterion needs enrichment', async () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(draft());
    loadCatalogMock.mockResolvedValueOnce([track('old-result')]);
    expect(await service.openPlaylist(playlist.id)).toEqual([
      track('old-result'),
    ]);

    service.updatePlaylist(playlist.id, releaseDateDraft());
    expect(service.getResult(playlist.id)).toBeUndefined();
    loadCatalogMock.mockRejectedValueOnce(new Error('Network failed'));
    expect(await service.openPlaylist(playlist.id)).toBeUndefined();
    expect(service.catalogError.value).toBeTruthy();
  });

  it('refreshes an opened automatic playlist when another playlist reloads the catalog', async () => {
    const service = useSmartPlaylist();
    const automatic = service.createPlaylist(draft());
    const manual = service.createPlaylist(draft(false));
    loadCatalogMock
      .mockResolvedValueOnce([track('first')])
      .mockResolvedValueOnce([track('second')]);

    await service.openPlaylist(automatic.id);
    await service.refreshPlaylist(manual.id);

    expect(service.getResult(automatic.id)).toEqual([track('second')]);
  });

  it('does not pin a manual result invalidated while the catalog was loading', async () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(draft(false));
    const revision = useState(STATE_KEYS.smartPlaylistCatalogRevision, () => 0);
    const original = Promise.withResolvers<SmartCatalogTrack[]>();
    loadCatalogMock
      .mockReturnValueOnce(original.promise)
      .mockResolvedValueOnce([track('fresh')]);

    const opening = service.openPlaylist(playlist.id);
    await vi.waitFor(() => expect(loadCatalogMock).toHaveBeenCalledTimes(1));
    revision.value++;
    original.resolve([track('outdated')]);

    expect(await opening).toEqual([track('fresh')]);
    expect(service.getResult(playlist.id)).toEqual([track('fresh')]);
    expect(loadCatalogMock).toHaveBeenCalledTimes(2);
  });

  it('drops a response that arrives after logout and re-login with the same account', async () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(draft());
    const pending = Promise.withResolvers<SmartCatalogTrack[]>();
    loadCatalogMock.mockReturnValueOnce(pending.promise);
    const opening = service.openPlaylist(playlist.id);
    await vi.waitFor(() => expect(loadCatalogMock).toHaveBeenCalledTimes(1));
    const signal: AbortSignal = loadCatalogMock.mock.calls[0][0].signal;

    useUser().clearUser();
    login();
    expect(signal.aborted).toBe(true);
    pending.resolve([track('stale')]);

    expect(await opening).toBeUndefined();
    expect(service.getResult(playlist.id)).toBeUndefined();
    expect(service.catalogError.value).toBeNull();
  });
});
