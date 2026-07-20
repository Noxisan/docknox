import { Boxes, Container, HardDrive, Layers, Network, Server } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/**
 * One fixed icon per resource type, used everywhere (§9).
 *
 * Navigation depends on this consistency: a container must carry the same glyph in the
 * sidebar, in a list row, and in a detail header, so the mapping lives in one place rather
 * than being chosen per component.
 */
export const RESOURCE_ICONS = {
  containers: Container,
  images: Layers,
  volumes: HardDrive,
  networks: Network,
  compose: Boxes,
  system: Server
} as const satisfies Record<string, LucideIcon>

export type ResourceKind = keyof typeof RESOURCE_ICONS

/** §9: 16px inline, 20px in nav. */
export const ICON_SIZE = { inline: 16, nav: 18 } as const
export const ICON_STROKE = 1.75
