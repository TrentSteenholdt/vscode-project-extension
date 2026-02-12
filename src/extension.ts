import * as vscode from 'vscode';
import { minimatch } from 'minimatch';
import { LogoViewProvider, LogoMapping, LogoMatch, CustomCommand } from './logoViewProvider';
import { getCurrentGhUser, switchGhAuth } from './ghAuth';
import { runBranchCleanup } from './gitCleanup';
import * as fs from 'fs';
import * as path from 'path';

function loadLogoIds(extensionPath: string): string[] {
  const configPath = path.join(extensionPath, 'logos.config.json');
  try {
    if (fs.existsSync(configPath)) {
      const configData = fs.readFileSync(configPath, 'utf8');
      const config = JSON.parse(configData);
      if (config.logos && Array.isArray(config.logos)) {
        return config.logos;
      }
    }
  } catch (error) {
    console.error('Failed to load logos.config.json:', error);
  }
  // Fallback to default logos
  return ['default'];
}

let LOGO_IDS: string[] = [];

const GH_POLL_INTERVAL_MS = 15_000; // check every 15 seconds

let statusBarItem: vscode.StatusBarItem;
let pollTimer: ReturnType<typeof setInterval> | undefined;

export function activate(context: vscode.ExtensionContext) {
  LOGO_IDS = loadLogoIds(context.extensionPath);
  const provider = new LogoViewProvider(context.extensionUri, LOGO_IDS);

  // Status bar item for gh auth
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  statusBarItem.command = 'logoExtension.switchGhAuth';
  context.subscriptions.push(statusBarItem);

  // Register the same provider for every logo view ID
  for (const logoId of LOGO_IDS) {
    context.subscriptions.push(
      vscode.window.registerWebviewViewProvider(`logoExtension.view.${logoId}`, provider)
    );
  }

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('logoExtension.switchGhAuth', async () => {
      const match = resolveMatch();
      if (match?.mapping.ghUser) {
        const switched = await switchGhAuth(match.mapping.ghUser);
        if (switched) {
          await refreshView(provider);
        }
      }
    }),
    vscode.commands.registerCommand('logoExtension.cleanBranches', () => {
      runBranchCleanup();
    }),
    vscode.commands.registerCommand('logoExtension.browseLogo', async () => {
      const result = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'Images': ['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp'] },
        title: 'Select Logo Image',
      });
      if (result && result[0]) {
        provider.updateLogoPath(result[0].fsPath);
      }
    }),
    vscode.commands.registerCommand('logoExtension.saveMapping', async (mapping: LogoMapping, editIndex: number | null) => {
      const config = vscode.workspace.getConfiguration('logoExtension');
      const mappings: LogoMapping[] = [...config.get<LogoMapping[]>('mappings', [])];

      const clean: LogoMapping = { pattern: mapping.pattern, logoId: mapping.logoId };
      if (mapping.label) { clean.label = mapping.label; }
      if (mapping.ghUser) { clean.ghUser = mapping.ghUser; }

      if (editIndex !== null && editIndex >= 0 && editIndex < mappings.length) {
        mappings[editIndex] = clean;
      } else {
        mappings.push(clean);
      }

      await config.update('mappings', mappings, vscode.ConfigurationTarget.Global);
    }),
    vscode.commands.registerCommand('logoExtension.deleteMapping', async (index: number) => {
      const config = vscode.workspace.getConfiguration('logoExtension');
      const mappings: LogoMapping[] = [...config.get<LogoMapping[]>('mappings', [])];

      if (index >= 0 && index < mappings.length) {
        const label = mappings[index].label || mappings[index].pattern;
        const confirm = await vscode.window.showWarningMessage(
          `Delete mapping "${label}"?`,
          { modal: true },
          'Delete'
        );
        if (confirm === 'Delete') {
          mappings.splice(index, 1);
          await config.update('mappings', mappings, vscode.ConfigurationTarget.Global);
        }
      }
    }),
    vscode.commands.registerCommand('logoExtension.runCustomCommand', async (index: number) => {
      const commands = getCustomCommands();
      if (index >= 0 && index < commands.length) {
        const cmd = commands[index];
        const terminal = vscode.window.createTerminal(`Custom: ${cmd.label}`);
        terminal.show();
        terminal.sendText(cmd.command);
      }
    }),
    vscode.commands.registerCommand('logoExtension.saveCommand', async (command: CustomCommand, editIndex: number | null) => {
      const config = vscode.workspace.getConfiguration('logoExtension');
      const commands: CustomCommand[] = [...config.get<CustomCommand[]>('customCommands', [])];

      const clean: CustomCommand = { label: command.label, command: command.command };
      if (command.icon) { clean.icon = command.icon; }
      if (command.dangerous) { clean.dangerous = command.dangerous; }

      if (editIndex !== null && editIndex >= 0 && editIndex < commands.length) {
        commands[editIndex] = clean;
      } else {
        commands.push(clean);
      }

      await config.update('customCommands', commands, vscode.ConfigurationTarget.Global);
    }),
    vscode.commands.registerCommand('logoExtension.deleteCommand', async (index: number) => {
      const config = vscode.workspace.getConfiguration('logoExtension');
      const commands: CustomCommand[] = [...config.get<CustomCommand[]>('customCommands', [])];

      if (index >= 0 && index < commands.length) {
        const label = commands[index].label;
        const confirm = await vscode.window.showWarningMessage(
          `Delete command "${label}"?`,
          { modal: true },
          'Delete'
        );
        if (confirm === 'Delete') {
          commands.splice(index, 1);
          await config.update('customCommands', commands, vscode.ConfigurationTarget.Global);
        }
      }
    })
  );

  // React to config and workspace changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('logoExtension.mappings') || e.affectsConfiguration('logoExtension.customCommands')) {
        initialUpdate(provider);
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      initialUpdate(provider);
    })
  );

  // When the webview view is first created, push fresh data
  provider.onViewReady(() => initialUpdate(provider));

  // Initial update (with warning dialog on mismatch)
  initialUpdate(provider);

  // Poll gh auth periodically to detect external switches
  pollTimer = setInterval(() => refreshView(provider), GH_POLL_INTERVAL_MS);
  context.subscriptions.push({ dispose: () => { if (pollTimer) { clearInterval(pollTimer); } } });
}

function getMappings(): LogoMapping[] {
  const config = vscode.workspace.getConfiguration('logoExtension');
  return config.get<LogoMapping[]>('mappings', []);
}

function getCustomCommands(): CustomCommand[] {
  const config = vscode.workspace.getConfiguration('logoExtension');
  return config.get<CustomCommand[]>('customCommands', []);
}

function resolveMatch(): LogoMatch | null {
  const mappings = getMappings();
  const folders = vscode.workspace.workspaceFolders;

  if (!folders || folders.length === 0 || mappings.length === 0) {
    return null;
  }

  // When multiple folders are open, check all of them and pick the most specific match
  let bestMatch: { mapping: LogoMapping; path: string } | null = null;

  for (const folder of folders) {
    const workspacePath = folder.uri.fsPath.replace(/\\/g, '/');

    for (const mapping of mappings) {
      // Try matching the workspace path and workspace path with trailing content
      // This handles patterns ending with /** which expect content inside the directory
      const matches = minimatch(workspacePath, mapping.pattern, { matchBase: true }) ||
                     minimatch(workspacePath + '/x', mapping.pattern, { matchBase: true });

      if (matches) {
        // Prefer longer/more specific patterns (e.g., "Personal/vscode-logo-extension" over "Personal")
        if (!bestMatch || mapping.pattern.length > bestMatch.mapping.pattern.length) {
          bestMatch = { mapping, path: workspacePath };
        }
      }
    }
  }

  return bestMatch ? { mapping: bestMatch.mapping, ghStatus: null } : null;
}

function updateStatusBar(match: LogoMatch | null): void {
  if (!match?.mapping.ghUser || !match.ghStatus) {
    statusBarItem.hide();
    return;
  }

  const expected = match.mapping.ghUser;
  const { loggedIn, user } = match.ghStatus;

  if (!loggedIn) {
    statusBarItem.text = '$(error) gh: not logged in';
    statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    statusBarItem.tooltip = `Expected: ${expected} — Click to switch`;
    statusBarItem.show();
  } else if (user !== expected) {
    statusBarItem.text = `$(error) gh: ${user}`;
    statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    statusBarItem.tooltip = `Expected: ${expected} — Click to switch`;
    statusBarItem.show();
  } else {
    statusBarItem.text = `$(check) gh: ${user}`;
    statusBarItem.backgroundColor = undefined;
    statusBarItem.tooltip = `GitHub account matches expected: ${expected}`;
    statusBarItem.show();
  }
}

/** Full update with warning dialog on first mismatch detection */
async function initialUpdate(provider: LogoViewProvider): Promise<void> {
  const mappings = getMappings();
  const match = resolveMatch();

  const activeLogo = match?.mapping.logoId || 'default';
  await vscode.commands.executeCommand('setContext', 'logoExtension.activeLogo', activeLogo);

  if (match && match.mapping.ghUser) {
    match.ghStatus = await getCurrentGhUser();

    if (match.ghStatus.loggedIn && match.ghStatus.user !== match.mapping.ghUser) {
      const action = await vscode.window.showWarningMessage(
        `GitHub CLI is logged in as "${match.ghStatus.user}" but this project expects "${match.mapping.ghUser}".`,
        'Switch Account'
      );
      if (action === 'Switch Account') {
        const switched = await switchGhAuth(match.mapping.ghUser);
        if (switched) {
          match.ghStatus = await getCurrentGhUser();
        }
      }
    }
  }

  updateStatusBar(match);
  provider.setMappings(mappings);
  provider.setCustomCommands(getCustomCommands());
  provider.setMatch(match);
}

/** Silent refresh — no warning dialogs, just updates UI and status bar */
async function refreshView(provider: LogoViewProvider): Promise<void> {
  const mappings = getMappings();
  const match = resolveMatch();

  const activeLogo = match?.mapping.logoId || 'default';
  await vscode.commands.executeCommand('setContext', 'logoExtension.activeLogo', activeLogo);

  if (match && match.mapping.ghUser) {
    match.ghStatus = await getCurrentGhUser();
  }

  updateStatusBar(match);
  provider.setMappings(mappings);
  provider.setCustomCommands(getCustomCommands());
  provider.setMatch(match);
}

export function deactivate() {
  if (pollTimer) {
    clearInterval(pollTimer);
  }
}
