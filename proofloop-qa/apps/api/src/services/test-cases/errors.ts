/** Expected failure with an HTTP status. `body` is merged into the JSON response. */
export class TestCaseError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'TestCaseError';
  }
}

export const invalidField = (field: string, message: string) =>
  new TestCaseError(400, 'Validation failed', { details: { [field]: [message] } });
