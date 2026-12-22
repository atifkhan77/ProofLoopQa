/** Problem with the target database or its address. The message is safe to show to users. */
export class TargetError extends Error {
  constructor(
    message: string,
    /** True when no query can succeed until the connection is fixed. */
    readonly isConnectionProblem = false,
  ) {
    super(message);
  }
}
