import type { Surface } from './geometry'

export type GlassMaterialLevel = 'subtle' | 'regular' | 'prominent' | 'max'
export type GlassSurfaceRole =
  | 'navigation'
  | 'navigation-track'
  | 'selection'
  | 'topbar'
  | 'workspace'
  | 'inspector'
  | 'control'
  | 'primary-action'
  | 'popover'
  | 'dialog'

export type GlassMaterial = {
  fillOpacity: number
  tintOpacity: number
  refractionStrength: number
  dispersion: number
  topHighlight: number
  edgeDarkening: number
  borderOpacity: number
  shadowOpacity: number
  shadowBlur: number
  hoverSpecular: number
  grain: number
}

export const MATERIALS: Record<GlassMaterialLevel, GlassMaterial> = {
  subtle: {
    fillOpacity: 0.72,
    tintOpacity: 0.04,
    refractionStrength: 0.42,
    dispersion: 0.008,
    topHighlight: 0.08,
    edgeDarkening: 0.12,
    borderOpacity: 0.12,
    shadowOpacity: 0.1,
    shadowBlur: 18,
    hoverSpecular: 0.08,
    grain: 0.004,
  },
  regular: {
    fillOpacity: 0.8,
    tintOpacity: 0.08,
    refractionStrength: 0.55,
    dispersion: 0.011,
    topHighlight: 0.12,
    edgeDarkening: 0.16,
    borderOpacity: 0.18,
    shadowOpacity: 0.14,
    shadowBlur: 24,
    hoverSpecular: 0.12,
    grain: 0.005,
  },
  prominent: {
    fillOpacity: 0.86,
    tintOpacity: 0.12,
    refractionStrength: 0.68,
    dispersion: 0.014,
    topHighlight: 0.17,
    edgeDarkening: 0.21,
    borderOpacity: 0.26,
    shadowOpacity: 0.18,
    shadowBlur: 30,
    hoverSpecular: 0.16,
    grain: 0.006,
  },
  max: {
    fillOpacity: 0.92,
    tintOpacity: 0.16,
    refractionStrength: 0.78,
    dispersion: 0.017,
    topHighlight: 0.22,
    edgeDarkening: 0.26,
    borderOpacity: 0.34,
    shadowOpacity: 0.22,
    shadowBlur: 36,
    hoverSpecular: 0.2,
    grain: 0.007,
  },
}

const ROLE_LEVELS: Record<GlassSurfaceRole, GlassMaterialLevel> = {
  navigation: 'prominent',
  'navigation-track': 'prominent',
  selection: 'subtle',
  topbar: 'prominent',
  workspace: 'regular',
  inspector: 'regular',
  control: 'subtle',
  'primary-action': 'max',
  popover: 'max',
  dialog: 'max',
}

const ROLES = new Set<GlassSurfaceRole>(
  Object.keys(ROLE_LEVELS) as GlassSurfaceRole[]
)

export function materialLevelForRole(
  role: GlassSurfaceRole
): GlassMaterialLevel {
  return ROLE_LEVELS[role]
}

export function materialForSurface(
  input: Pick<Surface, 'role'> | { role: GlassSurfaceRole }
): GlassMaterial {
  return MATERIALS[materialLevelForRole(input.role)]
}

export function surfaceRoleForElement(element: Element): GlassSurfaceRole {
  const explicit =
    element instanceof HTMLElement ? element.dataset.glassRole : undefined
  if (explicit && ROLES.has(explicit as GlassSurfaceRole))
    return explicit as GlassSurfaceRole

  const legacySurface =
    element instanceof HTMLElement ? element.dataset.glassSurface : undefined
  if (legacySurface === 'bar' || element.classList.contains('topbar'))
    return 'topbar'
  if (element.classList.contains('sidebar')) return 'navigation'
  if (legacySurface === 'content') return 'workspace'
  if (element.classList.contains('inspector') || legacySurface === 'panel')
    return 'inspector'
  if (
    element.matches(
      '[role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper] > div'
    )
  ) {
    return element.matches('[role="dialog"]') ? 'dialog' : 'popover'
  }
  if (
    element.matches(
      '.primary, .apply-button, .save-button, [data-variant="default"]'
    )
  )
    return 'primary-action'
  return 'control'
}
