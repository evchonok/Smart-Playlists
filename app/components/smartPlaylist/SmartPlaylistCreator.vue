<script setup lang="ts">
import type { SmartPlaylistInput } from '@/composables/useSmartPlaylist/storage';

import SmartPlaylistEditor from './SmartPlaylistEditor.vue';

const emit = defineEmits<{ cancel: []; save: [input: SmartPlaylistInput] }>();

const initial: SmartPlaylistInput = {
  autoRefresh: true,
  description: '',
  name: '',
  query: { rules: { match: 'and', rules: [], type: 'group' } },
};
</script>

<template>
  <section aria-label="New Smart Playlist">
    <h2>New Smart Playlist</h2>
    <SmartPlaylistEditor
      :initial
      @cancel="emit('cancel')"
      @save="emit('save', $event)"
    />
  </section>
</template>
