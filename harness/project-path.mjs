import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export function isInside(root, target) {
  const rel = relative(root, target);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

export async function resolveProjectPath(cwd, path) {
  if (typeof path !== 'string' || !path.trim()) throw new Error('Provide a project path.');
  const root = await realpath(cwd);
  const candidate = resolve(root, path);
  if (!isInside(root, candidate)) throw new Error('The path is outside the project.');
  const target = await realpath(candidate);
  if (!isInside(root, target)) throw new Error('The path resolves outside the project.');
  return { root, target, rel: relative(root, target) || '.', info: await stat(target) };
}

export async function readText(target, limit = 256 * 1024) {
  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) return undefined;
    const buffer = Buffer.alloc(info.size);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    const text = buffer.toString('utf8', 0, bytesRead);
    return text.includes('\0') ? undefined : text;
  } finally {
    await file.close();
  }
}
