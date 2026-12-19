function toCursorDataUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg.trim())}")`;
}

const GRAFO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <path d="M5 27L8.5 18.5L13.5 23.5L5 27Z" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M2 30L5.6 26.4" stroke="#EA580C" stroke-width="2" stroke-linecap="round"/>
  <path d="M9.2 17.8L22.5 4.5C23.8 3.2 25.9 3.2 27.2 4.5L27.5 4.8C28.8 6.1 28.8 8.2 27.5 9.5L14.2 22.8L9.2 17.8Z" fill="#1E293B" stroke="#FFFFFF" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M11.8 15.2L16.8 20.2" stroke="#EA580C" stroke-width="2.4"/>
  <circle cx="2" cy="30" r="1.4" fill="#EA580C"/>
</svg>`;

const GOMA_UNDO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g transform="rotate(-32 16 16)">
    <rect x="6" y="10" width="10" height="12" rx="1.5" fill="#3B82F6" stroke="#FFFFFF" stroke-width="1.2"/>
    <rect x="16" y="10" width="10" height="12" rx="1.5" fill="#D96B5A" stroke="#FFFFFF" stroke-width="1.2"/>
    <line x1="16" y1="10" x2="16" y2="22" stroke="#0F172A" stroke-width="1"/>
  </g>
  <circle cx="5" cy="24" r="1.5" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="0.9"/>
</svg>`;

const GOMA_REDO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g transform="rotate(-32 16 16)">
    <rect x="6" y="10" width="10" height="12" rx="1.5" fill="#D96B5A" stroke="#FFFFFF" stroke-width="1.2"/>
    <rect x="16" y="10" width="10" height="12" rx="1.5" fill="#3B82F6" stroke="#FFFFFF" stroke-width="1.2"/>
    <line x1="16" y1="10" x2="16" y2="22" stroke="#0F172A" stroke-width="1"/>
  </g>
  <circle cx="5" cy="24" r="1.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="0.9"/>
</svg>`;

const COMPAS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <circle cx="16" cy="5.5" r="2.2" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.3"/>
  <path d="M16 3.5V1.5" stroke="#0F172A" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M14.3 7.5L8.5 27.5" stroke="#0F172A" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M17.7 7.5L23.5 27.5" stroke="#0F172A" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M14.3 7.5L8.5 27.5" stroke="#FFFFFF" stroke-width="0.8" stroke-linecap="round"/>
  <path d="M17.7 7.5L23.5 27.5" stroke="#FFFFFF" stroke-width="0.8" stroke-linecap="round"/>
  <path d="M9.5 18.5C13.5 20.5 18.5 20.5 22.5 18.5" fill="none" stroke="#1D4ED8" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="8" cy="28" r="1.6" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="0.9"/>
</svg>`;

export const CAD_CURSOR_GRAFO = `${toCursorDataUrl(GRAFO_SVG)} 2 30, crosshair`;
export const CAD_CURSOR_GOMA_UNDO = `${toCursorDataUrl(GOMA_UNDO_SVG)} 5 24, pointer`;
export const CAD_CURSOR_GOMA_REDO = `${toCursorDataUrl(GOMA_REDO_SVG)} 5 24, pointer`;
export const CAD_CURSOR_COMPAS = `${toCursorDataUrl(COMPAS_SVG)} 8 28, move`;
