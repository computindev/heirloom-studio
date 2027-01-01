// Only use fixed instructions here. These messages are safe to return to
// an agent without permission to read labels, transcripts or local files.
export class EditRequestError extends Error {
  constructor(
    message: string,
    readonly next:
      | "clarify_request"
      | "revise_request"
      | "read_project"
      | "review_in_studio" = "revise_request",
    readonly hint = message,
  ) {
    super(message);
  }
}
