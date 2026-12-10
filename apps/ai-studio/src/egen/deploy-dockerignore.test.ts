import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const REGEXP_SPECIAL = String.raw`\^$.+()[]{}|`;

// A .dockerignore pattern as a regex: a single star stays inside a path segment, a double star crosses them,
// and a double star followed by a slash may match nothing.
function toRegExp(pattern: string): RegExp {
  const trimmed = pattern.replaceAll(/^\/+|\/+$/g, '');
  let body = '';
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed.charAt(index);
    if (trimmed.startsWith('**/', index)) {
      body += '(?:.*/)?';
      index += 2;
    } else if (trimmed.startsWith('**', index)) {
      body += '.*';
      index += 1;
    } else if (char === '*') {
      body += '[^/]*';
    } else if (char === '?') {
      body += '[^/]';
    } else {
      body += REGEXP_SPECIAL.includes(char) ? `\\${char}` : char;
    }
  }
  return new RegExp(`^${body}$`);
}

/** Docker's rule: the last matching line wins, and a pattern matching a parent directory matches its content. */
function isIgnored(file: string, lines: string[]): boolean {
  const parents = file.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'));
  let ignored = false;
  for (const line of lines) {
    const negated = line.startsWith('!');
    const regexp = toRegExp(negated ? line.slice(1) : line);
    if (parents.some((candidate) => regexp.test(candidate))) ignored = !negated;
  }
  return ignored;
}

const rules = read('.dockerignore')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'));

// Files the Dockerfile copies from the build context (not `--from` another stage).
const sources = read('deploy/ai-studio/Dockerfile')
  .split('\n')
  .filter((line) => /^COPY\s/.test(line) && !line.includes('--from='))
  .map((line) => line.split(/\s+/).filter((word) => !word.startsWith('--')))
  .flatMap((words) => words.slice(1, -1))
  .filter((source) => !['.', './'].includes(source));

describe('.dockerignore against the Dockerfile', () => {
  it('finds the COPY sources it is meant to guard', () => {
    expect(sources).toContain('deploy/ai-studio/egen/40-egen-embed.sh');
  });

  it.each(sources)('lets %s into the build context', (source) => {
    // The contact form's files are written by the deploy workflow just before the build: guard their directory.
    const checked = existsSync(path.join(root, source)) ? source : path.dirname(source);
    expect(existsSync(path.join(root, path.dirname(source))), `${path.dirname(source)} does not exist`).toBe(true);
    expect(isIgnored(checked, rules), `${checked} is excluded by .dockerignore`).toBe(false);
  });

  it('still keeps certificate material and local secrets out', () => {
    for (const secret of [
      'deploy/ai-studio/tls/server.pem',
      'deploy/ai-studio/egen/private.key',
      '.env',
      'apps/backend/.env.local',
    ]) {
      expect(isIgnored(secret, rules), secret).toBe(true);
    }
    expect(isIgnored('deploy/ai-studio/.env.example', rules)).toBe(true);
  });
});
