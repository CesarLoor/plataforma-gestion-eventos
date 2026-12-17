import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esperar, levantar, pedir, token } from './entorno.js';

let reports, notifications, pasarela;
const EVENTO = randomUUID();
const TIPO = randomUUID();
const ID_ORG = randomUUID();

beforeAll(async () => {
  reports = await levantar('reports', () => import('../../services/reports/src/index.js'));
  notifications = await levantar('notifications', () => import('../../services/notifications/src/index.js'));
  pasarela = await levantar('payment-sim', () => import('../../services/payment-sim/src/index.js'));
});
afterAll(async () => {
  for (const s of [reports, notifications, pasarela]) await s.cerrar();
});

const buzon = async (para) => (await (await fetch(`http://127.0.0.1:58025/api/v1/search?query=${encodeURIComponent(`to:${para}`)}`)).json()).messages;
const orden = (correo, fecha) => ({
  ordenId: randomUUID(), usuarioId: randomUUID(), eventoId: EVENTO, total: 18, codigo: 'ESPE10', nombre: 'Ana', correo,
  evento: { titulo: 'Jazz', fecha, lugar: 'La Ronda', ciudad: 'Quito' }, items: [{ tipoEntradaId: TIPO, nombre: 'General', precio: 10, cantidad: 2 }],
});

describe('reports (RF25, RF26)', () => {
  it('el panel y el CSV reflejan la venta, sin datos personales y solo para el dueño', async () => {
    await reports.emitir('evento.publicado', { eventoId: EVENTO, organizadorId: ID_ORG, titulo: 'Jazz', tiposEntrada: [{ id: TIPO, nombre: 'General', precio: 10, cupo: 20 }] });
    await reports.emitir('orden.pagada', orden('privado@prueba.ec', new Date().toISOString()));
    const tk = await token('ORGANIZADOR', { id: ID_ORG });
    const panel = await esperar(async () => {
      const d = (await pedir(reports.app, 'GET', `/events/${EVENTO}/dashboard`, { tk })).json();
      return d.vendidas === 2 && d;
    });
    expect(panel).toMatchObject({ recaudado: 18, aforo: 20, ocupacion: 10 });
    const salida = (await pedir(reports.app, 'GET', `/events/${EVENTO}/export.csv`, { tk })).body;
    expect(salida).toContain('orden,fecha,estado,tipo,cantidad,total');
    expect(salida).toContain('General,2,18.00');
    expect(salida).not.toContain('privado');
    expect((await pedir(reports.app, 'GET', `/events/${EVENTO}/dashboard`, { tk: await token('ORGANIZADOR') })).statusCode).toBe(404);
  });
});

describe('notifications (RF16, RF24)', () => {
  it('envía comprobante, recordatorio y aviso de cambio, una sola vez', async () => {
    const correo = `ana-${Date.now()}@prueba.ec`;
    await notifications.emitir('orden.pagada', orden(correo, new Date(Date.now() + 5 * 3_600_000).toISOString()));
    await esperar(async () => (await buzon(correo)).length === 1);
    await notifications.emitir('evento.modificado', { eventoId: EVENTO, titulo: 'Jazz', fecha: new Date(Date.now() + 6 * 3_600_000).toISOString(), lugar: 'Coliseo', ciudad: 'Quito', movido: true });
    await esperar(async () => (await notifications.filas("SELECT 1 FROM avisos WHERE clave <> 'recordatorio'")).length);
    const { despachar } = await import('../../services/notifications/src/index.js');
    await despachar();
    await despachar();
    expect((await buzon(correo)).map((m) => m.Subject).sort()).toEqual(['Cambio en Jazz', 'Comprobante: Jazz', 'Mañana: Jazz']);
  });
});

describe('payment-sim (RF14, RNF-06)', () => {
  const sesion = () => pedir(pasarela.app, 'POST', '/sessions', { headers: { 'x-api-key': process.env.PAYMENT_API_KEY }, body: { ordenId: randomUUID(), monto: 5, returnUrl: 'https://x.local', webhookUrl: 'http://127.0.0.1:1' } });
  it('exige la API key para crear cobros y reembolsar', async () => {
    expect((await pedir(pasarela.app, 'POST', '/refunds', { body: { paymentId: 'p', monto: 1 } })).statusCode).toBe(401);
    expect((await sesion()).statusCode).toBe(200);
  });
  it('cobra en su propia página y cierra la sesión de pago', async () => {
    const { sessionId } = (await sesion()).json();
    expect((await pedir(pasarela.app, 'GET', `/checkout/${sessionId}`)).body).toContain('Pagar orden');
    const r = await pasarela.app.inject({ method: 'POST', url: `/checkout/${sessionId}`, payload: 'tarjeta=4242424242424242', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(r.statusCode).toBe(303);
    expect((await pedir(pasarela.app, 'GET', `/checkout/${sessionId}`)).statusCode).toBe(404);
    expect((await pedir(pasarela.app, 'GET', '/estilos.css')).statusCode).toBe(200);
  });
});
