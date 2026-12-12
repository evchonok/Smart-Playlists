<script setup lang="ts">
import { IconSparkles } from '@tabler/icons-vue';

import type { SmartPlaylistInput } from '@/composables/useSmartPlaylist/storage';

import SmartPlaylistCreator from '@/components/smartPlaylist/SmartPlaylistCreator.vue';
import SmartPlaylistEditor from '@/components/smartPlaylist/SmartPlaylistEditor.vue';
import ButtonLink from '@/components/ui/ButtonLink.vue';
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
    <p v-if="storageError" role="alert">{{ storageError }}</p>
    <p v-if="actionError && actionError !== storageError" role="alert">
      {{ actionError }}
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>

    <template v-if="!id">
      <SmartPlaylistCreator
        v-if="creating"
        @cancel="creating = false"
        @save="create"
      />
      <template v-else>
        <div class="actions">
          <label>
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
        <ul v-if="playlists.length" class="entries">
          <li v-for="playlist in playlists" :key="playlist.id">
            <ButtonLink
              is="nuxt-link"
              :icon="IconSparkles"
              showText
              :to="`/smart-playlists/${encodeURIComponent(playlist.id)}`"
              >{{ playlist.name }}</ButtonLink
            >
            <p v-if="playlist.description">{{ playlist.description }}</p>
          </li>
        </ul>
        <p v-else-if="mounted && !storageError">No smart playlists yet.</p>
      </template>
    </template>

    <template v-else-if="selected">
      <h2>{{ selected.name }}</h2>
      <SmartPlaylistEditor
        v-if="editing"
        :key="selected.id"
        :initial="selected"
        @cancel="editing = false"
        @save="update"
      />
      <template v-else>
        <p v-if="selected.description">{{ selected.description }}</p>
        <div class="actions">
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
          <ButtonLink :disabled="!tracks?.length" showText @click="play()"
            >Play</ButtonLink
          >
          <ButtonLink :disabled="!tracks?.length" showText @click="queue"
            >Add to queue</ButtonLink
          >
        </div>

        <p v-if="loading" role="status">Loading catalog…</p>
        <p v-if="catalogError" role="alert">{{ catalogError }}</p>
        <template v-if="tracks">
          <p role="status">
            {{ tracks.length }}
            {{ tracks.length === 1 ? 'track' : 'tracks' }} in playlist.
          </p>
          <p v-if="!tracks.length">No tracks match these rules.</p>
          <ol v-else>
            <li v-for="(track, index) in tracks.slice(0, 100)" :key="track.id">
              <ButtonLink showText @click="play(index)">{{
                track.title
              }}</ButtonLink>
            </li>
          </ol>
          <p v-if="tracks.length > 100">Showing the first 100 tracks.</p>
        </template>
      </template>
    </template>
    <p v-else-if="mounted && !storageError">Smart playlist not found.</p>
  </div>
</template>

<style scoped>
.workspace {
  display: grid;
  gap: var(--default-space);
  min-width: 0;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--default-space);
  align-items: center;
}

.entries {
  display: grid;
  gap: var(--default-space);
  padding: 0;
  list-style: none;
}

.entries > li {
  padding: var(--default-space);
  border-bottom: 1px solid var(--border-color);
}
</style>
