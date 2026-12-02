import { appendFile, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const packageName = 'com.trivedipos.pdfstudio';
const repoName = 'atrivedi85/storepos-updates';
const api = 'https://androidpublisher.googleapis.com';
const editPath = '/androidpublisher/v3/applications/' + packageName + '/edits';

export function checkPlan(plan) {
  if (!Number.isSafeInteger(plan?.runId) || plan.runId < 1 ||
      !/^[a-f0-9]{40}$/.test(plan.candidateCommit ?? '') ||
      !Number.isSafeInteger(plan.versionCode) || plan.versionCode < 1 || plan.versionCode > 2_100_000_000 ||
      typeof plan.notes !== 'string' || !plan.notes.trim() || plan.notes.length > 500) {
    throw new Error('Provide an approved runId, 40-character candidateCommit, versionCode, and up to 500 characters of release notes.');
  }
  return plan;
}

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const raw = data.error?.message || data.message;
    const message = typeof raw === 'string' ? raw.replace(/[\r\n]+/g, ' ').slice(0, 400) : '';
    throw new Error('Remote request failed (' + response.status + ')' + (message ? ' ' + message : ''));
  }
  return data;
}

export async function verifyBuild(plan, head, github) {
  const run = await github('/actions/runs/' + plan.runId);
  if (run.head_sha !== plan.candidateCommit || run.head_repository?.full_name !== repoName ||
      run.path !== '.github/workflows/android-pdfstudio.yml' || run.conclusion !== 'success') {
    throw new Error('The selected run must be a successful PdfStudio Android build for the approved commit.');
  }
  const compare = await github('/compare/' + plan.candidateCommit + '...' + head);
  if (!['ahead', 'identical'].includes(compare.status)) throw new Error('Merge the approved build commit into main before publishing.');
  const artifacts = await github('/actions/runs/' + plan.runId + '/artifacts?name=PdfStudio-Play-candidate');
  const ready = artifacts.artifacts?.filter(x => x.name === 'PdfStudio-Play-candidate' && !x.expired) ?? [];
  if (ready.length !== 1) throw new Error('A single unexpired signed Play candidate must be available from that build.');
}

export async function publish(plan, bundle, accessToken, send = fetch) {
  if (!accessToken) throw new Error('Connect the Play Publisher service account before uploading.');
  const request = async (path, method = 'GET', body, type = 'application/json') => readJson(await send(api + path, {
    method,
    headers: { authorization: 'Bearer ' + accessToken, ...(body === undefined ? {} : { 'content-type': type }) },
    body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(120_000),
  }));

  const edit = await request(editPath, 'POST', {});
  if (typeof edit.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(edit.id)) throw new Error('Play did not return an edit ID.');
  const path = editPath + '/' + edit.id;
  const track = await request(path + '/tracks/production');
  const releases = track.releases ?? [];
  if (releases.some(release => release.status !== 'completed')) {
    throw new Error('The production track has a draft or staged release. Resolve it in Play Console first.');
  }
  const existing = releases.flatMap(release => release.versionCodes ?? []).map(Number);
  if (existing.some(code => code >= plan.versionCode)) {
    throw new Error('The approved version code must be newer than the live production version.');
  }
  const uploaded = await request('/upload' + path + '/bundles?uploadType=media', 'POST', bundle, 'application/octet-stream');
  if (Number(uploaded.versionCode) !== plan.versionCode) throw new Error('The bundle version code differs from the approved release.');
  await request(path + '/tracks/production', 'PUT', {
    track: 'production',
    releases: [{ status: 'completed', versionCodes: [String(plan.versionCode)], releaseNotes: [{ language: 'en-US', text: plan.notes }] }],
  });
  await request(path + ':validate', 'POST');
  await request(path + ':commit', 'POST');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , mode, filename, bundle] = process.argv;
    const plan = checkPlan(JSON.parse(await readFile(filename, 'utf8')));
    if (mode === 'verify') {
      if (process.env.GITHUB_REPOSITORY !== repoName || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? '')) {
        throw new Error('Run this check from the PdfStudio publishing workflow.');
      }
      const github = async suffix => readJson(await fetch('https://api.github.com/repos/' + repoName + suffix, {
        headers: { authorization: 'Bearer ' + process.env.GH_TOKEN, accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30_000),
      }));
      await verifyBuild(plan, process.env.GITHUB_SHA, github);
      await appendFile(process.env.GITHUB_OUTPUT, 'run_id=' + plan.runId + '\n');
      console.log('Verified Android build ' + plan.runId + ' at ' + plan.candidateCommit + '.');
    } else if (mode === 'upload') {
      await publish(plan, await readFile(bundle), process.env.PLAY_ACCESS_TOKEN);
      console.log('Submitted PdfStudio version code ' + plan.versionCode + ' to Google Play production. Check Play Console for review and rollout status.');
    } else throw new Error('Choose verify or upload.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
