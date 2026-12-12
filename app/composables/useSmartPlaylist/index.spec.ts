import { mockNuxtImport } from '@nuxt/test-utils/runtime';

import type { SmartCatalogTrack } from '../useSmartPlaylistCatalog';
import type { SmartPlaylistInput } from './storage';

import { useSmartPlaylist } from './index';
import {
  MAX_SMART_PLAYLIST_IMPORT_BYTES,
  MAX_SMART_PLAYLIST_IMPORT_COUNT,
  MAX_SMART_PLAYLIST_IMPORT_RULES,
} from './storage';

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

  it('exports only the current account and restores a clean document in another account', () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(draft());
    const exported = service.exportPlaylists();
    expect(JSON.parse(exported)).toEqual(
      JSON.parse(JSON.stringify({ playlists: [playlist], version: 1 })),
    );

    login('bob');
    expect(JSON.parse(service.exportPlaylists())).toEqual({
      playlists: [],
      version: 1,
    });
    expect(service.importPlaylists(exported)).toEqual([playlist]);
    useUser().clearUser();
    login('bob');
    expect(service.playlists.value).toEqual([playlist]);
  });

  it('preserves free IDs, regenerates collisions and strips fields outside the transfer contract', () => {
    const service = useSmartPlaylist();
    const original = service.createPlaylist(draft());
    const setup = releaseDateDraft();
    const incoming = {
      ...setup,
      apiKey: 'secret-key',
      id: original.id,
      name: 'Date rules',
      query: {
        ...setup.query,
        rules: { ...setup.query.rules, token: 'secret-token' },
      },
    };
    const imported = service.importPlaylists(
      JSON.stringify({
        playlists: [incoming, { ...draft(), id: 'preserved' }],
        serverPassword: 'server-secret',
        version: 1,
      }),
    );

    expect(imported[0]).toMatchObject({ name: 'Date rules' });
    expect(imported[0].id).not.toBe(original.id);
    expect(imported[1].id).toBe('preserved');
    expect(service.playlists.value).toEqual([original, ...imported]);
    expect(service.exportPlaylists()).not.toMatch(
      /secret-key|secret-token|server-secret/,
    );
  });

  it.each([
    ['broken JSON', '{'],
    ['wrong version', JSON.stringify({ playlists: [], version: 2 })],
    [
      'invalid rule in a later playlist',
      JSON.stringify({
        playlists: [
          { ...draft(), id: 'valid' },
          {
            ...draft(),
            id: 'invalid',
            query: { rules: { operator: 'unknown' } },
          },
        ],
        version: 1,
      }),
    ],
    [
      'duplicate incoming ID',
      JSON.stringify({
        playlists: [
          { ...draft(), id: 'duplicate' },
          { ...draft(), id: 'duplicate' },
        ],
        version: 1,
      }),
    ],
  ])(
    'does not change existing configurations after importing %s',
    (_label, data) => {
      const service = useSmartPlaylist();
      const original = service.createPlaylist(draft());
      const previousDocument = localStorage.getItem(storageKey);

      expect(() => service.importPlaylists(data)).toThrow();
      expect(service.playlists.value).toEqual([original]);
      expect(localStorage.getItem(storageKey)).toBe(previousDocument);
    },
  );

  it('enforces UTF-8 byte size, playlist count and rule count limits', () => {
    const service = useSmartPlaylist();
    const draftPlaylist = { ...draft(), id: 'one' };
    const oversized = 'é'.repeat(MAX_SMART_PLAYLIST_IMPORT_BYTES / 2);
    const tooManyPlaylists = Array.from(
      { length: MAX_SMART_PLAYLIST_IMPORT_COUNT + 1 },
      (_, index) => ({ ...draftPlaylist, id: String(index) }),
    );
    const rules = Array.from(
      { length: MAX_SMART_PLAYLIST_IMPORT_RULES },
      () => ({
        field: 'favorite',
        operator: 'eq',
        type: 'condition',
        value: false,
      }),
    );
    const write = (...playlists: object[]) =>
      JSON.stringify({ playlists, version: 1 });

    expect(() =>
      service.importPlaylists(
        write({ ...draftPlaylist, description: oversized }),
      ),
    ).toThrow('1 MiB');
    expect(() => service.importPlaylists(write(...tooManyPlaylists))).toThrow(
      '250 smart playlists',
    );
    expect(() =>
      service.importPlaylists(
        write({
          ...draftPlaylist,
          query: { rules: { ...draftPlaylist.query.rules, rules } },
        }),
      ),
    ).toThrow('200 rule nodes');
    expect(service.playlists.value).toEqual([]);
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it('requires an active session to import or export', () => {
    const service = useSmartPlaylist();
    useUser().clearUser();
    expect(() => service.exportPlaylists()).toThrow('session');
    expect(() =>
      service.importPlaylists('{"version":1,"playlists":[]}'),
    ).toThrow('session');
  });

  it('regenerates imported IDs that cannot be used as URL path segments', () => {
    const service = useSmartPlaylist();
    const imported = service.importPlaylists(
      JSON.stringify({
        playlists: ['.', '..', '\ud800'].map((id) => ({ ...draft(), id })),
        version: 1,
      }),
    );

    expect(new Set(imported.map(({ id }) => id)).size).toBe(3);
    for (const { id } of imported) {
      expect(id).not.toMatch(/^\.{1,2}$/);
      expect(() => encodeURIComponent(id)).not.toThrow();
    }
  });

  it('refuses to export a local list over the transfer limits and allows repairing it', () => {
    const service = useSmartPlaylist();
    const savedPlaylists = Array.from(
      { length: MAX_SMART_PLAYLIST_IMPORT_COUNT + 1 },
      (_, index) => ({ ...draft(), id: String(index) }),
    );
    useUser().clearUser();
    localStorage.setItem(
      storageKey,
      JSON.stringify({ playlists: savedPlaylists, version: 1 }),
    );
    login();

    expect(() => service.exportPlaylists()).toThrow('250 smart playlists');
    expect(
      JSON.parse(service.exportPlaylists(savedPlaylists[0].id)).playlists,
    ).toHaveLength(1);
    expect(service.playlists.value).toHaveLength(
      MAX_SMART_PLAYLIST_IMPORT_COUNT + 1,
    );
    expect(service.deletePlaylist(savedPlaylists[0].id)).toBe(true);

    const document = service.exportPlaylists();
    expect(JSON.parse(document).playlists).toHaveLength(
      MAX_SMART_PLAYLIST_IMPORT_COUNT,
    );
    login('bob');
    expect(service.importPlaylists(document)).toHaveLength(
      MAX_SMART_PLAYLIST_IMPORT_COUNT,
    );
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
      expect(() =>
        service.importPlaylists(
          JSON.stringify({
            playlists: [{ ...draft(), id: 'not-written' }],
            version: 1,
          }),
        ),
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

  it('shares the preview catalog with saved playlists and reuses enriched snapshots', async () => {
    const service = useSmartPlaylist();
    const playlist = service.createPlaylist(draft(false));
    const preview = releaseDateDraft().query;
    const pending = Promise.withResolvers<SmartCatalogTrack[]>();
    loadCatalogMock.mockReturnValueOnce(pending.promise);

    const first = service.loadPreviewCatalog(preview);
    const open = service.openPlaylist(playlist.id);
    pending.resolve([track('preview')]);

    expect(await first).toEqual([track('preview')]);
    expect(await open).toEqual([track('preview')]);
    expect(await service.loadPreviewCatalog(preview)).toEqual([
      track('preview'),
    ]);
    expect(loadCatalogMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ includeReleaseDates: true }),
    );
  });

  it('drops a preview from a previous session', async () => {
    const service = useSmartPlaylist();
    const pending = Promise.withResolvers<SmartCatalogTrack[]>();
    loadCatalogMock.mockReturnValueOnce(pending.promise);
    const preview = service.loadPreviewCatalog(draft().query);
    await vi.waitFor(() => expect(loadCatalogMock).toHaveBeenCalledTimes(1));
    login('bob');
    pending.resolve([track('previous-account')]);

    expect(await preview).toBeUndefined();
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
