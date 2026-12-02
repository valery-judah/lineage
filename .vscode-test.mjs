// Runs the integration tests inside a real VS Code. The first run downloads VS Code into .vscode-test/.
import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
  files: 'out/test/integration/**/*.test.js',
  mocha: { ui: 'tdd', timeout: 20000 },
});
