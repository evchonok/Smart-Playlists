<script setup lang="ts">
import type { SmartRuleCondition } from '@/utils/smartPlaylist/types';

import { SMART_RELATIVE_DATE_UNITS } from '@/utils/smartPlaylist/types';

import {
  draftCondition,
  isNumericField,
  operatorsFor,
  RULE_FIELD_LABELS,
  RULE_OPERATOR_LABELS,
} from './rules';

const rule = defineModel<SmartRuleCondition>({ required: true });

const numeric = computed(() => isNumericField(rule.value.field));
const fieldOptions = Object.keys(
  RULE_FIELD_LABELS,
) as SmartRuleCondition['field'][];
const presets = {
  duration: [
    { label: 'Short (under 3 min)', operator: 'lt', value: 180 },
    { label: 'Medium (3 to 10 min)', operator: 'between', value: [180, 600] },
    { label: 'Long (over 10 min)', operator: 'gt', value: 600 },
  ],
  playCount: [
    { label: 'Frequently played (10 or more)', operator: 'gte', value: 10 },
    { label: 'Rarely played (1 to 3)', operator: 'between', value: [1, 3] },
    { label: 'Never played', operator: 'eq', value: 0 },
  ],
} as const;
const availablePresets = computed(() => {
  const { field } = rule.value;
  return field === 'duration' || field === 'playCount' ? presets[field] : [];
});

function chooseField(event: Event) {
  const field = (event.target as HTMLSelectElement)
    .value as SmartRuleCondition['field'];
  rule.value = draftCondition(field, undefined, rule.value.negate);
}

function chooseOperator(event: Event) {
  const operator = (event.target as HTMLSelectElement)
    .value as SmartRuleCondition['operator'];
  rule.value = draftCondition(rule.value.field, operator, rule.value.negate);
}

function choosePreset(event: Event) {
  const input = event.target as HTMLSelectElement;
  if (!input.value) return;
  const preset = availablePresets.value[Number(input.value)];
  if (preset) {
    rule.value = {
      ...draftCondition(rule.value.field, preset.operator, rule.value.negate),
      value: preset.value,
    } as SmartRuleCondition;
  }
  input.value = '';
}

function setInput(event: Event, position?: number) {
  const target = event.target as HTMLInputElement;
  const value = numeric.value ? target.valueAsNumber : target.value;
  if (rule.value.operator === 'between' && position !== undefined) {
    const [first, second] = rule.value.value;
    setValue(
      (position === 0
        ? [value, second]
        : [first, value]) as SmartRuleCondition['value'],
    );
  } else {
    setValue(value);
  }
}

function setPeriod(event: Event) {
  if (rule.value.operator !== 'inLast' && rule.value.operator !== 'olderThan')
    return;
  const input = event.target as HTMLInputElement;
  setValue({ ...rule.value.value, amount: input.valueAsNumber });
}

function setUnit(event: Event) {
  if (rule.value.operator !== 'inLast' && rule.value.operator !== 'olderThan')
    return;
  const unit = (event.target as HTMLSelectElement)
    .value as (typeof SMART_RELATIVE_DATE_UNITS)[number];
  setValue({ ...rule.value.value, unit });
}

function setValue(value: SmartRuleCondition['value']) {
  rule.value = { ...rule.value, value } as SmartRuleCondition;
}
</script>

<template>
  <div class="condition">
    <label>
      Field
      <select :value="rule.field" @change="chooseField">
        <option v-for="field in fieldOptions" :key="field" :value="field">
          {{ RULE_FIELD_LABELS[field] }}
        </option>
      </select>
    </label>
    <label v-if="availablePresets.length">
      Preset
      <select value="" @change="choosePreset">
        <option value="">Choose a preset</option>
        <option
          v-for="(preset, index) in availablePresets"
          :key="preset.label"
          :value="index"
        >
          {{ preset.label }}
        </option>
      </select>
    </label>
    <label>
      Operator
      <select :value="rule.operator" @change="chooseOperator">
        <option
          v-for="operator in operatorsFor(rule.field)"
          :key="operator"
          :value="operator"
        >
          {{ RULE_OPERATOR_LABELS[operator] }}
        </option>
      </select>
    </label>
    <label v-if="rule.field === 'favorite'">
      Value
      <select
        :value="String(rule.value)"
        @change="
          setValue(($event.target as HTMLSelectElement).value === 'true')
        "
      >
        <option value="true">Favorited</option>
        <option value="false">Not favorited</option>
      </select>
    </label>
    <template
      v-else-if="rule.operator === 'inLast' || rule.operator === 'olderThan'"
    >
      <label>
        Amount
        <input
          min="1"
          step="1"
          type="number"
          :value="rule.value.amount"
          @input="setPeriod"
        />
      </label>
      <label>
        Unit
        <select :value="rule.value.unit" @change="setUnit">
          <option
            v-for="unit in SMART_RELATIVE_DATE_UNITS"
            :key="unit"
            :value="unit"
          >
            {{ unit }}
          </option>
        </select>
      </label>
    </template>
    <template v-else-if="rule.operator === 'between'">
      <label>
        From
        <input
          :placeholder="numeric ? undefined : 'YYYY-MM-DD'"
          :step="numeric ? 'any' : undefined"
          :type="numeric ? 'number' : 'text'"
          :value="rule.value[0]"
          @input="setInput($event, 0)"
        />
      </label>
      <label>
        To
        <input
          :placeholder="numeric ? undefined : 'YYYY-MM-DD'"
          :step="numeric ? 'any' : undefined"
          :type="numeric ? 'number' : 'text'"
          :value="rule.value[1]"
          @input="setInput($event, 1)"
        />
      </label>
    </template>
    <label v-else>
      Value
      <input
        :placeholder="
          rule.operator === 'before' || rule.operator === 'after'
            ? 'YYYY-MM-DD'
            : undefined
        "
        :step="numeric ? 'any' : undefined"
        :type="numeric ? 'number' : 'text'"
        :value="rule.value"
        @input="setInput($event)"
      />
    </label>
    <label class="negated">
      <input
        :checked="rule.negate"
        type="checkbox"
        @change="
          rule = {
            ...rule,
            negate: ($event.target as HTMLInputElement).checked,
          }
        "
      />
      Negate condition
    </label>
  </div>
</template>

<style scoped>
.condition {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--space-12);
  align-items: end;
}

label {
  display: grid;
  gap: var(--space-8);
  min-width: 0;
  color: var(--secondary-font-color);
}

input:not([type='checkbox']),
select {
  width: 100%;
  min-height: 40px;
  padding: var(--space-8) var(--space-12);
  color: var(--body-font-color);
  background: var(--background-color);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-small);
}

.negated {
  display: flex;
  gap: var(--space-8);
  align-items: center;
  min-height: 40px;
}
</style>
