export const SMART_TEXT_FIELDS = [
  'album',
  'artist',
  'format',
  'genre',
] as const;
export const SMART_NUMBER_FIELDS = [
  'bitRate',
  'duration',
  'playCount',
  'rating',
  'year',
] as const;
export const SMART_DATE_FIELDS = [
  'addedAt',
  'lastPlayedAt',
  'releaseDate',
] as const;

export const SMART_TEXT_OPERATORS = [
  'contains',
  'eq',
  'ne',
  'notContains',
] as const;
export const SMART_NUMBER_OPERATORS = [
  'eq',
  'gt',
  'gte',
  'lt',
  'lte',
  'ne',
] as const;
export const SMART_SORT_FIELDS = [
  'addedAt',
  'artist',
  'playCount',
  'title',
] as const;
export const SMART_RELATIVE_DATE_UNITS = ['days', 'months', 'weeks'] as const;

export type SmartBooleanCondition = {
  field: 'favorite';
  operator: 'eq';
  value: boolean;
} & Condition;
export type SmartDateCondition = { field: SmartDateField } & (
  | { operator: 'after' | 'before'; value: string }
  | { operator: 'between'; value: readonly [string, string] }
  | { operator: 'inLast' | 'olderThan'; value: SmartRelativeDate }
) &
  Condition;
export type SmartDateField = (typeof SMART_DATE_FIELDS)[number];

export type SmartNumberCondition = { field: SmartNumberField } & (
  | { operator: 'between'; value: readonly [number, number] }
  | {
      operator: (typeof SMART_NUMBER_OPERATORS)[number];
      value: number;
    }
) &
  Condition;

export type SmartNumberField = (typeof SMART_NUMBER_FIELDS)[number];

export interface SmartPlaylistEvaluationOptions {
  now?: Date;
  random?: () => number;
}

export interface SmartPlaylistQuery {
  limit?: number;
  rules: SmartRuleGroup;
  sort?: SmartPlaylistSort;
}

export type SmartPlaylistSort =
  | { direction: 'asc' | 'desc'; field: (typeof SMART_SORT_FIELDS)[number] }
  | { field: 'random' };

export interface SmartPlaylistValidationIssue {
  message: string;
  path: string;
}

export interface SmartRelativeDate {
  amount: number;
  unit: (typeof SMART_RELATIVE_DATE_UNITS)[number];
}

export type SmartRule = SmartRuleCondition | SmartRuleGroup;

export type SmartRuleCondition =
  | SmartBooleanCondition
  | SmartDateCondition
  | SmartNumberCondition
  | SmartTextCondition;

export interface SmartRuleGroup {
  match: 'and' | 'or';
  negate?: boolean;
  rules: readonly SmartRule[];
  type: 'group';
}

export type SmartTextCondition = {
  field: SmartTextField;
  operator: (typeof SMART_TEXT_OPERATORS)[number];
  value: string;
} & Condition;

export type SmartTextField = (typeof SMART_TEXT_FIELDS)[number];

export interface SmartTrackMetadata {
  addedAt?: string;
  album?: string;
  artist?: readonly string[] | string;
  bitRate?: number;
  duration?: number;
  favorite?: boolean;
  format?: readonly string[] | string;
  genre?: readonly string[] | string;
  id: string;
  lastPlayedAt?: string;
  playCount?: number;
  rating?: number;
  releaseDate?: string;
  title: string;
  year?: number;
}

interface Condition {
  negate?: boolean;
  type: 'condition';
}
