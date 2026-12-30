const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function findRcedit(projectDir) {
  const localAppData = process.env.LOCALAPPDATA || '';
  const cacheDir = path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
  if (fs.existsSync(cacheDir)) {
    for (const entry of fs.readdirSync(cacheDir)) {
      const candidate = path.join(cacheDir, entry, 'rcedit-x64.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  const localRcedit = path.join(projectDir, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
  if (fs.existsSync(localRcedit)) return localRcedit;
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const projectDir = context.packager.projectDir;
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const iconPath = path.join(projectDir, 'build', 'icon.ico');

  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath)) return;

  const rcedit = findRcedit(projectDir);
  if (!rcedit) {
    console.warn('[afterPack] rcedit-x64.exe not found; skipping exe icon embed.');
    return;
  }

  execFileSync(rcedit, [
    exePath,
    '--set-icon',
    iconPath,
    '--set-version-string',
    'ProductName',
    context.packager.appInfo.productName,
    '--set-version-string',
    'FileDescription',
    context.packager.appInfo.productName,
  ]);
  console.log(`[afterPack] Embedded ${iconPath} into ${exePath}`);
};
