import type { ArtifactContext } from '../sandbox/artifacts';
import { docker, type QuietResult } from '../sandbox/docker';

/** docker() caps what it returns; from this size on the environment may be cut off. */
const COMPLETE_OUTPUT_CHARS = 60_000;

/**
 * Looks for the run's secret values in the environment the container really got. The stored
 * variables could have been changed since the run started.
 */
export async function usesSecrets(
  { container, masker }: Pick<ArtifactContext, 'container' | 'masker'>,
  run: (args: string[]) => Promise<QuietResult> = docker,
): Promise<boolean | null> {
  const { code, output } = await run(['inspect', '--format', '{{range .Config.Env}}{{println .}}{{end}}', container]);
  if (code !== 0) return null;
  return masker.mask(output) !== output || (output.length > COMPLETE_OUTPUT_CHARS ? null : false);
}
