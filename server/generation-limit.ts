/** Retry confirmed size failures separately from auth, transport or quota errors. */
export class GenerationLimitError extends Error {
  constructor() {
    super(
      "The model reached its input or output limit. Try a model with a larger context window.",
    );
  }
}
