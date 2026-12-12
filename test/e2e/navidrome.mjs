import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const image = 'deluan/navidrome:0.65.0';
const container = 'smart-playlists-e2e-navidrome';
const label = 'smart-playlists.fixture=playwright';
const username = 'smart-playlists-e2e';
const envFile = fileURLToPath(
  new URL('../../.env.smart-playlists-e2e', import.meta.url),
);

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

function isManagedContainer() {
  const containers = docker(
    'ps',
    '-a',
    '--filter',
    `label=${label}`,
    '--format',
    '{{.Names}}',
  );
  return containers.split(/\r?\n/).includes(container);
}

async function poll(callback, description) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const result = await callback();
      if (result) return result;
    } catch {
      // The service may still be starting.
    }
    await setTimeout(300);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function rest(baseURL, password, endpoint, query = {}) {
  const salt = randomBytes(8).toString('hex');
  const token = createHash('md5')
    .update(password + salt)
    .digest('hex');
  const url = new URL(`/rest/${endpoint}`, baseURL);
  url.search = new URLSearchParams({
    c: 'smart-playlists-e2e',
    f: 'json',
    s: salt,
    t: token,
    u: username,
    v: '1.16.1',
    ...query,
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const data = (await response.json())['subsonic-response'];
  if (!response.ok || data?.status !== 'ok') {
    throw new Error(
      `Navidrome ${endpoint} failed (HTTP ${response.status}, code ${data?.error?.code ?? 'unknown'}).`,
    );
  }
  return data;
}

async function setup() {
  if (existsSync(envFile) || isManagedContainer()) {
    throw new Error(
      'The isolated fixture already exists. Run navidrome.mjs down before recreating it.',
    );
  }
  docker(
    'run',
    '-d',
    '--rm',
    '--name',
    container,
    '--label',
    label,
    '-p',
    '127.0.0.1::4533',
    '--tmpfs',
    '/data',
    '--tmpfs',
    '/music',
    image,
  );
  try {
    const port = docker('port', container, '4533/tcp').split(':').at(-1);
    if (!/^\d+$/.test(port ?? ''))
      throw new Error('Docker did not publish the fixture port.');
    const baseURL = `http://127.0.0.1:${port}`;
    const password = randomBytes(24).toString('hex');
    await poll(
      async () =>
        (await fetch(baseURL, { signal: AbortSignal.timeout(1000) })).ok,
      'Navidrome',
    );
    const admin = await fetch(new URL('/auth/createAdmin', baseURL), {
      body: JSON.stringify({ password, username }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
      signal: AbortSignal.timeout(5000),
    });
    if (!admin.ok)
      throw new Error(
        `Could not create fixture administrator (HTTP ${admin.status}).`,
      );

    writeTrack({
      album: 'Fixture New',
      artist: 'Fixture Artist',
      codec: 'libmp3lame',
      duration: 18,
      file: 'rock.mp3',
      frequency: 440,
      genre: 'Rock',
      title: 'Fixture Rock',
      year: '2023-02-05',
    });
    writeTrack({
      album: 'Fixture Archive',
      artist: 'Fixture Artist',
      codec: 'flac',
      duration: 610,
      file: 'long.flac',
      frequency: 330,
      genre: 'Ambient',
      title: 'Fixture Long',
      year: '2018-06-03',
    });
    writeTrack({
      album: 'Fixture Guest Album',
      artist: 'Fixture Guest',
      codec: 'aac',
      duration: 45,
      file: 'metal.m4a',
      frequency: 550,
      genre: 'Metal',
      title: 'Fixture Metal',
      year: '2021-08-12',
    });

    execFileSync(
      'docker',
      ['exec', '-i', container, 'tee', '/music/fixture-native.nsp'],
      {
        input: JSON.stringify({
          all: [{ is: { genre: 'Rock' } }],
          name: 'Fixture native smart playlist',
        }),
        stdio: ['pipe', 'ignore', 'pipe'],
      },
    );

    const call = (endpoint, query) => rest(baseURL, password, endpoint, query);
    await call('startScan', { fullScan: 'true' });
    const songs = await poll(async () => {
      if ((await call('getScanStatus')).scanStatus?.scanning !== false) return;
      const entries = (
        await call('search3', {
          albumCount: '0',
          artistCount: '0',
          query: '',
          songCount: '10',
        })
      ).searchResult3?.song;
      if (entries?.length === 3) return entries;
    }, 'three indexed audio fixtures');

    const rock = songs.find(({ title }) => title === 'Fixture Rock');
    if (!rock) throw new Error('The Fixture Rock track is missing.');
    await call('star', { id: rock.id });
    await call('setRating', { id: rock.id, rating: '4' });
    for (const daysAgo of [47, 46, 45]) {
      await call('scrobble', {
        id: rock.id,
        submission: 'true',
        time: String(Date.now() - daysAgo * 86_400_000),
      });
    }
    await poll(async () => {
      const { song } = await call('getSong', { id: rock.id });
      return song?.playCount === 3 && song.starred && song.userRating === 4;
    }, 'fixture play history and favorites');
    await call('createPlaylist', {
      name: 'Fixture regular playlist',
      songId: rock.id,
    });

    await poll(async () => {
      const { playlists } = await call('getPlaylists');
      const native = playlists?.playlist?.find(
        ({ name }) => name === 'Fixture native smart playlist',
      );
      if (!native) return;
      const { playlist } = await call('getPlaylist', { id: native.id });
      return (
        playlist?.readonly === true &&
        playlist.entry?.length === 1 &&
        playlist.entry[0].id === rock.id
      );
    }, 'read-only Subsonic result for Navidrome smart playlist');

    writeFileSync(
      envFile,
      `SP_NAVIDROME_URL=${baseURL}\nSP_NAVIDROME_USER=${username}\nSP_NAVIDROME_PASSWORD=${password}\n`,
      { flag: 'wx', mode: 0o600 },
    );
    process.stdout.write(
      `Three audio fixtures and a regular playlist are ready at ${baseURL}.\n`,
    );
  } catch (error) {
    if (isManagedContainer()) docker('stop', container);
    throw error;
  }
}

function writeTrack({
  album,
  artist,
  codec,
  duration,
  file,
  frequency,
  genre,
  title,
  year,
}) {
  const bitrate =
    codec === 'flac' ? [] : ['-b:a', codec === 'aac' ? '96k' : '128k'];
  docker(
    'exec',
    container,
    'ffmpeg',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${frequency}:sample_rate=44100`,
    '-t',
    String(duration),
    '-c:a',
    codec,
    ...bitrate,
    '-metadata',
    `title=${title}`,
    '-metadata',
    `artist=${artist}`,
    '-metadata',
    `album=${album}`,
    '-metadata',
    `genre=${genre}`,
    '-metadata',
    `date=${year}`,
    `/music/${file}`,
  );
}

if (process.argv[2] === 'up') {
  await setup();
} else if (process.argv[2] === 'down') {
  if (isManagedContainer()) docker('stop', container);
  if (
    existsSync(envFile) &&
    parseEnv(readFileSync(envFile, 'utf8')).SP_NAVIDROME_USER === username
  )
    unlinkSync(envFile);
} else {
  throw new Error('Run with up or down.');
}
