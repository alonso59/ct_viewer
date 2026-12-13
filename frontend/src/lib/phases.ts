import { PHASES, useProject } from '../api'

/** The project's phase vocabulary; an open vocabulary falls back to the defaults */
export function phaseOptions(vocabulary: string[] | undefined): string[] {
  return vocabulary?.length ? vocabulary : PHASES
}

/** The phases a project's pickers and filters offer */
export const useProjectPhases = (pid: string) => phaseOptions(useProject(pid).data?.phase_vocabulary)
