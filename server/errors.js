/** An expected failure, with text that is safe to show in the UI. */
export class AppError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}
