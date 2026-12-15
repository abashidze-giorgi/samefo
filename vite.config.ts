import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const GITHUB_RAW_BASE =
  'https://raw.githubusercontent.com/abashidze-giorgi/samefo/main';
const BASE_SEMVER: string = (() => {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8'),
    ) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.trim()
      ? pkg.version.trim()
      : '2.3.0';
  } catch {
    return '2.3.0';
  }
})();

interface GeneratedAssetEntry {
  id: string;
  category: 'image' | 'audio' | 'video' | 'config' | 'map';
  url: string;
  githubPath: string;
  size: number;
  hash: string;
}

function sha256Short(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

function collectDirectoryAssets(
  rootDir: string,
  relDir: string,
  urlPrefix: string,
  category: 'image' | 'audio' | 'video',
  allowedExts: Set<string>,
): GeneratedAssetEntry[] {
  const absDir = path.resolve(rootDir, relDir);
  if (!fs.existsSync(absDir)) return [];
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  const results: GeneratedAssetEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!allowedExts.has(ext)) continue;
    const absFile = path.join(absDir, entry.name);
    const buf = fs.readFileSync(absFile);
    const normalizedRel = `${relDir.replace(/\\/g, '/')}/${entry.name}`;
    results.push({
      id: `${category}:${entry.name}`,
      category,
      url: `${urlPrefix}/${entry.name}`,
      githubPath: normalizedRel,
      size: buf.byteLength,
      hash: sha256Short(buf),
    });
  }

  return results.sort((a, b) => a.url.localeCompare(b.url));
}

const BASE_PRINCIPALITIES = [
  'adjara',
  'guria',
  'samegrelo',
  'abkhazia',
  'svaneti',
  'racha_lechkhumi',
  'imereti',
  'samtskhe_javakheti',
  'shida_kartli',
  'kvemo_kartli',
  'mtskheta_mtianeti',
  'kakheti',
] as const;
const BASE_SPRITE_CATEGORIES = ['units', 'buildings', 'resources'] as const;

/**
 * Recursively scans /public/assets/sprites/{principality}/{category}/{element}/{state}/
 * and collects all sprite image files along with a lookup table for generatedSpriteIndex.ts.
 * Base {principality}/{category} folders are maintained automatically; deeper
 * {elementId}/{state}/{subState}/{direction8} folders are created on-demand when sprites are added.
 */
function collectHierarchicalSprites(
  rootDir: string,
  allowedExts: Set<string>,
): {
  entries: GeneratedAssetEntry[];
  spriteIndexMap: Record<string, string>;
} {
  const spritesRoot = path.resolve(rootDir, 'public/assets/sprites');
  const entries: GeneratedAssetEntry[] = [];
  const spriteIndexMap: Record<string, string> = {};

  // On remote/container deploys where .dockerignore/.gcloudignore excluded local sprites,
  // skip scanning so we do not create empty folders or wipe the committed sprite index.
  if (!fs.existsSync(spritesRoot)) {
    return { entries, spriteIndexMap };
  }

  for (const p of BASE_PRINCIPALITIES) {
    for (const c of BASE_SPRITE_CATEGORIES) {
      fs.mkdirSync(path.join(spritesRoot, p, c), { recursive: true });
    }
  }

  const walk = (currentDir: string, relParts: string[]) => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.isDirectory()) {
        walk(path.join(currentDir, entry.name), [...relParts, entry.name]);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!allowedExts.has(ext)) continue;
        const absFile = path.join(currentDir, entry.name);
        const buf = fs.readFileSync(absFile);
        const relInsideSprites = [...relParts, entry.name].join('/');
        const publicUrl = `/assets/sprites/${relInsideSprites}`;
        const githubPath = `public/assets/sprites/${relInsideSprites}`;

        entries.push({
          id: `sprite:${relInsideSprites}`,
          category: 'image',
          url: publicUrl,
          githubPath,
          size: buf.byteLength,
          hash: sha256Short(buf),
        });

        // relParts = [principality, category, elementId, state, ...optional subState / direction8]
        if (relParts.length >= 4) {
          const stateKey = relParts.join('/');
          if (!spriteIndexMap[stateKey] || entry.name.startsWith('sprite.')) {
            spriteIndexMap[stateKey] = publicUrl;
          }
        }
      }
    }
  };

  walk(spritesRoot, []);
  entries.sort((a, b) => a.url.localeCompare(b.url));
  return { entries, spriteIndexMap };
}

function syncGeneratedSpriteIndexFile(
  rootDir: string,
  spriteIndexMap: Record<string, string>,
): void {
  const sortedKeys = Object.keys(spriteIndexMap).sort();
  // Preserve committed generatedSpriteIndex.ts when local media files are excluded from deploy.
  if (sortedKeys.length === 0) return;

  const targetFile = path.resolve(rootDir, 'src/game/generatedSpriteIndex.ts');
  const lines: string[] = [
    '/**',
    ' * Auto-generated by vite.config.ts (feodalebi-asset-manifest-and-copy).',
    ' * Maps "{principality}/{category}/{elementId}/{state}" to the public sprite URL',
    ' * discovered under /public/assets/sprites/.',
    ' */',
    'export const AVAILABLE_SPRITE_PATHS: Record<string, string> = {',
  ];
  for (const k of sortedKeys) {
    lines.push(`  '${k}':\n    '${spriteIndexMap[k]}',`);
  }
  lines.push('};\n');
  const nextContent = lines.join('\n');

  const existing = fs.existsSync(targetFile)
    ? fs.readFileSync(targetFile, 'utf-8')
    : '';
  if (existing !== nextContent) {
    fs.writeFileSync(targetFile, nextContent, 'utf-8');
  }
}

function readPreservedMediaAssets(rootDir: string): GeneratedAssetEntry[] {
  const existingManifestPath = path.resolve(rootDir, 'public/version.json');
  if (!fs.existsSync(existingManifestPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(existingManifestPath, 'utf-8'));
    if (!Array.isArray(parsed?.assets)) return [];
    return parsed.assets.filter(
      (entry: GeneratedAssetEntry) =>
        entry &&
        entry.category !== 'config' &&
        typeof entry.url === 'string' &&
        typeof entry.githubPath === 'string',
    );
  } catch {
    return [];
  }
}

function buildVersionManifest(rootDir: string) {
  const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.svg']);
  const audioExts = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.webm']);
  const videoExts = new Set(['.mp4', '.webm', '.mov']);

  const { entries: hierarchicalSprites, spriteIndexMap } =
    collectHierarchicalSprites(rootDir, imageExts);

  syncGeneratedSpriteIndexFile(rootDir, spriteIndexMap);

  const collectMapBlueprintAssets = (): GeneratedAssetEntry[] => {
    const mapsRoot = path.resolve(rootDir, 'public/assets/maps');
    if (!fs.existsSync(mapsRoot)) return [];
    const results: GeneratedAssetEntry[] = [];
    const walkMaps = (currentDir: string, relParts: string[]) => {
      const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of dirEntries) {
        if (entry.isDirectory()) {
          walkMaps(path.join(currentDir, entry.name), [...relParts, entry.name]);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
          const absFile = path.join(currentDir, entry.name);
          const buf = fs.readFileSync(absFile);
          const relInsideMaps = [...relParts, entry.name].join('/');
          results.push({
            id: `map:${relInsideMaps}`,
            category: 'map',
            url: `/assets/maps/${relInsideMaps}`,
            githubPath: `public/assets/maps/${relInsideMaps}`,
            size: buf.byteLength,
            hash: sha256Short(buf),
          });
        }
      }
    };
    walkMaps(mapsRoot, []);
    return results.sort((a, b) => a.url.localeCompare(b.url));
  };

  const scannedMediaAssets: GeneratedAssetEntry[] = [
    ...hierarchicalSprites,
    ...collectMapBlueprintAssets(),
    ...collectDirectoryAssets(
      rootDir,
      'src/assets/images',
      '/src/assets/images',
      'image',
      imageExts,
    ),
    ...collectDirectoryAssets(
      rootDir,
      'public/audio',
      '/audio',
      'audio',
      audioExts,
    ),
    ...collectDirectoryAssets(
      rootDir,
      'src/assets/audio',
      '/src/assets/audio',
      'audio',
      audioExts,
    ),
    ...collectDirectoryAssets(
      rootDir,
      'public/video',
      '/video',
      'video',
      videoExts,
    ),
    ...collectDirectoryAssets(
      rootDir,
      'src/assets/video',
      '/src/assets/video',
      'video',
      videoExts,
    ),
  ];

  const assets: GeneratedAssetEntry[] =
    scannedMediaAssets.length > 0
      ? scannedMediaAssets
      : readPreservedMediaAssets(rootDir);

  const configPath = path.resolve(rootDir, 'config/game-parameters.json');
  if (fs.existsSync(configPath)) {
    const buf = fs.readFileSync(configPath);
    assets.push({
      id: 'config:game-parameters.json',
      category: 'config',
      url: '/config/game-parameters.json',
      githubPath: 'config/game-parameters.json',
      size: buf.byteLength,
      hash: sha256Short(buf),
    });
  }

  const combinedHash = crypto
    .createHash('sha256')
    .update(assets.map((a) => `${a.url}:${a.hash}:${a.size}`).join('|'))
    .digest('hex')
    .slice(0, 8);

  const codeHash = computeSourceHash(rootDir, combinedHash);
  const totalBytes = assets.reduce((sum, a) => sum + a.size, 0);

  return {
    version: `${BASE_SEMVER}-${combinedHash}`,
    buildId: `${BASE_SEMVER}-${codeHash}`,
    baseVersion: BASE_SEMVER,
    buildTimestamp: Date.now(),
    minClientVersion: '1.0.0',
    githubBaseUrl: GITHUB_RAW_BASE,
    totalBytes,
    assetCount: assets.length,
    assets,
  };
}

function computeSourceHash(rootDir: string, assetHash: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(assetHash);

  const hashFile = (absPath: string, relLabel: string) => {
    if (!fs.existsSync(absPath)) return;
    hash.update(`|${relLabel}:`);
    hash.update(fs.readFileSync(absPath));
  };

  const walkDir = (absDir: string, relPrefix: string) => {
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const rel = `${relPrefix}/${entry.name}`;
      if (
        rel === 'src/game/generatedSpriteIndex.ts' ||
        rel === 'src/assets' ||
        rel.startsWith('src/assets/')
      ) {
        continue;
      }
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walkDir(full, rel);
      } else if (entry.isFile()) {
        hashFile(full, rel);
      }
    }
  };

  walkDir(path.resolve(rootDir, 'src'), 'src');
  hashFile(path.resolve(rootDir, 'index.html'), 'index.html');
  hashFile(path.resolve(rootDir, 'package.json'), 'package.json');
  hashFile(path.resolve(rootDir, 'server.ts'), 'server.ts');

  return hash.digest('hex').slice(0, 8);
}

function generateAssetManifestPlugin(rootDir: string): Plugin {
  const writeManifestTo = (targetDir: string) => {
    if (!fs.existsSync(targetDir)) return;
    const manifest = buildVersionManifest(rootDir);
    fs.writeFileSync(
      path.join(targetDir, 'version.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf-8',
    );
  };

  return {
    name: 'feodalebi-asset-manifest-and-copy',
    buildStart() {
      writeManifestTo(path.resolve(rootDir, 'public'));
    },
    configureServer() {
      writeManifestTo(path.resolve(rootDir, 'public'));
    },
    closeBundle(error?: Error) {
      if (error) return;
      const distDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(distDir)) return;

      // Strip media and map blueprint directories from dist/ because all sprites, maps, audio, and video
      // are served exclusively from GitHub Raw CDN (keeps dist/ ~1.5 MB).
      const excludedDistMediaDirs = [
        path.join(distDir, 'assets/sprites'),
        path.join(distDir, 'assets/maps'),
        path.join(distDir, 'assets/aistudio'),
        path.join(distDir, 'audio'),
        path.join(distDir, 'video'),
        path.join(distDir, 'src/assets'),
      ];
      for (const dir of excludedDistMediaDirs) {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }

      // Copy config/game-parameters.json into dist/config/game-parameters.json
      const srcConfig = path.resolve(rootDir, 'config/game-parameters.json');
      const distConfigDir = path.resolve(distDir, 'config');
      if (fs.existsSync(srcConfig)) {
        fs.mkdirSync(distConfigDir, { recursive: true });
        fs.copyFileSync(
          srcConfig,
          path.join(distConfigDir, 'game-parameters.json'),
        );
      }

      writeManifestTo(path.resolve(rootDir, 'public'));
      writeManifestTo(distDir);
    },
  };
}

export default defineConfig(() => {
  const initialManifest = buildVersionManifest(import.meta.dirname);
  return {
    define: {
      __APP_BASE_VERSION__: JSON.stringify(initialManifest.baseVersion),
      __APP_BUILD_ID__: JSON.stringify(initialManifest.buildId),
      __APP_BUILD_TIMESTAMP__: JSON.stringify(initialManifest.buildTimestamp),
    },
    plugins: [
      react(),
      tailwindcss(),
      generateAssetManifestPlugin(import.meta.dirname),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'ფეოდალები — საქართველოს სტრატეგია',
          short_name: 'ფეოდალები',
          description:
            'შუასაუკუნეების საქართველოს მოდულური 2.5D იზომეტრიული მულტიფლეიერ სტრატეგია.',
          theme_color: '#1B241E',
          background_color: '#1B241E',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          lang: 'ka',
          categories: ['games', 'strategy'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: [
            '**/assets/sprites/**',
            '**/assets/maps/**',
            '**/assets/aistudio/**',
            '**/src/assets/**',
          ],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/ws/,
            /^\/version\.json$/,
            /^\/config\//,
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/raw\.githubusercontent\.com\/abashidze-giorgi\/samefo\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'feodalebi-assets-v1',
                expiration: {
                  maxEntries: 3000,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/(?:assets\/sprites|src\/assets\/images)\/.*\.(?:jpg|jpeg|png|webp|svg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'feodalebi-assets-v1',
                expiration: {
                  maxEntries: 2500,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/(?:audio|src\/assets\/audio)\/.*\.(?:mp3|ogg|wav|m4a|webm)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'feodalebi-assets-v1',
                expiration: {
                  maxEntries: 500,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/config\/game-parameters\.json$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'feodalebi-assets-v1',
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
