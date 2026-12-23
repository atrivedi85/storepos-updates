#!/usr/bin/env node
'use strict';

/*
 * Decides whether a GitHub run may put Restaurant Desk on the releases page.
 * Two ways to ask, both on purpose:
 *   - "Run workflow" with publish = true (GitHub offers that button only for workflows on main), or
 *   - a push to restaurant-pos that changes this app's line in restaurant/PUBLISH.txt.
 * Usage in the workflows: node scripts/ci/publish-switch.cjs windows|tablet
 * Prints the reason and writes `publish` and `version` to GITHUB_OUTPUT.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BRANCHES = ['refs/heads/restaurant-pos', 'refs/heads/main'];
const VERSION = /^\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/;

/** The version asked for in PUBLISH.txt, or 'no'. */
function askedVersion(text, app) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith(`${app}:`));
  if (lines.length > 1) throw new Error(`PUBLISH.txt has more than one "${app}:" line`);
  return lines.length ? lines[0].slice(app.length + 1).trim() || 'no' : 'no';
}

/** `before` is PUBLISH.txt before the push, or null when it could not be read. */
function decide({ app, event, input, ref, before, after, version, commit, live }) {
  const no = (reason) => ({ publish: false, reason });
  if (event === 'workflow_dispatch') {
    if (String(input) !== 'true') return no('started by hand without publish');
    if (!BRANCHES.includes(ref)) throw new Error(`Publishing from ${ref} is not allowed`);
  } else if (event === 'push') {
    if (ref !== BRANCHES[0]) return no('not the branch restaurant-pos');
    if (before === null)
      return no('the state before this push is unknown, so nothing is published');
    const asked = askedVersion(after, app);
    if (asked === 'no' || asked === askedVersion(before, app)) {
      return no(`PUBLISH.txt does not ask for a new ${app} download`);
    }
    if (asked !== version) {
      throw new Error(`PUBLISH.txt asks for ${app} ${asked}, but the code is version ${version}`);
    }
  } else return no(`${event} never publishes`);
  if (!VERSION.test(version)) throw new Error(`"${version}" is not a version like 1.0.0-test.1`);
  if (live && live.version === version && live.commit !== commit) {
    throw new Error(
      `${app} ${version} is already published from another commit: raise the version`,
    );
  }
  return {
    publish: true,
    reason: `${app} ${version} will be published when all checks have passed`,
  };
}

const APPS = {
  windows: {
    release: 'restaurant-windows-latest',
    info: 'restaurant-windows.json',
    version: (repo) =>
      JSON.parse(fs.readFileSync(path.join(repo, 'restaurant/package.json'), 'utf8')).version,
  },
  tablet: {
    release: 'restaurant-tablet-latest',
    info: 'restaurant-tablet.json',
    version: (repo) =>
      fs.readFileSync(path.join(repo, 'android-restaurant/version.txt'), 'utf8').trim(),
  },
};

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function readBefore(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha || '') || /^0+$/.test(sha)) return null;
  try {
    run('git', ['fetch', '--no-tags', '--depth=1', 'origin', sha]);
    const listed = run('git', [
      'ls-tree',
      '--name-only',
      '--full-tree',
      sha,
      'restaurant/PUBLISH.txt',
    ]);
    return listed.trim() ? run('git', ['show', `${sha}:restaurant/PUBLISH.txt`]) : '';
  } catch {
    return null;
  }
}

/** What is on the releases page now, or null when there is nothing yet. */
function readLive({ release, info }) {
  try {
    return JSON.parse(
      run('gh', ['release', 'download', release, '--pattern', info, '--output', '-']),
    );
  } catch (error) {
    if (/release not found|no assets match/i.test(String(error.stderr || ''))) return null;
    throw new Error(
      `Could not read the release ${release}: ${String(error.stderr || error.message).trim()}`,
    );
  }
}

function main() {
  const app = process.argv[2];
  const settings = APPS[app];
  if (!settings) throw new Error('Say which app: windows or tablet');
  const repo = path.resolve(__dirname, '../../..');
  const facts = {
    app,
    event: process.env.GITHUB_EVENT_NAME,
    input: process.env.PUBLISH_INPUT,
    ref: process.env.GITHUB_REF,
    before: process.env.GITHUB_EVENT_NAME === 'push' ? readBefore(process.env.PUSH_BEFORE) : null,
    after: fs.readFileSync(path.join(repo, 'restaurant/PUBLISH.txt'), 'utf8'),
    version: settings.version(repo),
    commit: process.env.GITHUB_SHA,
    live: null,
  };
  let result = decide(facts);
  if (result.publish) result = decide({ ...facts, live: readLive(settings) });
  console.log(`${result.publish ? '::notice::' : ''}${result.reason}`);
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT || '/dev/stdout',
    `publish=${result.publish ? 'yes' : 'no'}\nversion=${facts.version}\n`,
  );
}

module.exports = { askedVersion, decide };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
