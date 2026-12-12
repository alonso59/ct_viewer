import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useMatch, useParams } from 'react-router'

import { isViewPid, queryClient, useHealth, viewPid } from '../api'
import { OpenDialogHost, OpenRoute } from '../features/open'
import { WorkspaceHome } from '../features/projects'
import { ErrorBoundary } from '../lib'
import { configureViewer } from '../features/viewer'
import { registry, ShellOverlays, ShellProviders, useGlobalKeybindings } from '../shell'
import { useSettings } from '../state'
import { applyTheme } from '../theme'
import { bootstrap } from './bootstrap'
import { ProjectRoute } from './ProjectRoute'
import { PageTitle } from './useDocumentTitle'

bootstrap()

function Theme() {
  const theme = useSettings((s) => s.theme)
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return
    const mq = window.matchMedia?.('(prefers-color-scheme: light)')
    const on = () => applyTheme('system')
    mq?.addEventListener('change', on)
    return () => mq?.removeEventListener('change', on)
  }, [theme])
  return null
}


/** Loaded-tab budget from the server's UI runtime config. */
function ViewerConfig() {
  const maxLoaded = useHealth().data?.ui_config.viewer_max_loaded
  useEffect(() => {
    if (maxLoaded) configureViewer({ maxLoaded })
  }, [maxLoaded])
  return null
}

/** Rendered before the routes, so every route (and leaving a view-only link) sees the right flag */
function ReadOnlyFlag() {
  registry.setReadOnly(isViewPid(useMatch('/p/:pid/*')?.params.pid)) // the pid ProjectRoute receives
  return null
}

function Keys() {
  useGlobalKeybindings()
  return null
}

/** `/v/{token}` is the view-only workbench of pseudo project `view-{token}`; a deep link
 *  (`/v/{token}/case/…`) keeps its tab */
function ViewLink() {
  const { token = '', '*': rest = '' } = useParams()
  return <Navigate to={`/p/${viewPid(token)}${rest ? `/${rest}` : ''}${location.search}`} replace />
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ShellProviders>
        <BrowserRouter>
          <ReadOnlyFlag />
          <Theme />
          <Keys />
          <ViewerConfig />
          <OpenDialogHost />
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<><PageTitle /><WorkspaceHome /><ShellOverlays /></>} />
              <Route path="/open" element={<><PageTitle titleKey="common.open" /><OpenRoute /><ShellOverlays /></>} />
              <Route path="/open/:sid" element={<><PageTitle titleKey="common.open" /><OpenRoute /><ShellOverlays /></>} />
              <Route path="/v/:token/*" element={<ViewLink />} />
              <Route path="/p/:pid/*" element={<ProjectRoute />} />
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </ShellProviders>
    </QueryClientProvider>
  )
}
