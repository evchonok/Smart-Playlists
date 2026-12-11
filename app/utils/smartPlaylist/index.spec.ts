import type {
  SmartPlaylistQuery,
  SmartRule,
  SmartRuleGroup,
  SmartTrackMetadata,
} from './types';

import { evaluateSmartPlaylist, evaluateSmartRule } from './index';
import { validateSmartPlaylistQuery } from './validation';

const now = new Date('2026-03-31T12:00:00Z');

const library: SmartTrackMetadata[] = [
  {
    addedAt: '2026-03-24T12:00:00Z',
    artist: ['Guest', 'Fixture Artist'],
    duration: 601,
    favorite: true,
    genre: ['Rock', 'Metal'],
    id: 'hit',
    lastPlayedAt: '2026-02-28T11:59:59Z',
    playCount: 12,
    title: 'Forgotten Hit',
    year: 2023,
  },
  {
    addedAt: '2026-03-24T11:59:59Z',
    artist: 'Fixture Artist',
    duration: 600,
    favorite: false,
    genre: 'rock',
    id: 'recent-play',
    lastPlayedAt: '2026-02-28T12:00:00Z',
    playCount: 19,
    title: 'Recent Play',
    year: 2020,
  },
  {
    addedAt: '2026-04-01T00:00:00Z',
    genre: 'Rock',
    id: 'unknown',
    title: 'Unknown',
  },
];

type ConditionOptions<T> = T extends { type: 'condition' }
  ? Omit<T, 'type'>
  : never;

function condition(options: ConditionOptions<SmartRule>): SmartRule {
  return { ...options, type: 'condition' };
}

function group(
  rules: SmartRule[],
  match: SmartRuleGroup['match'] = 'and',
): SmartRuleGroup {
  return { match, rules, type: 'group' };
}

describe('evaluateSmartPlaylist', () => {
  it.each([
    [
      'Recently Added',
      group([
        condition({
          field: 'addedAt',
          operator: 'inLast',
          value: { amount: 7, unit: 'days' },
        }),
      ]),
    ],
    [
      'Favorite Rock',
      group([
        condition({ field: 'favorite', operator: 'eq', value: true }),
        condition({ field: 'genre', operator: 'eq', value: 'rOcK' }),
      ]),
    ],
    [
      'Forgotten Hits',
      group([
        condition({ field: 'playCount', operator: 'gte', value: 10 }),
        condition({
          field: 'lastPlayedAt',
          operator: 'olderThan',
          value: { amount: 1, unit: 'months' },
        }),
      ]),
    ],
    [
      'Artist Releases',
      group([
        condition({ field: 'artist', operator: 'eq', value: 'fixture artist' }),
        condition({ field: 'year', operator: 'gt', value: 2020 }),
      ]),
    ],
    [
      'Long Tracks',
      group([condition({ field: 'duration', operator: 'gt', value: 600 })]),
    ],
  ] as const)('builds the %s playlist', (_name, rules) => {
    expect(evaluateSmartPlaylist(library, { rules }, { now })).toEqual([
      library[0],
    ]);
  });

  it('filters before sorting and limiting, with unknown sort keys last', () => {
    const tracks = [
      library[0],
      { ...library[1], genre: 'Jazz' },
      library[2],
      { ...library[0], id: 'a', title: 'same-count track' },
      { genre: 'Rock', id: 'never', playCount: 0, title: 'Never Played' },
    ];
    const query: SmartPlaylistQuery = {
      limit: 3,
      rules: group([
        condition({ field: 'genre', operator: 'ne', value: 'Jazz' }),
      ]),
      sort: { direction: 'desc', field: 'playCount' },
    };

    expect(evaluateSmartPlaylist(tracks, query).map(({ id }) => id)).toEqual([
      'a',
      'hit',
      'never',
    ]);
    expect(
      evaluateSmartPlaylist(tracks, { ...query, limit: 4 }).at(-1)?.id,
    ).toBe('unknown');
    expect(tracks.map(({ id }) => id)).toEqual([
      'hit',
      'recent-play',
      'unknown',
      'a',
      'never',
    ]);
  });

  it('applies a reproducible shuffle before the limit without mutating input', () => {
    const query: SmartPlaylistQuery = {
      limit: 2,
      rules: group([]),
      sort: { field: 'random' },
    };

    expect(evaluateSmartPlaylist(library, query, { random: () => 0 })).toEqual([
      library[1],
      library[2],
    ]);
    expect(
      evaluateSmartPlaylist(library, query, { random: () => 0.99 }),
    ).toEqual(library.slice(0, 2));
  });

  it('returns an empty result for an empty library or unmatched rules', () => {
    expect(evaluateSmartPlaylist([], { rules: group([]) })).toEqual([]);
    expect(
      evaluateSmartPlaylist(library, {
        rules: group([
          condition({ field: 'rating', operator: 'eq', value: 5 }),
        ]),
      }),
    ).toEqual([]);
  });
});

describe('evaluateSmartRule', () => {
  const missingRating = condition({
    field: 'rating',
    operator: 'eq',
    value: 5,
  });
  const rock = condition({ field: 'genre', operator: 'eq', value: 'Rock' });
  const jazz = condition({ field: 'genre', operator: 'eq', value: 'Jazz' });

  it('uses decisive values for AND and OR and preserves unknown through NOT', () => {
    const track = library[0];

    expect(evaluateSmartRule(group([missingRating, jazz]), track)).toBe(false);
    expect(
      evaluateSmartRule(group([rock, missingRating]), track),
    ).toBeUndefined();
    expect(evaluateSmartRule(group([missingRating, rock], 'or'), track)).toBe(
      true,
    );
    expect(
      evaluateSmartRule(group([jazz, missingRating], 'or'), track),
    ).toBeUndefined();
    expect(
      evaluateSmartRule(
        { ...group([jazz, missingRating], 'or'), negate: true },
        track,
      ),
    ).toBeUndefined();
    expect(
      evaluateSmartRule(
        group([rock, { ...group([jazz]), negate: true }]),
        track,
      ),
    ).toBe(true);
  });

  it('distinguishes explicit zero and false from missing metadata', () => {
    const neverPlayed = condition({
      field: 'playCount',
      operator: 'eq',
      value: 0,
    });
    const notFavorite = condition({
      field: 'favorite',
      operator: 'eq',
      value: false,
    });
    const track = library[2];

    expect(evaluateSmartRule(neverPlayed, track)).toBeUndefined();
    expect(evaluateSmartRule(neverPlayed, { ...track, playCount: 0 })).toBe(
      true,
    );
    expect(evaluateSmartRule(notFavorite, track)).toBeUndefined();
    expect(evaluateSmartRule(notFavorite, { ...track, favorite: false })).toBe(
      true,
    );
  });

  it('negates the string comparison over the whole metadata list', () => {
    const rule = condition({
      field: 'artist',
      operator: 'notContains',
      value: 'ARTIST',
    });

    expect(evaluateSmartRule(rule, library[0])).toBe(false);
    expect(evaluateSmartRule(rule, { ...library[0], artist: ['Guest'] })).toBe(
      true,
    );
    expect(evaluateSmartRule(rule, library[2])).toBeUndefined();
  });

  it('uses inclusive numeric bounds for duration presets and treats NaN as missing', () => {
    const medium = condition({
      field: 'duration',
      operator: 'between',
      value: [180, 600],
    });

    expect(evaluateSmartRule(medium, { ...library[0], duration: 180 })).toBe(
      true,
    );
    expect(evaluateSmartRule(medium, library[1])).toBe(true);
    expect(evaluateSmartRule(medium, library[0])).toBe(false);
    expect(
      evaluateSmartRule(medium, { ...library[0], duration: Number.NaN }),
    ).toBeUndefined();
  });

  it.each([
    ['eq', 12, true],
    ['ne', 12, false],
    ['gt', 12, false],
    ['gte', 12, true],
    ['lt', 12, false],
    ['lte', 12, true],
  ] as const)('compares a play count using %s', (operator, value, expected) => {
    const rule = condition({ field: 'playCount', operator, value });

    expect(evaluateSmartRule(rule, library[0])).toBe(expected);
    expect(evaluateSmartRule(rule, library[2])).toBeUndefined();
  });

  it('uses exclusive boundaries for before and after calendar days', () => {
    const before = condition({
      field: 'releaseDate',
      operator: 'before',
      value: '2024-02-29',
    });
    const after = condition({
      field: 'releaseDate',
      operator: 'after',
      value: '2024-02-29',
    });
    const track = { ...library[0], releaseDate: '2024-02-29T12:00:00Z' };

    expect(evaluateSmartRule(before, track)).toBe(false);
    expect(evaluateSmartRule(after, track)).toBe(false);
    expect(
      evaluateSmartRule(before, { ...track, releaseDate: '2024-02-28' }),
    ).toBe(true);
    expect(
      evaluateSmartRule(after, { ...track, releaseDate: '2024-03-01' }),
    ).toBe(true);
  });

  it('counts weeks as seven days and accepts timestamps with explicit offsets', () => {
    const rule = condition({
      field: 'addedAt',
      operator: 'inLast',
      value: { amount: 1, unit: 'weeks' },
    });

    expect(
      evaluateSmartRule(
        rule,
        { ...library[0], addedAt: '2026-03-24T15:00:00+03:00' },
        now,
      ),
    ).toBe(true);
    expect(evaluateSmartRule(rule, library[1], now)).toBe(false);
  });

  it('handles a relative month cutoff earlier than JavaScript can represent', () => {
    const rule = condition({
      field: 'addedAt',
      operator: 'inLast',
      value: { amount: Number.MAX_SAFE_INTEGER, unit: 'months' },
    });

    expect(validateSmartPlaylistQuery({ rules: group([rule]) })).toEqual([]);
    expect(evaluateSmartRule(rule, library[0], now)).toBe(true);
    expect(evaluateSmartRule(rule, library[2], now)).toBe(false);
  });

  it('matches a partial date only when its whole interval satisfies the rule', () => {
    const rule = condition({
      field: 'releaseDate',
      operator: 'between',
      value: ['2024-02-01', '2024-02-29'],
    });

    expect(
      evaluateSmartRule(rule, { ...library[0], releaseDate: '2024-02' }),
    ).toBe(true);
    expect(
      evaluateSmartRule(rule, { ...library[0], releaseDate: '2024' }),
    ).toBeUndefined();
    expect(
      evaluateSmartRule(rule, { ...library[0], releaseDate: '2023-02' }),
    ).toBe(false);
    expect(
      evaluateSmartRule(rule, { ...library[0], releaseDate: '2023-02-29' }),
    ).toBeUndefined();
  });
});

describe('validateSmartPlaylistQuery', () => {
  it('accepts an empty root and valid ranges', () => {
    expect(validateSmartPlaylistQuery({ rules: group([]) })).toEqual([]);
    expect(
      validateSmartPlaylistQuery({
        limit: 3,
        rules: group([
          condition({
            field: 'duration',
            operator: 'between',
            value: [30, 60],
          }),
        ]),
        sort: { direction: 'asc', field: 'title' },
      }),
    ).toEqual([]);
  });

  it('rejects a rule tree beyond the nesting limit', () => {
    let rules = group([
      condition({ field: 'favorite', operator: 'eq', value: true }),
    ]);

    for (let depth = 0; depth < 17; depth += 1) {
      rules = group([rules]);
    }

    expect(validateSmartPlaylistQuery({ rules })).not.toHaveLength(0);
  });

  it.each([
    null,
    { rules: group([group([])]) },
    { limit: -1, rules: group([]) },
    { limit: 1.5, rules: group([]) },
    { rules: group([]), sort: { direction: 'desc', field: 'genre' } },
    {
      rules: group([
        condition({ field: 'duration', operator: 'between', value: [60, 30] }),
      ]),
    },
    {
      rules: {
        ...group([]),
        rules: [
          {
            field: 'favorite',
            operator: 'contains',
            type: 'condition',
            value: 'yes',
          },
        ],
      },
    },
    {
      rules: group([
        condition({
          field: 'releaseDate',
          operator: 'before',
          value: '2025-02-29',
        }),
      ]),
    },
    {
      rules: group([
        condition({
          field: 'addedAt',
          operator: 'inLast',
          value: { amount: 1.5, unit: 'weeks' },
        }),
      ]),
    },
  ])('rejects invalid input %#', (input) => {
    expect(validateSmartPlaylistQuery(input)).not.toHaveLength(0);
  });
});
