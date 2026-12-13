import nextVitals from 'eslint-config-next/core-web-vitals';
import globals from 'globals';

const config = [
  ...nextVitals,
  {
    rules: {
      // React Compiler advisory rules added in eslint-plugin-react-hooks v6+. The app does not use
      // the React Compiler, and these flag the standard "load data in an effect" and "latest ref"
      // patterns used across the pages, which are valid React. Kept off to match the previous lint baseline.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/incompatible-library': 'off',
    },
  },
  {
    // Catch undefined names (the Next preset leaves no-undef off). Pages run in the browser,
    // src/server in Node; both sets of globals are allowed.
    files: ['src/**/*.{js,jsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: { 'no-undef': 'error' },
  },
  { ignores: ['.next/**', 'node_modules/**'] },
];

export default config;
