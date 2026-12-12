import type {
  SmartRule,
  SmartRuleCondition,
} from '@/utils/smartPlaylist/types';

import {
  SMART_DATE_FIELDS,
  SMART_NUMBER_FIELDS,
  SMART_NUMBER_OPERATORS,
  SMART_TEXT_OPERATORS,
} from '@/utils/smartPlaylist/types';

export const RULE_FIELD_LABELS: Record<SmartRuleCondition['field'], string> = {
  addedAt: 'Date added',
  album: 'Album',
  artist: 'Artist',
  bitRate: 'Bitrate (kbps)',
  duration: 'Duration (seconds)',
  favorite: 'Favorite',
  format: 'File format',
  genre: 'Genre',
  lastPlayedAt: 'Last played',
  playCount: 'Play count',
  rating: 'Rating',
  releaseDate: 'Release date',
  year: 'Year',
};

export const RULE_OPERATOR_LABELS: Record<
  SmartRuleCondition['operator'],
  string
> = {
  after: 'Is after',
  before: 'Is before',
  between: 'Is between',
  contains: 'Contains',
  eq: 'Equals',
  gt: 'Is greater than',
  gte: 'Is at least',
  inLast: 'Is in the last',
  lt: 'Is less than',
  lte: 'Is at most',
  ne: 'Does not equal',
  notContains: 'Does not contain',
  olderThan: 'Is older than',
};

export function draftCondition(
  field: SmartRuleCondition['field'] = 'artist',
  operator = operatorsFor(field)[0],
  negate?: boolean,
): SmartRuleCondition {
  let value: SmartRuleCondition['value'] = isNumericField(field) ? 0 : '';
  if (field === 'favorite') value = true;
  if (operator === 'inLast' || operator === 'olderThan')
    value = { amount: 7, unit: 'days' };
  if (operator === 'between') value = isNumericField(field) ? [0, 0] : ['', ''];
  return {
    field,
    negate,
    operator,
    type: 'condition',
    value,
  } as SmartRuleCondition;
}

export function isNumericField(field: SmartRuleCondition['field']): boolean {
  return (SMART_NUMBER_FIELDS as readonly string[]).includes(field);
}

export function operatorsFor(
  field: SmartRuleCondition['field'],
): readonly SmartRuleCondition['operator'][] {
  if (field === 'favorite') return ['eq'];
  if ((SMART_NUMBER_FIELDS as readonly string[]).includes(field))
    return [...SMART_NUMBER_OPERATORS, 'between'];
  if ((SMART_DATE_FIELDS as readonly string[]).includes(field))
    return ['after', 'before', 'between', 'inLast', 'olderThan'];
  return SMART_TEXT_OPERATORS;
}

export function ruleFields(rule: SmartRule): SmartRuleCondition['field'][] {
  return rule.type === 'condition'
    ? [rule.field]
    : rule.rules.flatMap(ruleFields);
}
