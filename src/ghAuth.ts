import * as vscode from 'vscode';
import { execFile } from 'child_process';

export interface GhAuthStatus {
  loggedIn: boolean;
  user: string | null;
}

export function getCurrentGhUser(): Promise<GhAuthStatus> {
  return new Promise((resolve) => {
    execFile('gh', ['auth', 'status'], (error, stdout, stderr) => {
      // gh auth status outputs to stderr
      const output = stderr || stdout;
      const match = output.match(/Logged in to github\.com account (\S+)/i)
        ?? output.match(/Logged in to github\.com as (\S+)/i);

      if (match) {
        resolve({ loggedIn: true, user: match[1] });
      } else {
        resolve({ loggedIn: false, user: null });
      }
    });
  });
}

export function switchGhAuth(expectedUser: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('gh', ['auth', 'switch', '--user', expectedUser], (error) => {
      if (error) {
        vscode.window.showErrorMessage(`Failed to switch GitHub account: ${error.message}`);
        resolve(false);
      } else {
        vscode.window.showInformationMessage(`Switched GitHub account to ${expectedUser}`);
        resolve(true);
      }
    });
  });
}
