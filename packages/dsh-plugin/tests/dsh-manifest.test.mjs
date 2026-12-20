import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

test('package.json declares valid dsh.bundle + dsh.client manifests and exports', () => {
  const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@k-graph-saas/dsh-plugin');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh?.client?.platform, 'web');
  assert.ok(Array.isArray(pkg.dsh?.client?.inject));
  assert.equal(pkg.exports['.'], './lib/index.js');
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.equal(pkg.exports['./mcp'], './lib/mcp.js');
  assert.equal(pkg.exports['./package.json'], './package.json');
  assert.equal(pkg.bin['k-graph-saas-mcp'], './lib/mcp.js');
  assert.ok(existsSync(join(pkgRoot, 'cordis.patch.yml')));
});

test('built lib/index.js exports Cordis Host plugin entry', async () => {
  const hostFile = join(pkgRoot, 'lib/index.js');
  assert.ok(existsSync(hostFile), 'Run `npm run build` before testing built artifacts');
  const mod = await import(hostFile);
  assert.equal(mod.name, 'k-graph-saas');
  assert.equal(typeof mod.apply, 'function');
});

test('built lib/client.js conforms to dsh window.__ModuleLoader__.load closure-factory contract', () => {
  const clientFile = join(pkgRoot, 'lib/client.js');
  assert.ok(existsSync(clientFile), 'Run `npm run build` before testing built artifacts');
  const code = readFileSync(clientFile, 'utf8');

  let loaded = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          loaded = entry;
        },
      },
    },
  };
  vm.runInNewContext(code, sandbox);

  assert.ok(loaded, 'client.js must call window.__ModuleLoader__.load(...)');
  assert.equal(loaded.id, '@k-graph-saas/dsh-plugin');
  assert.equal(typeof loaded.factory, 'function');
  assert.equal(typeof loaded.meta, 'function');

  const meta = loaded.meta();
  assert.ok(meta.stylesheets && meta.stylesheets['src/client/styles.css']);
  assert.match(meta.stylesheets['src/client/styles.css'].text(), /\.kg-root/);

  // Materialize factory with lightweight React stubs to verify Cordis client exports
  const fakeReact = {
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
    Fragment: Symbol('Fragment'),
  };
  const exports = loaded.factory((spec) => {
    if (spec === 'react') return fakeReact;
    if (spec === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null, Fragment: fakeReact.Fragment };
    throw new Error(`Unexpected external require: ${spec}`);
  });

  assert.deepEqual(Array.from(exports.inject), ['slots']);
  assert.equal(typeof exports.apply, 'function');

  // Verify apply() registers main panel, left sidebar nav, and right sidebar tab
  const registeredSlots = [];
  const registeredRightTabs = [];
  const fakeCtx = {
    get: () => ({ startSession: () => {} }),
    effect: (fn) => fn(),
    inject: (_deps, fn) => fn({
      effect: (ef) => ef(),
      sidebarRightTabs: { register: (def) => { registeredRightTabs.push(def); return () => {}; } },
      slots: {
        inject: (_name, reg) => reg(),
        register: (opts) => { registeredSlots.push(opts); return () => {}; },
      },
    }),
    slots: {
      inject: (_name, reg) => reg(),
      register: (opts) => { registeredSlots.push(opts); return () => {}; },
    },
  };

  exports.apply(fakeCtx);
  assert.ok(registeredSlots.some((s) => s.name === 'main' && s.key === 'kgraph-studio'));
  assert.ok(registeredSlots.some((s) => s.name === 'sidebar.panellist' && s.id === 'kgraph-studio'));
  assert.ok(registeredSlots.some((s) => s.name === 'sidebar.right.pane.tab' && s.key === '@k-graph-saas/dsh-plugin'));
  assert.equal(registeredRightTabs.length, 1);
  assert.equal(registeredRightTabs[0].kind, 'kgraph');
});
