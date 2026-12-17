// Validación sin conexión en el teléfono (RF23, RN-05, RN-06, RNF-07)
import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const memoria = new Map();
vi.mock('idb-keyval', () => ({ get: async (k) => memoria.get(k), set: async (k, v) => memoria.set(k, v), del: async (k) => memoria.delete(k) }));
const { validarSinConexion, verificarQrLocal, pendientes, ticketsGuardados, guardarTickets } = await import('../src/offline.js');
const { firmarQr } = await import('../../../packages/common/index.js');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const clavePublica = publicKey.export({ format: 'jwk' });
const qr = (tid = 't1', eid = 'e1') => firmarQr({ tid, eid, tipo: 'General' }, privateKey);
let paquete;
beforeEach(() => {
  memoria.clear();
  paquete = {
    eventoId: 'e1',
    clavePublica,
    tickets: [
      { tid: 't1', tipo: 'General', titular: 'Ana', estado: 'VALIDO', asignado: true, puerta: 'Norte' },
      { tid: 't2', tipo: 'General', titular: 'Luis', estado: 'INVALIDADO', asignado: true },
      { tid: 't3', tipo: 'VIP', titular: 'Eva', estado: 'VALIDO', asignado: false, puerta: 'Sur' },
      { tid: 't4', tipo: 'VIP', titular: 'Sol', estado: 'VALIDO', asignado: false, puerta: null },
    ],
  };
});

describe('validación sin conexión', () => {
  it('acepta un ticket asignado y lo deja pendiente de sincronizar', async () => {
    expect(await validarSinConexion(qr(), paquete)).toMatchObject({ resultado: 'VALIDO', titular: 'Ana', local: true });
    expect(await pendientes()).toHaveLength(1);
  });
  it('el segundo escaneo responde «ya usado» con la hora', async () => {
    await validarSinConexion(qr(), paquete);
    const r = await validarSinConexion(qr(), paquete);
    expect(r.resultado).toBe('USADO');
    expect(r.primerIngreso).toBeTruthy();
    expect(await pendientes()).toHaveLength(1);
  });
  it.each([
    ['anulado', () => qr('t2'), /anulado/i],
    ['de otra puerta', () => qr('t3'), /Sur/],
    ['sin puerta asignada', () => qr('t4'), /sin puerta/i],
    ['de otro evento', () => qr('t1', 'e2'), /otro evento/i],
    ['que no está en la lista', () => qr('t9'), /desconocido/i],
    ['firmado con otra clave', () => firmarQr({ tid: 't1', eid: 'e1' }, crypto.generateKeyPairSync('ed25519').privateKey), /firma/i],
    ['que no es un QR', () => 'hola', /firma/i],
  ])('rechaza un ticket %s y no registra ingreso', async (_n, crear, motivo) => {
    const r = await validarSinConexion(crear(), paquete);
    expect(r.resultado).toBe('INVALIDO');
    expect(r.motivo).toMatch(motivo);
    expect(await pendientes()).toHaveLength(0);
  });
  it('rechaza los 20 QR alterados del lote (CP-N07)', async () => {
    const [, firma] = qr().split('.');
    const lote = Array.from({ length: 20 }, (_, i) => `${Buffer.from(JSON.stringify({ tid: 't1', eid: 'e1', n: i })).toString('base64url')}.${firma}`);
    const resultados = await Promise.all(lote.map((x) => verificarQrLocal(x, clavePublica)));
    expect(resultados.every((r) => r === null)).toBe(true);
  });
  it('los tickets guardados se leen en modo avión (RF18)', async () => {
    expect(await ticketsGuardados()).toEqual([]);
    await guardarTickets([{ id: 1 }]);
    expect(await ticketsGuardados()).toEqual([{ id: 1 }]);
  });
});
