const P: Record<string, string> = {
  new: 'M5 2h6l4 4v12H5zM11 2v4h4M10 9v6M7 12h6',
  open: 'M2 16V4h5l2 2h7v3M2 16l3-7h14l-3 7z',
  save: 'M3 3h11l3 3v11H3zM6 3v5h7V3M6 17v-6h8v6',
  saveas: 'M3 3h11l3 3v4M3 3v14h6M6 3v5h7V3M11 17l1-3 5-5 2 2-5 5z',
  undo: 'M7 4L3 8l4 4M3 8h9a5 5 0 010 10H8', redo: 'M13 4l4 4-4 4M17 8H8a5 5 0 000 10h4',
  tint: 'M3 3h14v14H3zM3 8h14M8 3v14', report: 'M5 2h10v16H5zM8 6h4M8 9h4M8 12h3',
  sun: 'M10 6a4 4 0 100 8 4 4 0 000-8zM10 1v2M10 17v2M1 10h2M17 10h2M4 4l1 1M15 15l1 1M16 4l-1 1M5 15l-1 1', moon: 'M16 12A7 7 0 018 3a7 7 0 108 9z',
  error: 'M10 2a8 8 0 100 16 8 8 0 000-16zM7 7l6 6M13 7l-6 6', warning: 'M10 3l8 14H2zM10 8v4M10 14v1', info: 'M10 2a8 8 0 100 16 8 8 0 000-16zM10 9v5M10 6v1',
}
export const Icon = ({ name, size = 16 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name]} /></svg>
)
