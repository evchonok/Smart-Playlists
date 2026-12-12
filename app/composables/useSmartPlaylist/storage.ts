import type {
  SmartPlaylistQuery,
  SmartRule,
  SmartRuleGroup,
} from '../../utils/smartPlaylist/types';

import { validateSmartPlaylistQuery } from '../../utils/smartPlaylist/validation';

export interface SmartPlaylist extends SmartPlaylistInput {
  id: string;
}

export interface SmartPlaylistInput {
  autoRefresh: boolean;
  description: string;
  name: string;
  query: SmartPlaylistQuery;
}

export const SMART_PLAYLIST_VERSION = 1;
export const MAX_SMART_PLAYLIST_IMPORT_BYTES = 1_048_576;
export const MAX_SMART_PLAYLIST_IMPORT_COUNT = 250;
export const MAX_SMART_PLAYLIST_IMPORT_RULES = 200;

export function getSmartPlaylistStorageKey(
  server: null | string | undefined,
  username: null | string | undefined,
): string | undefined {
  if (!server || !username) return;

  try {
    const url = new URL(server);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // URL.origin excludes credentials and normalizes the host and default port.
    const canonicalServer = url.origin + url.pathname.replace(/\/+$/, '');
    return `smart-playlists:v${SMART_PLAYLIST_VERSION}:${encodeURIComponent(canonicalServer)}:${encodeURIComponent(username)}`;
  } catch {
    return;
  }
}

export function parseSmartPlaylist(value: unknown): SmartPlaylist | undefined {
  if (!isRecord(value)) return;
  const { autoRefresh, description, id, name, query } = value;
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    typeof name !== 'string' ||
    !name.trim() ||
    typeof description !== 'string' ||
    typeof autoRefresh !== 'boolean' ||
    validateSmartPlaylistQuery(query).length
  ) {
    return;
  }

  // Rebuild the validated query so storage keeps only the rule contract.
  return {
    autoRefresh,
    description,
    id,
    name: name.trim(),
    query: copyQuery(query as SmartPlaylistQuery),
  };
}

export function readSmartPlaylistImport(raw: string): SmartPlaylist[] {
  checkTransferSize(raw);
  return readDocument(raw, true);
}

export function readSmartPlaylistStorage(raw: null | string): SmartPlaylist[] {
  if (raw === null) return [];
  return readDocument(raw);
}

export function writeSmartPlaylistDocument(
  playlists: readonly SmartPlaylist[],
): string {
  return JSON.stringify({ playlists, version: SMART_PLAYLIST_VERSION });
}

export function writeSmartPlaylistExport(
  playlists: readonly SmartPlaylist[],
): string {
  checkTransferCount(playlists.length);
  for (const playlist of playlists) checkTransferRules(playlist.query.rules);
  const document = writeSmartPlaylistDocument(playlists);
  checkTransferSize(document);
  return document;
}

function checkTransferCount(count: number) {
  if (count > MAX_SMART_PLAYLIST_IMPORT_COUNT) {
    throw new Error(
      `A smart playlist file may contain at most ${MAX_SMART_PLAYLIST_IMPORT_COUNT} smart playlists.`,
    );
  }
}

function checkTransferRules(root: SmartRule) {
  if (exceedsRuleLimit(root)) {
    throw new Error(
      `A transferred smart playlist may contain at most ${MAX_SMART_PLAYLIST_IMPORT_RULES} rule nodes.`,
    );
  }
}

function checkTransferSize(raw: string) {
  if (
    typeof raw !== 'string' ||
    raw.length > MAX_SMART_PLAYLIST_IMPORT_BYTES ||
    new TextEncoder().encode(raw).byteLength > MAX_SMART_PLAYLIST_IMPORT_BYTES
  ) {
    throw new Error('A smart playlist file must be text no larger than 1 MiB.');
  }
}

function copyGroup(group: SmartRuleGroup): SmartRuleGroup {
  return {
    match: group.match,
    negate: group.negate || undefined,
    rules: group.rules.map(copyRule),
    type: 'group',
  };
}

function copyQuery(query: SmartPlaylistQuery): SmartPlaylistQuery {
  const { limit, rules, sort } = query;
  return {
    limit,
    rules: copyGroup(rules),
    sort:
      sort?.field === 'random'
        ? { field: 'random' }
        : sort && { direction: sort.direction, field: sort.field },
  };
}

function copyRule(rule: SmartRule): SmartRule {
  if (rule.type === 'group') return copyGroup(rule);

  const { field, negate, operator, value } = rule;
  return {
    field,
    negate: negate || undefined,
    operator,
    type: 'condition',
    value:
      operator === 'between'
        ? [value[0], value[1]]
        : operator === 'inLast' || operator === 'olderThan'
          ? { amount: value.amount, unit: value.unit }
          : value,
  } as SmartRule;
}

function exceedsRuleLimit(root: SmartRule): boolean {
  let remaining = MAX_SMART_PLAYLIST_IMPORT_RULES;
  function exceeds(rule: SmartRule): boolean {
    remaining--;
    return remaining < 0 || (rule.type === 'group' && rule.rules.some(exceeds));
  }
  return exceeds(root);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readDocument(raw: string, isImport = false): SmartPlaylist[] {
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch {
    throw new Error('The smart playlist document is not valid JSON.');
  }
  if (
    !isRecord(document) ||
    document.version !== SMART_PLAYLIST_VERSION ||
    !Array.isArray(document.playlists)
  ) {
    throw new Error('Unsupported or invalid smart playlist document.');
  }
  if (isImport) checkTransferCount(document.playlists.length);

  const seen = new Set<string>();
  return document.playlists.map((value: unknown) => {
    const playlist = parseSmartPlaylist(value);
    if (!playlist || seen.has(playlist.id)) {
      throw new Error('Invalid or duplicate smart playlist configuration.');
    }
    if (isImport) checkTransferRules(playlist.query.rules);
    seen.add(playlist.id);
    return playlist;
  });
}
