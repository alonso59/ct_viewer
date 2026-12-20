import { useTranslation } from 'react-i18next'

import { useProject, useTaskRuns, useTasks } from '../../api'
import { PaneSection, ProblemCard, Skeleton } from '../../lib'
import { useWorkbench } from '../../shell'
import { Icon, codicon } from '../../theme'
import { listedTasks, openTask, RADIOMICS_TASK } from './commands'
import { RunRow } from './TaskEditor'
import './tasks.css'

const KINDS = ['conversion', 'extraction', 'analyzer', 'segmentation', 'features'] as const
const ICON: Record<(typeof KINDS)[number], string> = { conversion: 'file-binary', extraction: 'symbol-structure', analyzer: 'symbol-property', segmentation: 'layers', features: 'beaker' }

export default function TasksView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const { data, error, isLoading, refetch } = useTasks()
  const taskRuns = useTaskRuns(pid)
  const runs = taskRuns.data ?? []
  const off = useProject(pid).data?.disabled_plugins ?? []
  const visible = listedTasks(data?.tasks ?? []).filter((x) => !off.includes(x.plugin ?? ''))
  const byKind = (k: string) => visible.filter((x) => x.manifest.kind === k)
  return (
    <div className="tasks-view">
      {error ? <ProblemCard error={error} onRetry={() => void refetch()} /> : null}
      {isLoading ? <Skeleton header /> : null}
      {KINDS.map((k) =>
        byKind(k).length ? (
          <PaneSection key={k} title={t(`tasks.kind.${k}`)} collapsible={false}>
            <ul className="tasks-list">
              {byKind(k).map((x) => (
                <li key={x.manifest.id}>
                  <button type="button" className="list-row" onClick={() => openTask(x.manifest.id)} title={x.manifest.id === RADIOMICS_TASK ? t('tasks.radiomicsHere') : (x.manifest.description ?? '')}>
                    <Icon spec={codicon(ICON[k])} />
                    <span>{x.manifest.title}</span>
                    {!x.available ? <span className="badge ml-auto" data-tone="warn" >{t('tasks.unavailable')}</span> : null}
                    {x.manifest.runtime.type === 'external' ? <span className="badge ml-auto" data-tone={x.runner_online ? 'ok' : 'warn'} >{t(x.runner_online ? 'tasks.runnerOn' : 'tasks.runnerOff')}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </PaneSection>
        ) : null,
      )}
      {data?.invalid.length ? <p className="muted pane-content">{t('tasks.invalid', { count: data.invalid.length })}</p> : null}
      <PaneSection title={t('tasks.recent')} collapsible={false}>
        {taskRuns.isLoading ? (
          <div className="pane-content"><Skeleton variant="block" /></div>
        ) : runs.length ? (
          <div className="pane-content"><ul className="task-runs">{runs.slice(0, 20).map((r) => <RunRow key={r.run_id} pid={pid} run={r} />)}</ul></div>
        ) : (
          <p className="empty">{t('tasks.noRuns')}</p>
        )}
      </PaneSection>
    </div>
  )
}
