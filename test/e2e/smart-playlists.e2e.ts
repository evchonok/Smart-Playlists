import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

interface ConditionInput {
  field: string;
  operator: string;
  unit?: string;
  value: string;
}

const consoleErrors: string[] = [];

async function addCondition(group: Locator, condition: ConditionInput) {
  await group
    .getByRole('button', { exact: true, name: 'Add condition' })
    .last()
    .click();
  await fillCondition(ruleRows(group).last(), condition);
}

async function fillCondition(
  row: Locator,
  { field, operator, unit, value }: ConditionInput,
) {
  await row
    .getByRole('combobox', { exact: true, name: 'Field' })
    .selectOption(field);
  await row
    .getByRole('combobox', { exact: true, name: 'Operator' })
    .selectOption(operator);
  if (unit) {
    await row.getByLabel('Amount', { exact: true }).fill(value);
    await row
      .getByRole('combobox', { exact: true, name: 'Unit' })
      .selectOption(unit);
  } else if (field === 'favorite') {
    await row
      .getByRole('combobox', { exact: true, name: 'Value' })
      .selectOption(value);
  } else {
    await row.getByLabel('Value', { exact: true }).fill(value);
  }
}

async function login(page: Page) {
  const { SP_NAVIDROME_PASSWORD, SP_NAVIDROME_URL, SP_NAVIDROME_USER } =
    process.env;
  if (!SP_NAVIDROME_URL || !SP_NAVIDROME_USER || !SP_NAVIDROME_PASSWORD) {
    throw new Error('Run node test/e2e/navidrome.mjs up first.');
  }
  await page.goto('/login');
  await page.getByPlaceholder('Enter your server URL').fill(SP_NAVIDROME_URL);
  await page.getByPlaceholder('Enter your username').fill(SP_NAVIDROME_USER);
  await page
    .getByPlaceholder('Enter your password')
    .fill(SP_NAVIDROME_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(
    page.getByRole('link', { name: 'Manage Smart Playlists' }),
  ).toBeVisible();
}

async function newPlaylist(page: Page, name: string) {
  await page.getByRole('button', { name: 'New Smart Playlist' }).click();
  const editor = page.getByRole('region', { name: 'New Smart Playlist' });
  await editor.getByLabel('Name', { exact: true }).fill(name);
  return editor;
}

async function preview(editor: Locator, titles: string[]) {
  await editor.getByRole('button', { exact: true, name: 'Preview' }).click();
  const result = editor.getByRole('region', { name: 'Playlist preview' });
  const count = titles.length;
  await expect(
    result.getByText(
      count === 1 ? '1 track matches.' : `${count} tracks match.`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(result.getByRole('listitem')).toHaveCount(count);
  for (const title of titles) {
    await expect(result.getByText(title, { exact: true })).toBeVisible();
  }
}

function ruleRows(group: Locator) {
  return group.locator('xpath=./ol/li');
}

test.beforeEach(({ page }) => {
  consoleErrors.length = 0;
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
});

test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

test('previews the five playlists from the specification using the live catalog', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Manage Smart Playlists' }).click();

  const examples: {
    conditions: ConditionInput[];
    name: string;
    titles: string[];
  }[] = [
    {
      conditions: [
        { field: 'addedAt', operator: 'inLast', unit: 'days', value: '7' },
      ],
      name: 'Recently added',
      titles: ['Fixture Rock', 'Fixture Long', 'Fixture Metal'],
    },
    {
      conditions: [
        { field: 'genre', operator: 'eq', value: 'Rock' },
        { field: 'favorite', operator: 'eq', value: 'true' },
      ],
      name: 'Favorite rock',
      titles: ['Fixture Rock'],
    },
    {
      conditions: [
        { field: 'playCount', operator: 'gte', value: '3' },
        {
          field: 'lastPlayedAt',
          operator: 'olderThan',
          unit: 'months',
          value: '1',
        },
      ],
      name: 'Forgotten hits',
      titles: ['Fixture Rock'],
    },
    {
      conditions: [
        { field: 'artist', operator: 'eq', value: 'Fixture Artist' },
        { field: 'year', operator: 'gt', value: '2020' },
      ],
      name: 'Artist releases',
      titles: ['Fixture Rock'],
    },
    {
      conditions: [{ field: 'duration', operator: 'gt', value: '600' }],
      name: 'Long tracks',
      titles: ['Fixture Long'],
    },
  ];

  for (const { conditions, name, titles } of examples) {
    const editor = await newPlaylist(page, name);
    const rules = editor.getByRole('group', { exact: true, name: 'Rules' });
    for (const condition of conditions) await addCondition(rules, condition);
    await preview(editor, titles);
    await editor.getByRole('button', { exact: true, name: 'Cancel' }).click();
  }
});

test('edits nested rules, persists, exports, imports, queues, plays and deletes a playlist', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Manage Smart Playlists' }).click();
  const editor = await newPlaylist(page, 'E2E rotation');
  const rules = editor.getByRole('group', { exact: true, name: 'Rules' });

  await rules.getByRole('button', { exact: true, name: 'Add group' }).click();
  const nested = rules.getByRole('group', { exact: true, name: 'Rule group' });
  await nested
    .getByRole('combobox', { exact: true, name: 'Match' })
    .selectOption('or');
  await fillCondition(ruleRows(nested).first(), {
    field: 'genre',
    operator: 'eq',
    value: 'Ambient',
  });
  await addCondition(nested, { field: 'genre', operator: 'eq', value: 'Jazz' });
  await addCondition(rules, {
    field: 'duration',
    operator: 'gt',
    value: '600',
  });
  await nested.evaluate((group) => {
    const handles = group.querySelectorAll('[title="Drag to reorder"]');
    if (handles.length !== 2) throw new Error('Expected two rule handles');
    const dataTransfer = new DataTransfer();
    handles[1].dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, dataTransfer }),
    );
    handles[0].dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
      }),
    );
    handles[0].dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
    );
  });
  await expect(
    ruleRows(nested).first().getByLabel('Value', { exact: true }),
  ).toHaveValue('Jazz');
  await preview(editor, ['Fixture Long']);

  await editor.getByRole('button', { name: 'Save playlist' }).click();
  await expect(
    page.getByRole('heading', { name: 'E2E rotation' }),
  ).toBeVisible();
  await expect(page.getByText('1 track in playlist.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 track in playlist.')).toBeVisible();

  await page.getByRole('button', { exact: true, name: 'Edit' }).click();
  await page.getByLabel('Description').fill('Edited on reload');
  await page.getByRole('button', { name: 'Save playlist' }).click();
  await expect(page.getByText('Edited on reload')).toBeVisible();

  const queueLink = page.getByRole('link', { exact: true, name: 'Queue' });
  const stream = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/rest/stream' &&
      [200, 206].includes(response.status()),
  );
  await page.getByRole('button', { name: 'Add to queue' }).click();
  await page.getByRole('link', { name: 'All smart playlists' }).click();
  await page.evaluate(() => {
    const source = [...document.querySelectorAll('a')].find(
      (item) => item.title === 'E2E rotation',
    );
    const target = document.querySelector('a[href="/queue"]')?.closest('li');
    if (!source || !target)
      throw new Error('Missing drag source or queue target');
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
      }),
    );
    target.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
    );
  });
  await queueLink.click();
  await expect(page.getByRole('heading', { name: 'Queue (2)' })).toBeVisible();
  await page.getByRole('link', { exact: true, name: 'E2E rotation' }).click();
  await page.getByRole('button', { exact: true, name: 'Play' }).click();
  await stream;
  await expect(
    page.getByRole('button', { name: 'Pause current track' }).last(),
  ).toBeVisible();

  await page.getByRole('link', { name: 'All smart playlists' }).click();
  const exportEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await exportEvent;
  const exportPath = await download.path();
  const exported = await readFile(exportPath);
  expect(exported.toString('utf8')).toContain('Edited on reload');

  await page
    .getByRole('link', { exact: true, name: 'E2E rotation' })
    .first()
    .click();
  await page.getByRole('button', { exact: true, name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete playlist' }).click();
  await expect(page.getByText('No smart playlists yet.')).toBeVisible();
  await page.getByLabel('Import JSON').setInputFiles({
    buffer: exported,
    mimeType: 'application/json',
    name: 'rotation.json',
  });
  await expect(page.getByText('Imported 1 playlist.')).toBeVisible();
  await page
    .getByRole('link', { exact: true, name: 'E2E rotation' })
    .first()
    .click();
  await expect(page.getByText('Edited on reload')).toBeVisible();

  await page.getByRole('button', { exact: true, name: 'Edit' }).click();
  await page
    .getByRole('group', { exact: true, name: 'Rule group' })
    .getByRole('combobox', { exact: true, name: 'Match' })
    .selectOption('and');
  await page.getByRole('button', { name: 'Save playlist' }).click();
  await expect(page.getByText('No tracks match these rules.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Add to queue' }),
  ).toBeDisabled();

  await page.getByRole('link', { exact: true, name: 'Playlists' }).click();
  await expect(
    page
      .getByRole('link', { exact: true, name: 'Fixture regular playlist' })
      .first(),
  ).toBeVisible();
  await page
    .getByRole('link', { exact: true, name: 'Fixture regular playlist' })
    .first()
    .click();
  await expect(
    page.getByText('Fixture Rock', { exact: true }).first(),
  ).toBeVisible();
});
