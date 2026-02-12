import * as vscode from 'vscode';

const protectedBranches = ['master', 'main', 'develop'];

export function runBranchCleanup(): void {
  const terminal = vscode.window.createTerminal('Git Branch Cleanup');
  terminal.show();

  // Detect shell and use appropriate syntax
  const isWindows = process.platform === 'win32';

  if (isWindows) {
    // PowerShell syntax
    const filter = protectedBranches.map(b => `?{ $_.Trim() -ne '${b}' -and $_.Trim() -ne '* ${b}' }`).join(' | ');
    terminal.sendText(
      `git branch | %{ $_.Trim() } | ?{ -not $_.StartsWith('*') } | ${filter} | %{ git branch -D $_ }; git fetch --prune origin`
    );
  } else {
    // Bash syntax
    const filter = protectedBranches.map(b => `grep -v '^ *${b}$'`).join(' | ');
    terminal.sendText(
      `git branch | grep -v '\\*' | ${filter} | xargs -r git branch -D && git fetch --prune origin`
    );
  }
}
