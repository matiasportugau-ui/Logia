export type BrandEdition = 'galpones-del-este' | 'bmc';

export interface BrandConfig {
  id: BrandEdition;
  name: string;
  shortName: string;
  tagline: string;
  hoursLabel?: string;
  logoFullUrl?: string;
  logoMarkUrl?: string;
  primaryNavy: string;
  accentHex: string;
  documentTitle: string;
}

export const BRAND_STORAGE_KEY = 'bmc_brand_edition_v1';

export const BRAND_CONFIGS: Record<BrandEdition, BrandConfig> = {
  bmc: {
    id: 'bmc',
    name: 'BMC Plegados',
    shortName: 'BMC Plegados',
    tagline: 'Portal de Plegados a Medida y Gestión de Planta',
    primaryNavy: '#0F172A',
    accentHex: '#1D4ED8',
    documentTitle: 'BMC Plegados — Plegados a Medida y Gestión de Planta',
  },
  'galpones-del-este': {
    id: 'galpones-del-este',
    name: 'Galpones del Este',
    shortName: 'Galpones del Este',
    tagline: 'La mano amiga del obrero',
    hoursLabel: 'Lunes a viernes de 8 a 12 y 14 a 17 hs en el local',
    logoFullUrl: '/assets/galpones-del-este-logo.png',
    logoMarkUrl: '/assets/galpones-del-este-mark.png',
    primaryNavy: '#0B1F3A',
    accentHex: '#EA7619',
    documentTitle: 'Galpones del Este — Plegados a Medida · La mano amiga del obrero',
  },
};

function isBrandEdition(value: string | null | undefined): value is BrandEdition {
  return value === 'bmc' || value === 'galpones-del-este';
}

function readBrandFrom(storage: Storage): BrandEdition | null {
  try {
    const value = storage.getItem(BRAND_STORAGE_KEY);
    return isBrandEdition(value) ? value : null;
  } catch {
    // Ignore storage errors in restricted iframes
    return null;
  }
}

function writeBrandTo(storage: Storage, edition: BrandEdition): void {
  try {
    storage.setItem(BRAND_STORAGE_KEY, edition);
  } catch {
    // Ignore storage errors independently so the other store can still persist
  }
}

export function loadSavedBrandEdition(): BrandEdition {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('brand');
    if (isBrandEdition(fromQuery)) return fromQuery;
  } catch {
    // Ignore URL parse errors
  }
  // Guest landing always boots Galpones unless this tab already switched
  // (sessionStorage, including a duplicated tab) or via ?brand=.
  // localStorage is written for compatibility but ignored on guest boot so a
  // stale BMC value cannot hide the Galpones landing.
  const sessionPick = readBrandFrom(window.sessionStorage);
  if (sessionPick) return sessionPick;
  return 'galpones-del-este';
}

export function saveBrandEdition(edition: BrandEdition): void {
  writeBrandTo(window.localStorage, edition);
  writeBrandTo(window.sessionStorage, edition);
}
