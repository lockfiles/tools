import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts', 'src/command.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node20',
  clean: true,
  dts: true,
  fixedExtension: false,
});
