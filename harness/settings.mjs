import { constants, closeSync, openSync, readFileSync } from 'node:fs';

function readSettings() {
  const fd = openSync(new URL('./settings.json', import.meta.url), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const contents = JSON.parse(readFileSync(fd, 'utf8'));
    const isHostList = (list) => Array.isArray(list) && list.every((host) => typeof host === 'string' && host.trim());
    if (!isHostList(contents.domain?.block) || !isHostList(contents.domain?.allow) ||
        !contents.mcp || typeof contents.mcp !== 'object' || Array.isArray(contents.mcp) || !Array.isArray(contents.hooks)) {
      throw new Error('Invalid domain, MCP, or hooks configuration.');
    }
    return contents;
  } finally {
    closeSync(fd);
  }
}

export const settings = readSettings();
