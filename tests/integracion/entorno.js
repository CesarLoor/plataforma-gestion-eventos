// Arranca un servicio real dentro de la prueba, con su propia base recién creada
import crypto from 'node:crypto';
import pg from 'pg';
import { connect, JSONCodec } from 'nats';
import { SignJWT } from 'jose';

const PG = 'postgres://postgres:pruebas@127.0.0.1:55432';
const par = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const b64 = (t) => Buffer.from(t).toString('base64');
  return { privateKey, priv: b64(privateKey.export({ type: 'pkcs8', format: 'pem' })), pub: b64(publicKey.export({ type: 'spki', format: 'pem' })) };
};
export const clavesAuth = par();
export const clavesTickets = par();

Object.assign(process.env, {
  NATS_URL: 'nats://127.0.0.1:54222',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '51025',
  PORT: '0',
  LOG_LEVEL: 'silent',
  AUTH_PRIVATE_KEY: clavesAuth.priv,
  AUTH_PUBLIC_KEY: clavesAuth.pub,
  TICKETS_PRIVATE_KEY: clavesTickets.priv,
  TICKETS_PUBLIC_KEY: clavesTickets.pub,
  INTERNAL_JWT_SECRET: crypto.randomUUID(),
  PAYMENT_WEBHOOK_SECRET: crypto.randomUUID(),
  PAYMENT_API_KEY: crypto.randomUUID(),
  PUBLIC_URL: 'https://pruebas.local',
  SEED_PASSWORD: 'Clave-de-pruebas-1',
});

export async function levantar(nombre, importar) {
  const base = `p_${nombre.replace('-', '_')}_${Date.now()}`;
  const admin = new pg.Client({ connectionString: `${PG}/postgres` });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${base}`);
  await admin.end();
  process.env.DATABASE_URL = `${PG}/${base}`;
  const app = (await importar()).default;
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const nc = await connect({ servers: process.env.NATS_URL });
  const emitir = async (tipo, datos) => {
    const sobre = { id: crypto.randomUUID(), tipo, version: 1, ocurridoEn: new Date().toISOString(), datos };
    await nc.jetstream().publish(`dominio.${tipo}`, JSONCodec().encode(sobre), { msgID: sobre.id });
  };
  const filas = async (sql, valores) => (await db.query(sql, valores)).rows;
  const cerrar = async () => {
    await app.close();
    await db.end();
    await nc.drain();
  };
  return { app, db, emitir, filas, cerrar };
}

// JWT como el que emite auth
export async function token(rol, { id = crypto.randomUUID(), verificado = true, nombre = `Prueba ${rol}` } = {}) {
  return new SignJWT({ rol, nombre, correo: `${id.slice(0, 8)}@prueba.ec`, verificado })
    .setProtectedHeader({ alg: 'EdDSA' }).setSubject(id).setIssuer('auth').setAudience('plataforma').setExpirationTime('5m').sign(clavesAuth.privateKey);
}

export const pedir = (app, method, url, { tk, body, headers = {} } = {}) =>
  app.inject({ method, url, payload: body, headers: { ...(tk && { authorization: `Bearer ${tk}` }), ...headers } });

export async function esperar(fn, segundos = 15) {
  const limite = Date.now() + segundos * 1000;
  while (Date.now() < limite) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Tiempo agotado');
}
