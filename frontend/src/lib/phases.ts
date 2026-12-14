// The phases a project offers in every phase picker, filter and command.
import { useProject } from '../api'

// An open vocabulary (no study pack) records any raw value: pickers offer the values in use, and
// these before anything is indexed.
const OPEN_VOCABULARY_SUGGESTIONS = ['NC', 'CMP', 'NP', 'EP', 'UNK']

/** The project's phase vocabulary, every code in its order; an open vocabulary offers the phases
 *  in use, else suggestions */
export function phaseOptions(vocabulary: readonly string[] | null | undefined, inUse: readonly string[] = []): string[] {
  if (vocabulary?.length) return [...vocabulary]
  return inUse.length ? [...inUse] : OPEN_VOCABULARY_SUGGESTIONS
}

/** The phases a project's pickers and filters offer */
export function useProjectPhases(pid: string): string[] {
  const project = useProject(pid).data
  return phaseOptions(project?.phase_vocabulary, project?.phases_in_use)
}
