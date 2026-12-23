import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !/\.spec\.tsx?$/.test(e.name) ? [path] : [];
  });
}

/**
 * nginx sends /api/ to the backend, so a browser link to one of this app's own route handlers must use /web-api/
 * (rewritten in next.config.mjs). A plain /api/ link works on a developer's machine and gives 404 on the servers.
 */
describe('links to this app\'s own route handlers', () => {
  // Known and separate: the sign-out redirect in the app layout.
  const known = ['/api/auth/clear-session'];

  it('never use /api/, which only the backend answers', () => {
    const wrong = sources(SRC).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/['"`](\/api(?:\/(?!v1\/)|\$\{)[^'"`]*)/g)]
        .map((m) => m[1])
        .filter((link) => !known.includes(link))
        .map((link) => `${relative(SRC, file)}: ${link}`),
    );
    expect(wrong).toEqual([]);
  });

  it('are rewritten to the route handlers', () => {
    const config = readFileSync(join(SRC, '../next.config.mjs'), 'utf8');
    expect(config).toContain("{ source: '/web-api/:path*', destination: '/api/:path*' }");
  });
});
