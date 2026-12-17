import crypto from 'node:crypto';
import { SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
process.env.AUTH_PUBLIC_KEY = Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64');
process.env.INTERNAL_JWT_SECRET = crypto.randomUUID();
process.env.LOG_LEVEL = 'silent';
const { MOTIVO, crearApp, env, error, requiere, soloServicios, verificada } = await import('./index.js');

const jwt = (claims = {}, { clave = privateKey, emisor = 'auth', vence = '5m' } = {}) =>
  new SignJWT({ rol: 'ASISTENTE', verificado: true, ...claims }).setProtectedHeader({ alg: 'EdDSA' }).setSubject('u1').setIssuer(emisor).setAudience('plataforma').setExpirationTime(vence).sign(clave);
const interno = (sub, audiencia = 'internal') =>
  new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience(audiencia).setExpirationTime('60s').sign(new TextEncoder().encode(process.env.INTERNAL_JWT_SECRET));

let app;
beforeAll(async () => {
  app = await crearApp('prueba', 'Pruebas');
  app.get('/sesion', { preHandler: requiere() }, async (req) => req.usuario);
  app.get('/admin', { preHandler: requiere('ADMIN') }, async () => ({ ok: true }));
  app.get('/comprar', { preHandler: [requiere(), verificada] }, async () => ({ ok: true }));
  app.get('/interna', { preHandler: soloServicios('orders') }, async () => ({ ok: true }));
  app.post('/motivo', { schema: { body: { type: 'object', required: ['motivo'], properties: { motivo: MOTIVO } } } }, async (req) => req.body);
  app.get('/falla', async () => {
    throw new Error('detalle interno con clave=123');
  });
  app.get('/conflicto', async () => {
    throw error(409, 'Ya no hay cupos');
  });
  await app.ready();
});

const get = (url, token) => app.inject({ url, headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('sesión y roles (RNF-05, V1, V2)', () => {
  it('sin token responde 401', async () => {
    expect((await get('/sesion')).statusCode).toBe(401);
  });
  it('con un token válido entrega el usuario', async () => {
    expect((await get('/sesion', await jwt())).json()).toMatchObject({ id: 'u1', rol: 'ASISTENTE', verificado: true });
  });
  it.each([
    ['vencido', () => jwt({}, { vence: Math.floor(Date.now() / 1000) - 10 })],
    ['firmado con otra clave', () => jwt({}, { clave: crypto.generateKeyPairSync('ed25519').privateKey })],
    ['de otro emisor', () => jwt({}, { emisor: 'atacante' })],
    ['sin firma (alg none)', async () => `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"u1","rol":"ADMIN"}').toString('base64url')}.`],
    ['que no es un JWT', async () => 'abc'],
  ])('rechaza un token %s', async (_n, crear) => {
    expect((await get('/sesion', await crear())).statusCode).toBe(401);
  });
  it.each([['ASISTENTE', 403], ['ORGANIZADOR', 403], ['ACCESO', 403], ['ADMIN', 200]])('ruta de administración con rol %s -> %i', async (rol, codigo) => {
    expect((await get('/admin', await jwt({ rol }))).statusCode).toBe(codigo);
  });
  it('RN-11: una cuenta sin verificar no puede comprar', async () => {
    const r = await get('/comprar', await jwt({ verificado: false }));
    expect(r.statusCode).toBe(403);
    expect(r.json().mensaje).toMatch(/Verifica tu correo/);
  });
  it('una cuenta verificada sí puede', async () => {
    expect((await get('/comprar', await jwt())).statusCode).toBe(200);
  });
});

describe('rutas internas (V6)', () => {
  it('acepta el token de un servicio permitido', async () => {
    expect((await get('/interna', await interno('orders'))).statusCode).toBe(200);
  });
  it.each([
    ['sin token', async () => undefined],
    ['de otro servicio', () => interno('catalog')],
    ['con otra audiencia', () => interno('orders', 'plataforma')],
    ['de un usuario', () => jwt({ rol: 'ADMIN' })],
  ])('responde 403 %s', async (_n, crear) => {
    expect((await get('/interna', await crear())).statusCode).toBe(403);
  });
});

describe('errores y validación', () => {
  it('un fallo inesperado no filtra detalles', async () => {
    const r = await get('/falla');
    expect(r.statusCode).toBe(500);
    expect(r.json()).toEqual({ mensaje: 'Error interno' });
  });
  it('un error de negocio conserva su mensaje', async () => {
    expect((await get('/conflicto')).json()).toEqual({ mensaje: 'Ya no hay cupos' });
  });
  it.each([[{}], [{ motivo: 'no' }], [{ motivo: '        ' }], [{ motivo: 'x'.repeat(301) }]])('RNF-13: rechaza el motivo %j', async (body) => {
    expect((await app.inject({ method: 'POST', url: '/motivo', payload: body })).statusCode).toBe(400);
  });
  it('descarta campos no declarados (asignación masiva)', async () => {
    const r = await app.inject({ method: 'POST', url: '/motivo', payload: { motivo: 'prueba válida', rol: 'ADMIN' } });
    expect(r.json()).toEqual({ motivo: 'prueba válida' });
  });
  it('el servicio expone su estado', async () => {
    expect((await get('/health')).json()).toEqual({ ok: true, servicio: 'prueba' });
  });
  it('env usa el valor por defecto y falla si falta', () => {
    expect(env('NO_EXISTE', 'x')).toBe('x');
    expect(() => env('NO_EXISTE')).toThrow(/NO_EXISTE/);
  });
});
