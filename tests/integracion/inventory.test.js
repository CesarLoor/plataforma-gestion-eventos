import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { esperar, levantar, pedir, token } from './entorno.js';

let s;
const evento = randomUUID();
const tipo = randomUUID();
const interno = (sub) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('internal').setExpirationTime('60s').sign(new TextEncoder().encode(process.env.INTERNAL_JWT_SECRET));
const disponible = async () => (await pedir(s.app, 'GET', `/availability/${evento}`)).json()[0]?.disponible;
const reservar = (tk, cantidad) => pedir(s.app, 'POST', '/reservations', { tk, body: { eventoId: evento, items: [{ tipoEntradaId: tipo, cantidad }] } });

beforeAll(async () => {
  s = await levantar('inventory', () => import('../../services/inventory/src/index.js'));
  await s.emitir('evento.publicado', { eventoId: evento, tiposEntrada: [{ id: tipo, nombre: 'General', cupo: 10 }] });
  await esperar(async () => (await disponible()) === 10);
});
afterAll(() => s.cerrar());

describe('inventory (RF07-RF10, RF29)', () => {
  it('una segunda reserva del mismo asistente reemplaza a la anterior', async () => {
    const tk = await token('ASISTENTE');
    expect((await reservar(tk, 4)).statusCode).toBe(201);
    expect((await reservar(tk, 2)).statusCode).toBe(201);
    expect(await disponible()).toBe(8);
    expect((await reservar(tk, 10)).statusCode).toBe(201); // libera sus 2 y toma las 10
    expect(await disponible()).toBe(0);
  });
  it('sin cupo suficiente rechaza la reserva completa', async () => {
    const r = await reservar(await token('ASISTENTE'), 1);
    expect(r.statusCode).toBe(409);
    expect(r.json().mensaje).toMatch(/quedan 0/);
  });
  it('no baja el cupo por debajo de lo reservado', async () => {
    const poner = async (cupo) => pedir(s.app, 'PUT', `/internal/cupos/${tipo}`, { tk: await interno('catalog'), body: { cupo } });
    expect((await poner(5)).statusCode).toBe(409);
    expect((await poner(12)).json()).toMatchObject({ cupo: 12, disponible: 2 });
  });
  it('detener la venta impide reservar y confirmar', async () => {
    const tk = await token('ASISTENTE');
    const r = (await reservar(tk, 1)).json();
    await s.emitir('evento.suspendido', { eventoId: evento });
    await esperar(async () => (await s.filas('SELECT 1 FROM cupos WHERE NOT activo')).length);
    expect((await reservar(await token('ASISTENTE'), 1)).statusCode).toBe(409);
    const confirmar = await pedir(s.app, 'POST', `/internal/reservations/${r.id}/confirm`, { tk: await interno('orders'), body: { ordenId: randomUUID() } });
    expect(confirmar.statusCode).toBe(409);
    expect((await pedir(s.app, 'GET', `/reservations/${r.id}`, { tk: await token('ASISTENTE') })).statusCode).toBe(404);
  });
});
