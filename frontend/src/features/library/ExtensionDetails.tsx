// One plugin's details tab (ADR-0071): what it adds, its status, whether this project uses it, and
// its settings for this project, rendered from the `configuration` block of its manifest.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePlugins, useProject, useUpdateProject } from '../../api'
import { Button } from '../../lib'
import { toastProblem, useWorkbench, type EditorProps } from '../../shell'
import { Icon, codicon } from '../../theme'
import { SchemaForm } from '../tasks'

export interface ExtensionParams {
  pluginId: string
}

export function ExtensionDetails({ params }: EditorProps<ExtensionParams>) {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const info = usePlugins(pid).data?.plugins.find((p) => p.manifest.id === params.pluginId)
  const project = useProject(pid).data
  const update = useUpdateProject(pid)
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  if (!info || !project) return <div className="empty">{t('common.loading')}</div>
  const m = info.manifest
  const { configuration, ...points } = m.contributes ?? {}
  const saved = project.plugin_settings[m.id] ?? {}
  const values = draft ?? saved
  const off = project.disabled_plugins.includes(m.id)
  const patch = (p: Parameters<typeof update.mutate>[0]['patch']) => update.mutate({ patch: p }, { onSuccess: () => setDraft(null), onError: (e) => toastProblem(e) })
  return (
    <div className="extension-details">
      <header className="plugin-card-head">
        <Icon spec={codicon(m.icon)} size={24} />
        <h2>{m.title}</h2>
        <span className="muted num">{m.version}</span>
        <span className="badge">{t(`library.status.${info.status}`)}</span>
      </header>
      <p>{m.description}</p>
      {info.reason ? <p className="muted">{info.reason}</p> : null}
      <h3>{t('library.contributes')}</h3>
      <dl className="props">
        {Object.entries(points).filter(([, ids]) => Array.isArray(ids) && ids.length).map(([point, ids]) => (
          <div key={point} style={{ display: 'contents' }}>
            <dt>{t(`library.point.${point}`, { count: (ids as string[]).length })}</dt>
            <dd className="mono">{(ids as string[]).join(', ')}</dd>
          </div>
        ))}
      </dl>
      {info.switchable ? (
        <label className="row">
          <input type="checkbox" checked={!off} disabled={update.isPending} onChange={() => patch({ disabled_plugins: off ? project.disabled_plugins.filter((x) => x !== m.id) : [...project.disabled_plugins, m.id] })} />
          {t('library.useHere')}
        </label>
      ) : (
        <p className="muted">{t('library.alwaysOn')}</p>
      )}
      {configuration ? (
        <section aria-label={t('library.settings')}>
          <h3>{t('library.settings')} {Object.keys(saved).length ? <span className="badge">{t('library.modified')}</span> : null}</h3>
          <SchemaForm schema={configuration} values={values} errors={{}} onChange={setDraft} />
          <div className="row">
            <Button className="btn btn-primary btn-sm" disabled={draft === null || update.isPending} reason={t('reason.working')} onClick={() => patch({ plugin_settings: { ...project.plugin_settings, [m.id]: values } })}>
              {t('common.save')}
            </Button>
            <Button className="btn btn-sm" disabled={!Object.keys(saved).length || update.isPending} reason={t('reason.working')} onClick={() => patch({ plugin_settings: { ...project.plugin_settings, [m.id]: {} } })}>
              {t('library.reset')}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  )
}
