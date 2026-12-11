import type { SmartDateCondition, SmartRelativeDate } from './types';

type DateInterval = readonly [start: number, end: number];

const DAY = 86_400_000;
const CALENDAR_DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

export function parseSmartDate(value?: string): DateInterval | undefined {
  if (typeof value !== 'string') return;

  const timestamp = TIMESTAMP.exec(value);
  const parts = timestamp ?? CALENDAR_DATE.exec(value);
  if (!parts) return;

  const [, yearPart, monthPart, dayPart] = parts;
  const year = Number(yearPart);
  const month = Number(monthPart ?? 1);
  const day = Number(dayPart ?? 1);
  if (year < 1 || month < 1 || month > 12 || day < 1) return;

  const start = utcDate(year, month, day);
  if (new Date(start).getUTCMonth() !== month - 1) return;

  if (timestamp) {
    const instant = Date.parse(value);
    if (Number.isFinite(instant)) return [instant, instant];
    return;
  }

  if (dayPart) return [start, start + DAY - 1];
  if (monthPart) return [start, utcDate(year, month + 1, 1) - 1];
  return [start, utcDate(year + 1, 1, 1) - 1];
}

export function smartDateRange(
  condition: SmartDateCondition,
  now: Date,
): DateInterval | undefined {
  switch (condition.operator) {
    case 'after': {
      const date = parseSmartDate(condition.value);
      if (date) return [date[1] + 1, Infinity];
      return;
    }
    case 'before': {
      const date = parseSmartDate(condition.value);
      if (date) return [-Infinity, date[0] - 1];
      return;
    }
    case 'between': {
      const from = parseSmartDate(condition.value[0]);
      const through = parseSmartDate(condition.value[1]);
      if (from && through) return [from[0], through[1]];
      return;
    }
    case 'inLast':
    case 'olderThan': {
      if (!Number.isFinite(now.getTime())) return;
      const cutoff = subtractPeriod(now, condition.value);
      if (condition.operator === 'inLast') return [cutoff, now.getTime()];
      return [-Infinity, cutoff - 1];
    }
  }
}

function subtractPeriod(
  now: Date,
  { amount, unit }: SmartRelativeDate,
): number {
  if (unit === 'days') return now.getTime() - amount * DAY;
  if (unit === 'weeks') return now.getTime() - amount * 7 * DAY;

  const date = new Date(now);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() - amount, 1);
  // Keep the UTC time and clamp the day to the end of the destination month.
  const lastDay = new Date(
    utcDate(date.getUTCFullYear(), date.getUTCMonth() + 2, 0),
  );
  const cutoff = date.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return Number.isNaN(cutoff) ? -Infinity : cutoff;
}

function utcDate(year: number, month: number, day: number): number {
  const date = new Date(0);
  return date.setUTCFullYear(year, month - 1, day);
}
