/**
 * Both examples let the job pass only on exactly "GO". Every other outcome fails it: NO_GO, a
 * rejected token, an unreachable server or an unexpected answer.
 */
export const curlSnippet = (verdictUrl: string) => `# PROOFLOOP_TOKEN must come from your CI secret store
verdict=$(curl --fail-with-body --silent --show-error \\
  --header "Authorization: Bearer $PROOFLOOP_TOKEN" \\
  "${verdictUrl}") || { echo "$verdict"; exit 1; }
echo "$verdict"
[ "$(echo "$verdict" | jq -r '.status')" = "GO" ] || exit 1`;

const indent = (text: string, spaces: number) => text.replace(/^/gm, ' '.repeat(spaces));

export const githubActionsSnippet = (verdictUrl: string) => `jobs:
  quality-gate:
    runs-on: ubuntu-latest
    permissions: {}
    steps:
      - name: Check ProofLoop release gate
        env:
          PROOFLOOP_TOKEN: \${{ secrets.PROOFLOOP_TOKEN }}
        run: |
${indent(curlSnippet(verdictUrl), 10)}`;
