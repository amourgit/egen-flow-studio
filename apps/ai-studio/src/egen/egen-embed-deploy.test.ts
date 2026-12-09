import { validateManifest } from '@egen-civitas/esm-embed-protocol';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const embedDirectory = path.resolve(import.meta.dirname, '../../../../deploy/ai-studio/egen');
const securityHeaders = path.resolve(import.meta.dirname, '../../../../deploy/ai-studio/nginx/security-headers.conf');

let workDirectory: string;
let html: string;
let snippet: string;

function run(env: Record<string, string>) {
  return execFileSync('sh', [path.join(embedDirectory, '40-egen-embed.sh')], {
    env: {
      PATH: process.env['PATH'] ?? '',
      EGEN_HTML_DIR: html,
      EGEN_SECURITY_SNIPPET: snippet,
      EGEN_CONFIG_TEMPLATE: path.join(embedDirectory, 'egen-config.json.template'),
      ...env,
    },
    encoding: 'utf8',
  });
}

beforeEach(() => {
  workDirectory = mkdtempSync(path.join(tmpdir(), 'egen-embed-'));
  html = path.join(workDirectory, 'html');
  snippet = path.join(workDirectory, 'security-headers.conf');
  cpSync(path.dirname(securityHeaders), path.join(workDirectory, 'nginx'), { recursive: true });
  writeFileSync(snippet, readFileSync(securityHeaders));
  execFileSync('mkdir', ['-p', html]);
});

describe('40-egen-embed.sh', () => {
  it('changes nothing without EGEN_FRAME_ANCESTORS: the app still refuses to be framed', () => {
    run({ EGEN_PUBLIC_URL: 'https://studio.example.org' });
    const headers = readFileSync(snippet, 'utf8');
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain('X-Frame-Options DENY');
    expect(existsSync(path.join(html, 'egen-config.json'))).toBe(false);
    expect(existsSync(path.join(html, 'egen-host-origins.json'))).toBe(false);
  });

  it('allows the Shell origins, drops X-Frame-Options and publishes origins and a valid declaration', () => {
    run({
      EGEN_FRAME_ANCESTORS: 'https://core.example.org, http://localhost:8080',
      EGEN_PUBLIC_URL: 'https://studio.example.org/',
      EGEN_APP_VERSION: '2.3.4',
    });

    const headers = readFileSync(snippet, 'utf8');
    expect(headers).toContain("frame-ancestors 'self' https://core.example.org http://localhost:8080;");
    expect(headers).not.toContain('X-Frame-Options');
    expect(headers).toContain("default-src 'self'");

    const origins = JSON.parse(readFileSync(path.join(html, 'egen-host-origins.json'), 'utf8')) as unknown;
    expect(origins).toEqual({ hostOrigins: ['https://core.example.org', 'http://localhost:8080'] });

    const manifest = JSON.parse(readFileSync(path.join(html, 'egen-config.json'), 'utf8')) as {
      url: string;
      version: string;
    };
    expect(manifest).toMatchObject({ url: 'https://studio.example.org', version: '2.3.4', route: 'workflow-studio' });
    expect(validateManifest(manifest as never)).toMatchObject({ ok: true });
  });

  it('ignores anything that is not an origin, and stays closed when none is valid', () => {
    run({ EGEN_FRAME_ANCESTORS: '* http://evil.example.org https://ok.example.org/path https://a.example.org;x' });
    expect(readFileSync(snippet, 'utf8')).toContain("frame-ancestors 'none'");
    expect(existsSync(path.join(html, 'egen-host-origins.json'))).toBe(false);

    run({ EGEN_FRAME_ANCESTORS: 'https://core.example.org *' });
    expect(readFileSync(snippet, 'utf8')).toContain("frame-ancestors 'self' https://core.example.org;");
  });

  it('does not publish a declaration for a public URL that is not an origin', () => {
    run({ EGEN_FRAME_ANCESTORS: 'https://core.example.org', EGEN_PUBLIC_URL: 'http://studio.example.org' });
    expect(existsSync(path.join(html, 'egen-config.json'))).toBe(false);
    expect(existsSync(path.join(html, 'egen-host-origins.json'))).toBe(true);
  });
});
