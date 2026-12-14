// Radiomics opens its own settings tab, its canonical entry point.
import { openEditor, registry } from '../../shell'
import type { TaskInfo } from '../../api'

export const RADIOMICS_TASK = 'radiomics.pyradiomics'
const PREFIX = 'task.run.'

export const taskCommandId = (taskId: string) => `${PREFIX}${taskId}`

export function openTask(taskId: string) {
  if (taskId === RADIOMICS_TASK) openEditor('radiomics', {})
  else openEditor('task', { taskId })
}

/** The tasks the Tasks view lists: a test-only task only while its runner is online */
export const listedTasks = (tasks: TaskInfo[]) => tasks.filter((x) => !x.manifest.test_only || x.runner_online)

/** The listed tasks get a command, unless a plugin's own command starts them; tasks no longer listed lose theirs */
export function syncTaskCommands(tasks: TaskInfo[]) {
  const own = new Set([...registry.commands.values()].map((c) => c.task))
  const visible = listedTasks(tasks).filter((x) => !own.has(x.manifest.id))
  const ids = new Set(visible.map((x) => taskCommandId(x.manifest.id)))
  for (const id of [...registry.commands.keys()]) if (id.startsWith(PREFIX) && !ids.has(id)) registry.commands.delete(id)
  for (const x of visible)
    registry.command({
      id: taskCommandId(x.manifest.id),
      writes: true,
      title: 'cmd.runTask',
      titleArgs: { task: x.manifest.title },
      category: 'cat.tasks',
      keywords: [x.manifest.id],
      menuGroup: 5,
      run: () => openTask(x.manifest.id),
    })
}
