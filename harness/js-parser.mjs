import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const dependencies = process.env.LOCAL_AGENT_DEPS ?? join(homedir(), '.local/share/qwen4-macmini');
const require = createRequire(join(dependencies, 'little-coder/node_modules/little-coder/package.json'));

// Playwright bundles this parser. The wrapper disables project Babel settings
// and parses sources without running them or resolving their imports.
export function parseJavaScript(text, target) {
  const { babelParse } = require(join(dirname(require.resolve('playwright/package.json')),
    'lib/transform/babelBundle.js'));
  return babelParse(text, target, true);
}
