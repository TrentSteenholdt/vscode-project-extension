# VSCode Project Checker

Shows a project-specific logo in the Activity Bar based on your workspace directory, with GitHub auth detection and custom command options.

![Extension Screenshot](image.png)

## Features

- **Project Logo**: Configure directory-to-logo mappings in VSCode settings. When a workspace matches a pattern, the corresponding logo is displayed in the Activity Bar. More specific patterns (longer paths) take priority over generic ones.
- **UI Management**: Add, edit, and delete mappings and custom commands directly through the extension panel - no manual JSON editing required.
- **Custom Commands**: Create custom shell command buttons with icons and danger styling. Manage them through the UI or settings JSON.
- **GitHub Auth Detection**: Optionally specify an expected `ghUser` per mapping. If the current `gh auth` user doesn't match, a warning and "Switch Account" button appear.

## Configuration

Add mappings to your `settings.json`:

```json
{
  "logoExtension.mappings": [
    {
      "pattern": "**/my-company-project",
      "logoId": "makerx",
      "label": "Company Project",
      "ghUser": "work-account"
    },
    {
      "pattern": "**/personal-stuff",
      "logoId": "personal",
      "label": "Personal"
    }
  ]
}
```

| Field     | Required | Description                                                   |
|-----------|----------|---------------------------------------------------------------|
| `pattern` | Yes      | Glob pattern matched against the workspace folder path        |
| `logoId`  | Yes      | ID of a bundled logo to show in the Activity Bar              |
| `label`   | No       | Label shown in the sidebar panel                              |
| `ghUser`  | No       | Expected GitHub CLI user. Warns if `gh auth` doesn't match    |

**Pattern Matching**: When multiple patterns match the same workspace, the extension chooses the longest (most specific) pattern. For example, if you have both `D:/Data/Repositories/Personal/**` and `D:/Data/Repositories/Personal/my-project/**`, the second pattern will be used for the `my-project` workspace.

You can also manage mappings through the UI by clicking "+ Add" in the Mappings section, or using the edit (✎) and delete (✕) buttons on existing mappings.

### Custom Commands

Create custom shell command buttons that appear in the extension panel. You can manage them through the UI (click "+ Add" in the Commands section) or by editing your settings JSON:

```json
{
  "logoExtension.customCommands": [
    {
      "label": "Clean Git Branches",
      "command": "git branch | grep -v 'master\\|main\\|develop\\|dev' | xargs git branch -D && git remote prune origin",
      "icon": "🗑️",
      "dangerous": true
    },
    {
      "label": "Run Tests",
      "command": "npm test",
      "icon": "🧪"
    },
    {
      "label": "Deploy",
      "command": "npm run deploy",
      "icon": "🚀",
      "dangerous": true
    }
  ]
}
```

Each command appears as a button in the Commands section. Click the button to execute the command in a new terminal. Use the edit (✎) and delete (✕) buttons to manage commands through the UI.

| Field       | Required | Description                              |
|-------------|----------|------------------------------------------|
| `label`     | Yes      | Button label                             |
| `command`   | Yes      | Shell command to execute in terminal     |
| `icon`      | No       | Emoji icon to show before label          |
| `dangerous` | No       | If true, shows as red danger button      |

### Available logos

Logo IDs are configured in `logos.config.json` in the extension directory. You can customize this file to add or remove logo IDs to match your own logo files in `resources/logos/`.

To customize:

1. Copy `logos.config.example.json` to `logos.config.json` (if needed)
2. Edit `logos.config.json` to add/remove logo IDs
3. Add corresponding SVG files to `resources/logos/`
4. Reload VSCode

## Install

```sh
npx @vscode/vsce package --allow-missing-repository
code --install-extension vscode-logo-extension-0.0.4.vsix
```

Or press **F5** in VSCode to launch the Extension Development Host for testing.

## Development

```sh
npm install
npm run compile   # one-time build
npm run watch     # watch mode
```

### Build and Install

Run the task **"build-and-install"** (Ctrl+Shift+P → "Tasks: Run Task" → "build-and-install"):

1. Compiles TypeScript
2. Packages the extension as `.vsix`
3. Installs it with `--force` flag

Or bind it to a keyboard shortcut in your keybindings.json:

```json
{
  "key": "ctrl+shift+b",
  "command": "workbench.action.tasks.runTask",
  "args": "build-and-install"
}
```
