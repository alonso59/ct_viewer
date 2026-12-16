/*
 * The app's own icon set (navigation, viewer tools and CT views):
 * 16×16 grid, currentColor only, 1 px stroke on half-pixel coordinates,
 * square caps, mitered joins; a 40 % currentColor tint marks what an action works on.
 */
import type { SVGProps } from 'react'

type Shape =
  | { d: string; kind?: 'stroke' }
  | { d: string; kind: 'fill' }
  | { d: string; kind: 'tint' }

const CUBE =
  'M2.5 5.5h8v8h-8z M5.5 2.5h8v8h-8z M2.5 5.5l3-3 M10.5 5.5l3-3 M10.5 13.5l3-3 M2.5 13.5l3-3'
const SMALL_CONTOUR = 'M3.5 3c1.5-1.2 4.5-1.2 6 .3s1.2 4.6-.6 5.9s-4.5 1-5.7-.4s-1.2-4.6.3-5.8z'
const LABEL_CONTOUR = 'M2.5 5c1.5-1.5 5-1.5 6.5 0s1.5 5-.5 6.5s-4.5 1.5-6 0s-1.5-5 0-6.5z'
const FEATURE_CONTOUR = 'M2 5.5c1-1.2 4-1.2 5 0s1 4-.5 5s-3.5 1-4.5-.2s-1-3.6 0-4.8z'
const SNAPSHOT_CONTOUR = 'M5.5 7c1-1 4-1 5 0s1 3.5-.5 4.5s-3.5 .8-4.5-.2s-1-3.3 0-4.3z'
const ELLIPSE = 'M8 3.5c3.6 0 6.5 2 6.5 4.5s-2.9 4.5-6.5 4.5s-6.5-2-6.5-4.5s2.9-4.5 6.5-4.5z'

const s = (d: string): Shape => ({ d })
const f = (d: string): Shape => ({ d, kind: 'fill' })
const t = (d: string): Shape => ({ d, kind: 'tint' })

export const CT_ICONS = {
  'plane-axial': [s(CUBE), t('M2.5 9.5h8l3-3h-8z'), s('M2.5 9.5h8l3-3h-8z')],
  'plane-sagittal': [s(CUBE), t('M6.5 5.5v8l3-3v-8z'), s('M6.5 5.5v8l3-3v-8z')],
  'plane-coronal': [s(CUBE), t('M4 4h8v8H4z'), s('M4 4h8v8H4z')],
  'view-3d': [s(CUBE), t('M2.5 5.5l3-3h8l-3 3z M10.5 5.5l3-3v8l-3 3z')],
  'window-level': [s('M8 2.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z'), f('M8 2.5a5.5 5.5 0 0 0 0 11z')],
  crosshair: [
    s('M8 3.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9z'),
    s('M8 .5v4 M8 11.5v4 M.5 8h4 M11.5 8h4'),
  ],
  'crosshair-lines': [s('M8 1.5v4.5 M8 10v4.5 M1.5 8H6 M10 8h4.5'), f('M7.25 7.25h1.5v1.5h-1.5z')],
  'layout-four-up': [s('M1.5 1.5h13v13h-13z M8 1.5v13 M1.5 8h13')],
  'layout-conventional': [s('M1.5 1.5h13v13h-13z M10.5 1.5v13 M10.5 5.83h4 M10.5 10.17h4')],
  'layout-three-mpr': [s('M1.5 3.5h13v9h-13z M5.83 3.5v9 M10.17 3.5v9')],
  'label-overlay': [
    t('M4 3.5c2-1.5 6-1.5 8 0.5s2 6-.5 8s-6.5 2-8.5 0s-1-7 1-8.5z'),
    s('M4 3.5c2-1.5 6-1.5 8 0.5s2 6-.5 8s-6.5 2-8.5 0s-1-7 1-8.5z'),
  ],
  'label-outline': [s('M4 3.5c2-1.5 6-1.5 8 0.5s2 6-.5 8s-6.5 2-8.5 0s-1-7 1-8.5z')],
  'slice-stack': [s('M2.5 10.5l5.5 3l5.5-3 M2.5 8l5.5 3l5.5-3'), t('M2.5 5.5L8 2.5l5.5 3L8 8.5z'), s('M2.5 5.5L8 2.5l5.5 3L8 8.5z')],
  // navigation: each view drawn as the object it works on
  cases: [t('M1.5 2.5h5v5h-5z'), s('M1.5 2.5h5v5h-5z M1.5 9.5h5v5h-5z M8.5 3.5h6 M8.5 5.5h4 M8.5 10.5h6 M8.5 12.5h4')],
  review: [t(SMALL_CONTOUR), s(SMALL_CONTOUR), s('M8.5 12.5l2 2l4-4')],
  cohort: [
    f('M1 1h4v4H1z M6 1h4v4H6z M1 6h4v4H1z M11 6h4v4h-4z M6 11h4v4H6z M11 11h4v4h-4z'),
    s('M11.5 1.5h3v3h-3z M6.5 6.5h3v3h-3z M1.5 11.5h3v3h-3z'),
  ],
  tasks: [s('M1.5 4.5h5 M1.5 8h3 M1.5 11.5h5'), t('M8.5 2.5v11l6-5.5z'), s('M8.5 2.5v11l6-5.5z')],
  results: [
    s('M4.5 1.5v3 M4.5 11.5v3 M2.5 4.5h4v7h-4z M2.5 8.5h4'),
    t('M9.5 6.5h4v6h-4z'),
    s('M11.5 3.5v3 M11.5 12.5v2 M9.5 6.5h4v6h-4z M9.5 9.5h4'),
  ],
  plugins: [t('M5.5 1.5h5v8h-5z'), s('M5.5 1.5h5v8h-5z M1.5 5.5h3 M11.5 5.5h3 M1.5 5.5v9h13v-9')],
  settings: [
    s('M1.5 4.5h3 M7.5 4.5h7 M1.5 8.5h8 M12.5 8.5h2 M1.5 12.5h1 M5.5 12.5h9'),
    t('M4.5 2.5h3v4h-3z M9.5 6.5h3v4h-3z M2.5 10.5h3v4h-3z'),
    s('M4.5 2.5h3v4h-3z M9.5 6.5h3v4h-3z M2.5 10.5h3v4h-3z'),
  ],
  history: [
    s('M4.5 5v2 M4.5 10v2 M8.5 3.5h6 M8.5 8.5h4 M8.5 13.5h6'),
    f('M3 2h3v3H3z'),
    t('M3 7h3v3H3z M3 12h3v3H3z'),
    s('M3.5 7.5h2v2h-2z M3.5 12.5h2v2h-2z'),
  ],
  labels: [t(LABEL_CONTOUR), s(LABEL_CONTOUR), f('M11 1h4v4h-4z')],
  radiomics: [t(FEATURE_CONTOUR), s(FEATURE_CONTOUR), s('M10.5 4.5h4 M10.5 8.5h2 M10.5 12.5h3')],
  'find-case': [s('M6.5 1.5a5 5 0 1 1 0 10a5 5 0 1 1 0-10z M10.5 10.5l4 4'), t('M4.5 4.5h4v4h-4z')],
  'shell-layout': [t('M1.5 2.5h4v11h-4z'), s('M1.5 2.5h13v11h-13z M5.5 2.5v11 M5.5 10.5h9')],
  // viewer tools
  pan: [
    t('M5.5 5.5h4v4h-4z'),
    s('M7.5 1.5v3 M7.5 10.5v4 M1.5 7.5h3 M10.5 7.5h4 M5.5 3.5l2-2l2 2 M5.5 12.5l2 2l2-2 M3.5 5.5l-2 2l2 2 M12.5 5.5l2 2l-2 2'),
  ],
  zoom: [s('M1.5 5.5v-4h4 M10.5 1.5h4v4 M14.5 10.5v4h-4 M5.5 14.5h-4v-4 M7.5 4.5v6 M4.5 7.5h6')],
  distance: [t('M5.5 2.5h5v3h-5z'), s('M5.5 2.5h5v3h-5z M1.5 7.5v6 M14.5 7.5v6 M1.5 10.5h13')],
  angle: [t('M1.5 14.5h5a5 5 0 0 0-1.9-3.9z'), s('M1.5 14.5h13 M1.5 14.5l9-11.5 M6.5 14.5a5 5 0 0 0-1.9-3.9')],
  roi: [t(ELLIPSE), s(ELLIPSE), f('M7 7h2v2H7z')],
  'clear-measures': [s('M1.5 2.5v5 M10.5 2.5v5 M1.5 5h9 M9.5 9.5l5 5 M14.5 9.5l-5 5')],
  invert: [s('M1.5 1.5h13v13h-13z'), f('M2 14L14 2v12z')],
  slab: [
    s('M1.5 1.5h13 M1.5 3.5h13 M1.5 5.5h13 M7.5 7.5v2 M5.5 8l2 2l2-2'),
    t('M1.5 11.5h13v3h-13z'),
    s('M1.5 11.5h13v3h-13z'),
  ],
  'dicom-header': [t('M4.5 6.5h2v5h-2z'), s('M2.5 1.5h8l3 3v10h-11z M10.5 1.5v3h3 M4.5 6.5h2v5h-2z M8.5 7.5h3 M8.5 10.5h3')],
  'reset-views': [t('M2.5 10.5h4v4h-4z'), s('M4.5 3.5l-2 2l2 2 M2.5 5.5h8.5a3 3 0 0 1 0 6h-4 M2.5 10.5h4v4h-4z')],
  snapshot: [t(SNAPSHOT_CONTOUR), s(SNAPSHOT_CONTOUR), s('M1.5 3.5h13v10h-13z M5.5 3.5v-2h5v2')],
  maximize: [s('M9.5 1.5h5v5 M14.5 1.5l-5 5 M6.5 14.5h-5v-5 M1.5 14.5l5-5')],
  restore: [s('M10.5 1.5v4h4 M14.5 1.5l-4 4 M5.5 14.5v-4h-4 M1.5 14.5l4-4')],
} satisfies Record<string, Shape[]>

export type CtIconName = keyof typeof CT_ICONS

export interface CtIconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: CtIconName
  size?: number
  title?: string
}

export function CtIcon({ name, size = 16, title, ...rest }: CtIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {CT_ICONS[name].map((shape, i) =>
        shape.kind === 'fill' ? (
          <path key={i} d={shape.d} fill="currentColor" />
        ) : shape.kind === 'tint' ? (
          <path key={i} d={shape.d} fill="currentColor" fillOpacity={0.4} />
        ) : (
          <path
            key={i}
            d={shape.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        ),
      )}
    </svg>
  )
}
