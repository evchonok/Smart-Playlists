import { mockNuxtImport } from '@nuxt/test-utils/runtime';

import { useSmartPlaylistCatalog } from './index';

const fetchDataMock = vi.hoisted(() => vi.fn());
const catalogSession = vi.hoisted(() => ({ value: 'initial-session' }));

mockNuxtImport('useAPI', () => () => ({ fetchData: fetchDataMock }));
mockNuxtImport(
  'useCookie',
  (original) => (name: string, options?: { watch?: boolean }) => {
    if (name === COOKIE_NAMES.auth && options?.watch === false) {
      return ref(catalogSession.value);
    }
    return original(name, options);
  },
);

function failure(message: string) {
  return { data: null, error: new Error(message) };
}

function offsets(endpoint: string, key: string) {
  return fetchDataMock.mock.calls
    .filter(([path]) => path === endpoint)
    .map(([, options]) => options.query[key]);
}

function searchPage(...tracks: ReturnType<typeof song>[]) {
  return success({ openSubsonic: true, searchResult3: { song: tracks } });
}

function song(id: string, fields: Record<string, unknown> = {}) {
  return { id, title: `Track ${id}`, ...fields };
}

function success(data: object) {
  return { data, error: null };
}

describe('useSmartPlaylistCatalog', () => {
  beforeEach(() => {
    fetchDataMock.mockReset();
    catalogSession.value = 'initial-session';
  });

  it('uses the actual page length, deduplicates overlaps and reads through the empty page', async () => {
    const first = song('one');
    const second = song('two');
    fetchDataMock
      .mockResolvedValueOnce(searchPage(first))
      .mockResolvedValueOnce(searchPage(first, second))
      .mockResolvedValueOnce(success({ searchResult3: {} }))
      .mockResolvedValueOnce(success({ starred2: {} }));

    const tracks = await useSmartPlaylistCatalog().loadCatalog();

    expect(tracks.map(({ id }) => id)).toEqual(['one', 'two']);
    expect(tracks[0].song).toBe(first);
    expect(offsets('/search3', 'songOffset')).toEqual([0, 1, 3]);
    expect(fetchDataMock).toHaveBeenNthCalledWith(
      1,
      '/search3',
      expect.objectContaining({
        cache: 'no-store',
        query: expect.objectContaining({
          albumCount: 0,
          artistCount: 0,
          query: '',
          songCount: expect.any(Number),
        }),
      }),
    );
    expect(fetchDataMock).toHaveBeenCalledTimes(4);
  });

  it('keeps metadata separate from the raw playback record and confirms favorite status', async () => {
    const raw = song('one', {
      album: 'New',
      artist: 'Legacy Artist',
      artists: [{ name: 'Lead' }, { name: 'Guest' }],
      bitRate: 128,
      created: '2026-03-01T10:00:00Z',
      duration: 18,
      genre: 'Legacy Genre',
      genres: [{ name: 'Rock' }, { name: 'Metal' }],
      playCount: 0,
      played: '2026-03-03T11:00:00Z',
      suffix: 'mp3',
      userRating: 4,
      year: 2023,
    });
    fetchDataMock
      .mockResolvedValueOnce(searchPage(raw, song('two'), song('three')))
      .mockResolvedValueOnce(searchPage())
      .mockResolvedValueOnce(success({ starred2: { song: [song('two')] } }));

    const [first, second, third] =
      await useSmartPlaylistCatalog().loadCatalog();

    expect(first).toMatchObject({
      addedAt: '2026-03-01T10:00:00Z',
      album: 'New',
      artist: ['Lead', 'Guest'],
      bitRate: 128,
      duration: 18,
      favorite: false,
      genre: ['Rock', 'Metal'],
      lastPlayedAt: '2026-03-03T11:00:00Z',
      playCount: 0,
      rating: 4,
      song: raw,
      year: 2023,
    });
    expect([first.format].flat()).toContain('mp3');
    expect(second.favorite).toBe(true);
    expect(third.favorite).toBe(false);
    expect(third.playCount).toBeUndefined();
    expect(third.bitRate).toBeUndefined();
    expect(third.rating).toBeUndefined();
    expect(third.lastPlayedAt).toBeUndefined();
  });

  it('does not infer false or zero when optional fields cannot be obtained', async () => {
    fetchDataMock
      .mockResolvedValueOnce(
        searchPage(
          song('one', { starred: '2026-03-01T15:00:00Z' }),
          song('two', { userRating: 0 }),
        ),
      )
      .mockResolvedValueOnce(searchPage())
      .mockResolvedValueOnce(failure('[30] getStarred2 not supported'));

    const [first, second] = await useSmartPlaylistCatalog().loadCatalog();

    expect(first.favorite).toBe(true);
    expect(second.favorite).toBeUndefined();
    expect(second.playCount).toBeUndefined();
    expect(second.rating).toBeUndefined();
  });

  it('loads exact or partial release dates on request and shares each album lookup', async () => {
    const listed = searchPage(
      song('one', { albumId: 'album', year: 2020 }),
      song('two', { albumId: 'album' }),
      song('three', { year: 2020 }),
    );
    fetchDataMock.mockImplementation((path, { query } = {}) => {
      if (path === '/search3') {
        return query.songOffset === 0 ? listed : searchPage();
      }
      if (path === '/getAlbum') {
        return success({
          album: { id: 'album', releaseDate: { month: 2, year: 2024 } },
        });
      }
      return success({ starred2: {} });
    });

    const catalog = useSmartPlaylistCatalog();
    const initial = await catalog.loadCatalog();
    expect(initial.every(({ releaseDate }) => releaseDate === undefined)).toBe(
      true,
    );
    expect(
      fetchDataMock.mock.calls.some(([path]) => path === '/getAlbum'),
    ).toBe(false);

    const enriched = await catalog.loadCatalog({ includeReleaseDates: true });

    expect(enriched.map(({ releaseDate }) => releaseDate)).toEqual([
      '2024-02',
      '2024-02',
      undefined,
    ]);
    expect(
      fetchDataMock.mock.calls.filter(([path]) => path === '/getAlbum'),
    ).toHaveLength(1);
  });

  it('falls back to album pages and their songs when search3 is unsupported', async () => {
    fetchDataMock.mockImplementation((path, { query } = {}) => {
      switch (path) {
        case '/getAlbum':
          return success({
            album: {
              id: query.id,
              releaseDate: { day: 5, month: 2, year: 2023 },
              song: [song('one'), song('one'), song('two')],
            },
          });
        case '/getAlbumList2':
          return success({
            albumList2: {
              album: query.offset === 0 ? [{ id: 'album' }] : [],
            },
          });
        case '/search3':
          return {
            data: null,
            error: Object.assign(new Error('Not implemented'), {
              statusCode: 501,
            }),
          };
        default:
          return success({ starred2: {} });
      }
    });

    const tracks = await useSmartPlaylistCatalog().loadCatalog({
      includeReleaseDates: true,
    });

    expect(tracks.map(({ id }) => id)).toEqual(['one', 'two']);
    expect(tracks.map(({ releaseDate }) => releaseDate)).toEqual([
      '2023-02-05',
      '2023-02-05',
    ]);
    expect(offsets('/getAlbumList2', 'offset')).toEqual([0, 1]);
    expect(
      fetchDataMock.mock.calls.filter(([path]) => path === '/getAlbum'),
    ).toHaveLength(1);
  });

  it('checks albums for an empty first result from a legacy server', async () => {
    fetchDataMock
      .mockResolvedValueOnce(success({ searchResult3: {} }))
      .mockResolvedValueOnce(success({ albumList2: {} }));

    await expect(useSmartPlaylistCatalog().loadCatalog()).resolves.toEqual([]);
    expect(fetchDataMock.mock.calls.map(([path]) => path)).toEqual([
      '/search3',
      '/getAlbumList2',
    ]);
  });

  it('accepts a genuinely empty OpenSubsonic catalog without album requests', async () => {
    fetchDataMock.mockResolvedValueOnce(searchPage());

    await expect(useSmartPlaylistCatalog().loadCatalog()).resolves.toEqual([]);
    expect(fetchDataMock).toHaveBeenCalledTimes(1);
  });

  it('fails a stalled refresh and leaves the last successful result intact for the caller', async () => {
    fetchDataMock
      .mockResolvedValueOnce(searchPage(song('previous')))
      .mockResolvedValueOnce(searchPage())
      .mockResolvedValueOnce(success({ starred2: {} }))
      .mockResolvedValueOnce(searchPage(song('partial')))
      .mockResolvedValueOnce(searchPage(song('partial')));

    const catalog = useSmartPlaylistCatalog();
    const previous = await catalog.loadCatalog();

    await expect(catalog.loadCatalog()).rejects.toThrow();
    expect(previous.map(({ id }) => id)).toEqual(['previous']);
    expect(offsets('/search3', 'songOffset')).toEqual([0, 1, 0, 1]);
  });

  it.each([
    failure('[40] Wrong username or password'),
    failure('[30] Incompatible Subsonic REST protocol version'),
    success({}),
    success({ searchResult3: { song: [song('')] } }),
  ])(
    'does not hide an error or broken response as an empty library %#',
    async (response) => {
      fetchDataMock.mockResolvedValueOnce(response);

      await expect(useSmartPlaylistCatalog().loadCatalog()).rejects.toThrow();
      expect(fetchDataMock).toHaveBeenCalledTimes(1);
    },
  );

  it('does not start a request when aborted', async () => {
    const signal = AbortSignal.abort();

    await expect(
      useSmartPlaylistCatalog().loadCatalog({ signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchDataMock).not.toHaveBeenCalled();
  });

  it('stops pagination when a request aborts', async () => {
    const controller = new AbortController();
    fetchDataMock.mockImplementationOnce(() => {
      controller.abort();
      return searchPage(song('one'));
    });

    await expect(
      useSmartPlaylistCatalog().loadCatalog({ signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchDataMock).toHaveBeenCalledTimes(1);
  });

  it('discards an in-flight response when the server session changes', async () => {
    fetchDataMock.mockImplementationOnce(() => {
      catalogSession.value = 'other-session';
      return searchPage(song('one'));
    });

    await expect(useSmartPlaylistCatalog().loadCatalog()).rejects.toMatchObject(
      {
        name: 'AbortError',
      },
    );
    expect(fetchDataMock).toHaveBeenCalledTimes(1);
  });
});
