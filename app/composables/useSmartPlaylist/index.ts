import { effectScope, readonly, ref, shallowRef, watch } from 'vue';

import type {
  SmartPlaylistQuery,
  SmartRule,
} from '../../utils/smartPlaylist/types';
import type { SmartCatalogTrack } from '../useSmartPlaylistCatalog';
import type { SmartPlaylist, SmartPlaylistInput } from './storage';

import { evaluateSmartPlaylist } from '../../utils/smartPlaylist';
import {
  getSmartPlaylistStorageKey,
  parseSmartPlaylist,
  readSmartPlaylistImport,
  readSmartPlaylistStorage,
  writeSmartPlaylistDocument,
  writeSmartPlaylistExport,
} from './storage';

interface CatalogSnapshot {
  includeReleaseDates: boolean;
  revision: number;
  tracks: readonly SmartCatalogTrack[];
}

interface PendingCatalog {
  controller: AbortController;
  includeReleaseDates: boolean;
  promise: Promise<CatalogSnapshot | undefined>;
  revision: number;
}

interface PlaylistResult {
  playlist: SmartPlaylist;
  snapshot: CatalogSnapshot;
  tracks: readonly SmartCatalogTrack[];
}

const stores = new WeakMap<
  ReturnType<typeof useNuxtApp>,
  ReturnType<typeof createStore>
>();

export function useSmartPlaylist() {
  const nuxtApp = useNuxtApp();
  const existing = stores.get(nuxtApp);
  if (existing) return existing;

  const store = createStore(nuxtApp);
  stores.set(nuxtApp, store);
  return store;
}

function createPlaylistId(isTaken: (id: string) => boolean): string {
  const baseId = globalThis.crypto?.randomUUID?.() ?? generateRandomString();
  let id = baseId;
  for (let suffix = 1; isTaken(id); suffix++) id = `${baseId}-${suffix}`;
  return id;
}

function createStore(nuxtApp: ReturnType<typeof useNuxtApp>) {
  const { user } = useUser();
  const { loadCatalog } = useSmartPlaylistCatalog();
  const revision = useState(STATE_KEYS.smartPlaylistCatalogRevision, () => 0);

  const playlists = shallowRef<SmartPlaylist[]>([]);
  const results = shallowRef(new Map<string, PlaylistResult>());
  const storageError = ref<null | string>(null);
  const catalogError = ref<null | string>(null);
  const loading = ref(false);
  let key: string | undefined;
  let storedRaw: null | string | undefined;
  let generation = 0;
  let catalog: CatalogSnapshot | undefined;
  let pending: PendingCatalog | undefined;

  function getStorageKey() {
    return getSmartPlaylistStorageKey(user.value?.server, user.value?.username);
  }

  function clearSession() {
    generation++;
    const request = pending;
    pending = undefined;
    key = undefined;
    storedRaw = undefined;
    request?.controller.abort();
    catalog = undefined;
    results.value = new Map();
    playlists.value = [];
    storageError.value = null;
    catalogError.value = null;
    loading.value = false;
  }

  function restoreSession() {
    clearSession();
    if (nuxtApp.isHydrating) return;
    key = getStorageKey();
    if (!key) return;

    try {
      storedRaw = localStorage.getItem(key);
      playlists.value = readSmartPlaylistStorage(storedRaw);
    } catch {
      storageError.value = 'Saved smart playlists could not be restored.';
    }
  }

  if (import.meta.client) {
    const scope = effectScope(true);
    const stopHydrationHook = nuxtApp.isHydrating
      ? nuxtApp.hook('app:suspense:resolve', restoreSession)
      : undefined;
    scope.run(() =>
      watch(
        [
          getStorageKey,
          () => user.value?.server,
          () => user.value?.authMethod,
          () => user.value?.apiKey,
          () => user.value?.password,
          () => user.value?.salt,
          () => user.value?.token,
        ],
        restoreSession,
        { flush: 'sync', immediate: true },
      ),
    );
    nuxtApp.vueApp.onUnmount(() => {
      stopHydrationHook?.();
      scope.stop();
      pending?.controller.abort();
      generation++;
      stores.delete(nuxtApp);
    });
  }

  function persist(next: SmartPlaylist[]) {
    const activeKey = requireStorageKey();

    let updated = false;
    try {
      if (localStorage.getItem(activeKey) === storedRaw) {
        const document = writeSmartPlaylistDocument(next);
        localStorage.setItem(activeKey, document);
        storedRaw = document;
        updated = true;
      }
    } catch {
      storageError.value = 'Smart playlists could not be saved.';
      throw new Error(storageError.value);
    }

    if (!updated) {
      restoreSession();
      storageError.value =
        'Saved smart playlists changed. Review the current list and retry.';
      throw new Error(storageError.value);
    }

    playlists.value = next;
    storageError.value = null;
  }

  function requireStorageKey(): string {
    if (!key) throw new Error('A music server session is required.');
    return key;
  }

  function createPlaylist(input: SmartPlaylistInput): SmartPlaylist {
    const id = createPlaylistId((id) => !!findPlaylist(id));
    const playlist = parseSmartPlaylist({ ...input, id });
    if (!playlist) throw new Error('Invalid smart playlist configuration.');
    writeSmartPlaylistExport([playlist]);

    persist([...playlists.value, playlist]);
    return readonly(playlist);
  }

  function exportPlaylists(id?: string): string {
    requireStorageKey();
    if (id !== undefined) {
      const playlist = findPlaylist(id);
      if (!playlist) throw new Error('Smart playlist was not found.');
      return writeSmartPlaylistExport([playlist]);
    }
    return writeSmartPlaylistExport(playlists.value);
  }

  function importPlaylists(raw: string): readonly SmartPlaylist[] {
    requireStorageKey();
    const incoming = readSmartPlaylistImport(raw);
    if (!incoming.length) return [];

    const existingIds = new Set(playlists.value.map(({ id }) => id));
    const reservedIds = new Set([
      ...existingIds,
      ...incoming.map(({ id }) => id),
    ]);
    const imported = incoming.map((playlist) => {
      if (
        !existingIds.has(playlist.id) &&
        isValidPlaylistRouteId(playlist.id)
      ) {
        return playlist;
      }

      const id = createPlaylistId((candidate) => reservedIds.has(candidate));
      reservedIds.add(id);
      return { ...playlist, id };
    });

    persist([...playlists.value, ...imported]);
    return readonly(imported);
  }

  function updatePlaylist(
    id: string,
    input: SmartPlaylistInput,
  ): SmartPlaylist {
    const prior = findPlaylist(id);
    if (!prior) throw new Error('Smart playlist was not found.');
    const playlist = parseSmartPlaylist({ ...input, id });
    if (!playlist) throw new Error('Invalid smart playlist configuration.');
    writeSmartPlaylistExport([playlist]);

    persist(
      playlists.value.map((entry) => (entry.id === id ? playlist : entry)),
    );
    const result = results.value.get(id);
    if (result) {
      if (
        JSON.stringify(result.playlist.query) === JSON.stringify(playlist.query)
      ) {
        saveResult({ ...result, playlist });
      } else if (supportsPlaylist(result.snapshot, playlist)) {
        calculateResult(playlist, result.snapshot);
      } else {
        clearResult(id);
      }
    }
    return readonly(playlist);
  }

  function deletePlaylist(id: string): boolean {
    if (!findPlaylist(id)) return false;

    persist(playlists.value.filter((entry) => entry.id !== id));
    clearResult(id);
    return true;
  }

  function clearResult(id: string) {
    const next = new Map(results.value);
    next.delete(id);
    results.value = next;
  }

  function findPlaylist(id: string) {
    return playlists.value.find((entry) => entry.id === id);
  }

  function getResult(id: string): readonly SmartCatalogTrack[] | undefined {
    return results.value.get(id)?.tracks;
  }

  async function openPlaylist(id: string) {
    const playlist = findPlaylist(id);
    if (playlist) return await loadPlaylist(playlist, playlist.autoRefresh);
  }

  async function refreshPlaylist(id: string) {
    const playlist = findPlaylist(id);
    if (playlist) return await loadPlaylist(playlist, true);
  }

  async function loadPreviewCatalog(
    query: SmartPlaylistQuery,
  ): Promise<readonly SmartCatalogTrack[] | undefined> {
    const initialGeneration = generation;
    const includeReleaseDates = needsReleaseDates(query.rules);
    let snapshot = await getCatalog(
      includeReleaseDates,
      false,
      initialGeneration,
    );
    if (initialGeneration !== generation) return;
    if (snapshot && snapshot.revision !== revision.value) {
      snapshot = await getCatalog(
        includeReleaseDates,
        false,
        initialGeneration,
      );
    }
    if (
      initialGeneration === generation &&
      snapshot?.revision === revision.value
    ) {
      return snapshot.tracks;
    }
  }

  async function loadPlaylist(playlist: SmartPlaylist, refresh: boolean) {
    const previous = results.value.get(playlist.id);
    if (!refresh && previous?.playlist === playlist) return previous.tracks;

    const initialGeneration = generation;
    const includeReleaseDates = needsReleaseDates(playlist.query.rules);
    let snapshot = await getCatalog(
      includeReleaseDates,
      refresh,
      initialGeneration,
    );
    if (initialGeneration !== generation) return;
    if (
      snapshot &&
      snapshot.revision !== revision.value &&
      playlist === findPlaylist(playlist.id)
    ) {
      // Reconcile once if listening or favorites changed during the request.
      snapshot = await getCatalog(
        includeReleaseDates,
        false,
        initialGeneration,
      );
    }
    if (initialGeneration !== generation) return;
    if (
      snapshot?.revision === revision.value &&
      playlist === findPlaylist(playlist.id)
    ) {
      return calculateResult(playlist, snapshot);
    }
    return getResult(playlist.id);
  }

  function calculateResult(playlist: SmartPlaylist, snapshot: CatalogSnapshot) {
    // Two opens for the same playlist may have shared the same catalog request.
    const existing = results.value.get(playlist.id);
    if (existing?.snapshot === snapshot && existing.playlist === playlist) {
      return existing.tracks;
    }
    const result = buildResult(playlist, snapshot);
    saveResult(result);
    return result.tracks;
  }

  function buildResult(
    playlist: SmartPlaylist,
    snapshot: CatalogSnapshot,
  ): PlaylistResult {
    return {
      playlist,
      snapshot,
      tracks: Object.freeze(
        evaluateSmartPlaylist(snapshot.tracks, playlist.query),
      ),
    };
  }

  function publishCatalog(snapshot: CatalogSnapshot) {
    catalog = snapshot;
    const next = new Map(results.value);
    for (const playlist of playlists.value) {
      if (
        playlist.autoRefresh &&
        next.has(playlist.id) &&
        supportsPlaylist(snapshot, playlist)
      ) {
        next.set(playlist.id, buildResult(playlist, snapshot));
      }
    }
    results.value = next;
  }

  function saveResult(result: PlaylistResult) {
    results.value = new Map(results.value).set(result.playlist.id, result);
  }

  async function getCatalog(
    includeReleaseDates: boolean,
    refresh: boolean,
    initialGeneration: number,
  ): Promise<CatalogSnapshot | undefined> {
    if (!key) return;

    while (pending) {
      const request = pending;
      const compatible =
        request.revision === revision.value &&
        (!includeReleaseDates || request.includeReleaseDates);
      const snapshot = await request.promise;
      if (initialGeneration !== generation) return;
      if (compatible) return snapshot;
    }

    if (
      !refresh &&
      catalog?.revision === revision.value &&
      (!includeReleaseDates || catalog.includeReleaseDates)
    ) {
      return catalog;
    }

    const controller = new AbortController();
    const requestedRevision = revision.value;
    const promise = Promise.resolve()
      .then(() => {
        controller.signal.throwIfAborted();
        return loadCatalog({ includeReleaseDates, signal: controller.signal });
      })
      .then((tracks) => {
        if (initialGeneration !== generation) return;
        const snapshot = {
          includeReleaseDates,
          revision: requestedRevision,
          tracks: Object.freeze(tracks),
        };
        if (requestedRevision === revision.value) publishCatalog(snapshot);
        return snapshot;
      })
      .catch((): undefined => {
        if (
          initialGeneration === generation &&
          requestedRevision === revision.value &&
          !controller.signal.aborted
        ) {
          catalogError.value = 'The music catalog could not be refreshed.';
        }
      })
      .finally(() => {
        if (initialGeneration === generation) {
          pending = undefined;
          loading.value = false;
        }
      });
    pending = {
      controller,
      includeReleaseDates,
      promise,
      revision: requestedRevision,
    };
    loading.value = true;
    catalogError.value = null;
    return promise;
  }

  return {
    catalogError: readonly(catalogError),
    createPlaylist,
    deletePlaylist,
    exportPlaylists,
    getResult,
    importPlaylists,
    loading: readonly(loading),
    loadPreviewCatalog,
    openPlaylist,
    playlists: readonly(playlists),
    refreshPlaylist,
    storageError: readonly(storageError),
    updatePlaylist,
  };
}

function isValidPlaylistRouteId(id: string): boolean {
  // The URL parser resolves dot segments even when used as route parameters.
  if (id === '.' || id === '..') return false;
  try {
    encodeURIComponent(id);
    return true;
  } catch {
    return false;
  }
}

function needsReleaseDates(rule: SmartRule): boolean {
  return rule.type === 'group'
    ? rule.rules.some(needsReleaseDates)
    : rule.field === 'releaseDate';
}

function supportsPlaylist(
  snapshot: CatalogSnapshot,
  playlist: SmartPlaylist,
): boolean {
  return (
    snapshot.includeReleaseDates || !needsReleaseDates(playlist.query.rules)
  );
}
