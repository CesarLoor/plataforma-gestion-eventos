// Base de la pirámide: pruebas unitarias, sin base de datos ni red (npm test)
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['packages/**/*.test.js', 'apps/**/*.test.js'] } });
