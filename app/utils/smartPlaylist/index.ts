import type {
  SmartNumberCondition,
  SmartPlaylistEvaluationOptions,
  SmartPlaylistQuery,
  SmartPlaylistSort,
  SmartRule,
  SmartRuleCondition,
  SmartRuleGroup,
  SmartTextCondition,
  SmartTrackMetadata,
} from './types';

import { parseSmartDate, smartDateRange } from './dates';

type Match = boolean | undefined;

type SortField = Exclude<SmartPlaylistSort, { field: 'random' }>['field'];

export function evaluateSmartPlaylist<T extends SmartTrackMetadata>(
  tracks: readonly T[],
  { limit, rules, sort }: SmartPlaylistQuery,
  {
    now = new Date(),
    random = Math.random,
  }: SmartPlaylistEvaluationOptions = {},
): T[] {
  const matches = tracks.filter(
    (track) => evaluateSmartRule(rules, track, now) === true,
  );
  if (sort?.field === 'random') {
    for (let index = matches.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(random() * (index + 1));
      [matches[index], matches[randomIndex]] = [
        matches[randomIndex],
        matches[index],
      ];
    }
  } else if (sort) {
    const direction = sort.direction === 'asc' ? 1 : -1;
    const keyed = matches.map((track) => ({
      track,
      value: sortValue(track, sort.field),
    }));
    keyed.sort((left, right) => {
      if (left.value === undefined && right.value !== undefined) return 1;
      if (right.value === undefined && left.value !== undefined) return -1;
      const keyOrder =
        left.value === undefined || right.value === undefined
          ? 0
          : direction * compare(left.value, right.value);
      return keyOrder || compare(left.track.id, right.track.id);
    });
    return keyed.slice(0, limit).map(({ track }) => track);
  }
  return matches.slice(0, limit);
}

export function evaluateSmartRule(
  rule: SmartRule,
  track: SmartTrackMetadata,
  now = new Date(),
): Match {
  if (rule.type === 'group' && rule.rules.length === 0) return true;
  return evaluateRule(rule, track, now);
}

function compare(left: number | string, right: number | string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function evaluateRule(
  rule: SmartRule,
  track: SmartTrackMetadata,
  now: Date,
): Match {
  const result =
    rule.type === 'group'
      ? matchGroup(rule, track, now)
      : matchCondition(rule, track, now);
  return rule.negate && result !== undefined ? !result : result;
}

function matchCondition(
  condition: SmartRuleCondition,
  track: SmartTrackMetadata,
  now: Date,
): Match {
  switch (condition.field) {
    case 'addedAt':
    case 'lastPlayedAt':
    case 'releaseDate': {
      const date = parseSmartDate(track[condition.field]);
      const range = smartDateRange(condition, now);
      if (!date || !range) return;
      if (date[0] >= range[0] && date[1] <= range[1]) return true;
      if (date[1] < range[0] || date[0] > range[1]) return false;
      return;
    }
    case 'album':
    case 'artist':
    case 'format':
    case 'genre':
      return matchText(condition, track[condition.field]);
    case 'bitRate':
    case 'duration':
    case 'playCount':
    case 'rating':
    case 'year':
      return matchNumber(condition, track[condition.field]);
    case 'favorite':
      if (typeof track.favorite === 'boolean')
        return track.favorite === condition.value;
      return;
  }
}

function matchGroup(
  group: SmartRuleGroup,
  track: SmartTrackMetadata,
  now: Date,
): Match {
  if (!group.rules.length) return;

  const decisiveMatch = group.match === 'or';
  let hasUnknown = false;
  for (const rule of group.rules) {
    const result = evaluateRule(rule, track, now);
    if (result === decisiveMatch) return result;
    hasUnknown ||= result === undefined;
  }
  if (!hasUnknown) return !decisiveMatch;
}

function matchNumber(condition: SmartNumberCondition, value?: number): Match {
  if (value === undefined || !Number.isFinite(value)) return;

  switch (condition.operator) {
    case 'between':
      return value >= condition.value[0] && value <= condition.value[1];
    case 'eq':
      return value === condition.value;
    case 'gt':
      return value > condition.value;
    case 'gte':
      return value >= condition.value;
    case 'lt':
      return value < condition.value;
    case 'lte':
      return value <= condition.value;
    case 'ne':
      return value !== condition.value;
  }
}

function matchText(
  condition: SmartTextCondition,
  value?: readonly string[] | string,
): Match {
  const values = textValues(value);
  if (!values.length) return;

  const operand = condition.value.trim().toLowerCase();
  switch (condition.operator) {
    case 'contains':
      return values.some((entry) => entry.includes(operand));
    case 'eq':
      return values.includes(operand);
    case 'ne':
      return !values.includes(operand);
    case 'notContains':
      return !values.some((entry) => entry.includes(operand));
  }
}

function sortValue(
  track: SmartTrackMetadata,
  field: SortField,
): number | string | undefined {
  switch (field) {
    case 'addedAt':
      return parseSmartDate(track.addedAt)?.[0];
    case 'artist':
    case 'title':
      return textValues(track[field])[0];
    case 'playCount':
      return Number.isFinite(track.playCount) ? track.playCount : undefined;
  }
}

function textValues(value?: readonly string[] | string): string[] {
  const values = typeof value === 'string' ? [value] : (value ?? []);
  return values.map((entry) => entry.trim().toLowerCase()).filter(Boolean);
}
