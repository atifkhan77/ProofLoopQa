import { docker } from './docker';
import type { LogBuffer } from './log-buffer';

/** Default image, used when the repository's Playwright version is unknown or has no image. */
const IMAGE = process.env.PLAYWRIGHT_IMAGE || 'mcr.microsoft.com/playwright:v1.64.1-noble';
/** @playwright/test version matching IMAGE's browsers. */
const PLAYWRIGHT_VERSION = process.env.PLAYWRIGHT_VERSION || '1.64.1';
const IMAGE_REPOSITORY = 'mcr.microsoft.com/playwright';
/** Ubuntu flavours of the official images, newest first (older releases only have jammy/focal). */
const IMAGE_DISTROS = ['noble', 'jammy', 'focal'];
const PULL_TIMEOUT_MS = Number(process.env.IMAGE_PULL_TIMEOUT_MS) || 15 * 60_000;

export interface Runtime {
  image: string;
  /** @playwright/test version whose browsers the image contains. */
  version: string;
}

export const DEFAULT_RUNTIME: Runtime = { image: IMAGE, version: PLAYWRIGHT_VERSION };

const hasImage = async (image: string) => (await docker(['image', 'inspect', '--format', '{{.Id}}', image], 30_000)).code === 0;

/** Makes sure the image is local, so that a long pull is visible and has its own timeout. */
export async function pullIfMissing(image: string, log: LogBuffer, signal: AbortSignal): Promise<boolean> {
  if (await hasImage(image)) return true;
  log.line(`[runner] Pulling ${image} (first run only)`);
  return (await docker(['pull', '--quiet', image], PULL_TIMEOUT_MS, signal)).code === 0;
}

/**
 * Official Playwright image for `version` (local first, else pulled), so the repository's tests
 * use browsers that already match and nothing is downloaded at run time. Falls back to the
 * default image (whose browsers then get installed by the run script).
 */
export async function resolveRuntime(version: string | null, log: LogBuffer, signal: AbortSignal): Promise<Runtime> {
  if (!version) {
    log.line(`[runner] Repository Playwright version unknown (no lockfile or exact pin); using ${IMAGE}`);
    return DEFAULT_RUNTIME;
  }
  if (version === PLAYWRIGHT_VERSION) return DEFAULT_RUNTIME;

  const candidates = IMAGE_DISTROS.map((distro) => `${IMAGE_REPOSITORY}:v${version}-${distro}`);
  for (const image of candidates) {
    if (!(await hasImage(image))) continue;
    log.line(`[runner] Repository uses Playwright ${version}; using cached image ${image}`);
    return { image, version };
  }
  for (const image of candidates) {
    if (signal.aborted) return DEFAULT_RUNTIME;
    if (await pullIfMissing(image, log, signal)) return { image, version };
  }
  log.line(`[runner] No official image for Playwright ${version}; using ${IMAGE} (browsers will be downloaded, slower)`);
  return DEFAULT_RUNTIME;
}
