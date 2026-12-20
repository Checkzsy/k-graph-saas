import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
const libDir = join(pkgRoot, 'lib');
mkdirSync(libDir, { recursive: true });

// 1. Build Host Cordis plugin (ESM for Node.js)
await esbuild.build({
  entryPoints: [join(pkgRoot, 'src/host/index.js')],
  outfile: join(libDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  external: ['node:*', '@deepseek-ai/*'],
  banner: {
    js: '// Built from packages/dsh-plugin/src/host/index.js — do not edit directly.',
  },
});

// 2. Build Browser Cordis client plugin wrapped in dsh's exact `window.__ModuleLoader__.load(...)`
//    closure-factory contract so `dsh-client-modules` mounts it without duplicate React instances.
const clientResult = await esbuild.build({
  entryPoints: [join(pkgRoot, 'src/client/index.jsx')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  external: [
    'react',
    'react/jsx-runtime',
    'react-dom',
    'react-dom/client',
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-client-*',
  ],
});

const cjsBody = clientResult.outputFiles[0].text;
const cssText = readFileSync(join(pkgRoot, 'src/client/styles.css'), 'utf8');

const wrappedClient = [
  '// Built from packages/dsh-plugin/src/client/index.jsx — DeepSeek Harness (dsh) client bundle.',
  `window.__ModuleLoader__.load({`,
  `  id: ${JSON.stringify(pkg.name)},`,
  `  factory: (require) => {`,
  `    var module = { exports: {} };`,
  `    var exports = module.exports;`,
  `    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });`,
  cjsBody,
  `    return module.exports;`,
  `  },`,
  `  meta: () => ({`,
  `    stylesheets: {`,
  `      "src/client/styles.css": {`,
  `        text: () => ${JSON.stringify(cssText)}`,
  `      }`,
  `    }`,
  `  })`,
  `});`,
  '',
].join('\n');

writeFileSync(join(libDir, 'client.js'), wrappedClient, 'utf8');

// 3. Build standalone MCP stdio server reusing the exact same 13 k-graph-saas tools
await esbuild.build({
  entryPoints: [join(pkgRoot, 'src/mcp/stdio-server.js')],
  outfile: join(libDir, 'mcp.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  external: ['node:*'],
  banner: {
    js: '#!/usr/bin/env node\n// Built from packages/dsh-plugin/src/mcp/stdio-server.js — do not edit directly.',
  },
});
chmodSync(join(libDir, 'mcp.js'), 0o755);

console.log(`Built ${pkg.name}: lib/index.js + lib/client.js (${Buffer.byteLength(wrappedClient)} bytes) + lib/mcp.js`);
