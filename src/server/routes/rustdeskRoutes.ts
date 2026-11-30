import express from 'express';

const RUSTDESK_CACHE_TTL_MS = 15 * 60 * 1000;

export function createRustdeskRouter(): express.Router {
  const router = express.Router();

  let rustdeskReleaseCache: {
    fetchedAt: number;
    assets: Array<{ name: string; browser_download_url: string }>;
  } | null = null;

  router.get('/api/rustdesk/official-download', async (req, res) => {
    const rawOs = String(req.query.os ?? 'Windows');
    const rawArch = String(req.query.arch ?? '').toLowerCase();
    const rawPlatform = String(req.query.platform ?? '').toLowerCase();
    const userAgent = String(req.headers['user-agent'] ?? '');
    const os =
      rawOs === 'Mac' || rawOs === 'Linux' || rawOs === 'Mobile'
        ? rawOs
        : 'Windows';
    const fallbackUrl = 'https://github.com/rustdesk/rustdesk/releases/latest';
    const iosAppStoreUrl =
      'https://apps.apple.com/app/rustdesk-remote-desktop/id1581225015';

    if (
      os === 'Mobile' &&
      (rawPlatform === 'ios' ||
        rawArch === 'ios' ||
        (rawPlatform !== 'android' && /iphone|ipad|ipod/i.test(userAgent)))
    ) {
      return res.redirect(iosAppStoreUrl);
    }

    try {
      let assets =
        rustdeskReleaseCache && Date.now() - rustdeskReleaseCache.fetchedAt < RUSTDESK_CACHE_TTL_MS
          ? rustdeskReleaseCache.assets
          : null;

      if (!assets) {
        const response = await fetch(
          'https://api.github.com/repos/rustdesk/rustdesk/releases/latest',
          {
            headers: {
              'User-Agent': 'RemoteSupport365-App',
              Accept: 'application/vnd.github.v3+json',
            },
          }
        );

        if (!response.ok) {
          assets = rustdeskReleaseCache?.assets ?? null;
          if (!assets) return res.redirect(fallbackUrl);
        } else {
          const release = (await response.json()) as {
            assets?: Array<{ name: string; browser_download_url: string }>;
          };
          assets = release.assets ?? [];
          rustdeskReleaseCache = { fetchedAt: Date.now(), assets };
        }
      }

      let asset: { name: string; browser_download_url: string } | undefined;
      if (os === 'Mac') {
        const prefersArm = rawArch === 'arm64' || rawArch === 'aarch64';
        const prefersIntel = rawArch === 'x86_64' || rawArch === 'x64' || rawArch === 'intel';
        if (prefersArm) {
          asset =
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('aarch64')) ??
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('universal'));
        } else if (prefersIntel) {
          asset =
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('x86_64')) ??
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('universal'));
        } else {
          asset =
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('universal')) ??
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('aarch64')) ??
            assets.find((a) => a.name.endsWith('.dmg') && a.name.includes('x86_64'));
        }
      } else if (os === 'Linux') {
        asset =
          assets.find(
            (a) => a.name.endsWith('.AppImage') && a.name.includes('x86_64')
          ) ??
          assets.find((a) => a.name.endsWith('.deb') && a.name.includes('x86_64'));
      } else if (os === 'Mobile') {
        // Android APK (iOS ya fue redirigido arriba a la App Store oficial)
        asset =
          assets.find(
            (a) =>
              a.name.endsWith('.apk') &&
              (a.name.includes('aarch64') || a.name.includes('universal'))
          ) ?? assets.find((a) => a.name.endsWith('.apk'));
      } else {
        asset = assets.find(
          (a) =>
            a.name.endsWith('.exe') &&
            a.name.includes('x86_64') &&
            !a.name.includes('sciter')
        );
      }

      return res.redirect(asset ? asset.browser_download_url : fallbackUrl);
    } catch {
      return res.redirect(fallbackUrl);
    }
  });

  return router;
}
