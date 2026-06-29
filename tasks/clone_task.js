/**
 * tasks/clone_task.js
 * ─────────────────────────────────────────────────────────
 * Task: Clone any website — saves full HTML + CSS/JS to disk.
 *
 * Output: ./cloned/<hostname>/index.html + assets/
 */

import fs   from 'fs';
import path from 'path';
import https from 'https';
import http  from 'http';
import { URL } from 'url';

import { logger }                          from '../logger.js';
import { navigate_to_url, take_screenshot } from '../tools.js';
import { AGENT_CONFIG }                    from '../config.js';

// ── Helpers ───────────────────────────────────────────────

function safeDirName(hostname) {
  return hostname.replace(/[^a-z0-9.\-_]/gi, '_');
}

function resolveUrl(rawHref, baseUrl) {
  if (!rawHref) return null;
  try { return new URL(rawHref, baseUrl).href; } catch (_) { return null; }
}

async function downloadAsset(remoteUrl, destDir, filename) {
  return new Promise(resolve => {
    try {
      const parsedUrl = new URL(remoteUrl);
      const client    = parsedUrl.protocol === 'https:' ? https : http;
      const dest      = path.join(destDir, filename);
      const file      = fs.createWriteStream(dest);

      const req = client.get(remoteUrl, { timeout: 8000 }, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
          file.close();
          try { fs.unlinkSync(dest); } catch (_) {}
          return resolve(null);
        }
        res.pipe(file);
        file.on('finish', () => { file.close(); resolve(filename); });
      });

      req.on('error', err => {
        logger.warn(`Asset download failed: ${remoteUrl} — ${err.message}`);
        file.close();
        try { fs.unlinkSync(dest); } catch (_) {}
        resolve(null);
      });

      req.on('timeout', () => {
        req.destroy();
        file.close();
        try { fs.unlinkSync(dest); } catch (_) {}
        logger.warn(`Asset timed out: ${remoteUrl}`);
        resolve(null);
      });
    } catch (err) {
      logger.warn(`Invalid URL: ${remoteUrl} — ${err.message}`);
      resolve(null);
    }
  });
}

// ─────────────────────────────────────────────────────────
// Main clone task
// ─────────────────────────────────────────────────────────
export async function runCloneTask(page, targetUrl) {
  logger.divider('TASK — Website Cloner');
  logger.info(`Target: ${targetUrl}`);

  const navResult = await navigate_to_url(page, targetUrl);
  if (!navResult.success) {
    logger.error(`Failed to navigate to: ${targetUrl}`);
    return false;
  }

  await page.waitForTimeout(3000);
  await take_screenshot(page, 'clone_source_page');

  const finalUrl = page.url();
  const { hostname } = new URL(finalUrl);

  // Build output directories
  const cloneRoot = path.resolve(AGENT_CONFIG.clonedDir);
  const siteDir   = path.join(cloneRoot, safeDirName(hostname));
  const assetsDir = path.join(siteDir, 'assets');
  [cloneRoot, siteDir, assetsDir].forEach(d => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });

  logger.info(`Output directory: ${siteDir}`);

  // Extract HTML and asset links from page
  const pageData = await page.evaluate(() => {
    const html      = document.documentElement.outerHTML;
    const cssLinks  = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(l => l.href).filter(Boolean);
    const jsSrcs    = Array.from(document.querySelectorAll('script[src]')).map(s => s.src).filter(Boolean);
    return { html, cssLinks, jsSrcs };
  });

  logger.info(`Found ${pageData.cssLinks.length} stylesheets and ${pageData.jsSrcs.length} scripts.`);

  let modifiedHtml = pageData.html;
  const downloadedMap = {};

  // Download CSS
  for (const cssUrl of pageData.cssLinks) {
    const absUrl = resolveUrl(cssUrl, finalUrl);
    if (!absUrl || downloadedMap[absUrl]) continue;
    const filename = `style_${Object.keys(downloadedMap).length}.css`;
    const result   = await downloadAsset(absUrl, assetsDir, filename);
    if (result) {
      downloadedMap[absUrl] = `assets/${filename}`;
      logger.success(`CSS: ${absUrl} → assets/${filename}`);
    }
  }

  // Download JS
  for (const jsUrl of pageData.jsSrcs) {
    const absUrl = resolveUrl(jsUrl, finalUrl);
    if (!absUrl || downloadedMap[absUrl]) continue;
    const filename = `script_${Object.keys(downloadedMap).length}.js`;
    const result   = await downloadAsset(absUrl, assetsDir, filename);
    if (result) {
      downloadedMap[absUrl] = `assets/${filename}`;
      logger.success(`JS: ${absUrl} → assets/${filename}`);
    }
  }

  // Rewrite HTML to use local paths
  for (const [remoteUrl, localPath] of Object.entries(downloadedMap)) {
    const escaped = remoteUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    modifiedHtml  = modifiedHtml.replace(new RegExp(escaped, 'g'), localPath);
  }

  // Add clone banner
  const banner = `<!-- CLONED by Website Automation Agent | Source: ${finalUrl} | Date: ${new Date().toISOString()} -->\n`;
  modifiedHtml = banner + modifiedHtml;

  // Save files
  const indexPath = path.join(siteDir, 'index.html');
  fs.writeFileSync(indexPath, modifiedHtml, 'utf8');

  const manifest = {
    source:      finalUrl,
    clonedAt:    new Date().toISOString(),
    outputDir:   siteDir,
    assets:      downloadedMap,
    totalAssets: Object.keys(downloadedMap).length,
  };
  fs.writeFileSync(path.join(siteDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  await take_screenshot(page, 'clone_FINAL');

  logger.divider('CLONE COMPLETE');
  logger.success(`✅ Website cloned to: ${siteDir}`);
  logger.info(`   HTML : ${indexPath}`);
  logger.info(`   Assets: ${Object.keys(downloadedMap).length} files in assets/`);

  return true;
}
