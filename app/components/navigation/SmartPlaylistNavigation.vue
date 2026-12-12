<script setup lang="ts">
import NavigationItem from './items/NavigationItem.vue';
import SubNavigationItem from './items/SubNavigationItem.vue';

defineProps<{ collapsed: boolean }>();

const { playlists } = useSmartPlaylist();

function startSmartPlaylistDrag(id: string, event: DragEvent) {
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(DATA_TRANSFER_SMART_PLAYLIST_ID, id);
}
</script>

<template>
  <ul class="mBM">
    <NavigationItem :collapsed title="Smart Playlists">
      <SubNavigationItem
        :collapsed
        :icon="ICONS.smartPlaylist"
        title="Manage Smart Playlists"
        to="/smart-playlists"
      />
      <SubNavigationItem
        v-for="playlist in playlists.slice(0, PREVIEW_PLAYLIST_COUNT)"
        :key="playlist.id"
        :collapsed
        draggable
        :icon="ICONS.smartPlaylist"
        :title="playlist.name"
        :to="`/smart-playlists/${encodeURIComponent(playlist.id)}`"
        @dragstart="startSmartPlaylistDrag(playlist.id, $event)"
      />
    </NavigationItem>
  </ul>
</template>
