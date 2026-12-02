import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';

export default {
  input: 'src/tas58xx-eq-card.ts',
  output: {
    file: 'dist/tas58xx-eq-card.js',
    format: 'es',
  },
  plugins: [
    resolve(),
    commonjs(),
    typescript(),
    terser({ format: { comments: false } }),
  ],
};
