import { effectScope } from 'vue';

import type { SmartTrackMetadata } from '../../utils/smartPlaylist/types';
import type { AlbumID3, Base, ItemDate } from '../useApi/types';

import { parseSmartDate } from '../../utils/smartPlaylist/dates';

export interface SmartCatalogTrack extends SmartTrackMetadata {
  song: Base;
}

interface CatalogOptions {
  includeReleaseDates?: boolean;
  signal?: AbortSignal;
}

const ALBUM_REQUEST_CONCURRENCY = 6;

export function useSmartPlaylistCatalog() {
  const { fetchData } = useAPI();
  const nuxtApp = useNuxtApp();
  const configuredSize = Number(useRuntimeConfig().public.LOAD_SIZE);
  const pageSize =
    Number.isSafeInteger(configuredSize) && configuredSize > 0
      ? Math.min(configuredSize, 500)
      : 50;

  async function runApiCall<T>(callback: () => T): Promise<Awaited<T>> {
    return await nuxtApp.runWithContext(() => {
      // Cookie reads are synchronous. Dispose their subscriptions after each call.
      const scope = effectScope(true);
      try {
        return scope.run(callback)!;
      } finally {
        scope.stop();
      }
    });
  }

  async function loadCatalog({
    includeReleaseDates = false,
    signal,
  }: CatalogOptions = {}): Promise<SmartCatalogTrack[]> {
    const readSession = () =>
      useCookie(COOKIE_NAMES.auth, { readonly: true, watch: false }).value;
    const session = await runApiCall(readSession);
    const albumDates = new Map<string, string | undefined>();
    const fallbackAlbumIds = new Map<string, string>();

    function assertCurrentSession() {
      signal?.throwIfAborted();
      if (readSession() !== session) {
        throw new DOMException(
          'The music server session changed.',
          'AbortError',
        );
      }
    }

    async function request(
      path: string,
      query: Record<string, number | string> = {},
    ) {
      const response = await runApiCall(() => {
        assertCurrentSession();
        return fetchData(path, {
          cache: 'no-store',
          query,
          signal,
          suppressErrorSnack: true,
        });
      });
      await runApiCall(assertCurrentSession);
      return response;
    }

    async function searchPage(offset: number) {
      return request('/search3', {
        albumCount: 0,
        artistCount: 0,
        query: '',
        songCount: pageSize,
        songOffset: offset,
      });
    }

    async function readAlbums() {
      const albums = await collectPages(async (offset) => {
        const { data, error } = await request('/getAlbumList2', {
          offset,
          size: pageSize,
          type: 'alphabeticalByName',
        });
        if (error) throw error;
        return readEntries<'album', AlbumID3>(data?.albumList2, 'album');
      });
      const tracks = new Map<string, Base>();

      for (
        let offset = 0;
        offset < albums.length;
        offset += ALBUM_REQUEST_CONCURRENCY
      ) {
        const batch = await Promise.all(
          albums
            .slice(offset, offset + ALBUM_REQUEST_CONCURRENCY)
            .map(async (album) => {
              const { data, error } = await request('/getAlbum', {
                id: album.id,
              });
              if (error) throw error;
              if (data?.album?.id !== album.id) {
                throw new Error('The server returned a different album.');
              }
              const songs = readEntries<'song', Base>(data.album, 'song');
              if (data.album.songCount > songs.length) {
                throw new Error('The server returned an incomplete album.');
              }
              if (includeReleaseDates) {
                albumDates.set(
                  album.id,
                  albumReleaseDate(data.album) ?? albumReleaseDate(album),
                );
              }
              return { albumId: album.id, songs };
            }),
        );
        for (const { albumId, songs } of batch) {
          for (const song of songs) {
            if (!tracks.has(song.id)) {
              tracks.set(song.id, song);
              fallbackAlbumIds.set(song.id, albumId);
            }
          }
        }
      }
      return [...tracks.values()];
    }

    const first = await searchPage(0);
    let songs: Base[];
    if (first.error) {
      if (!isUnsupportedSearch(first.error)) throw first.error;
      songs = await readAlbums();
    } else {
      const firstSongs = readEntries<'song', Base>(
        first.data?.searchResult3,
        'song',
      );
      songs =
        firstSongs.length === 0 && first.data?.openSubsonic !== true
          ? await readAlbums()
          : await collectPages(async (offset) => {
              if (offset === 0) return firstSongs;
              const { data, error } = await searchPage(offset);
              if (error) throw error;
              return readEntries<'song', Base>(data?.searchResult3, 'song');
            });
    }

    songs = songs.filter(
      (song) => !song.isDir && !song.isVideo && song.type !== 'video',
    );
    let favorites: Set<string> | undefined;
    if (songs.some((song) => !dateString(song.starred))) {
      const { data } = await request('/getStarred2');
      const starred = data?.starred2;
      const entries = starred?.song;
      if (
        starred &&
        typeof starred === 'object' &&
        !Array.isArray(starred) &&
        (entries === undefined || isEntryList(entries))
      ) {
        favorites = new Set((entries ?? []).map(({ id }) => id));
      }
    }

    if (includeReleaseDates) {
      const albumIds = [
        ...new Set(
          songs.map(
            (song) =>
              fallbackAlbumIds.get(song.id) ?? nonemptyString(song.albumId),
          ),
        ),
      ].filter((id): id is string => !!id && !albumDates.has(id));
      for (
        let offset = 0;
        offset < albumIds.length;
        offset += ALBUM_REQUEST_CONCURRENCY
      ) {
        await Promise.all(
          albumIds
            .slice(offset, offset + ALBUM_REQUEST_CONCURRENCY)
            .map(async (id) => {
              const { data } = await request('/getAlbum', { id });
              if (data?.album?.id === id)
                albumDates.set(id, albumReleaseDate(data.album));
            }),
        );
      }
    }

    await runApiCall(assertCurrentSession);
    return songs.map((song) => {
      const albumId =
        fallbackAlbumIds.get(song.id) ?? nonemptyString(song.albumId);
      return normalizeSong(
        song,
        favorites,
        albumId ? albumDates.get(albumId) : undefined,
      );
    });
  }

  return { loadCatalog };
}

function albumReleaseDate(album: AlbumID3): string | undefined {
  return (
    itemDateString(album.releaseDate) ??
    itemDateString(album.originalReleaseDate)
  );
}

async function collectPages<T extends { id: string }>(
  fetchPage: (offset: number) => Promise<T[]>,
): Promise<T[]> {
  const results = new Map<string, T>();
  let offset = 0;
  while (true) {
    const page = await fetchPage(offset);
    if (!page.length) return [...results.values()];

    const priorSize = results.size;
    for (const entry of page) {
      if (!results.has(entry.id)) results.set(entry.id, entry);
    }
    if (priorSize === results.size) {
      throw new Error('The music server repeated a catalog page.');
    }
    offset += page.length;
  }
}

function dateString(value: unknown): string | undefined {
  const date =
    value instanceof Date && Number.isFinite(value.getTime())
      ? value.toISOString()
      : nonemptyString(value);
  if (date && parseSmartDate(date)) return date;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function isEntryList<T extends { id: string }>(entries: T[]): boolean {
  return (
    Array.isArray(entries) &&
    entries.every(
      (entry) => entry && typeof entry.id === 'string' && entry.id.length > 0,
    )
  );
}

function isUnsupportedSearch(error: Error): boolean {
  const status = (error as { statusCode?: number } & Error).statusCode;
  return status === 404 || status === 501;
}

function itemDateString(value?: ItemDate): string | undefined {
  const year = value?.year;
  if (
    typeof year !== 'number' ||
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999
  )
    return;
  const month = value?.month || undefined;
  const day = value?.day || undefined;
  if (
    (month !== undefined && !Number.isInteger(month)) ||
    (day !== undefined && (!month || !Number.isInteger(day)))
  )
    return;
  return dateString(
    [String(year).padStart(4, '0'), month, day]
      .filter((part) => part !== undefined)
      .map((part) => String(part).padStart(2, '0'))
      .join('-'),
  );
}

function names(value: { name: string }[] | undefined, fallback?: string) {
  const result = Array.isArray(value)
    ? value
        .map((item) => nonemptyString(item?.name))
        .filter((name) => name !== undefined)
    : [];
  return result.length ? [...new Set(result)] : nonemptyString(fallback);
}

function nonemptyString(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function normalizeRating(value: unknown): number | undefined {
  const rating = finiteNumber(value);
  if (
    rating !== undefined &&
    Number.isInteger(rating) &&
    rating >= 1 &&
    rating <= 5
  ) {
    return rating;
  }
}

function normalizeSong(
  song: Base,
  favorites: Set<string> | undefined,
  releaseDate: string | undefined,
): SmartCatalogTrack {
  const formats = [
    ...new Set(
      [nonemptyString(song.suffix), nonemptyString(song.contentType)].filter(
        (format) => format !== undefined,
      ),
    ),
  ];
  return {
    addedAt: dateString(song.created),
    album: nonemptyString(song.album),
    artist: names(song.artists, song.artist),
    bitRate: finiteNumber(song.bitRate),
    duration: finiteNumber(song.duration),
    favorite: dateString(song.starred) ? true : favorites?.has(song.id),
    format: formats.length ? formats : undefined,
    genre: names(song.genres, song.genre),
    id: song.id,
    lastPlayedAt: dateString(song.played),
    playCount: finiteNumber(song.playCount),
    rating: normalizeRating(song.userRating),
    releaseDate,
    song,
    title: song.title,
    year: finiteNumber(song.year),
  };
}

function readEntries<K extends string, T extends { id: string }>(
  container: Partial<Record<K, T[]>> | undefined,
  key: K,
): T[] {
  const entries = container?.[key];
  if (
    !container ||
    typeof container !== 'object' ||
    Array.isArray(container) ||
    (entries !== undefined &&
      (!isEntryList(entries) ||
        (key === 'song' &&
          entries.some(
            (entry) => !('title' in entry) || !nonemptyString(entry.title),
          ))))
  ) {
    throw new Error(
      `The server returned an invalid catalog response for ${key}.`,
    );
  }
  return entries ?? [];
}
