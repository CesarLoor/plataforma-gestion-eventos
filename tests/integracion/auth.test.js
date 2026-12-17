import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esperar, levantar, pedir } from './entorno.js';

let s, admin;
const login = (correo, password) => pedir(s.app, 'POST', '/login', { body: { correo, password } });

beforeAll(async () => {
  s = await levantar('auth', () => import('../../services/auth/src/index.js'));
  // El relevo borra el token del outbox al publicarlo: se copia antes para poder "abrir el enlace" en la prueba
  await s.db.query(`
    CREATE TABLE enlaces (tipo text, correo text, token text);
    CREATE FUNCTION guardar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.datos ? 'token' THEN INSERT INTO enlaces VALUES (NEW.tipo, NEW.datos->>'correo', NEW.datos->>'token'); END IF; RETURN NEW; END $$;
    CREATE TRIGGER copiar AFTER INSERT ON outbox FOR EACH ROW EXECUTE FUNCTION guardar()`);
  admin = (await login('admin@eventos.ec', process.env.SEED_PASSWORD)).json().accessToken;
});
afterAll(() => s.cerrar());

const enlace = async (tipo, correo) => (await s.filas('SELECT token FROM enlaces WHERE tipo = $1 AND correo = $2', [tipo, correo]))[0]?.token;

describe('auth: cuentas (RF01, RF02, RNF-05)', () => {
  it('registra sin verificar y el enlace de verificación solo sirve una vez', async () => {
    const correo = 'nuevo@prueba.ec';
    const r = await pedir(s.app, 'POST', '/register', { body: { nombre: 'Nuevo', correo, password: 'una-clave-larga' } });
    expect(r.statusCode).toBe(201);
    expect(r.json().usuario.verificado).toBe(false);
    const token = await enlace('usuario.registrado', correo);
    expect((await pedir(s.app, 'POST', '/verify', { body: { token } })).statusCode).toBe(200);
    expect((await pedir(s.app, 'POST', '/verify', { body: { token } })).statusCode).toBe(410);
    expect((await login(correo, 'una-clave-larga')).json().usuario.verificado).toBe(true);
    expect((await pedir(s.app, 'POST', '/register', { body: { nombre: 'Copia', correo, password: 'una-clave-larga' } })).statusCode).toBe(409);
  });
  it('recupera la contraseña sin revelar si un correo existe', async () => {
    const correo = 'asistente2@eventos.ec';
    expect((await pedir(s.app, 'POST', '/password/forgot', { body: { correo: 'nadie@prueba.ec' } })).json()).toEqual({ ok: true });
    await pedir(s.app, 'POST', '/password/forgot', { body: { correo } });
    const token = await enlace('usuario.recuperacion', correo);
    expect((await pedir(s.app, 'POST', '/password/reset', { body: { token, password: 'otra-clave-nueva' } })).statusCode).toBe(200);
    expect((await login(correo, 'otra-clave-nueva')).statusCode).toBe(200);
  });
  it('bloquea 15 minutos tras 3 intentos, incluso con la clave correcta', async () => {
    const correo = 'acceso@eventos.ec';
    for (let i = 0; i < 2; i++) expect((await login(correo, 'mala')).statusCode).toBe(401);
    expect((await login(correo, 'mala')).statusCode).toBe(423);
    expect((await login(correo, process.env.SEED_PASSWORD)).statusCode).toBe(423);
  });
  it('rota el token de renovación y cierra todo si se reutiliza', async () => {
    const cookie = (r) => `rt=${r.cookies.find((c) => c.name === 'rt').value}`;
    const renovar = (c) => pedir(s.app, 'POST', '/refresh', { headers: { cookie: c } });
    const primera = cookie(await login('organizador@eventos.ec', process.env.SEED_PASSWORD));
    const segunda = await renovar(primera);
    expect(segunda.statusCode).toBe(200);
    expect((await renovar(primera)).statusCode).toBe(401);
    expect((await renovar(cookie(segunda))).statusCode).toBe(401);
  });
});

describe('auth: administración y bitácora (RF03, RF27, RF28)', () => {
  const usuario = async (correo) => (await pedir(s.app, 'GET', '/users', { tk: admin })).json().find((u) => u.correo === correo);
  it('cambia el rol solo con motivo y queda en una bitácora de solo lectura', async () => {
    const u = await usuario('asistente@eventos.ec');
    const cambiar = (body) => pedir(s.app, 'PATCH', `/users/${u.id}/role`, { tk: admin, body });
    expect((await cambiar({ rol: 'ACCESO' })).statusCode).toBe(400);
    expect((await cambiar({ rol: 'ACCESO', motivo: 'apoyo en puerta' })).json().rol).toBe('ACCESO');
    const registro = await esperar(async () => (await pedir(s.app, 'GET', '/audit?accion=CAMBIO_ROL', { tk: admin })).json()[0]);
    expect(registro).toMatchObject({ motivo: 'apoyo en puerta', detalle: { antes: 'ASISTENTE', despues: 'ACCESO' } });
    await expect(s.db.query('DELETE FROM bitacora')).rejects.toThrow(/solo lectura/);
  });
  it('una cuenta suspendida no puede entrar', async () => {
    const u = await usuario('asistente@eventos.ec');
    await pedir(s.app, 'PATCH', `/users/${u.id}/status`, { tk: admin, body: { activa: false, motivo: 'denuncia de fraude' } });
    expect((await login('asistente@eventos.ec', process.env.SEED_PASSWORD)).statusCode).toBe(401);
  });
  it('gestiona personas sin duplicar la identificación', async () => {
    const crear = (body) => pedir(s.app, 'POST', '/personas', { tk: admin, body });
    const p = await crear({ nombres: 'Ana', correo: 'ana@prueba.ec', identificacion: 'ID-00001' });
    expect(p.statusCode).toBe(201);
    expect((await crear({ nombres: 'Otra', correo: 'o@prueba.ec', identificacion: 'ID-00001' })).statusCode).toBe(409);
    const url = `/personas/${p.json().id}`;
    expect((await pedir(s.app, 'PATCH', url, { tk: admin, body: { telefono: '0991234567' } })).json().nombres).toBe('Ana');
    expect((await pedir(s.app, 'GET', url, { tk: admin })).statusCode).toBe(200);
    expect((await pedir(s.app, 'GET', '/personas', { tk: admin })).statusCode).toBe(200);
    expect((await pedir(s.app, 'DELETE', url, { tk: admin })).statusCode).toBe(204);
  });
});
