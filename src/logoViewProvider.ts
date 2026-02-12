import * as vscode from 'vscode';
import { GhAuthStatus } from './ghAuth';

export interface LogoMapping {
  pattern: string;
  logoId: string;
  label?: string;
  ghUser?: string;
}

export interface LogoMatch {
  mapping: LogoMapping;
  ghStatus: GhAuthStatus | null;
}

export interface CustomCommand {
  label: string;
  command: string;
  icon?: string;
  dangerous?: boolean;
}

export class LogoViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'logoExtension.logoView';

  private _views = new Map<string, vscode.WebviewView>();
  private _match: LogoMatch | null = null;
  private _showForm = false;
  private _editIndex: number | null = null;
  private _showCommandForm = false;
  private _editCommandIndex: number | null = null;
  private _allMappings: LogoMapping[] = [];
  private _customCommands: CustomCommand[] = [];
  private _onViewReady?: () => void;
  private _logoIds: string[];

  constructor(private readonly _extensionUri: vscode.Uri, logoIds: string[]) {
    this._logoIds = logoIds;
  }

  public onViewReady(callback: () => void): void {
    this._onViewReady = callback;
  }

  public setMatch(match: LogoMatch | null): void {
    this._match = match;
    this._refreshHtml();
  }

  public setMappings(mappings: LogoMapping[]): void {
    this._allMappings = mappings;
    this._refreshHtml();
  }

  public setCustomCommands(commands: CustomCommand[]): void {
    this._customCommands = commands;
    this._refreshHtml();
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    const viewId = webviewView.viewType;
    this._views.set(viewId, webviewView);

    webviewView.onDidDispose(() => {
      this._views.delete(viewId);
    });

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };

    webviewView.webview.onDidReceiveMessage((message) => {
      switch (message.command) {
        case 'switchGhAuth':
          vscode.commands.executeCommand('logoExtension.switchGhAuth');
          break;
        case 'cleanBranches':
          vscode.commands.executeCommand('logoExtension.cleanBranches');
          break;
        case 'runCustomCommand':
          vscode.commands.executeCommand('logoExtension.runCustomCommand', message.index);
          break;
        case 'showAddForm':
          this._showForm = true;
          this._editIndex = null;
          this._refreshHtml();
          break;
        case 'showEditForm':
          this._showForm = true;
          this._editIndex = message.index;
          this._refreshHtml();
          break;
        case 'cancelForm':
          this._showForm = false;
          this._editIndex = null;
          this._showCommandForm = false;
          this._editCommandIndex = null;
          this._refreshHtml();
          break;
        case 'saveMapping':
          vscode.commands.executeCommand('logoExtension.saveMapping', message.mapping, this._editIndex);
          this._showForm = false;
          this._editIndex = null;
          break;
        case 'deleteMapping':
          vscode.commands.executeCommand('logoExtension.deleteMapping', message.index);
          break;
        case 'showAddCommandForm':
          this._showCommandForm = true;
          this._editCommandIndex = null;
          this._refreshHtml();
          break;
        case 'showEditCommandForm':
          this._showCommandForm = true;
          this._editCommandIndex = message.index;
          this._refreshHtml();
          break;
        case 'saveCommand':
          vscode.commands.executeCommand('logoExtension.saveCommand', message.commandData, this._editCommandIndex);
          this._showCommandForm = false;
          this._editCommandIndex = null;
          break;
        case 'deleteCommand':
          vscode.commands.executeCommand('logoExtension.deleteCommand', message.index);
          break;
      }
    });

    webviewView.webview.html = this._getHtml(webviewView.webview);

    if (this._onViewReady) {
      this._onViewReady();
    }
  }

  public updateLogoPath(_logoPath: string): void {
    // kept for potential future use
  }

  private _refreshHtml(): void {
    for (const view of this._views.values()) {
      view.webview.html = this._getHtml(view.webview);
    }
  }

  private _getHtml(webview: vscode.Webview): string {
    if (this._showForm) {
      return this._wrapHtml(this._getFormHtml());
    }
    if (this._showCommandForm) {
      return this._wrapHtml(this._getCommandFormHtml());
    }

    const matchHtml = this._getMatchHtml(webview);
    const customCommandsHtml = this._getCustomCommandsHtml();
    const listHtml = this._getMappingsListHtml(webview);
    const commandsListHtml = this._getCommandsListHtml();

    const hasCustomCommands = this._customCommands.length > 0;
    const commandsSection = hasCustomCommands ? `
      <hr/>
      <div class="section-header">
        <span class="section-title">Commands</span>
        <button class="btn btn-small btn-primary" onclick="showAddCommandForm()">+ Add</button>
      </div>
      <div class="actions">
        ${customCommandsHtml}
      </div>
      ${commandsListHtml}
    ` : `
      <hr/>
      <div class="section-header">
        <span class="section-title">Commands</span>
        <button class="btn btn-small btn-primary" onclick="showAddCommandForm()">+ Add</button>
      </div>
      <p class="muted small">No commands configured yet.</p>
    `;

    return this._wrapHtml(`
      <div class="container">
        ${matchHtml}
        ${commandsSection}
        <hr/>
        <div class="section-header">
          <span class="section-title">Mappings</span>
          <button class="btn btn-small btn-primary" onclick="showAddForm()">+ Add</button>
        </div>
        ${listHtml}
      </div>
    `);
  }

  private _getMatchHtml(webview: vscode.Webview): string {
    if (!this._match) {
      return `
        <p class="muted">No matching project for this workspace.</p>
        <p class="muted small">Add a mapping below to get started.</p>
      `;
    }

    const { mapping, ghStatus } = this._match;

    // Logo image
    const logoId = mapping.logoId || 'default';
    const logoUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this._extensionUri, 'resources', 'logos', `${logoId}.svg`)
    );
    const logoHtml = `<img class="logo" src="${logoUri}" alt="${this._escapeHtml(logoId)}" />`;

    const labelHtml = mapping.label
      ? `<h2 class="label">${this._escapeHtml(mapping.label)}</h2>`
      : '';

    // GitHub auth
    let ghHtml = '';
    if (mapping.ghUser && ghStatus) {
      if (!ghStatus.loggedIn) {
        ghHtml = `
          <div class="gh-warning">
            <span>Not logged in to GitHub CLI</span>
            <button class="btn btn-warn" onclick="switchAuth()">Log in as ${this._escapeHtml(mapping.ghUser)}</button>
          </div>`;
      } else if (ghStatus.user !== mapping.ghUser) {
        ghHtml = `
          <div class="gh-warning">
            <span>GitHub: <strong>${this._escapeHtml(ghStatus.user!)}</strong> (expected <strong>${this._escapeHtml(mapping.ghUser)}</strong>)</span>
            <button class="btn btn-warn" onclick="switchAuth()">Switch to ${this._escapeHtml(mapping.ghUser)}</button>
          </div>`;
      } else {
        ghHtml = `
          <div class="gh-ok">
            <span>GitHub: <strong>${this._escapeHtml(ghStatus.user!)}</strong></span>
          </div>`;
      }
    }

    return `
      ${logoHtml}
      ${labelHtml}
      ${ghHtml}
    `;
  }

  private _getMappingsListHtml(webview: vscode.Webview): string {
    if (this._allMappings.length === 0) {
      return `<p class="muted small">No mappings configured yet.</p>`;
    }

    const items = this._allMappings.map((m, i) => {
      const label = m.label || m.pattern;
      const logoUri = webview.asWebviewUri(
        vscode.Uri.joinPath(this._extensionUri, 'resources', 'logos', `${m.logoId}.svg`)
      );
      // Show pattern, but extract meaningful parts (not full absolute paths)
      let displayPattern = m.pattern;
      // Remove trailing wildcards for display
      const cleanPattern = m.pattern.replace(/\/\*\*$/, '').replace(/\/\*$/, '');
      const patternParts = cleanPattern.split('/');
      // Show last 2-3 meaningful parts
      if (patternParts.length > 3) {
        displayPattern = '.../' + patternParts.slice(-2).join('/');
      } else if (patternParts.length > 0 && cleanPattern !== m.pattern) {
        displayPattern = cleanPattern;
      }

      return `
        <div class="mapping-item">
          <img class="mapping-logo" src="${logoUri}" alt="${this._escapeHtml(m.logoId)}" />
          <div class="mapping-info">
            <span class="mapping-label">${this._escapeHtml(label)}</span>
            <span class="mapping-pattern">${this._escapeHtml(displayPattern)}</span>
          </div>
          <div class="mapping-actions">
            <button class="btn-icon" onclick="editMapping(${i})" title="Edit">&#9998;</button>
            <button class="btn-icon btn-icon-danger" onclick="deleteMapping(${i})" title="Delete">&#10005;</button>
          </div>
        </div>`;
    }).join('');

    return `<div class="mappings-list">${items}</div>`;
  }

  private _getCustomCommandsHtml(): string {
    if (this._customCommands.length === 0) {
      return '';
    }

    return this._customCommands.map((cmd, i) => {
      const btnClass = cmd.dangerous ? 'btn btn-danger' : 'btn';
      const icon = cmd.icon ? `${cmd.icon} ` : '';
      return `<button class="${btnClass}" onclick="runCustomCommand(${i})">${icon}${this._escapeHtml(cmd.label)}</button>`;
    }).join('');
  }

  private _getCommandsListHtml(): string {
    if (this._customCommands.length === 0) {
      return '';
    }

    const items = this._customCommands.map((cmd, i) => {
      const icon = cmd.icon ? `${cmd.icon} ` : '';
      const dangerBadge = cmd.dangerous ? '<span class="badge-danger">⚠️</span>' : '';
      return `
        <div class="mapping-item">
          <div class="mapping-info" style="flex-grow: 1;">
            <span class="mapping-label">${icon}${this._escapeHtml(cmd.label)} ${dangerBadge}</span>
            <span class="mapping-pattern">${this._escapeHtml(cmd.command)}</span>
          </div>
          <div class="mapping-actions">
            <button class="btn-icon" onclick="editCommand(${i})" title="Edit">&#9998;</button>
            <button class="btn-icon btn-icon-danger" onclick="deleteCommand(${i})" title="Delete">&#10005;</button>
          </div>
        </div>`;
    }).join('');

    return `<div class="mappings-list">${items}</div>`;
  }

  private _getFormHtml(): string {
    const isEdit = this._editIndex !== null;
    const mapping = isEdit ? this._allMappings[this._editIndex!] : null;
    const title = isEdit ? 'Edit Mapping' : 'Add Mapping';

    const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath.replace(/\\/g, '/') ?? '';

    const logoOptions = this._logoIds.map((id: string) => {
      const selected = (mapping?.logoId === id) ? 'selected' : '';
      return `<option value="${id}" ${selected}>${id}</option>`;
    }).join('');

    return `
      <div class="container">
        <h3 class="form-title">${title}</h3>
        <div class="form-group">
          <label for="pattern">Pattern</label>
          <input type="text" id="pattern" placeholder="**/my-project" value="${this._escapeHtml(mapping?.pattern ?? workspacePath)}" />
          <span class="hint">Glob matched against workspace path</span>
        </div>
        <div class="form-group">
          <label for="logoId">Logo</label>
          <select id="logoId">
            ${logoOptions}
          </select>
        </div>
        <div class="form-group">
          <label for="label">Label <span class="optional">(optional)</span></label>
          <input type="text" id="label" placeholder="My Project" value="${this._escapeHtml(mapping?.label ?? '')}" />
        </div>
        <div class="form-group">
          <label for="ghUser">GitHub User <span class="optional">(optional)</span></label>
          <input type="text" id="ghUser" placeholder="username" value="${this._escapeHtml(mapping?.ghUser ?? '')}" />
          <span class="hint">Warns if gh auth doesn't match</span>
        </div>
        <div class="form-buttons">
          <button class="btn" onclick="cancelForm()">Cancel</button>
          <button class="btn btn-primary" onclick="saveForm()">Save</button>
        </div>
      </div>
    `;
  }

  private _getCommandFormHtml(): string {
    const isEdit = this._editCommandIndex !== null;
    const command = isEdit ? this._customCommands[this._editCommandIndex!] : null;
    const title = isEdit ? 'Edit Command' : 'Add Command';

    return `
      <div class="container">
        <h3 class="form-title">${title}</h3>
        <div class="form-group">
          <label for="cmdLabel">Label</label>
          <input type="text" id="cmdLabel" placeholder="Deploy to Production" value="${this._escapeHtml(command?.label ?? '')}" />
          <span class="hint">Button text</span>
        </div>
        <div class="form-group">
          <label for="cmdCommand">Command</label>
          <input type="text" id="cmdCommand" placeholder="npm run deploy" value="${this._escapeHtml(command?.command ?? '')}" />
          <span class="hint">Shell command to execute</span>
        </div>
        <div class="form-group">
          <label for="cmdIcon">Icon <span class="optional">(optional)</span></label>
          <input type="text" id="cmdIcon" placeholder="" value="${this._escapeHtml(command?.icon ?? '')}" maxlength="2" />
          <span class="hint">Emoji shown before label</span>
        </div>
        <div class="form-group">
          <label>
            <input type="checkbox" id="cmdDangerous" ${command?.dangerous ? 'checked' : ''} />
            Dangerous (shows as red button)
          </label>
        </div>
        <div class="form-buttons">
          <button class="btn" onclick="cancelForm()">Cancel</button>
          <button class="btn btn-primary" onclick="saveCommandForm()">Save</button>
        </div>
      </div>
    `;
  }

  private _wrapHtml(body: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <style>
    body {
      margin: 0;
      padding: 8px;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: transparent;
    }
    .container {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .logo {
      width: 64px;
      height: 64px;
      margin: 8px 0 4px;
    }
    .vscode-dark .logo,
    .vscode-high-contrast .logo {
      filter: brightness(0) invert(1);
    }
    .label {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      text-align: center;
    }
    .muted {
      color: var(--vscode-descriptionForeground);
      text-align: center;
    }
    .small { font-size: 12px; }
    hr {
      width: 100%;
      border: none;
      border-top: 1px solid var(--vscode-widget-border);
      margin: 4px 0;
    }
    .gh-warning {
      background: var(--vscode-inputValidation-warningBackground);
      border: 1px solid var(--vscode-inputValidation-warningBorder);
      border-radius: 4px;
      padding: 8px;
      width: 100%;
      box-sizing: border-box;
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .gh-ok {
      color: var(--vscode-testing-iconPassed);
      text-align: center;
    }
    .actions {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .btn {
      padding: 6px 12px;
      border: 1px solid var(--vscode-button-border);
      border-radius: 3px;
      cursor: pointer;
      font-size: 12px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
    }
    .btn:hover {
      background: var(--vscode-button-secondaryHoverBackground);
      border-color: var(--vscode-focusBorder);
    }
    .btn-primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: 1px solid var(--vscode-button-border);
    }
    .btn-primary:hover {
      background: var(--vscode-button-hoverBackground);
      border-color: var(--vscode-focusBorder);
    }
    .btn-warn {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: 1px solid var(--vscode-button-border);
    }
    .btn-warn:hover {
      background: var(--vscode-button-hoverBackground);
      border-color: var(--vscode-focusBorder);
    }
    .btn-danger {
      background: var(--vscode-inputValidation-errorBackground);
      color: var(--vscode-errorForeground);
      border: 1px solid var(--vscode-inputValidation-errorBorder);
    }
    .btn-danger:hover {
      background: var(--vscode-inputValidation-errorBackground);
      border-color: var(--vscode-inputValidation-errorBorder);
      opacity: 0.8;
    }
    .btn-small { padding: 3px 8px; font-size: 11px; }
    .actions .btn { width: 100%; }

    .section-header {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .section-title {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      color: var(--vscode-descriptionForeground);
    }

    .mappings-list {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mapping-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 8px;
      background: var(--vscode-list-hoverBackground);
      border-radius: 3px;
      gap: 8px;
    }
    .mapping-logo {
      width: 20px;
      height: 20px;
      flex-shrink: 0;
    }
    .vscode-dark .mapping-logo,
    .vscode-high-contrast .mapping-logo {
      filter: brightness(0) invert(1);
    }
    .mapping-info {
      display: flex;
      flex-direction: column;
      gap: 1px;
      overflow: hidden;
      flex: 1;
      text-align: left;
    }
    .mapping-label {
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-align: left;
    }
    .mapping-pattern {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-align: left;
    }
    .mapping-actions {
      display: flex;
      gap: 4px;
      flex-shrink: 0;
    }
    .btn-icon {
      background: none;
      border: none;
      cursor: pointer;
      color: var(--vscode-foreground);
      font-size: 14px;
      padding: 2px 4px;
      border-radius: 3px;
      opacity: 0.6;
    }
    .btn-icon:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground); }
    .btn-icon-danger:hover { color: var(--vscode-errorForeground); }

    .badge-danger {
      font-size: 10px;
      margin-left: 4px;
    }

    .form-title { margin: 0; font-size: 14px; align-self: flex-start; }
    .form-group {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .form-group label { font-size: 12px; font-weight: 500; }
    .optional { font-weight: 400; color: var(--vscode-descriptionForeground); }
    .form-group input, .form-group select {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 8px;
      font-size: 12px;
      font-family: var(--vscode-font-family);
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border);
      border-radius: 3px;
      outline: none;
    }
    .form-group input:focus, .form-group select:focus {
      border-color: var(--vscode-focusBorder);
    }
    .hint { font-size: 10px; color: var(--vscode-descriptionForeground); }
    .form-buttons {
      width: 100%;
      display: flex;
      gap: 8px;
      justify-content: flex-end;
    }
  </style>
</head>
<body>
  ${body}
  <script>
    const vscode = acquireVsCodeApi();
    function switchAuth() { vscode.postMessage({ command: 'switchGhAuth' }); }
    function cleanBranches() { vscode.postMessage({ command: 'cleanBranches' }); }
    function runCustomCommand(i) { vscode.postMessage({ command: 'runCustomCommand', index: i }); }
    function showAddForm() { vscode.postMessage({ command: 'showAddForm' }); }
    function editMapping(i) { vscode.postMessage({ command: 'showEditForm', index: i }); }
    function cancelForm() { vscode.postMessage({ command: 'cancelForm' }); }
    function deleteMapping(i) { vscode.postMessage({ command: 'deleteMapping', index: i }); }
    function saveForm() {
      const mapping = {
        pattern: document.getElementById('pattern').value,
        logoId: document.getElementById('logoId').value,
        label: document.getElementById('label').value || undefined,
        ghUser: document.getElementById('ghUser').value || undefined,
      };
      if (!mapping.pattern || !mapping.logoId) { return; }
      vscode.postMessage({ command: 'saveMapping', mapping });
    }
    function showAddCommandForm() { vscode.postMessage({ command: 'showAddCommandForm' }); }
    function editCommand(i) { vscode.postMessage({ command: 'showEditCommandForm', index: i }); }
    function deleteCommand(i) { vscode.postMessage({ command: 'deleteCommand', index: i }); }
    function saveCommandForm() {
      const commandData = {
        label: document.getElementById('cmdLabel').value,
        command: document.getElementById('cmdCommand').value,
        icon: document.getElementById('cmdIcon').value || undefined,
        dangerous: document.getElementById('cmdDangerous').checked,
      };
      if (!commandData.label || !commandData.command) { return; }
      vscode.postMessage({ command: 'saveCommand', commandData });
    }
  </script>
</body>
</html>`;
  }

  private _escapeHtml(text: string | undefined): string {
    if (!text) { return ''; }
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
