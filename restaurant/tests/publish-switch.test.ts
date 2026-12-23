import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { decide, askedVersion } = require('../scripts/ci/publish-switch.cjs');

const text = (windows: string, tablet = 'no') =>
  `# windows: 9.9.9 in a remark does not count\nwindows: ${windows}\ntablet: ${tablet}\n`;
const push = {
  app: 'windows',
  event: 'push',
  ref: 'refs/heads/restaurant-pos',
  before: text('no'),
  after: text('1.0.0-test.1'),
  version: '1.0.0-test.1',
  commit: 'b'.repeat(40),
  live: null as null | { version: string; commit: string },
};
const publishes = (facts: object) => decide({ ...push, ...facts }).publish;

assert.equal(askedVersion(text('1.0.0'), 'windows'), '1.0.0', 'remarks are not read as a switch');
assert.throws(() => askedVersion('windows: 1.0.0\nwindows: no\n', 'windows'), /more than one/);

assert.equal(publishes({}), true, 'changing the line to the version in the code publishes');
assert.equal(publishes({ before: '' }), true, 'also when the file is new');
assert.equal(publishes({ after: push.before }), false, 'an ordinary push publishes nothing');
assert.equal(publishes({ before: push.after }), false, 'a line left as it was publishes nothing');
assert.equal(
  publishes({ before: push.after, after: text('1.0.0-test.1', '1.0.0-test.1') }),
  false,
  'asking for the tablet app does not publish Windows again',
);
assert.equal(publishes({ after: text('no') }), false, 'no means no');
assert.equal(publishes({ before: null }), false, 'an unknown earlier state publishes nothing');
assert.equal(publishes({ ref: 'refs/heads/rest-build' }), false, 'other branches never publish');
assert.equal(publishes({ ref: 'refs/heads/main' }), false, 'a push to main never publishes');
assert.equal(publishes({ event: 'pull_request' }), false);
assert.throws(() => publishes({ version: '1.0.0-test.2' }), /asks for windows 1\.0\.0-test\.1/);
assert.throws(() => publishes({ version: '1', after: text('1') }), /not a version/);

const byHand = { event: 'workflow_dispatch', before: null, after: text('no') };
assert.equal(publishes({ ...byHand, input: 'true' }), true, 'Run workflow with publish ticked');
assert.equal(publishes({ ...byHand, input: 'false' }), false);
assert.equal(publishes({ ...byHand, input: undefined }), false);
assert.throws(() => publishes({ ...byHand, input: 'true', ref: 'refs/heads/x' }), /not allowed/);

assert.throws(
  () => publishes({ live: { version: push.version, commit: 'a'.repeat(40) } }),
  /raise the version/,
  'one version is never two different downloads',
);
assert.equal(publishes({ live: { version: push.version, commit: push.commit } }), true, 'retry');
assert.equal(publishes({ live: { version: '1.0.0-test.0', commit: 'a'.repeat(40) } }), true);

const repo = path.resolve(__dirname, '../..');
for (const name of ['restaurant-windows.yml', 'android-restaurant.yml']) {
  const file = path.join(repo, '.github/workflows', name);
  if (!fs.existsSync(file)) continue;
  const workflow = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(workflow, /upload-artifact/, `${name}: the artifact storage is full`);
  assert.equal(
    (workflow.match(/publish-release\.sh/g) || []).length,
    1,
    `${name}: one publishing step`,
  );
  assert.match(workflow, /outputs\.publish == 'yes' && needs\.[\w-]+\.result == 'success'/);
}
const releaseScript = fs.readFileSync(
  path.join(__dirname, '../scripts/ci/publish-release.sh'),
  'utf8',
);
assert.match(releaseScript, /gh release create "\$release" --prerelease --latest=false/);
console.log('publish-switch tests passed');
