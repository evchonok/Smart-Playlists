import type { SmartPlaylistValidationIssue } from './types';

import { parseSmartDate } from './dates';
import {
  SMART_DATE_FIELDS,
  SMART_NUMBER_FIELDS,
  SMART_NUMBER_OPERATORS,
  SMART_RELATIVE_DATE_UNITS,
  SMART_SORT_FIELDS,
  SMART_TEXT_FIELDS,
  SMART_TEXT_OPERATORS,
} from './types';

const MAX_GROUP_DEPTH = 16;

export function validateSmartPlaylistQuery(
  value: unknown,
): SmartPlaylistValidationIssue[] {
  if (!isRecord(value))
    return [{ message: 'Expected a playlist query.', path: '' }];

  const issues: SmartPlaylistValidationIssue[] = [];

  function validateRule(rule: unknown, path: string, depth: number) {
    if (
      !isRecord(rule) ||
      (rule.negate !== undefined && typeof rule.negate !== 'boolean')
    ) {
      issues.push({
        message: 'Expected a rule with an optional boolean negation.',
        path,
      });
      return;
    }

    if (rule.type === 'condition' && depth > 0) {
      if (!isValidCondition(rule)) {
        issues.push({
          message: 'Invalid field, operator, or condition value.',
          path,
        });
      }
      return;
    }

    if (
      rule.type !== 'group' ||
      (rule.match !== 'and' && rule.match !== 'or') ||
      !Array.isArray(rule.rules)
    ) {
      issues.push({ message: 'Expected an AND or OR group.', path });
      return;
    }

    if (depth > MAX_GROUP_DEPTH || (depth > 0 && rule.rules.length === 0)) {
      issues.push({
        message: 'Nested groups must be nonempty and at most 16 levels deep.',
        path,
      });
      return;
    }
    for (const [index, child] of rule.rules.entries()) {
      validateRule(child, `${path}.rules[${index}]`, depth + 1);
    }
  }

  validateRule(value.rules, 'rules', 0);
  if (value.limit !== undefined && !isPositiveInteger(value.limit)) {
    issues.push({ message: 'Expected a positive integer.', path: 'limit' });
  }
  const sort = value.sort;
  if (
    sort !== undefined &&
    (!isRecord(sort) ||
      (sort.field !== 'random' &&
        (!includes(SMART_SORT_FIELDS, sort.field) ||
          (sort.direction !== 'asc' && sort.direction !== 'desc'))))
  ) {
    issues.push({ message: 'Invalid sort field or direction.', path: 'sort' });
  }
  return issues;
}

function asDate(value: unknown) {
  return typeof value === 'string' ? parseSmartDate(value) : undefined;
}

function includes(options: readonly string[], value: unknown): boolean {
  return typeof value === 'string' && options.includes(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidCondition({
  field,
  operator,
  value,
}: Record<string, unknown>): boolean {
  if (includes(SMART_TEXT_FIELDS, field)) {
    return (
      includes(SMART_TEXT_OPERATORS, operator) &&
      typeof value === 'string' &&
      value.trim().length > 0
    );
  }
  if (includes(SMART_NUMBER_FIELDS, field)) {
    if (operator === 'between') {
      return (
        Array.isArray(value) &&
        value.length === 2 &&
        isFiniteNumber(value[0]) &&
        isFiniteNumber(value[1]) &&
        value[0] <= value[1]
      );
    }
    return includes(SMART_NUMBER_OPERATORS, operator) && isFiniteNumber(value);
  }
  if (field === 'favorite')
    return operator === 'eq' && typeof value === 'boolean';
  if (!includes(SMART_DATE_FIELDS, field)) return false;

  switch (operator) {
    case 'after':
    case 'before':
      return !!asDate(value);
    case 'between': {
      if (!Array.isArray(value) || value.length !== 2) return false;
      const start = asDate(value[0]);
      const end = asDate(value[1]);
      return !!start && !!end && start[0] <= end[1];
    }
    case 'inLast':
    case 'olderThan':
      return (
        isRecord(value) &&
        isPositiveInteger(value.amount) &&
        includes(SMART_RELATIVE_DATE_UNITS, value.unit)
      );
    default:
      return false;
  }
}
