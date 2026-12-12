<script setup lang="ts">
import type { SmartPlaylistInput } from '@/composables/useSmartPlaylist/storage';
import type { SmartCatalogTrack } from '@/composables/useSmartPlaylistCatalog';
import type { SmartPlaylistSort } from '@/utils/smartPlaylist/types';

import ButtonLink from '@/components/ui/ButtonLink.vue';
import { useSmartPlaylist } from '@/composables/useSmartPlaylist';
import { evaluateSmartPlaylist } from '@/utils/smartPlaylist';
import { SMART_SORT_FIELDS } from '@/utils/smartPlaylist/types';
import { validateSmartPlaylistQuery } from '@/utils/smartPlaylist/validation';

import RuleBuilder from './RuleBuilder.vue';
import { RULE_FIELD_LABELS, ruleFields } from './rules';

const { initial } = defineProps<{ initial: SmartPlaylistInput }>();
const emit = defineEmits<{ cancel: []; save: [input: SmartPlaylistInput] }>();
const { catalogError, loading, loadPreviewCatalog } = useSmartPlaylist();
const { user } = useUser();

const fields = {
  addedAt: 'Date added',
  artist: 'Artist',
  playCount: 'Play count',
  title: 'Title',
};
const draft = ref<SmartPlaylistInput>({
  ...initial,
  query: {
    ...initial.query,
    sort: initial.query.sort && { ...initial.query.sort },
  },
});
const catalog = shallowRef<readonly SmartCatalogTrack[]>();
const catalogHasReleaseDates = ref(false);
const triedPreview = ref(false);
const issues = computed(() => validateSmartPlaylistQuery(draft.value.query));
const usedFields = computed(() => [
  ...new Set(ruleFields(draft.value.query.rules)),
]);
const needsReleaseDates = computed(() =>
  usedFields.value.includes('releaseDate'),
);
const previewCatalog = computed(() =>
  !needsReleaseDates.value || catalogHasReleaseDates.value
    ? catalog.value
    : undefined,
);
const unavailableFields = computed(() => {
  const tracks = previewCatalog.value;
  if (!tracks?.length) return [];
  return usedFields.value.filter((field) =>
    tracks.every((track) => track[field] === undefined),
  );
});
const matches = computed(() => {
  if (previewCatalog.value && !issues.value.length) {
    return evaluateSmartPlaylist(previewCatalog.value, {
      ...draft.value.query,
      limit: undefined,
    });
  }
  return undefined;
});
const previewTracks = computed(
  () =>
    matches.value?.slice(0, Math.min(draft.value.query.limit ?? 100, 100)) ??
    [],
);

watch(
  user,
  () => {
    catalog.value = undefined;
    catalogHasReleaseDates.value = false;
    triedPreview.value = false;
  },
  { flush: 'sync' },
);

function chooseSort(event: Event) {
  const field = (event.target as HTMLSelectElement).value as
    '' | SmartPlaylistSort['field'];
  draft.value.query.sort =
    field === 'random'
      ? { field }
      : field
        ? { direction: 'asc', field }
        : undefined;
}

async function preview() {
  if (issues.value.length) return;
  triedPreview.value = true;
  const withDates = needsReleaseDates.value;
  const session = user.value;
  const result = await loadPreviewCatalog(draft.value.query);
  if (result && session === user.value) {
    catalog.value = result;
    catalogHasReleaseDates.value = withDates;
  }
}

function save() {
  if (!issues.value.length && draft.value.name.trim())
    emit('save', draft.value);
}

function setLimit(event: Event) {
  const input = event.target as HTMLInputElement;
  draft.value.query.limit = input.value ? input.valueAsNumber : undefined;
}
</script>

<template>
  <form class="editor" @submit.prevent="save">
    <label class="stack">
      Name
      <input v-model="draft.name" required type="text" />
    </label>
    <label class="stack">
      Description
      <textarea v-model="draft.description" rows="2" />
    </label>
    <label>
      <input v-model="draft.autoRefresh" type="checkbox" /> Refresh
      automatically when opened
    </label>

    <RuleBuilder v-model="draft.query.rules" />

    <div class="settings">
      <label class="stack">
        Sort by
        <select :value="draft.query.sort?.field ?? ''" @change="chooseSort">
          <option value="">Catalog order</option>
          <option
            v-for="field in SMART_SORT_FIELDS"
            :key="field"
            :value="field"
          >
            {{ fields[field] }}
          </option>
          <option value="random">Random</option>
        </select>
      </label>
      <label
        v-if="draft.query.sort && draft.query.sort.field !== 'random'"
        class="stack"
      >
        Direction
        <select v-model="draft.query.sort.direction">
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </label>
      <label class="stack">
        Track limit
        <input
          min="1"
          placeholder="Unlimited"
          step="1"
          type="number"
          :value="draft.query.limit"
          @input="setLimit"
        />
      </label>
    </div>

    <ul v-if="issues.length" aria-live="polite" class="validation">
      <li v-for="issue in issues" :key="issue.path">
        {{ issue.message }} ({{ issue.path }})
      </li>
    </ul>

    <div class="settings">
      <ButtonLink
        :disabled="loading || !!issues.length"
        showText
        @click="preview"
        >Preview</ButtonLink
      >
      <ButtonLink
        class="actionButton"
        :disabled="!draft.name.trim() || !!issues.length"
        showText
        type="submit"
        >Save playlist</ButtonLink
      >
      <ButtonLink showText @click="emit('cancel')">Cancel</ButtonLink>
    </div>

    <section v-if="triedPreview" aria-label="Playlist preview" class="stack">
      <h3>Preview</h3>
      <p v-if="loading" role="status">Loading catalog…</p>
      <p v-if="catalogError" role="alert">{{ catalogError }}</p>
      <p v-if="unavailableFields.length" role="status">
        Catalog metadata unavailable for
        {{
          unavailableFields.map((field) => RULE_FIELD_LABELS[field]).join(', ')
        }}.
      </p>
      <template v-if="matches">
        <p role="status">
          {{ matches.length }}
          {{ matches.length === 1 ? 'track matches' : 'tracks match' }}.
        </p>
        <p v-if="!matches.length">No tracks match these rules.</p>
        <ol v-else>
          <li v-for="track in previewTracks" :key="track.id">
            {{ track.title }}
          </li>
        </ol>
        <p v-if="matches.length > previewTracks.length">
          Showing the first {{ previewTracks.length }} tracks.
        </p>
      </template>
      <p
        v-else-if="
          !loading &&
          !catalogError &&
          needsReleaseDates &&
          !catalogHasReleaseDates
        "
      >
        Select Preview to load release dates.
      </p>
    </section>
  </form>
</template>

<style scoped>
.editor,
.stack {
  display: grid;
  gap: var(--default-space);
  min-width: 0;
}

.settings {
  display: flex;
  flex-wrap: wrap;
  gap: var(--default-space);
  align-items: flex-end;
}

input:not([type='checkbox']),
select,
textarea {
  max-width: 100%;
  padding: 0.35rem 0.5rem;
  color: inherit;
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-medium);
}

textarea {
  resize: vertical;
}

.validation {
  color: var(--error-color);
}
</style>
