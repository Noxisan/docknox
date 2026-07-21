/**
 * Choosing a shell that actually exists in the image (§6).
 *
 * Images disagree about what they ship: Debian-based ones have bash, Alpine has ash and a
 * busybox sh, distroless images have nothing at all. Asking the operator to guess and then
 * reporting the engine's "no such file or directory" is a puzzle, not an interface.
 *
 * The obvious implementation — start the session and catch the failure — does not work.
 * The engine *accepts* the start of an exec whose binary is missing and reports the failure
 * afterwards, so a naive fallback would hand back a dead terminal that looks connected.
 * Verified against a live engine: starting `/bin/does-not-exist` resolves, and only a
 * subsequent inspect reveals `Running: false, ExitCode: 127`.
 *
 * So each candidate is probed with a throwaway non-interactive exec first. That costs one
 * fast round trip per candidate and gives a deterministic answer instead of a race against
 * a session that may or may not have died yet.
 */

/** Exit code the shell convention reserves for "command not found". */
export const NOT_FOUND_EXIT_CODE = 127

export async function selectShell(
  shells: readonly string[],
  /** Runs a trivial command with the candidate and resolves its exit code. */
  probe: (shell: string) => Promise<number | undefined>
): Promise<string> {
  if (shells.length === 0) {
    throw new Error('No shell candidates were offered')
  }

  for (const shell of shells) {
    try {
      // Only a clean exit proves the shell both exists and runs. 126 (found but not
      // executable) and 127 (absent) are the two ways an image says no.
      if ((await probe(shell)) === 0) return shell
    } catch {
      // A probe that could not run at all — exec refused, container gone mid-check — is
      // simply not an answer for this candidate; the next one still deserves a try.
    }
  }

  throw new Error(`None of these shells is available in the container: ${shells.join(', ')}`)
}
