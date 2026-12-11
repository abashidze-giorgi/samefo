import {
  DEFAULT_DESKTOP_HARDWARE_SETTINGS,
  type DesktopHardwareSettings,
  type DesktopRenderQuality,
  type DesktopTargetFps,
  type FeodalebiDesktopBridge,
} from './types.ts';

const WEB_HARDWARE_PREFS_KEY = 'feodalebi_graphics_settings_v1';

type SettingsListener = (settings: DesktopHardwareSettings) => void;

const listeners = new Set<SettingsListener>();

let cachedSettings: DesktopHardwareSettings = readWebFallbackSettings();
let desktopHydrated = false;

export function getDesktopBridge(): FeodalebiDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.feodalebiDesktop;
  return bridge && bridge.isDesktop === true ? bridge : null;
}

export function isDesktopApp(): boolean {
  return getDesktopBridge() !== null;
}

function sanitizeSettings(
  raw: Partial<DesktopHardwareSettings> | null | undefined,
): DesktopHardwareSettings {
  const fpsRaw = raw?.targetFps;
  const targetFps: DesktopTargetFps =
    fpsRaw === 120 || fpsRaw === 0 || fpsRaw === 60 ? fpsRaw : 60;

  const qualityRaw = raw?.renderQuality;
  const renderQuality: DesktopRenderQuality =
    qualityRaw === 'balanced' || qualityRaw === 'performance' || qualityRaw === 'high'
      ? qualityRaw
      : 'high';

  return {
    hardwareAcceleration:
      typeof raw?.hardwareAcceleration === 'boolean'
        ? raw.hardwareAcceleration
        : DEFAULT_DESKTOP_HARDWARE_SETTINGS.hardwareAcceleration,
    targetFps,
    renderQuality,
    fullscreen:
      typeof raw?.fullscreen === 'boolean'
        ? raw.fullscreen
        : DEFAULT_DESKTOP_HARDWARE_SETTINGS.fullscreen,
    simulationWorkerEnabled:
      typeof raw?.simulationWorkerEnabled === 'boolean'
        ? raw.simulationWorkerEnabled
        : DEFAULT_DESKTOP_HARDWARE_SETTINGS.simulationWorkerEnabled,
  };
}

function readWebFallbackSettings(): DesktopHardwareSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_DESKTOP_HARDWARE_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(WEB_HARDWARE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_DESKTOP_HARDWARE_SETTINGS };
    return sanitizeSettings(JSON.parse(raw) as Partial<DesktopHardwareSettings>);
  } catch {
    return { ...DEFAULT_DESKTOP_HARDWARE_SETTINGS };
  }
}

function writeWebFallbackSettings(settings: DesktopHardwareSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WEB_HARDWARE_PREFS_KEY, JSON.stringify(settings));
  } catch {
    // ignore private mode / storage limits
  }
}

function notifyListeners(next: DesktopHardwareSettings): void {
  cachedSettings = next;
  for (const listener of listeners) {
    try {
      listener(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function getCachedHardwareSettings(): DesktopHardwareSettings {
  return cachedSettings;
}

export function subscribeHardwareSettings(listener: SettingsListener): () => void {
  listeners.add(listener);
  if (!desktopHydrated && isDesktopApp()) {
    void loadHardwareSettings();
  }
  return () => {
    listeners.delete(listener);
  };
}

export async function loadHardwareSettings(): Promise<DesktopHardwareSettings> {
  const bridge = getDesktopBridge();
  if (bridge) {
    try {
      const fromDisk = await bridge.getHardwareSettings();
      desktopHydrated = true;
      const clean = sanitizeSettings(fromDisk);
      writeWebFallbackSettings(clean);
      notifyListeners(clean);
      return clean;
    } catch {
      return cachedSettings;
    }
  }
  const webSettings = readWebFallbackSettings();
  notifyListeners(webSettings);
  return webSettings;
}

export async function saveHardwareSettings(
  partial: Partial<DesktopHardwareSettings>,
): Promise<{ settings: DesktopHardwareSettings; requiresRestart: boolean }> {
  const bridge = getDesktopBridge();
  if (bridge) {
    const res = await bridge.updateHardwareSettings(partial);
    desktopHydrated = true;
    const clean = sanitizeSettings(res.settings);
    writeWebFallbackSettings(clean);
    notifyListeners(clean);
    return { settings: clean, requiresRestart: res.requiresRestart };
  }

  const next = sanitizeSettings({ ...cachedSettings, ...partial });
  writeWebFallbackSettings(next);
  notifyListeners(next);
  return { settings: next, requiresRestart: false };
}

/**
 * Resolves the effective Canvas devicePixelRatio cap based on user render quality preference.
 */
export function resolveEffectiveDpr(quality: DesktopRenderQuality): number {
  const nativeDpr =
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (quality === 'performance') return 1;
  if (quality === 'balanced') return Math.min(nativeDpr, 1.35);
  return Math.min(nativeDpr, 2);
}

/**
 * Detects real WebGL GPU renderer string for the Hardware settings display.
 */
export function detectGpuRendererName(): string {
  if (typeof document === 'undefined') return 'უცნობი GPU';
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return 'პროგრამული რენდერი (WebGL მიუწვდომელია)';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof renderer === 'string' && renderer.trim()) {
        return renderer.trim();
      }
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return typeof fallback === 'string' && fallback.trim()
      ? fallback.trim()
      : 'აპარატურული GPU';
  } catch {
    return 'აპარატურული GPU';
  }
}
