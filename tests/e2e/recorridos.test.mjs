// Cima de la pirámide: solo los recorridos críticos de punta a punta (PR-01 a PR-06). El detalle se prueba más abajo
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { SERV, cancelar, crearEvento, esperar, http, login } from './util.mjs';

const CORREO = `ana-${Date.now()}@prueba.ec`;
const CLAVE = 'clave-de-ana-2026';
const LECTOR = `lector-${Date.now()}`;
let org, admin, acceso, ana, evento, orden, tickets;

before(async () => {
  [org, admin, acceso] = await Promise.all(['organizador', 'admin', 'acceso'].map((u) => login(`${u}@eventos.ec`)));
});

const correos = async () => (await http('GET', `${SERV.mailpit}/api/v1/search?query=${encodeURIComponent(`to:${CORREO}`)}`)).datos.messages;
const reservar = (cantidad) => http('POST', `${SERV.inventory}/reservations`, { token: ana, body: { eventoId: evento.id, items: [{ tipoEntradaId: evento.tipos[0].id, cantidad }] } });
const misTickets = async () => (await http('GET', `${SERV.tickets}/me/tickets`, { token: ana })).datos.filter((t) => t.eventoId === evento.id);
const validar = (qr) => http('POST', `${SERV.checkin}/validate`, { token: acceso, body: { qr, eventoId: evento.id } });

test('PR-02: el organizador publica un evento y queda a la venta', async () => {
  evento = await crearEvento(org, [{ nombre: 'General', precio: 10, cupo: 20 }]);
  assert.equal((await http('POST', `${SERV.catalog}/events/${evento.id}/discounts`, { token: org, body: { codigo: 'ESPE10', porcentaje: 10 } })).status, 201);
});

test('PR-01: una cuenta nueva no compra hasta abrir el enlace de su correo', async () => {
  const alta = await http('POST', `${SERV.auth}/register`, { body: { nombre: 'Ana Prueba', correo: CORREO, password: CLAVE } });
  assert.equal(alta.status, 201);
  ana = alta.datos.accessToken;
  assert.equal((await reservar(1)).status, 403);
  const mensaje = await esperar('correo de verificación', async () => (await correos())[0]);
  const texto = (await http('GET', `${SERV.mailpit}/api/v1/message/${mensaje.ID}`)).datos.Text;
  assert.equal((await http('POST', `${SERV.auth}/verify`, { body: { token: texto.match(/verificar\/([\w-]{43})/)[1] } })).status, 200);
  ana = await login(CORREO, CLAVE);
});

test('PR-03: reserva de 10 minutos y orden con descuento, sin acceso a datos ajenos', async () => {
  const r = await reservar(2);
  assert.equal(r.status, 201);
  const minutos = (new Date(r.datos.expiraEn) - Date.now()) / 60000;
  assert.ok(minutos > 9 && minutos <= 10);
  const o = await http('POST', `${SERV.orders}/orders`, { token: ana, body: { reservaId: r.datos.id, codigo: 'espe10', nombre: 'Ana Prueba', correo: CORREO, aceptaTerminos: true } });
  assert.equal(o.status, 201);
  assert.equal(o.datos.total, 18);
  orden = o.datos;
  assert.equal((await http('GET', `${SERV.orders}/orders/${orden.id}`, { token: await login('asistente2@eventos.ec') })).status, 404);
});

test('PR-03: el aviso de pago repetido emite 2 tickets y un solo comprobante', async () => {
  const sesion = orden.checkoutUrl.split('/').pop();
  const pago = await http('POST', `${SERV.pasarela}/checkout/${sesion}`, { crudo: 'tarjeta=4000000000000259', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(pago.status, 303);
  tickets = await esperar('tickets', async () => {
    const l = await misTickets();
    return l.length >= 2 && l;
  });
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((await misTickets()).length, 2);
  assert.equal((await correos()).filter((m) => m.Subject.startsWith('Comprobante')).length, 1);
});

test('PR-05: en la puerta entra una vez; la copia y el QR alterado no', async () => {
  await esperar('checkin conoce los tickets', async () => (await http('GET', `${SERV.checkin}/events/${evento.id}/summary`, { token: acceso })).datos.emitidos === 2);
  assert.equal((await validar(tickets[0].qr)).datos.resultado, 'VALIDO');
  assert.equal((await validar(tickets[0].qr)).datos.resultado, 'USADO');
  assert.equal((await validar(`${tickets[1].qr.slice(0, -4)}AAAA`)).datos.resultado, 'INVALIDO');
});

test('PR-05: teléfono autorizado valida sin conexión y al sincronizar marca el duplicado', async () => {
  const base = `${SERV.checkin}/events/${evento.id}`;
  assert.equal((await http('GET', `${base}/offline-package?dispositivo=${LECTOR}`, { token: acceso })).status, 403);
  await http('POST', `${base}/devices`, { token: admin, body: { codigo: LECTOR, puerta: 'Norte', responsable: 'Puerta 1', motivo: 'apertura de puertas' } });
  await http('POST', `${base}/assign`, { token: admin, body: { regla: 'PUERTA', motivo: 'una sola puerta' } });
  const paquete = (await http('GET', `${base}/offline-package?dispositivo=${LECTOR}`, { token: acceso })).datos;
  assert.equal(paquete.tickets.filter((t) => t.asignado).length, 2);
  const registros = [tickets[1].id, tickets[0].id].map((tid) => ({ tid, escaneadoEn: new Date().toISOString() }));
  const sync = (await http('POST', `${SERV.checkin}/sync`, { token: acceso, body: { dispositivo: LECTOR, registros } })).datos;
  assert.equal(sync.resultados[0].resultado, 'ACEPTADO');
  assert.equal(sync.duplicados, 1);
});

test('RF25 y RF26: el panel y el CSV muestran la venta y los ingresos', async () => {
  const panel = await esperar('panel', async () => {
    const d = (await http('GET', `${SERV.reports}/events/${evento.id}/dashboard`, { token: org })).datos;
    return d.vendidas === 2 && d.ingresos === 2 && d;
  });
  assert.equal(panel.recaudado, 18);
  assert.match((await http('GET', `${SERV.reports}/events/${evento.id}/export.csv`, { token: org })).datos, /General,2,18\.00/);
});

test('PR-04: cancelar el evento reembolsa y anula los tickets', async () => {
  assert.equal((await cancelar(org, evento.id)).status, 200);
  await esperar('orden reembolsada', async () => (await http('GET', `${SERV.orders}/orders/${orden.id}`, { token: ana })).datos.estado === 'REEMBOLSADA');
  await esperar('tickets anulados', async () => (await misTickets()).every((t) => t.estado === 'INVALIDADO' || t.estado === 'USADO'));
});

test('PR-06: las acciones críticas quedan en la bitácora con quién y por qué', async () => {
  const registros = await esperar('bitácora', async () => {
    const l = (await http('GET', `${SERV.auth}/audit`, { token: admin })).datos;
    const acciones = new Set(l.map((b) => b.accion));
    return ['REGISTRAR_DISPOSITIVO', 'ASIGNAR_TICKETS', 'CANCELAR_EVENTO', 'REEMBOLSO'].every((a) => acciones.has(a)) && l;
  });
  assert.ok(registros.every((b) => b.nombre && b.motivo && b.creadoEn));
});

test('V6: las rutas internas exigen token de servicio', async () => {
  assert.equal((await http('POST', `${SERV.catalog}/internal/quote`, { token: admin, body: { eventoId: evento.id, items: [{ tipoEntradaId: evento.tipos[0].id, cantidad: 1 }] } })).status, 403);
});
