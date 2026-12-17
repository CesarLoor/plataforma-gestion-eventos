// RNF-03 / OBJ-01: 200 usuarios reservan a la vez 1 entrada de un tipo con cupo 50 -> exactamente 50, cero sobreventa
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { SERV, cancelar, crearEvento, http, login, tokenDePrueba } from './util.mjs';

const USUARIOS = 200;
const CUPO = 50;

test('PR-03: 200 compradores simultáneos sobre 50 cupos, sin sobreventa', async (t) => {
  const org = await login('organizador@eventos.ec');
  const evento = await crearEvento(org, [{ nombre: 'General', precio: 5, cupo: CUPO }]);
  const tokens = Array.from({ length: USUARIOS }, () => tokenDePrueba(crypto.randomUUID()));
  // Calentamiento: abre las conexiones HTTP y del pool antes de medir, para que el p95 refleje la reserva
  await Promise.all(tokens.map(() => fetch(`${SERV.inventory}/availability/${evento.id}`).then((r) => r.text())));

  const respuestas = await Promise.all(tokens.map(async (token) => {
    const t0 = performance.now();
    const r = await http('POST', `${SERV.inventory}/reservations`, { token, body: { eventoId: evento.id, items: [{ tipoEntradaId: evento.tipos[0].id, cantidad: 1 }] } });
    return { status: r.status, ms: performance.now() - t0 };
  }));
  const cuenta = (s) => respuestas.filter((r) => r.status === s).length;
  const p95 = respuestas.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(USUARIOS * 0.95)];
  t.diagnostic(`201=${cuenta(201)} 409=${cuenta(409)} p95=${p95.toFixed(0)} ms`);

  assert.equal(cuenta(201), CUPO);
  assert.equal(cuenta(409), USUARIOS - CUPO);
  assert.equal((await http('GET', `${SERV.inventory}/availability/${evento.id}`)).datos[0].disponible, 0);
  assert.ok(p95 < 500, `p95 = ${p95.toFixed(0)} ms (RNF-01: < 500 ms)`);
  await cancelar(org, evento.id); // fuera del catálogo de la demo
});
