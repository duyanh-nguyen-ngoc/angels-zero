const BROWSER_GLOBALS = {
  window: 'readonly',
  document: 'readonly',
  navigator: 'readonly',
  location: 'readonly',
  history: 'readonly',
  localStorage: 'readonly',
  performance: 'readonly',
  requestAnimationFrame: 'readonly',
  cancelAnimationFrame: 'readonly',
  fetch: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  Blob: 'readonly',
  Response: 'readonly',
  DecompressionStream: 'readonly',
  Worker: 'readonly',
  AudioContext: 'readonly',
  webkitAudioContext: 'readonly',
  HTMLCanvasElement: 'readonly',
  Image: 'readonly',
  Path2D: 'readonly',
  console: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  addEventListener: 'readonly',
  removeEventListener: 'readonly',
  devicePixelRatio: 'readonly',
  innerWidth: 'readonly',
  innerHeight: 'readonly',
  alert: 'readonly',
  confirm: 'readonly',
  prompt: 'readonly',
  CustomEvent: 'readonly',
  Event: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly',
  atob: 'readonly',
  btoa: 'readonly',
  structuredClone: 'readonly',
  crypto: 'readonly',
  ResizeObserver: 'readonly',
  AbortController: 'readonly',
  CompressionStream: 'readonly',
  DeviceOrientationEvent: 'readonly',
  matchMedia: 'readonly',
  PointerEvent: 'readonly',
  Request: 'readonly',
  self: 'readonly',
  postMessage: 'readonly',
  onmessage: 'writable'
};

const NODE_GLOBALS = {
  process: 'readonly',
  console: 'readonly',
  Buffer: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  fetch: 'readonly',
  Request: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly',
  window: 'readonly',
  document: 'readonly',
  localStorage: 'readonly',
  PointerEvent: 'readonly'
};

const BUG_RULES = {
  'no-undef': 'error',
  'no-unreachable': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-const-assign': 'error',
  'no-self-assign': 'error',
  'no-loss-of-precision': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }]
};

export default [
  {
    ignores: [
      'angel-zero/dist/**',
      'angel-zero/vendor/**',
      'node_modules/**',
      'docs/**',
      'scratch/**'
    ]
  },
  {
    files: ['angel-zero/src/**/*.js', 'angel-zero/editor/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: BROWSER_GLOBALS
    },
    rules: BUG_RULES
  },
  {
    files: ['angel-zero/scripts/**/*.mjs', 'angel-zero/tests/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: NODE_GLOBALS
    },
    rules: BUG_RULES
  }
];
