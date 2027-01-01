export const groupColors = ['blue', 'amber', 'violet', 'rose'] as const
export type GroupColor = (typeof groupColors)[number] | `#${string}`
export const isCustomColor = (value: string): value is `#${string}` => /^#[0-9a-f]{6}$/i.test(value)

const paints = {
  blue: { accent: '#1386b9', tint: '#e7f3fa' },
  amber: { accent: '#c5770a', tint: '#fff2d9' },
  violet: { accent: '#8953e2', tint: '#f1ebfc' },
  rose: { accent: '#d14875', tint: '#fcebf1' },
}

export const groupPaint = (color: GroupColor = 'blue') =>
  isCustomColor(color) ? { accent: color, tint: `color-mix(in srgb, ${color} 12%, white)` } : paints[color]

// Choose once on creation, never from display order. Older groups render in blue.
export function nextGroupColor(groups: { color?: GroupColor }[] = []) {
  return groupColors.find((color) => groups.every((g) => (g.color ?? 'blue') !== color)) ?? 'blue'
}
