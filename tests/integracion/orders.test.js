import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { firmaHmac } from '../../packages/common/index.js';
import { esperar, levantar, pedir, token } from './entorno.js';

let s, stub, asistente, organizador;
const ID_ASISTENTE = randomUUID();
const ID_ORG = randomUUID();
const EVENTO = randomUUID();
const reservas = new Map();
let devoluciones = [];

// Un solo servidor hace de inventory, catalog y pasarela
beforeAll(async () => {
  stub = http.createServer(async (req, res) => {
    let cuerpo = '';
    for await (const t of req) cuerpo += t;
    const responder = (datos) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(datos));
    if (req.url.endsWith('/confirm')) return responder({ estado: 'CONFIRMADA' });
    if (req.url.startsWith('/internal/reservations/')) return responder(reservas.get(req.url.split('/').pop()));
    if (req.url === '/internal/quote') {
      return responder({ evento: { id: EVENTO, titulo: 'Jazz', fecha: new Date(Date.now() + 9 * 86_400_000), organizadorId: ID_ORG }, items: [{ tipoEntradaId: randomUUID(), nombre: 'General', precio: 10, cantidad: 2 }], subtotal: 20, descuento: 0, total: 20, codigo: null });
    }
    if (req.url === '/refunds') devoluciones.push(JSON.parse(cuerpo));
    return responder(req.url === '/sessions' ? { sessionId: 'ses1' } : {});
  }).listen(0);
  const url = `http://127.0.0.1:${stub.address().port}`;
  Object.assign(process.env, { INVENTORY_URL: url, CATALOG_URL: url, PAYMENT_URL: url });
  s = await levantar('orders', () => import('../../services/orders/src/index.js'));
  asistente = await token('ASISTENTE', { id: ID_ASISTENTE });
  organizador = await token('ORGANIZADOR', { id: ID_ORG });
});
afterAll(async () => {
  await s.cerrar();
  stub.close();
});

async function comprar() {
  const reservaId = randomUUID();
  reservas.set(reservaId, { usuarioId: ID_ASISTENTE, eventoId: EVENTO, estado: 'ACTIVA', expiraEn: new Date(Date.now() + 600_000), items: [] });
  const orden = (await pedir(s.app, 'POST', '/orders', { tk: asistente, body: { reservaId, nombre: 'Ana', correo: 'ana@prueba.ec', aceptaTerminos: true } })).json();
  const cuerpo = JSON.stringify({ paymentId: `pay_${reservaId}`, ordenId: orden.id, estado: 'APROBADO', monto: 20 });
  const avisar = (firma = firmaHmac(process.env.PAYMENT_WEBHOOK_SECRET, cuerpo)) =>
    s.app.inject({ method: 'POST', url: '/webhooks/payment', payload: cuerpo, headers: { 'content-type': 'application/json', 'x-firma': firma } });
  return { orden, avisar };
}

describe('orders (RF12-RF15, RF30, RF33, RNF-14)', () => {
  it('un aviso falso se rechaza y uno repetido no paga dos veces', async () => {
    const { orden, avisar } = await comprar();
    expect(orden.estado).toBe('PENDIENTE_PAGO');
    expect((await avisar('falsa')).statusCode).toBe(401);
    expect((await avisar()).json()).toEqual({ estado: 'PAGADA' });
    expect((await avisar()).json()).toMatchObject({ duplicado: true });
    expect((await pedir(s.app, 'GET', '/me/orders', { tk: asistente })).json()[0].estado).toBe('PAGADA');
    expect((await pedir(s.app, 'GET', `/orders/${orden.id}`, { tk: await token('ASISTENTE') })).statusCode).toBe(404);
  });
  it('el reclamo lo resuelve el organizador una sola vez', async () => {
    const { orden, avisar } = await comprar();
    await avisar();
    const pedirReembolso = () => pedir(s.app, 'POST', `/orders/${orden.id}/claim`, { tk: asistente, body: { motivo: 'no podré asistir' } });
    const reclamo = (await pedirReembolso()).json();
    expect(reclamo.estado).toBe('PENDIENTE');
    expect((await pedirReembolso()).statusCode).toBe(409);
    expect((await pedir(s.app, 'GET', '/claims', { tk: organizador })).json()).toHaveLength(1);
    expect((await pedir(s.app, 'GET', '/claims', { tk: await token('ORGANIZADOR') })).json()).toHaveLength(0);
    const resolver = () => pedir(s.app, 'POST', `/claims/${reclamo.id}/resolve`, { tk: organizador, body: { aprobar: true, porcentaje: 50, motivo: 'caso justificado' } });
    expect((await resolver()).json().estado).toBe('APROBADO');
    expect((await resolver()).statusCode).toBe(409);
    expect(devoluciones.at(-1).monto).toBe(10);
  });
  it('cancelar el evento reembolsa las órdenes pagadas', async () => {
    const { orden, avisar } = await comprar();
    await avisar();
    devoluciones = [];
    await s.emitir('evento.cancelado', { eventoId: EVENTO, motivo: 'lluvia' });
    await esperar(async () => (await pedir(s.app, 'GET', `/orders/${orden.id}`, { tk: asistente })).json().estado === 'REEMBOLSADA');
    expect(devoluciones.length).toBeGreaterThan(0);
  });
});
