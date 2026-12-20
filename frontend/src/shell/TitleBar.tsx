import * as Menu from '@radix-ui/react-dropdown-menu'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'

import { inspectorShown, sidebarShown, useLayout } from '../state'
import { Icon, codicon, ct } from '../theme'
import { bindingOf, commandTitle, formatChord, runCommand } from './keybindings'
import { MENUS, menuSections } from './menus'
import { registry, type Command, type MenuId } from './registry'
import { useWorkbench } from './workbenchStore'

function Item({ c }: { c: Command }) {
  const { t } = useTranslation()
  return (
    <Menu.Item className="menu-item" disabled={c.enabled ? !c.enabled() : false} onSelect={() => runCommand(c.id)}>
      {commandTitle(c, t)}
      <span className="kbd">{formatChord(bindingOf(c))}</span>
    </Menu.Item>
  )
}

/** One menu: a section per category; views and panels open as submenus */
function MenuItems({ menu }: { menu: MenuId }) {
  const { t } = useTranslation()
  return (
    <>
      {menuSections(menu).map((s, i) => (
        <div key={s.category}>
          {i > 0 ? <Menu.Separator className="menu-sep" /> : null}
          {s.submenu ? (
            <Menu.Sub>
              <Menu.SubTrigger className="menu-item">
                {t(`menu.sub.${s.category.slice(4)}`)}
                <Icon spec={codicon('chevron-right')} />
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent className="overlay menu" sideOffset={2}>
                  {s.commands.map((c) => <Item key={c.id} c={c} />)}
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
          ) : (
            s.commands.map((c, j) => (
              <div key={c.id}>
                {j > 0 && s.commands[j - 1]?.menuGroup !== c.menuGroup ? <Menu.Separator className="menu-sep" /> : null}
                <Item c={c} />
              </div>
            ))
          )}
        </div>
      ))}
    </>
  )
}

const LAYOUT_ITEMS = [
  { key: 'sidebarVisible', label: 'shell.layout.sidebar', cmd: 'workbench.toggleSidebar' },
  { key: 'panelVisible', label: 'shell.layout.panel', cmd: 'workbench.togglePanel' },
  { key: 'inspectorVisible', label: 'shell.layout.inspector', cmd: 'workbench.toggleInspector' },
] as const

/** One "Layout" menu with the side bar, panel and inspector as check items */
function LayoutMenu() {
  const { t } = useTranslation()
  const shown = useLayout(useShallow((s) => ({ sidebarVisible: sidebarShown(s), panelVisible: s.panelVisible, inspectorVisible: inspectorShown(s) })))
  return (
    <Menu.Root>
      <Menu.Trigger className="titlebar-menu titlebar-layout" aria-label={t('shell.layout.menu')}>
        <Icon spec={ct('shell-layout')} />
        {t('shell.layout.title')}
        <Icon spec={codicon('chevron-down')} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="overlay menu" align="end" sideOffset={2}>
          {LAYOUT_ITEMS.map((it) => {
            const c = registry.commands.get(it.cmd)
            return (
              <Menu.CheckboxItem key={it.key} className="menu-item" checked={shown[it.key]} onCheckedChange={() => useLayout.getState().toggle(it.key)}>
                <span className="menu-check">{shown[it.key] ? <Icon spec={codicon('check')} /> : null}</span>
                {t(it.label)}
                <span className="kbd">{c ? formatChord(bindingOf(c)) : null}</span>
              </Menu.CheckboxItem>
            )
          })}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** `share`: the project's share control (from `features/projects`) */
export function TitleBar({ brand, share }: { brand: ReactNode; share?: ReactNode }) {
  const { t } = useTranslation()
  const openPalette = useWorkbench((s) => s.openPalette)
  const quickOpen = registry.commands.get('workbench.quickOpen')
  return (
    <header className="titlebar">
      {brand}
      <nav className="titlebar-menus" aria-label={t('shell.menus')}>
        {MENUS.map(({ id: m }) => (
          <Menu.Root key={m}>
            <Menu.Trigger className="titlebar-menu">{t(`menu.${m}`)}</Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="overlay menu" align="start" sideOffset={2}>
                <MenuItems menu={m} />
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        ))}
      </nav>
      <button type="button" className="titlebar-search" onClick={() => openPalette('quickopen')}>
        <Icon spec={ct('find-case')} />
        <span>{t('shell.goToCase')}</span>
        <span className="kbd">{quickOpen ? formatChord(bindingOf(quickOpen)) : null}</span>
      </button>
      <div className="titlebar-right">
        {share}
        <LayoutMenu />
      </div>
    </header>
  )
}
