// Utilidades de las pruebas de extremo a extremo: corren dentro de la red de Docker (npm run pruebas)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export const SERV = {
  auth: 'http://auth:3000',
  catalog: 'http://catalog:3000',
  inventory: 'http://inventory:3000',
  orders: 'http://orders:3000',
  pasarela: 'http://payment-sim:3000',
  tickets: 'http://tickets:3000',
  checkin: 'http://checkin:3000',
  reports: 'http://reports:3000',
  mailpit: process.env.MAILPIT_URL ?? 'http://mailpit:8025', // otra dirección si en tu equipo choca con otro Mailpit
};

export async function http(metodo, url, { token, body, headers = {}, crudo } = {}) {
  const r = await fetch(url, {
    method: metodo,
    redirect: 'manual',
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && !crudo && { 'content-type': 'application/json' }), ...headers },
    body: crudo ?? (body && JSON.stringify(body)),
  });
  const texto = await r.text();
  let datos = texto;
  try {
    datos = JSON.parse(texto);
  } catch {
    // no es JSON
  }
  return { status: r.status, datos };
}

export async function login(correo, password = process.env.SEED_PASSWORD) {
  const r = await http('POST', `${SERV.auth}/login`, { body: { correo, password } });
  assert.equal(r.status, 200, `login de ${correo}: ${JSON.stringify(r.datos)}`);
  return r.datos.accessToken;
}

// JWT de prueba firmado con la clave de auth (solo lo usa la prueba de carga, para no crear 200 cuentas)
export function tokenDePrueba(sub, rol = 'ASISTENTE') {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64({ alg: 'EdDSA' })}.${b64({ sub, rol, nombre: 'Carga', correo: 'carga@prueba.ec', verificado: true, iss: 'auth', aud: 'plataforma', iat: ahora, exp: ahora + 600 })}`;
  const clave = crypto.createPrivateKey(Buffer.from(process.env.AUTH_PRIVATE_KEY, 'base64').toString());
  return `${cuerpo}.${crypto.sign(null, Buffer.from(cuerpo), clave).toString('base64url')}`;
}

export async function esperar(descripcion, fn, segundos = 30) {
  const limite = Date.now() + segundos * 1000;
  while (Date.now() < limite) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Tiempo agotado esperando: ${descripcion}`);
}

// Crea y publica un evento de prueba y espera a que inventory tenga sus cupos
export async function crearEvento(tokenOrg, tipos) {
  const e = await http('POST', `${SERV.catalog}/events`, {
    token: tokenOrg,
    body: { titulo: `Prueba ${new Date().toISOString()}`, categoria: 'Universidad', ciudad: 'Sangolquí', lugar: 'Campus ESPE', fecha: new Date(Date.now() + 20 * 86_400_000).toISOString(), tipos },
  });
  assert.equal(e.status, 201, JSON.stringify(e.datos));
  assert.equal((await http('POST', `${SERV.catalog}/events/${e.datos.id}/publish`, { token: tokenOrg })).status, 200);
  await esperar('cupos en inventory', async () => (await http('GET', `${SERV.inventory}/availability/${e.datos.id}`)).datos.length === tipos.length);
  return (await http('GET', `${SERV.catalog}/events/${e.datos.id}`)).datos;
}

export const cancelar = (token, eventoId) => http('POST', `${SERV.catalog}/events/${eventoId}/cancel`, { token, body: { motivo: 'fin de la prueba' } });
