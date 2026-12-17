// Unitarias + integración de cada servicio contra Postgres y NATS reales, con cobertura mínima por servicio (RNF-11)
import { defineConfig } from 'vitest/config';

const servicios = ['auth', 'catalog', 'inventory', 'orders', 'payment-sim', 'tickets', 'checkin', 'notifications', 'reports'];

export default defineConfig({
  test: {
    include: ['packages/**/*.test.js', 'apps/**/*.test.js', 'tests/integracion/**/*.test.js'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: ['services/*/src/**', 'packages/common/{index,reglas}.js'],
      thresholds: Object.fromEntries(servicios.map((s) => [`services/${s}/src/**`, { lines: 70 }])),
    },
  },
});
