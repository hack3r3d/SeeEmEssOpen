import { execSync } from 'child_process';
import { getCmsRoot, getBranchWords } from '../config.js';

export function randomWord() {
  const words = getBranchWords();
  return words[Math.floor(Math.random() * words.length)];
}

// input is sent on stdin: use it for text that must not reach the shell, such as a post's title
export function runGit(cmd, cwd = getCmsRoot(), input = undefined) {
  console.log('Running:', cmd);
  return execSync(cmd, { cwd, encoding: 'utf-8', input });
}

export function generateBranchName() {
  return `publish-${randomWord()}-${randomWord()}-${Date.now()}`;
}
