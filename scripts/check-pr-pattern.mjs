import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The rule is the one images / sign enforces: kore eval, at the platform commit the kore pin names.
// The pull request check squashes the pull request's commits the way the repository merges them
// (COMMIT_MESSAGES), then evaluates that squash, so the trailers it reads are the ones main will hold.

const IDENTITY_FLAG = 'app-eval-identity-source';
const OVERLAY = join('infra', 'environments', 'vps', 'environment.yaml');
const CLI = join('tools', 'kore', 'dist', 'src', 'cli', 'cli.js');
// kore eval attests the image it is given. This check builds no image, so it passes a digest of
// zeros only to satisfy the eval's shape. The attestations of the report are never read.
const NO_IMAGE_DIGEST = `sha256:${'0'.repeat(64)}`;
const AUTHOR = {
  GIT_AUTHOR_NAME: 'pull request check',
  GIT_AUTHOR_EMAIL: 'pull-request-check@localhost',
  GIT_COMMITTER_NAME: 'pull request check',
  GIT_COMMITTER_EMAIL: 'pull-request-check@localhost',
};

export function squashMessage({ title, bodies }) {
  const kept = bodies.map((body) => body.trim()).filter((body) => body !== '');
  return `${title.trim()}\n\n${kept.join('\n\n')}\n`;
}

export function identitySourceOn(overlayText) {
  let overlay;
  try {
    overlay = JSON.parse(overlayText);
  } catch {
    throw new Error(`${OVERLAY} of the kore checkout is not JSON, so the identity-source flag cannot be read; check the kore pin in .github/workflows/check.yml`);
  }
  const value = overlay?.features?.[IDENTITY_FLAG];
  if (typeof value !== 'boolean') {
    throw new Error(`features.${IDENTITY_FLAG} in ${OVERLAY} of the kore checkout must be a JSON boolean, true or false; set it on main in corekraft/kore, then move the kore pin in .github/workflows/check.yml to that commit`);
  }
  return value;
}

function git(args, { cwd, input, env } = {}) {
  const result = spawnSync('git', args, { cwd, input, env: { ...process.env, ...env }, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function requireEnv(name) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set; the pull request check reads PR_BASE_SHA, PR_HEAD_SHA, PR_TITLE and KORE_DIR from scripts/check.sh in a pull request`);
  }
  return value;
}

function bodiesBetween(app, base, head) {
  return git(['log', '--reverse', '--format=%B%x00', `${base}..${head}`], { cwd: app })
    .split('\0')
    .filter((body) => body.trim() !== '');
}

function evalSquash({ app, kore, base, head, title, identity }) {
  const squash = git(['commit-tree', `${head}^{tree}`, '-p', base], {
    cwd: app,
    input: squashMessage({ title, bodies: bodiesBetween(app, base, head) }),
    env: AUTHOR,
  }).trim();
  const version = git(['show', `${head}:VERSION`], { cwd: app }).trim();
  const scratch = mkdtempSync(join(tmpdir(), 'pr-pattern-'));
  const worktree = join(scratch, 'squash');
  git(['worktree', 'add', '--detach', worktree, squash], { cwd: app });
  try {
    const result = spawnSync(process.execPath, [
      join(kore, CLI),
      'eval',
      worktree,
      '--base',
      base,
      '--version',
      `${version}+${head.slice(0, 12)}`,
      '--digest',
      NO_IMAGE_DIGEST,
      '--today',
      new Date().toISOString().slice(0, 10),
      ...(identity ? ['--identity-source'] : []),
    ], { cwd: kore, encoding: 'utf8', env: { ...process.env, KORE_ROOT: kore } });
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new Error(`kore eval printed no report, so nothing is checked: ${result.stderr.trim()}`);
    }
  } finally {
    git(['worktree', 'remove', '--force', worktree], { cwd: app });
    rmSync(scratch, { recursive: true, force: true });
  }
}

function main() {
  const app = process.cwd();
  const kore = requireEnv('KORE_DIR');
  const base = requireEnv('PR_BASE_SHA');
  const head = requireEnv('PR_HEAD_SHA');
  const title = requireEnv('PR_TITLE');
  const identity = identitySourceOn(readFileSync(join(kore, OVERLAY), 'utf8'));
  const report = evalSquash({ app, kore, base, head, title, identity });
  if (report.verdict !== 'pass') {
    for (const failure of report.failures) {
      console.error(`pull request check: ${failure}`);
    }
    return 1;
  }
  console.log(`pull request check: kore eval passed on the squash of the pull request, identity source ${identity ? 'on' : 'off'}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`pull request check: ${error.message}`);
    process.exitCode = 1;
  }
}
