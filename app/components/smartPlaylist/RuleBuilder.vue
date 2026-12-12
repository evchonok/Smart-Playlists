<script setup lang="ts">
import type { SmartRule, SmartRuleGroup } from '@/utils/smartPlaylist/types';

import ButtonLink from '@/components/ui/ButtonLink.vue';

import RuleCondition from './RuleCondition.vue';
import { draftCondition } from './rules';

const { depth = 0 } = defineProps<{ depth?: number }>();
const group = defineModel<SmartRuleGroup>({ required: true });

const dragged = ref<number>();

function append(rule: SmartRule) {
  group.value = { ...group.value, rules: [...group.value.rules, rule] };
}

function dragOver(event: DragEvent) {
  if (dragged.value === undefined) return;
  event.preventDefault();
}

function drop(index: number) {
  if (dragged.value === undefined) return;
  move(dragged.value, index);
  dragged.value = undefined;
}

function move(from: number, to: number) {
  if (from === to || to < 0 || to >= group.value.rules.length) return;
  const rules = group.value.rules.slice();
  const [rule] = rules.splice(from, 1);
  rules.splice(to, 0, rule);
  group.value = { ...group.value, rules };
}

function replace(index: number, rule?: SmartRule) {
  const rules = group.value.rules.slice();
  rules.splice(index, 1, ...(rule ? [rule] : []));
  group.value = { ...group.value, rules };
}

function startDrag(index: number, event: DragEvent) {
  dragged.value = index;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', 'Smart Playlist rule');
  }
}
</script>

<template>
  <fieldset class="ruleGroup">
    <legend>{{ depth ? 'Rule group' : 'Rules' }}</legend>
    <div class="groupControls">
      <label>
        Match
        <select
          :value="group.match"
          @change="
            group = {
              ...group,
              match: ($event.target as HTMLSelectElement)
                .value as SmartRuleGroup['match'],
            }
          "
        >
          <option value="and">All conditions (AND)</option>
          <option value="or">Any condition (OR)</option>
        </select>
      </label>
      <label v-if="group.rules.length">
        <input
          :checked="group.negate"
          type="checkbox"
          @change="
            group = {
              ...group,
              negate: ($event.target as HTMLInputElement).checked,
            }
          "
        />
        Negate group
      </label>
    </div>
    <p v-if="!depth && !group.rules.length">No rules. All tracks match.</p>
    <ol class="rules">
      <li
        v-for="(rule, index) in group.rules"
        :key="index"
        class="rule"
        @dragover.stop="dragOver"
        @drop.stop="drop(index)"
      >
        <div class="ruleControls">
          <span
            aria-hidden="true"
            class="dragHandle"
            draggable="true"
            title="Drag to reorder"
            @dragend.stop="dragged = undefined"
            @dragstart.stop="startDrag(index, $event)"
            >⠿</span
          >
          <ButtonLink
            :disabled="index === 0"
            showText
            @click="move(index, index - 1)"
            >Move up</ButtonLink
          >
          <ButtonLink
            :disabled="index === group.rules.length - 1"
            showText
            @click="move(index, index + 1)"
            >Move down</ButtonLink
          >
          <ButtonLink showText @click="replace(index)"
            >Remove
            {{ rule.type === 'group' ? 'group' : 'condition' }}</ButtonLink
          >
        </div>
        <RuleBuilder
          v-if="rule.type === 'group'"
          :depth="depth + 1"
          :modelValue="rule"
          @update:modelValue="replace(index, $event)"
        />
        <RuleCondition
          v-else
          :modelValue="rule"
          @update:modelValue="replace(index, $event)"
        />
      </li>
    </ol>
    <div class="groupControls">
      <ButtonLink showText @click="append(draftCondition())"
        >Add condition</ButtonLink
      >
      <ButtonLink
        :disabled="depth >= 16"
        showText
        @click="
          append({ match: 'and', rules: [draftCondition()], type: 'group' })
        "
        >Add group</ButtonLink
      >
    </div>
  </fieldset>
</template>

<style scoped>
.ruleGroup {
  min-width: 0;
  padding: var(--default-space);
  margin: 0;
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-large);
}

.groupControls,
.ruleControls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--default-space);
  align-items: center;
}

.rules {
  display: grid;
  gap: var(--default-space);
  padding: 0;
  list-style: none;
}

.rule {
  min-width: 0;
  padding: 0 var(--default-space) var(--default-space);
  border-bottom: 1px solid var(--border-color);
}

.dragHandle {
  padding: 0.25rem;
  cursor: grab;
}
</style>
