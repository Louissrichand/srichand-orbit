/* ESLint แบบเบา — เป้าหมายคือจับบั๊กจริง (ตัวแปรที่ไม่มีอยู่ พิมพ์ผิด ไวยากรณ์พัง) ไม่ใช่เรื่องสไตล์
 * error = บล็อก CI · warn = แสดงเฉย ๆ */
'use strict';

const globals = require('globals');

const appGlobals = {
  ...globals.browser,
  msal: 'readonly',                 // ไลบรารีล็อกอินของ Microsoft โหลดจาก CDN (app/auth.js เช็กก่อนใช้)
  ORBIT_VERSION: 'writable'
};

const light = {
  'no-undef': 'error',
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', vars: 'all' }],
  'no-redeclare': 'warn',
  'no-dupe-keys': 'warn',
  'no-dupe-args': 'error',
  'no-dupe-else-if': 'error',
  'no-const-assign': 'error',
  'no-unreachable': 'warn',
  'no-self-assign': 'warn',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-obj-calls': 'error',
  'no-sparse-arrays': 'warn'
};

module.exports = [
  { ignores: ['node_modules/**', 'api/**', 'dev/**', 'docs/**', 'assets/**', 'Orbit-*.html', 'playwright-report/**', 'test-results/**'] },
  {
    files: ['app/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: appGlobals },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: light
  },
  {
    files: ['sw.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.serviceworker } },
    rules: light
  },
  {
    /* ส่วนขยาย Claude (MCP) — Node ล้วน ไม่มี dependency (fetch/AbortController มากับ Node 18+) */
    files: ['mcp/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node, fetch: 'readonly', AbortController: 'readonly', URL: 'readonly' } },
    rules: light
  },
  {
    /* เทสต์หน่วยใช้ตัวแปรร่วมจาก tests/harness.js + tests/setup.js และรันได้ทั้ง Node และเบราว์เซอร์ */
    files: ['tests/**/*.js', 'playwright.config.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: 'commonjs',
      globals: {
        ...globals.node, ...globals.browser,
        test: 'writable', eq: 'readonly', ok: 'readonly', throws: 'readonly', fresh: 'readonly', S: 'writable',
        taskNamed: 'readonly', nextDow: 'readonly', asRole: 'readonly',
        Store: 'readonly', I18N: 'readonly', OrbitGuard: 'readonly', OrbitFlags: 'readonly', OrbitNpd: 'readonly', OrbitConfig: 'writable', ORBIT_VERSION: 'readonly'
      }
    },
    rules: { ...light, 'no-unused-vars': 'off' }
  }
];
