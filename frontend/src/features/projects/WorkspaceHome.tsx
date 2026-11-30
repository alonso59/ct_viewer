import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { pickThumbItem, useCase, useCases, useArchiveProject, useOpenSample, useProjects, useTasks, useWorkspaceRuns, type ProjectSummary } from '../../api'
import { IconButton, Progress, SliceThumb, fmtAgo, ProblemCard } from '../../lib'
import { runCommand, toast, toastProblem } from '../../shell'
import { BrandMark, Icon, codicon } from '../../theme'
import { NewProjectDialog } from '../import'
import { openPath, useOpenDialog } from '../open'
import { exportBundle } from './actions'
import { RelinkDialog } from './RelinkDialog'
import { OpenDatasetDialog } from './OpenDatasetDialog'
import { copyAndTell } from './share'
import { useProjectDialogs } from './store'
import './projects.css'

// The import report dialog and its strings load once a bundle is picked
const BundleImport = lazy(() => import('./BundleImport'))

function ProjectThumb({ p }: { p: ProjectSummary }) {
  const first = useCases(p.n_cases > 0 ? p.project_id : '', { limit: 1 }).data?.[0] ?? null
  const detail = useCase(p.project_id, first && !first.thumb_item_id ? first.case_id : null)
  const itemId = first?.thumb_item_id ?? (detail.data ? (pickThumbItem(detail.data.items)?.item_id ?? null) : null)
  return <SliceThumb pid={p.project_id} itemId={itemId} size={56} />
}

function ProjectCard({ p, onRelink }: { p: ProjectSummary; onRelink: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const empty = p.n_cases === 0
  const reviewed = Math.round(p.curation_progress * p.n_cases)
  return (
    <div className="home-project" role="listitem">
      <button type="button" className="home-project-main" onClick={() => navigate(`/p/${p.project_id}`)}>
        <ProjectThumb p={p} />
        <span className="home-project-text">
          <span className="home-project-name">
            {p.name}
            {empty ? <span className="badge">{t('projects.empty')}</span> : null}
            {p.storage_available === false ? <span className="badge" data-tone="warn" title={t('projects.storageUnavailableHelp')}>{t('projects.storageUnavailable')}</span> : null}
          </span>
          {/* excluded cases are not counted in n_cases */}
          <span className="muted" title={p.n_cases_excluded ? t('projects.casesHelp', { excluded: p.n_cases_excluded }) : undefined}>
            {p.last_opened_at
              ? t('projects.meta', { cases: p.n_cases, ago: fmtAgo(p.last_opened_at) })
              : t('projects.metaNew', { cases: p.n_cases, ago: fmtAgo(p.created_at) })}
          </span>
          <span className="home-progress">
            <Progress value={reviewed} total={p.n_cases} label={t('progress.reviewed')} />
            <span className="muted num">{t('projects.reviewed', { done: reviewed, total: p.n_cases })}</span>
          </span>
        </span>
      </button>
      <IconButton icon={codicon('plug')} label={t('projects.relink')} onClick={onRelink} />
      <IconButton icon={codicon('package')} label={t('projects.bundle.export')} onClick={() => void exportBundle(p.project_id)} />
      <IconButton icon={codicon('archive')} label={t('projects.archiveMenu')} onClick={() => useProjectDialogs.getState().set({ archive: { pid: p.project_id, name: p.name, home: true } })} />
      <IconButton
        icon={codicon('link')}
        label={t('shell.copyShareLink')}
        onClick={() => copyAndTell(p.share_url, 'shell.shareLinkCopied')}
      />
    </div>
  )
}

const MAX_DATASETS = 5

/** Converted workspace datasets, found again from the home */
function RecentDatasets({ onCreate }: { onCreate: (path: string) => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const runs = useWorkspaceRuns().data ?? []
  // Only conversions make a dataset; analyzer runs over a source do not
  const conversions = new Set(useTasks().data?.tasks.filter((x) => x.manifest.kind === 'conversion').map((x) => x.manifest.id))
  const seen = new Set<string>()
  const done = runs
    .filter((r) => r.status === 'completed' && r.dataset_exists && conversions.has(r.task.id) && !seen.has(r.dataset_dir) && seen.add(r.dataset_dir))
    .slice(0, MAX_DATASETS)
  if (!done.length) return null
  return (
    <>
      <h3 className="home-sub">{t('home.datasets')}</h3>
      <div role="list" className="home-list" aria-label={t('home.datasets')}>
        {done.map((r) => (
          <div key={r.run_id} className="home-project" role="listitem">
            <span className="home-project-main">
              <Icon spec={codicon('database')} size={20} />
              <span className="home-project-text">
                <span className="home-project-name">{r.name}</span>
                <span className="muted">{t('home.datasetMeta', { count: (r.counts?.converted ?? 0) + (r.counts?.already_converted ?? 0), ago: fmtAgo(r.finished_at ?? r.created_at) })}</span>
              </span>
            </span>
            <button type="button" className="btn btn-sm" onClick={() => openPath(navigate, r.dataset_dir)}>{t('home.datasetOpen')}</button>
            <button type="button" className="btn btn-sm" onClick={() => onCreate(r.dataset_dir)}>{t('home.datasetCreate')}</button>
          </div>
        ))}
      </div>
    </>
  )
}

function ArchivedList() {
  const { t } = useTranslation()
  const archived = useProjects(true)
  const { restore } = useArchiveProject()
  if (archived.isLoading) return <div className="empty">{t('common.loading')}</div>
  if (!archived.data?.length) return <div className="empty">{t('home.noArchived')}</div>
  return (
    <div role="list" className="home-list" aria-label={t('home.archived')}>
      {archived.data.map((p) => (
        <div key={p.project_id} className="home-project" role="listitem">
          <span className="home-project-main">
            <Icon spec={codicon('archive')} size={20} />
            <span className="home-project-text">
              <span className="home-project-name">{p.name}</span>
              <span className="muted">{t('projects.metaNew', { cases: p.n_cases, ago: fmtAgo(p.created_at) })}</span>
            </span>
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={restore.isPending}
            onClick={() =>
              restore.mutate(p.project_id, {
                onSuccess: () => toast({ message: t('projects.restored', { name: p.name }), tone: 'ok' }),
                onError: (e) => toastProblem(e),
              })
            }
          >
            {t('projects.restore')}
          </button>
        </div>
      ))}
    </div>
  )
}

export function WorkspaceHome() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const sample = useOpenSample()
  const projects = useProjects()
  const creating = useProjectDialogs((s) => s.creating)
  const setCreating = (creating: boolean) => useProjectDialogs.getState().set({ creating })
  const bundlePick = useProjectDialogs((s) => s.bundlePick)
  const [showArchived, setShowArchived] = useState(false)
  const [openDataset, setOpenDataset] = useState(false)
  const [relink, setRelink] = useState<ProjectSummary | null>(null)
  const [fromDataset, setFromDataset] = useState<string | null>(null)
  const [bundle, setBundle] = useState<File | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  // "Import project bundle…" from the palette
  const picked = useRef(bundlePick)
  useEffect(() => {
    if (picked.current === bundlePick) return
    picked.current = bundlePick
    picker.current?.click()
  }, [bundlePick])
  const sorted = [...(projects.data ?? [])]
    .filter((p) => !p.archived)
    .sort((a, b) => (b.last_opened_at ?? b.created_at).localeCompare(a.last_opened_at ?? a.created_at))
  const firstRun = !!projects.data && sorted.length === 0
  return (
    <div className="home">
      {openDataset ? <OpenDatasetDialog onClose={() => setOpenDataset(false)} /> : null}
      <div className="home-inner">
        <header className="home-hero">
          <span className="home-logo"><BrandMark size={48} /></span>
          <div>
            <h1>{t('app.title')}</h1>
            <p className="muted">{t('home.subtitle')}</p>
          </div>
        </header>
        <main className="home-cols">
          <section>
            {/* UI-17's entry levels: files without a project, then projects */}
            <h2>{t('home.viewFiles')}</h2>
            <div className="home-actions">
              <button type="button" className="home-action" onClick={() => useOpenDialog.getState().show()}>
                <Icon spec={codicon('folder-opened')} size={20} />
                <span>
                  <strong>{t('home.openPath')}</strong>
                  <span className="muted">{t('home.openPathHelp')}</span>
                </span>
              </button>
              <button type="button" className="home-action" onClick={() => runCommand('tasks.convertDicom')}>
                <Icon spec={codicon('file-binary')} size={20} />
                <span>
                  <strong>{t('home.convertDicom')}</strong>
                  <span className="muted">{t('home.convertDicomHelp')}</span>
                </span>
              </button>
              <button
                type="button"
                className="home-action"
                disabled={sample.isPending}
                onClick={() => sample.mutate(undefined, { onSuccess: (s) => void navigate(`/open/${encodeURIComponent(s.sid)}`), onError: (e) => toastProblem(e) })}
              >
                <Icon spec={codicon('beaker')} size={20} />
                <span>
                  <strong>{t('home.openSample')}</strong>
                  <span className="muted">{t('home.openSampleHelp')}</span>
                </span>
              </button>
            </div>
            <h2>{t('home.projects')}</h2>
            <div className="home-actions">
              {/* the one primary action of an empty workspace */}
              <button type="button" className={`home-action${firstRun ? ' home-action-primary' : ''}`} onClick={() => setCreating(true)}>
                <Icon spec={codicon('new-folder')} size={20} />
                <span>
                  <strong>{t('home.newProject')}</strong>
                  <span className="muted">{t('home.newProjectHelp')}</span>
                </span>
              </button>
              <button type="button" className="home-action" onClick={() => setOpenDataset(true)}>
                <Icon spec={codicon('folder-library')} size={20} />
                <span><strong>{t('dataset.open')}</strong><span className="muted">{t('dataset.openHelp')}</span></span>
              </button>
              <button type="button" className="home-action" onClick={() => picker.current?.click()}>
                <Icon spec={codicon('package')} size={20} />
                <span>
                  <strong>{t('home.importBundle')}</strong>
                  <span className="muted">{t('home.importBundleHelp')}</span>
                </span>
              </button>
              <input
                ref={picker}
                type="file"
                accept=".zip,application/zip"
                hidden
                aria-label={t('home.importBundle')}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) setBundle(f)
                }}
              />
            </div>
            <h2>{t('home.setup')}</h2>
            <div className="home-actions">
              <button type="button" className="home-action" onClick={() => runCommand('setup.storage')}>
                <Icon spec={codicon('database')} size={20} />
                <span><strong>{t('cmd.storage')}</strong><span className="muted">{t('home.storageHelp')}</span></span>
              </button>
              <button type="button" className="home-action" onClick={() => runCommand('setup.compute')}>
                <Icon spec={codicon('server-process')} size={20} />
                <span><strong>{t('cmd.compute')}</strong><span className="muted">{t('home.computeHelp')}</span></span>
              </button>
            </div>
            <h2>{t('home.tips')}</h2>
            <ul className="home-tips muted">
              <li>{t('home.tip1')}</li>
              <li>{t('home.tip2')}</li>
              <li>{t('home.tip3')}</li>
            </ul>
          </section>
          <section>
            <div className="home-recent-head">
              <h2>{t(showArchived ? 'home.archived' : 'home.recent')}</h2>
              <button type="button" className="btn btn-sm" aria-pressed={showArchived} onClick={() => setShowArchived(!showArchived)}>
                <Icon spec={codicon('archive')} />
                {t('home.showArchived')}
              </button>
            </div>
            {showArchived ? <ArchivedList /> : <>
            {projects.isLoading ? <div className="empty">{t('common.loading')}</div> : null}
            {projects.isError ? <ProblemCard error={projects.error} onRetry={() => void projects.refetch()} /> : null}
            {firstRun ? (
              <div className="empty">
                <p>{t('home.noProjects')}</p>
                <div className="row wrap">
                  <button type="button" className="btn btn-sm" onClick={() => setCreating(true)}>{t('home.newProject')}</button>
                  <button type="button" className="btn btn-sm" onClick={() => useOpenDialog.getState().show()}>{t('home.openPath')}</button>
                </div>
              </div>
            ) : null}
            <div role="list" className="home-list">
              {sorted.map((p) => (
                <ProjectCard key={p.project_id} p={p} onRelink={() => setRelink(p)} />
              ))}
            </div>
            <RecentDatasets onCreate={setFromDataset} />
            </>}
          </section>
        </main>
        <footer className="home-footer muted">
          {t('app.tagline')}
          <button type="button" className="link" onClick={() => runCommand('help.about')}>{t('cmd.about')}</button>
        </footer>
      </div>
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      {fromDataset ? <NewProjectDialog open onOpenChange={(o) => !o && setFromDataset(null)} prefill={{ path: fromDataset }} /> : null}
      {bundle ? (
        <Suspense fallback={null}>
          <BundleImport file={bundle} onClose={() => setBundle(null)} />
        </Suspense>
      ) : null}
      {relink ? <RelinkDialog pid={relink.project_id} name={relink.name} onOpenChange={(o) => !o && setRelink(null)} /> : null}
    </div>
  )
}
