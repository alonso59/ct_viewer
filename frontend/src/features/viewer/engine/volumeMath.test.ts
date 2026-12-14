// Engine math: texture mappings, 3D proxy grid, NIfTI writer (no WebGL needed)
import { apply, fromGl, invert4, labelArray, maskExtent, mul4, niftiBytes, proxyGrid, resampleNearest, roiStats, texMatrix, toGl, type Full, type Mat } from './volumeMath'
import type { Vec3 } from '../model/types'

const I4: Mat = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
]
const LPS: Mat = [
  [-0.78, 0, 0, 199],
  [0, -0.78, 0, 199],
  [0, 0, 0.8, -240],
  [0, 0, 0, 1],
]

/** NiiVue-style frac2mm: fraction 0..1 spans voxel edges (−0.5 .. n−0.5) */
const frac2mm = (A: Mat, n: Vec3): Mat =>
  mul4(A, [
    [n[0], 0, 0, -0.5],
    [0, n[1], 0, -0.5],
    [0, 0, n[2], -0.5],
    [0, 0, 0, 1],
  ])

const close = (a: number[], b: number[], eps = 1e-6) => a.forEach((x, i) => expect(Math.abs(x - (b[i] ?? NaN))).toBeLessThan(eps))

test('invert4 and gl round trips', () => {
  const inv = invert4(LPS)!
  close(mul4(LPS, inv).flat(), I4.flat())
  expect(invert4([[0, 0, 0, 0], ...I4.slice(1)])).toBeNull()
  close(fromGl(toGl(LPS)).flat(), LPS.flat())
})

test('texMatrix maps a fraction to the same voxel in native texture space', () => {
  const n: Vec3 = [4, 5, 6]
  const M = texMatrix(frac2mm(LPS, n), LPS, n)!
  // voxel (1,2,3) centre: frac = (i + 0.5) / n; texcoord = (i + 0.5) / n too
  const f: Vec3 = [1.5 / 4, 2.5 / 5, 3.5 / 6]
  close(apply(M, f), f)
})

test('proxy grid keeps the physical extent (voxel edges line up)', () => {
  const n: Vec3 = [512, 512, 601]
  const g = proxyGrid(n, LPS, 24_000_000)
  expect(g.factor).toBe(2)
  expect(g.dims).toEqual([256, 256, 301])
  // Edges of the full grid and of the proxy land on the same world points
  const edge = (A: Mat, d: Vec3): Vec3[] => [apply(A, [-0.5, -0.5, -0.5]), apply(A, [d[0] - 0.5, d[1] - 0.5, d[2] - 0.5])]
  const [a0, a1] = edge(LPS, n)
  const [b0, b1] = edge(g.affine, g.dims)
  close(a0!, b0!, 1e-4)
  close(a1!, b1!, 1e-4)
  // Small volumes are used as they are
  expect(proxyGrid([64, 64, 48], LPS, 24_000_000).factor).toBe(1)
})

test('resampleNearest keeps labels and type', () => {
  const src = Uint8Array.from({ length: 4 * 4 * 2 }, (_, i) => (i % 4 < 2 ? 1 : 2))
  const out = resampleNearest(src, [4, 4, 2], [2, 2, 1])
  expect(out).toBeInstanceOf(Uint8Array)
  expect([...out]).toEqual([1, 2, 1, 2])
})

test('niftiBytes writes a readable NIfTI-1 header', () => {
  const data = Int16Array.from([1, 2, 3, 4, 5, 6, 7, 8])
  const buf = niftiBytes(data, [2, 2, 2], LPS, { slope: 2, inter: -1, intent: 1002 })
  const v = new DataView(buf)
  expect(v.getInt32(0, true)).toBe(348)
  expect(v.getInt16(42, true)).toBe(2)
  expect(v.getInt16(68, true)).toBe(1002)
  expect(v.getInt16(70, true)).toBe(4) // DT_INT16
  expect(v.getFloat32(112, true)).toBe(2)
  expect(v.getFloat32(80, true)).toBeCloseTo(0.78, 5)
  expect(v.getInt16(254, true)).toBe(1)
  expect(v.getFloat32(280, true)).toBeCloseTo(-0.78, 5)
  expect([...new Int16Array(buf, 352)]).toEqual([...data])
})

test('labelArray picks the smallest integer type, lists the present labels and rejects non-labels', () => {
  expect(labelArray(Int16Array.from([0, 3, 3, 1, 0, 3]))).toEqual({ data: Uint8Array.from([0, 3, 3, 1, 0, 3]), values: [1, 3] })
  expect(labelArray(Int16Array.from([0, 300]))?.data).toBeInstanceOf(Uint16Array)
  expect(labelArray(Uint8Array.from([0, 0]))?.values).toEqual([])
  expect(labelArray(Float32Array.from([0, 1.5]))).toBeNull()
  expect(labelArray(Int16Array.from([-1]))).toBeNull()
  expect(labelArray(Float32Array.from([2, 2, NaN]))).toBeNull()
})

/** The unbounded scan over the ROI's whole voxel cube, as reference */
function bruteRoi(v: Full, axis: 0 | 1 | 2, halfSlice: number, center: Vec3, radiusMm: number) {
  const r = Math.min(radiusMm, 150)
  const size = [0, 1, 2].map((c) => Math.hypot(v.affine[0]![c]!, v.affine[1]![c]!, v.affine[2]![c]!) || 1)
  const c = apply(v.inv!, center)
  const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor(c[a]! - r / size[a]! - 1)))
  const hi = [0, 1, 2].map((a) => Math.min(v.dims[a]! - 1, Math.ceil(c[a]! + r / size[a]! + 1)))
  let n = 0, sum = 0, sq = 0, min = Infinity, max = -Infinity
  for (let k = lo[2]!; k <= hi[2]!; k++)
    for (let j = lo[1]!; j <= hi[1]!; j++)
      for (let i = lo[0]!; i <= hi[0]!; i++) {
        const p = apply(v.affine, [i, j, k])
        if (Math.abs(p[axis] - center[axis]) > halfSlice) continue
        const d2 = [0, 1, 2].reduce((s, a) => (a === axis ? s : s + (p[a]! - center[a]!) ** 2), 0)
        if (d2 > r * r) continue
        const val = v.data[i + j * v.dims[0] + k * v.dims[0] * v.dims[1]]! * v.slope + v.inter
        n++; sum += val; sq += val * val; min = Math.min(min, val); max = Math.max(max, val)
      }
  if (!n) return null
  const mean = sum / n
  return { n, mean, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)), min, max, areaMm2: Math.PI * r * r }
}

test('roiStats on the slab equals the scan of the whole cube, axis-aligned and oblique', () => {
  const dims: Vec3 = [24, 20, 16]
  const data = Int16Array.from({ length: dims[0] * dims[1] * dims[2] }, (_, i) => ((i * 7919) % 2001) - 1000)
  const a = Math.PI / 7
  const oblique: Mat = [
    [0.7 * Math.cos(a), -0.8 * Math.sin(a), 0.3, -5],
    [0.7 * Math.sin(a), 0.8 * Math.cos(a), -0.2, 4],
    [0.1, 0.15, 1.2, -9],
    [0, 0, 0, 1],
  ]
  for (const affine of [LPS, oblique]) {
    const v: Full = { data, dims, affine, inv: invert4(affine), slope: 2, inter: -1 }
    const mid = apply(affine, [11.3, 9.6, 7.4])
    for (const axis of [0, 1, 2] as const)
      for (const radius of [1.5, 4, 40])
        for (const half of [0.39, 0.6]) {
          const got = roiStats(v, axis, half, mid, radius)
          expect(got).toEqual(bruteRoi(v, axis, half, mid, radius))
          expect(got?.n).toBeGreaterThan(0)
        }
    expect(roiStats(v, 2, 0.5, apply(affine, [100, 100, 100]), 5)).toBeNull()
  }
})

test('maskExtent lists, per RAS axis, the slices that hold a label', () => {
  // 3 × 2 × 4 voxels; label 2 at i=1, j=0, k=0..1 and label 5 at i=2, j=1, k=3
  const data = new Uint8Array(3 * 2 * 4)
  const at = (i: number, j: number, k: number) => i + j * 3 + k * 6
  data[at(1, 0, 0)] = 2
  data[at(1, 0, 1)] = 2
  data[at(2, 1, 3)] = 5
  expect(maskExtent(data, [3, 2, 4], I4)).toEqual([[[2, 3]], [[1, 2]], [[1, 2], [4, 4]]])
  // LPS-like affine: x and y run backwards, so their slice order reverses; z is unchanged
  expect(maskExtent(data, [3, 2, 4], LPS)).toEqual([[[1, 2]], [[1, 2]], [[1, 2], [4, 4]]])
  expect(maskExtent(new Uint8Array(4), [2, 2, 1], I4)).toEqual([[], [], []])
})
