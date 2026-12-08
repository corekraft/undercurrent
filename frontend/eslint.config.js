import tanstackQuery from '@tanstack/eslint-plugin-query';
import deMorgan from 'eslint-plugin-de-morgan';
import reactHooks from 'eslint-plugin-react-hooks';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist',
    'eslint.config.js',
    'src/board.js',
    'src/board.test.js',
    'src/stream.js',
    'src/stream.test.js',
    'src/fake-event-source.js',
  ]),
  tseslint.configs.strictTypeChecked,
  sonarjs.configs.recommended,
  deMorgan.configs.recommended,
  reactHooks.configs.flat.recommended,
  tanstackQuery.configs['flat/recommended'],
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
);
