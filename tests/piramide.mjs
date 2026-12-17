// Cuenta las pruebas de cada capa y falla si la pirámide se invierte (referencia: 70 % unitarias, 20 % integración, 10 % E2E)
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const listar = (config) => JSON.parse(execSync(`npx vitest list --json ${config}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const unitarias = listar('').length;
const integracion = listar('-c vitest.integracion.config.js').length - unitarias;
const e2e = fs.readdirSync('tests/e2e').filter((f) => f.endsWith('.test.mjs'))
  .reduce((s, f) => s + (fs.readFileSync(`tests/e2e/${f}`, 'utf8').match(/^test\(/gm)?.length ?? 0), 0);

const total = unitarias + integracion + e2e;
const pct = (n) => Math.round((n / total) * 100);
const tabla = `| Capa | Pruebas | Real | Referencia |
|---|---|---|---|
| Extremo a extremo | ${e2e} | ${pct(e2e)} % | ~10 % |
| Integración | ${integracion} | ${pct(integracion)} % | ~20 % |
| Unitarias | ${unitarias} | ${pct(unitarias)} % | ~70 % |`;
console.log(`Pirámide de pruebas (${total})\n${tabla}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Pirámide de pruebas (${total})\n${tabla}\n`);
if (pct(unitarias) < 65 || pct(e2e) > 15) {
  console.error('La pirámide se está invirtiendo: agrega pruebas unitarias antes de sumar pruebas de capas altas.');
  process.exit(1);
}
