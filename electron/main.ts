import { app, BrowserWindow, Menu } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import type { AppSettings } from '../shared/types';
import { DatabaseService } from './db/database';
import { RRunner } from './services/rRunner';
import { RuntimeManager } from './services/runtimeManager';
import { JobManager } from './services/jobManager';
import { CloudBackupService } from './services/cloud/CloudBackupService';
import { cleanupTempDirectory } from './services/fileManager';
import { registerIpcHandlers } from './ipc/registerHandlers';

let mainWindow: BrowserWindow | null = null;
let dbService: DatabaseService | null = null;
let tempDirGlobal = '';
let defaultSettingsGlobal: AppSettings;

function resolveResourcePath(relativePath: string): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, relativePath);
  }
  return path.join(app.getAppPath(), relativePath);
}

async function createMainWindow(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const docsDir = app.getPath('documents');
  const localAppData = process.env.LOCALAPPDATA || userDataDir;

  const projectsRoot = path.join(docsDir, 'GenomeXtract', 'Projects');
  const outputsRoot = path.join(docsDir, 'GenomeXtract', 'Outputs');
  const managedRuntimeDir = path.join(localAppData, 'GenomeXtract', 'R-Runtime');
  const managedLibraryDir = path.join(localAppData, 'GenomeXtract', 'R-Library');
  const logsRootDir = path.join(userDataDir, 'job-logs');
  tempDirGlobal = path.join(userDataDir, 'temp');

  fs.mkdirSync(projectsRoot, { recursive: true });
  fs.mkdirSync(outputsRoot, { recursive: true });
  fs.mkdirSync(tempDirGlobal, { recursive: true });

  defaultSettingsGlobal = {
    defaultProjectsDir: projectsRoot,
    defaultOutputsDir: outputsRoot,
    rRuntimeMode: 'existing',
    customRExecutable: null,
    managedRLibraryDir: managedLibraryDir,
    maxConcurrentJobs: 2,
    streamChunkLines: 50000,
    cleanupTempOnExit: true,
    cloudEnabled: false,
    colorTheme: 'light',
    rstudioExecutablePath: null,
  };

  const schemaPath = app.isPackaged
    ? path.join(process.resourcesPath, 'schema.sql')
    : path.join(app.getAppPath(), 'electron', 'db', 'schema.sql');

  const wasmDir = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist')
    : path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist');

  dbService = new DatabaseService(path.join(userDataDir, 'genomextract.db'), schemaPath, wasmDir);
  await dbService.init();

  const rScriptsDir = resolveResourcePath('R');
  const rRunner = new RRunner(rScriptsDir, tempDirGlobal);
  const runtimeManager = new RuntimeManager(rRunner, managedRuntimeDir, managedLibraryDir);
  const jobManager = new JobManager(dbService, rRunner, logsRootDir, () => mainWindow);
  const cloudService = new CloudBackupService(dbService);

  registerIpcHandlers({
    db: dbService,
    jobManager,
    runtimeManager,
    cloudService,
    tempDir: tempDirGlobal,
    defaultSettings: defaultSettingsGlobal,
    getWindow: () => mainWindow,
  });

  Menu.setApplicationMenu(null);

  const iconPath = resolveResourcePath(path.join('build', 'icon.ico'));

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: 'GenomeXtract Desktop',
    backgroundColor: '#f8fafc',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://localhost:5173' : null);
  if (devServerUrl && !app.isPackaged) {
    try {
      await mainWindow.loadURL(devServerUrl);
    } catch {
      await mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
    }
  } else {
    await mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createMainWindow);

app.on('window-all-closed', () => {
  if (dbService && defaultSettingsGlobal) {
    const s = dbService.getSettings(defaultSettingsGlobal);
    if (s.cleanupTempOnExit && tempDirGlobal) {
      cleanupTempDirectory(tempDirGlobal);
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createMainWindow();
  }
});

