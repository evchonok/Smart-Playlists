<script setup lang="ts">
import { IconSparkles } from '@tabler/icons-vue';

import type { SmartPlaylistInput } from '@/composables/useSmartPlaylist/storage';

import SmartPlaylistCreator from '@/components/smartPlaylist/SmartPlaylistCreator.vue';
import SmartPlaylistEditor from '@/components/smartPlaylist/SmartPlaylistEditor.vue';
import TracklistMixed from '@/components/tracklist/TracklistMixed.vue';
import ButtonLink from '@/components/ui/ButtonLink.vue';
import GridWrapper from '@/components/ui/GridWrapper.vue';
import HeaderWithAction from '@/components/ui/HeaderWithAction.vue';
import { useSmartPlaylist } from '@/composables/useSmartPlaylist';
import { MAX_SMART_PLAYLIST_IMPORT_BYTES } from '@/composables/useSmartPlaylist/storage';
import { formatTrack } from '@/utils/Formatters';

const route = useRoute();
const { user } = useUser();
const { addTracksToQueue, playTracks } = useAudioPlayer();
const {
  catalogError,
  createPlaylist,
  deletePlaylist,
  exportPlaylists,
  getResult,
  importPlaylists,
  loading,
  openPlaylist,
  playlists,
  refreshPlaylist,
  storageError,
  updatePlaylist,
} = useSmartPlaylist();

const mounted = ref(false);
const creating = ref(false);
const editing = ref(false);
const confirmingDelete = ref(false);
const importing = ref(false);
const notice = ref('');
const actionError = ref('');
const id = computed(() =>
  typeof route.params.id === 'string' ? route.params.id : '',
);
const selected = computed(() =>
  playlists.value.find((playlist) => playlist.id === id.value),
);
const tracks = computed(() => (id.value ? getResult(id.value) : undefined));
const visibleTracks = computed(() => playbackTracks().slice(0, 100));

useHead({
  title: () =>
    selected.value
      ? `${selected.value.name} - Smart Playlists`
      : 'Smart Playlists',
});

onMounted(() => {
  mounted.value = true;
});
watch(
  () => (mounted.value ? selected.value?.id : undefined),
  (activeId) => {
    if (activeId) void openPlaylist(activeId);
  },
  { immediate: true },
);

watch(id, () => {
  actionError.value = '';
  notice.value = '';
  creating.value = false;
  editing.value = false;
  confirmingDelete.value = false;
});

async function create(input: SmartPlaylistInput) {
  actionError.value = '';
  try {
    const playlist = createPlaylist(input);
    creating.value = false;
    await navigateTo(`/smart-playlists/${encodeURIComponent(playlist.id)}`);
  } catch (error) {
    showError(error);
  }
}

function exportJson(id?: string) {
  actionError.value = '';
  try {
    const file = new Blob([exportPlaylists(id)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'smart-playlists.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch (error) {
    showError(error);
  }
}

async function importJson(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || importing.value) return;
  input.value = '';
  const session = user.value;
  importing.value = true;
  actionError.value = '';
  notice.value = '';
  try {
    if (file.size > MAX_SMART_PLAYLIST_IMPORT_BYTES)
      throw new Error('The JSON file is too large.');
    const json = await file.text();
    if (user.value !== session) return;
    const imported = importPlaylists(json);
    notice.value = `Imported ${imported.length} ${imported.length === 1 ? 'playlist' : 'playlists'}.`;
  } catch (error) {
    if (user.value === session) showError(error);
  } finally {
    importing.value = false;
  }
}

async function play(index = 0) {
  const list = playbackTracks();
  if (list.length) await playTracks(list, index);
}

function playbackTracks() {
  return (tracks.value ?? []).map(({ song }, index) =>
    formatTrack(song, index),
  );
}

async function queue() {
  const list = playbackTracks();
  if (list.length) await addTracksToQueue(list);
}

async function remove() {
  actionError.value = '';
  try {
    if (deletePlaylist(id.value)) await navigateTo('/smart-playlists');
  } catch (error) {
    showError(error);
  }
}

function showError(error: unknown) {
  actionError.value =
    error instanceof Error
      ? error.message
      : 'The smart playlist action failed.';
}

async function update(input: SmartPlaylistInput) {
  actionError.value = '';
  try {
    const playlist = updatePlaylist(id.value, input);
    editing.value = false;
    if (getResult(playlist.id) === undefined) await openPlaylist(playlist.id);
  } catch (error) {
    showError(error);
  }
}
</script>

<template>
  <HeaderWithAction>
    <h1>Smart Playlists</h1>
    <template #actions>
      <ButtonLink is="nuxt-link" v-if="id" showText to="/smart-playlists"
        >All smart playlists</ButtonLink
      >
      <ButtonLink
        v-else-if="!creating"
        :icon="IconSparkles"
        showText
        @click="creating = true"
        >New Smart Playlist</ButtonLink
      >
    </template>
  </HeaderWithAction>

  <div class="workspace">
    <p v-if="storageError" class="message error" role="alert">
      {{ storageError }}
    </p>
    <p
      v-if="actionError && actionError !== storageError"
      class="message error"
      role="alert"
    >
      {{ actionError }}
    </p>
    <p v-if="notice" class="message" role="status">{{ notice }}</p>

    <template v-if="!id">
      <SmartPlaylistCreator
        v-if="creating"
        @cancel="creating = false"
        @save="create"
      />
      <template v-else>
        <div class="libraryToolbar">
          <p class="muted">
            Build playlists from the music already in your library.
          </p>
          <div class="actions">
            <label class="importButton">
              Import JSON
              <input
                accept=".json,application/json"
                :disabled="importing"
                type="file"
                @change="importJson"
              />
            </label>
            <ButtonLink
              :disabled="!playlists.length"
              showText
              @click="exportJson()"
              >Export JSON</ButtonLink
            >
          </div>
        </div>
        <GridWrapper
          v-if="playlists.length"
          desktopColumns="2"
          mobileColumns="1"
          tabletColumns="2"
        >
          <NuxtLink
            v-for="playlist in playlists"
            :key="playlist.id"
            class="playlistCard"
            :to="`/smart-playlists/${encodeURIComponent(playlist.id)}`"
          >
            <span class="playlistArtwork"><IconSparkles :size="36" /></span>
            <span class="playlistCardText">
              <strong>{{ playlist.name }}</strong>
              <span v-if="playlist.description" class="muted">{{
                playlist.description
              }}</span>
              <span class="smallFont muted">Smart playlist</span>
            </span>
          </NuxtLink>
        </GridWrapper>
        <div v-else-if="mounted && !storageError" class="emptyState">
          <IconSparkles :size="48" />
          <h2>No smart playlists yet.</h2>
          <p class="muted">
            Create one to find tracks by artist, genre, date, and more.
          </p>
        </div>
      </template>
    </template>

    <template v-else-if="selected">
      <div class="playlistHero">
        <div class="heroArtwork"><IconSparkles :size="64" /></div>
        <div class="heroText">
          <span class="smallFont muted">SMART PLAYLIST</span>
          <h2>{{ selected.name }}</h2>
          <p v-if="selected.description" class="muted">
            {{ selected.description }}
          </p>
          <p v-if="tracks" class="smallFont muted" role="status">
            {{ tracks.length }}
            {{ tracks.length === 1 ? 'track' : 'tracks' }} in playlist.
          </p>
        </div>
      </div>
      <SmartPlaylistEditor
        v-if="editing"
        :key="selected.id"
        :initial="selected"
        @cancel="editing = false"
        @save="update"
      />
      <template v-else>
        <div class="actions playlistActions">
          <ButtonLink
            class="actionButton"
            :disabled="!tracks?.length"
            showText
            @click="play()"
            >Play</ButtonLink
          >
          <ButtonLink :disabled="!tracks?.length" showText @click="queue"
            >Add to queue</ButtonLink
          >
          <ButtonLink showText @click="editing = true">Edit</ButtonLink>
          <ButtonLink showText @click="exportJson(selected.id)"
            >Export this playlist</ButtonLink
          >
          <ButtonLink
            v-if="!confirmingDelete"
            showText
            @click="confirmingDelete = true"
            >Delete</ButtonLink
          >
          <template v-else>
            <span>Delete this smart playlist?</span>
            <ButtonLink showText @click="remove">Delete playlist</ButtonLink>
            <ButtonLink showText @click="confirmingDelete = false"
              >Cancel</ButtonLink
            >
          </template>
          <ButtonLink
            :disabled="loading"
            showText
            @click="refreshPlaylist(selected.id)"
            >Refresh</ButtonLink
          >
        </div>

        <p v-if="loading" role="status">Loading catalog…</p>
        <p v-if="catalogError" role="alert">{{ catalogError }}</p>
        <template v-if="tracks">
          <div v-if="!tracks.length" class="emptyState">
            No tracks match these rules.
          </div>
          <TracklistMixed v-else :tracks="visibleTracks" @playTrack="play" />
          <p v-if="tracks.length > 100" class="muted">
            Showing the first 100 tracks.
          </p>
        </template>
      </template>
    </template>
    <p v-else-if="mounted && !storageError">Smart playlist not found.</p>
  </div>
</template>

<style scoped>
.workspace {
  display: grid;
  gap: var(--space-24);
  min-width: 0;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--default-space);
  align-items: center;
}

.libraryToolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-16);
  align-items: center;
  justify-content: space-between;
}

.muted {
  color: var(--secondary-font-color);
}

.importButton {
  position: relative;
  padding: var(--default-space);
  cursor: pointer;
}

.importButton input {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
  opacity: 0;
}

.playlistCard {
  display: flex;
  gap: var(--space-16);
  align-items: center;
  min-width: 0;
  padding: var(--space-16);
  color: inherit;
  background: var(--track-background-color);
  box-shadow: var(--box-shadow-medium);
}

.playlistCard:hover,
.playlistCard:focus-visible {
  background: var(--track-hover-background-color);
}

.playlistArtwork,
.heroArtwork {
  display: grid;
  flex: none;
  place-items: center;
  color: var(--theme-color);
  background: var(--secondary-background-color);
}

.playlistArtwork {
  width: 72px;
  height: 72px;
}

.playlistCardText,
.heroText {
  display: grid;
  gap: var(--space-8);
  min-width: 0;
}

.playlistCardText span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.emptyState {
  display: grid;
  gap: var(--space-16);
  justify-items: center;
  padding: var(--space-40) var(--space-16);
  color: var(--secondary-font-color);
  text-align: center;
}

.playlistHero {
  display: flex;
  gap: var(--space-24);
  align-items: end;
  min-width: 0;
  padding: var(--space-24);
  background: var(--secondary-background-color);
}

.heroArtwork {
  width: 160px;
  height: 160px;
  background: var(--background-color);
  box-shadow: var(--box-shadow-medium);
}

.heroText h2 {
  overflow-wrap: anywhere;
}

.playlistActions {
  padding-bottom: var(--space-16);
  border-bottom: 1px solid var(--border-color);
}

.message {
  padding: var(--space-12);
  background: var(--secondary-background-color);
}

.error {
  color: var(--error-color);
}

@media (width < 700px) {
  .playlistHero {
    align-items: center;
    padding: var(--space-16);
  }

  .heroArtwork {
    width: 80px;
    height: 80px;
  }
}
</style>
