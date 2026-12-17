import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esperar, levantar, pedir, token } from './entorno.js';

let tickets, checkin, admin, acceso, org, lista;
const EVENTO = randomUUID();
const ID_ORG = randomUUID();
const ID_ASISTENTE = randomUUID();

beforeAll(async () => {
  tickets = await levantar('tickets', () => import('../../services/tickets/src/index.js'));
  checkin = await levantar('checkin', () => import('../../services/checkin/src/index.js'));
  [admin, acceso, org] = await Promise.all([token('ADMIN'), token('ACCESO'), token('ORGANIZADOR', { id: ID_ORG })]);
  await checkin.emitir('evento.publicado', { eventoId: EVENTO, organizadorId: ID_ORG, titulo: 'Jazz' });
  await tickets.emitir('orden.pagada', { ordenId: randomUUID(), usuarioId: ID_ASISTENTE, eventoId: EVENTO, nombre: 'Ana', evento: { titulo: 'Jazz', organizadorId: ID_ORG }, items: [{ nombre: 'General', cantidad: 4 }] });
  const tk = await token('ASISTENTE', { id: ID_ASISTENTE });
  lista = await esperar(async () => {
    const l = (await pedir(tickets.app, 'GET', '/me/tickets', { tk })).json();
    return l.length === 4 && l;
  });
  await esperar(async () => (await checkin.filas('SELECT 1 FROM tickets WHERE evento_id = $1', [EVENTO])).length === 4);
});
afterAll(async () => {
  await tickets.cerrar();
  await checkin.cerrar();
});

const validar = (qr, extra = {}) => pedir(checkin.app, 'POST', '/validate', { tk: acceso, body: { qr, eventoId: EVENTO, ...extra } });
const registrar = (codigo, puerta) => pedir(checkin.app, 'POST', `/events/${EVENTO}/devices`, { tk: admin, body: { codigo, puerta, responsable: 'Luis', motivo: 'apertura de puertas' } });
const paquete = (codigo) => pedir(checkin.app, 'GET', `/events/${EVENTO}/offline-package?dispositivo=${codigo}`, { tk: acceso });
const sync = (dispositivo, tid, escaneadoEn = new Date().toISOString()) => pedir(checkin.app, 'POST', '/sync', { tk: acceso, body: { dispositivo, registros: [{ tid, escaneadoEn }] } });

describe('tickets y control de acceso (RF17, RF20-RF23)', () => {
  it('ingreso único y QR alterado rechazado', async () => {
    expect((await validar(lista[0].qr)).json().resultado).toBe('VALIDO');
    expect((await validar(lista[0].qr)).json().resultado).toBe('USADO');
    expect((await validar(`${lista[1].qr.slice(0, -4)}AAAA`)).json().resultado).toBe('INVALIDO');
  });
  it('un ticket anulado por el organizador sale inválido en la puerta', async () => {
    expect((await pedir(tickets.app, 'GET', `/events/${EVENTO}/tickets`, { tk: org })).json()).toHaveLength(4);
    const anular = (tk) => pedir(tickets.app, 'POST', `/tickets/${lista[3].id}/invalidate`, { tk, body: { motivo: 'compra fraudulenta' } });
    expect((await anular(await token('ORGANIZADOR'))).statusCode).toBe(404);
    expect((await anular(org)).statusCode).toBe(200);
    await esperar(async () => (await checkin.filas("SELECT 1 FROM tickets WHERE tid = $1 AND estado = 'INVALIDADO'", [lista[3].id])).length);
    expect((await validar(lista[3].qr)).json().resultado).toBe('INVALIDO');
  });
});

describe('dispositivos, sincronización e incidencias (RF31, RF34, RF35, RN-06, RN-07)', () => {
  it('un teléfono sin autorizar no descarga la lista', async () => {
    expect((await paquete('lector-nadie')).statusCode).toBe(403);
  });
  it('reparte cada ticket a un solo dispositivo', async () => {
    await registrar('lector-a', 'Norte');
    await registrar('lector-b', 'Sur');
    const r = await pedir(checkin.app, 'POST', `/events/${EVENTO}/assign`, { tk: admin, body: { regla: 'PUERTA', motivo: 'dos puertas' } });
    expect(r.json()).toEqual({ tickets: 3 });
    const [a, b] = (await Promise.all([paquete('lector-a'), paquete('lector-b')])).map((x) => x.json().tickets.filter((t) => t.asignado).map((t) => t.tid));
    expect(a.filter((t) => b.includes(t))).toHaveLength(0);
    expect(a.length + b.length).toBe(3);
  });
  it('el segundo ingreso sincronizado queda como conflicto; el reintento no', async () => {
    const hora = new Date().toISOString();
    expect((await sync('lector-a', lista[1].id, hora)).json().resultados[0].resultado).toBe('ACEPTADO');
    expect((await sync('lector-a', lista[1].id, hora)).json().duplicados).toBe(0);
    expect((await sync('lector-b', lista[1].id)).json().duplicados).toBe(1);
    const abiertas = (await pedir(checkin.app, 'GET', '/incidents', { tk: admin })).json();
    expect(abiertas.some((i) => i.tipo === 'CONFLICTO')).toBe(true);
    expect((await pedir(checkin.app, 'GET', `/events/${EVENTO}/summary`, { tk: org })).json()).toEqual({ emitidos: 3, ingresos: 2 });
  });
  it('un dispositivo revocado no sincroniza y sus tickets pasan al respaldo', async () => {
    const r = await pedir(checkin.app, 'POST', `/events/${EVENTO}/devices/lector-b/revoke`, { tk: admin, body: { respaldo: 'lector-a', motivo: 'celular dañado' } });
    expect(r.json().estado).toBe('REVOCADO');
    expect((await sync('lector-b', lista[2].id)).statusCode).toBe(403);
    expect((await validar(lista[2].qr, { dispositivo: 'lector-b' })).statusCode).toBe(403);
    expect((await pedir(checkin.app, 'GET', `/events/${EVENTO}/devices`, { tk: admin })).json()).toHaveLength(2);
  });
  it('la incidencia sube de la puerta al organizador y al administrador', async () => {
    const { id } = (await pedir(checkin.app, 'POST', '/incidents', { tk: acceso, body: { eventoId: EVENTO, descripcion: 'trae comprobante y sale usado', qr: lista[0].qr } })).json();
    const accion = (ruta, tk) => pedir(checkin.app, 'POST', `/incidents/${id}/${ruta}`, { tk, body: { motivo: 'revisado en puerta' } });
    expect((await accion('escalate', org)).json().nivel).toBe('ADMIN');
    expect((await accion('resolve', org)).statusCode).toBe(403);
    expect((await accion('resolve', admin)).json().estado).toBe('RESUELTA');
  });
});
