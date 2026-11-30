// TST-05: the dev web server proxies to the E2E API; the build is served by the API itself on the
// web port (ADR-0073); lane ports are refused.
import { afterEach, describe, expect, it, vi } from 'vitest'

const dirs = { workspace: '/w', derived: '/d', datasets: '/s', plugins: '/p' }
const env = { ...process.env }
afterEach(() => {
  process.env = { ...env }
  vi.resetModules()
})

async function commands(build: boolean) {
  process.env.E2E_API_PORT = '8155'
  process.env.E2E_WEB_PORT = '5315'
  if (build) process.env.E2E_BUILD = '1'
  else delete process.env.E2E_BUILD
  const { serverCommands } = await import('../../e2e/servers')
  return serverCommands(dirs)
}

describe('E2E servers', () => {
  it('the dev web server gets the E2E API proxy', async () => {
    const web = (await commands(false)).find((c) => c.name === 'web')?.command ?? ''
    expect(web.startsWith('export VITE_PORT=5315 VITE_API_PROXY=http://127.0.0.1:8155 && ')).toBe(true)
  })

  it('the build is served by the API on the web port', async () => {
    const servers = await commands(true)
    expect(servers).toHaveLength(1)
    const app = servers[0]!
    expect(app.command).toMatch(/^npx vite build .* && cd .*STATIC_ROOT=.*--port 5315$/)
    expect(app.url).toBe('http://127.0.0.1:5315/api/v1/health')
  })

  it('refuses a dev-lane port', async () => {
    process.env.E2E_API_PORT = '8000'
    await expect(import('../../e2e/servers')).rejects.toThrow(/collide with a dev lane/)
  })
})
