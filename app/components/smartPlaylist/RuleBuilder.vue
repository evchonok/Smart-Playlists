<script setup lang="ts">
import { IconGripVertical } from '@tabler/icons-vue';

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
    <div class="groupControls groupHeading">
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
            ><IconGripVertical class="gripIcon" :size="18"
          /></span>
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
  padding: var(--space-24);
  margin: 0;
  background: var(--track-background-color);
  border: 1px solid var(--border-color);
  box-shadow: var(--box-shadow-small);
}

.ruleGroup legend {
  padding: 0 var(--space-8);
  font-size: 1.15rem;
  font-weight: var(--font-weight-bold);
}

.ruleGroup .ruleGroup {
  background: var(--secondary-background-color);
  box-shadow: none;
}

.groupControls,
.ruleControls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-12);
  align-items: center;
}

.groupControls {
  padding-top: var(--space-12);
}

.groupHeading {
  padding: 0 0 var(--space-16);
}

.groupControls label {
  display: flex;
  gap: var(--space-8);
  align-items: center;
}

.groupControls select {
  min-height: 38px;
  padding: var(--space-8) var(--space-12);
  color: inherit;
  background: var(--secondary-background-color);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-small);
}

.rules {
  display: grid;
  gap: var(--space-12);
  padding: 0;
  list-style: none;
}

.rule {
  min-width: 0;
  padding: var(--space-12);
  background: var(--secondary-background-color);
  border-left: 2px solid var(--theme-color);
}

.ruleControls {
  justify-content: flex-end;
  margin-bottom: var(--space-8);
}

.dragHandle {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  margin-right: auto;
  color: var(--secondary-font-color);
  cursor: grab;
}

.gripIcon {
  pointer-events: none;
}
</style>
