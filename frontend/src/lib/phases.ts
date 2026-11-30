// The phases a project offers in every phase picker, filter and command.

// An open vocabulary (no study pack) records any raw value; until the index can list the values
// in use, pickers suggest these.
const OPEN_VOCABULARY_SUGGESTIONS = ['NC', 'CMP', 'NP', 'EP', 'UNK']

/** The project's phase vocabulary, every code in its order; an open vocabulary gets suggestions */
export function phaseOptions(vocabulary: readonly string[] | null | undefined): string[] {
  return vocabulary?.length ? [...vocabulary] : OPEN_VOCABULARY_SUGGESTIONS
}
