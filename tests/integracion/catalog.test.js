import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { levantar, pedir, token } from './entorno.js';

let s, stub, org, admin, id, tipo;
const ORG = '00000000-0000-4000-8000-000000000002';
const nuevo = (extra = {}) => ({ titulo: 'Taller', categoria: 'Universidad', ciudad: 'Quito', lugar: 'ESPE', fecha: new Date(Date.now() + 9 * 86_400_000).toISOString(), capacidad: 100, tipos: [{ nombre: 'General', precio: 10, cupo: 50 }], ...extra });

beforeAll(async () => {
  stub = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}')).listen(0); // inventory
  process.env.INVENTORY_URL = `http://127.0.0.1:${stub.address().port}`;
  s = await levantar('catalog', () => import('../../services/catalog/src/index.js'));
  org = await token('ORGANIZADOR', { id: ORG });
  admin = await token('ADMIN');
});
afterAll(async () => {
  await s.cerrar();
  stub.close();
});

describe('catalog (RF04-RF06, RF13, RF27, RF29, RF30)', () => {
  it('rechaza fecha pasada y cupos sobre la capacidad', async () => {
    const crear = (body) => pedir(s.app, 'POST', '/events', { tk: org, body });
    expect((await crear(nuevo({ fecha: '2020-01-01T10:00:00Z' }))).json().mensaje).toMatch(/^fecha/);
    expect((await crear(nuevo({ capacidad: 10 }))).json().mensaje).toMatch(/^cupo/);
  });
  it('crea en borrador, publica y aparece con los filtros', async () => {
    id = (await pedir(s.app, 'POST', '/events', { tk: org, body: nuevo() })).json().id;
    expect((await pedir(s.app, 'GET', `/events/${id}`)).statusCode).toBe(404);
    expect((await pedir(s.app, 'POST', `/events/${id}/publish`, { tk: org })).statusCode).toBe(200);
    const lista = (await pedir(s.app, 'GET', '/events?categoria=Universidad&ciudad=quito&q=taller&precioMax=20')).json();
    expect(lista.map((e) => e.id)).toContain(id);
    tipo = (await pedir(s.app, 'GET', `/events/${id}`)).json().tipos[0];
  });
  it('el reembolso parcial exige un cambio de lugar registrado', async () => {
    const autorizar = () => pedir(s.app, 'POST', `/events/${id}/partial-refund`, { tk: org, body: { porcentaje: 50, motivo: 'cambio de sede' } });
    expect((await autorizar()).statusCode).toBe(409);
    expect((await pedir(s.app, 'PATCH', `/events/${id}`, { tk: org, body: { lugar: 'Coliseo' } })).statusCode).toBe(200);
    expect((await autorizar()).statusCode).toBe(200);
  });
  it('cambia el cupo dentro de la capacidad; solo el administrador la supera', async () => {
    const cambiar = (tk, cupo) => pedir(s.app, 'PATCH', `/events/${id}/types/${tipo.id}`, { tk, body: { cupo, motivo: 'ajuste de aforo' } });
    expect((await cambiar(org, 80)).statusCode).toBe(200);
    expect((await cambiar(org, 101)).statusCode).toBe(409);
    expect((await cambiar(admin, 101)).statusCode).toBe(200);
  });
  it('crea descuentos y los valida', async () => {
    expect((await pedir(s.app, 'POST', `/events/${id}/discounts`, { tk: org, body: { codigo: 'mitad', porcentaje: 50 } })).statusCode).toBe(201);
    expect((await pedir(s.app, 'GET', `/events/${id}/discounts`, { tk: org })).json()).toHaveLength(1);
    expect((await pedir(s.app, 'GET', `/events/${id}/discounts/MITAD`)).json()).toMatchObject({ valido: true, porcentaje: 50 });
  });
  it('nadie toca eventos ajenos y el administrador detiene la venta con motivo', async () => {
    const post = (ruta, tk, body) => pedir(s.app, 'POST', `/events/${id}/${ruta}`, { tk, body });
    expect((await pedir(s.app, 'PATCH', `/events/${id}`, { tk: await token('ORGANIZADOR'), body: { titulo: 'Robado' } })).statusCode).toBe(404);
    expect((await post('suspend', admin, {})).statusCode).toBe(400);
    expect((await post('suspend', admin, { motivo: 'denuncia recibida' })).json().estado).toBe('SUSPENDIDO');
    expect((await post('resume', admin, { motivo: 'denuncia resuelta' })).statusCode).toBe(200);
    expect((await post('cancel', org, { motivo: 'lluvia fuerte' })).statusCode).toBe(200);
    expect((await pedir(s.app, 'GET', '/mine', { tk: admin })).json().length).toBeGreaterThan(3);
  });
});
