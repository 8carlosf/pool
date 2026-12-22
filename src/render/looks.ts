/** Every surface has a role; a palette says what colour each role is. */
const ROLES = ['cloth', 'wood', 'body', 'metal', 'floor', 'floor2', 'trim', 'bark', 'ground', 'ground2', 'leafA', 'leafB', 'leafC', 'rock', 'sea', 'accent', 'dark', 'line', 'line2', 'glow'] as const
/** Light and air: sky top and bottom, sun tint, shadow tint, outlines. */
const AIR = ['top', 'low', 'sun', 'shade', 'ink'] as const

export type Role = (typeof ROLES)[number]
type Air = (typeof AIR)[number]
export interface Palette { name: string; colours: Record<Role | Air, string> }

const palette = (name: string, air: string, roles: string): Palette => {
  const hex = `${air} ${roles}`.split(/\s+/)
  return { name, colours: Object.fromEntries([...AIR, ...ROLES].map((key, i) => [key, `#${hex[i]}`])) as Palette['colours'] }
}

//                       top    low    sun    shade  ink
//                       cloth  wood   body   metal  floor  floor2 trim   bark   ground ground2 leafA  leafB  leafC  rock   sea    accent dark   line   line2  glow
export const PALETTES = {
  noon: palette('Noon',   '4a9bdc b4e0ea fff0d0 7f93c8 2a3440',
    '1ca394 d99a5b f3e7cf e4b354 efe0c4 e2cba4 f7eedc 6b4a3d 8dbb3f d6c74d f08bb0 f2952a 8cc044 c0b3b4 1d9cb0 e0493a 1a2024 fffbe8 ffd23c fff0b8'),
  dune: palette('Dune',    '86c5c9 f7e3c8 fff6e2 b79ac4 2b2433',
    '58a7a6 d98b62 f3d9b8 b9b3c9 f6dfc0 e6bf98 fbeedb 7a5160 f0c493 e8ab7c e08a7a f0b46a 8fb79a c9a0a0 9fd2cf d9543f 2b2433 fffdf2 f5d447 ffe9a8'),
  foxglove: palette('Foxglove', '8fd3e8 d9f2df fff4cf 5f7fb8 24405c',
    '3d9fd0 e9a869 f4ead2 f3c64f dfe6cf bfd3b4 f5f0de 7b5a52 86cc6a b4dd72 f7a6b0 8fd067 5cb86a a9bcc4 4fc0dc f2683c 1d3448 ffffff ffd94a fff2a8'),
} satisfies Record<string, Palette>

export type PaletteId = keyof typeof PALETTES

/** What the shaders can do. 0 turns each effect off. */
export interface Params {
  /** 0 shades like light on a real surface, 1 uses flat colour with tinted shadows. */
  flat: number
  /** Shadow bands. 0 is smooth. */
  steps: number
  shade: number
  ao: number
  /** Bands in the sky, and crisp clouds. 0 is smooth. */
  skyBands: number
  line: number
  /** 0 draws outlines in ink, 1 in a darker shade of the surface. */
  lineTint: number
  grain: number
  /** Softens the distance, and near 1 also the far end of the table. */
  blur: number
  gradient: number
  disc: number
  cloud: number
  gloss: number
}

const PLAIN: Params = { flat: 0, steps: 0, shade: 0.6, ao: 0.6, skyBands: 0, line: 0, lineTint: 0, grain: 0, blur: 0, gradient: 0, disc: 0, cloud: 0, gloss: 0.3 }

export interface Style { name: string; from: string; palette: PaletteId; params: Params }

const style = (name: string, from: string, palette: PaletteId, params: Partial<Params>): Style => ({ name, from, palette, params: { ...PLAIN, ...params } })

export const STYLES = {
  babel: style('Babel', 'Chants of Sennaar', 'noon', { flat: 1, steps: 1, shade: 0.8, ao: 0.25, skyBands: 6, line: 1.1, lineTint: 0.25, gradient: 1, disc: 0.17, grain: 0.18, gloss: 0 }),
  foxglove: style('Foxglove', 'Tunic', 'foxglove', { flat: 0.45, steps: 0, shade: 0.7, ao: 1, blur: 0.3, cloud: 0.5, gradient: 0.35, gloss: 0.5 }),
  atlas: style('Atlas', 'Sable, Firewatch and Sennaar', 'dune', { flat: 0.9, steps: 2, shade: 0.55, ao: 0.4, skyBands: 6, line: 0.9, lineTint: 0.65, gradient: 0.6, disc: 0.2, cloud: 0.4, gloss: 0.1 }),
} satisfies Record<string, Style>

export type StyleId = keyof typeof STYLES

/** Everything the art settings can change, as it is copied and shared. */
export interface Look { style: StyleId; palette: PaletteId; sun: number; params: Params }
export const startLook = (style: StyleId): Look => ({ style, palette: STYLES[style].palette, sun: 0.3, params: { ...STYLES[style].params } })
