// checkin: validación del QR, ingreso único, dispositivos, modo sin conexión e incidencias
// (RF21-RF23, RF31, RF34, RF35, RN-05, RN-06, RN-07, RN-12)
import {
  crearApp, crearDb, crearBus, migrar, tx, encolar, auditar, requiere, verificarQr, clavePublica, error, iniciar, conId,
  MOTIVO, repartir,
} from '@plataforma/common';

const publica = clavePublica('TICKETS_PUBLIC_KEY');
const clavePublicaJwk = publica.export({ format: 'jwk' }); // la PWA verifica la firma con WebCrypto sin conexión
const db = crearDb();

const ORG = '00000000-0000-4000-8000-000000000002';
await migrar(db, `
CREATE TABLE IF NOT EXISTS tickets (
  tid uuid PRIMARY KEY,
  evento_id uuid NOT NULL,
  tipo text NOT NULL,
  titular text NOT NULL,
  estado text NOT NULL DEFAULT 'VALIDO' CHECK (estado IN ('VALIDO','INVALIDADO')),
  motivo text);
CREATE INDEX IF NOT EXISTS tickets_evento ON tickets (evento_id);
CREATE TABLE IF NOT EXISTS ingresos (
  tid uuid PRIMARY KEY REFERENCES tickets(tid),
  evento_id uuid NOT NULL,
  ingreso_en timestamptz NOT NULL,
  usuario_id uuid NOT NULL,
  dispositivo text,
  origen text NOT NULL CHECK (origen IN ('en_linea','sincronizado')));
CREATE TABLE IF NOT EXISTS eventos (
  evento_id uuid PRIMARY KEY,
  organizador_id uuid NOT NULL,
  titulo text NOT NULL,
  regla text CHECK (regla IN ('PUERTA','TIPO')));
CREATE TABLE IF NOT EXISTS dispositivos (
  evento_id uuid NOT NULL,
  codigo text NOT NULL,
  puerta text NOT NULL,
  responsable text NOT NULL,
  estado text NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO','REVOCADO')),
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (evento_id, codigo));
-- RN-06: la clave primaria es el ticket, así que no puede quedar en dos dispositivos
CREATE TABLE IF NOT EXISTS asignaciones (
  tid uuid PRIMARY KEY REFERENCES tickets(tid),
  evento_id uuid NOT NULL,
  dispositivo text NOT NULL);
CREATE TABLE IF NOT EXISTS incidencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evento_id uuid NOT NULL,
  tid uuid,
  tipo text NOT NULL CHECK (tipo IN ('PUERTA','FRAUDE','CONFLICTO')),
  descripcion text NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('ORGANIZADOR','ADMIN')),
  estado text NOT NULL DEFAULT 'ABIERTA' CHECK (estado IN ('ABIERTA','RESUELTA')),
  creada_por text NOT NULL,
  resolucion text,
  resuelta_por text,
  resuelta_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now());
INSERT INTO eventos (evento_id, organizador_id, titulo) VALUES
 ('10000000-0000-4000-8000-000000000001', '${ORG}', 'Noche de Jazz en La Ronda'),
 ('10000000-0000-4000-8000-000000000002', '${ORG}', 'Feria Gastronómica del Valle'),
 ('10000000-0000-4000-8000-000000000003', '${ORG}', 'Festival Malecón Sonoro')
ON CONFLICT DO NOTHING;
`);

const app = await crearApp('checkin', 'Validación de tickets, dispositivos, modo sin conexión e incidencias');
const bus = await crearBus('checkin', db, app.log);
const personal = requiere('ACCESO', 'ADMIN');
const CODIGO = { type: 'string', minLength: 4, maxLength: 60, pattern: '^[A-Za-z0-9-]+$' };

// El organizador solo ve y resuelve lo de sus eventos; a los demás se les responde como si no existiera
async function exigirEvento(c, eventoId, usuario) {
  if (usuario.rol !== 'ORGANIZADOR') return;
  const { rowCount } = await c.query('SELECT 1 FROM eventos WHERE evento_id = $1 AND organizador_id = $2', [eventoId, usuario.id]);
  if (!rowCount) throw error(404, 'Evento no encontrado');
}

const incidencia = (c, { eventoId, tid = null, tipo, descripcion, nivel, creadaPor }) =>
  c.query('INSERT INTO incidencias (evento_id, tid, tipo, descripcion, nivel, creada_por) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [eventoId, tid, tipo, descripcion, nivel, creadaPor]);

// RN-05: el primer INSERT gana; los siguientes devuelven la hora del primer ingreso
async function registrarIngreso(c, t, usuarioId, { ingresoEn = new Date(), dispositivo = null, origen = 'en_linea' } = {}) {
  const { rows: [nuevo] } = await c.query(`
    INSERT INTO ingresos (tid, evento_id, ingreso_en, usuario_id, dispositivo, origen) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (tid) DO NOTHING RETURNING ingreso_en`, [t.tid, t.evento_id, ingresoEn, usuarioId, dispositivo, origen]);
  if (nuevo) {
    await encolar(c, 'ingreso.registrado', { tid: t.tid, eventoId: t.evento_id, ingresoEn: nuevo.ingreso_en, origen });
    return { resultado: 'VALIDO', tipo: t.tipo, titular: t.titular, ingresoEn: nuevo.ingreso_en };
  }
  const { rows: [primero] } = await c.query('SELECT ingreso_en, dispositivo FROM ingresos WHERE tid = $1', [t.tid]);
  return { resultado: 'USADO', tipo: t.tipo, titular: t.titular, primerIngreso: primero.ingreso_en, dispositivo: primero.dispositivo };
}

const dispositivoDe = async (c, eventoId, codigo) =>
  (await c.query('SELECT * FROM dispositivos WHERE evento_id = $1 AND codigo = $2', [eventoId, codigo])).rows[0];

app.post('/validate', {
  preHandler: personal,
  schema: { body: { type: 'object', required: ['qr', 'eventoId'], properties: { qr: { type: 'string', maxLength: 2000 }, eventoId: { type: 'string', format: 'uuid' }, dispositivo: CODIGO } } },
}, async (req) => {
  const { qr, eventoId, dispositivo } = req.body;
  if (dispositivo && (await dispositivoDe(db, eventoId, dispositivo))?.estado === 'REVOCADO') throw error(403, 'Este dispositivo fue revocado por el administrador');
  const datos = verificarQr(qr, publica);
  if (!datos) return { resultado: 'INVALIDO', motivo: 'La firma no es válida: posible copia o falsificación' };
  if (datos.eid !== eventoId) return { resultado: 'INVALIDO', motivo: 'El ticket es de otro evento' };
  return tx(db, async (c) => {
    const { rows: [t] } = await c.query('SELECT * FROM tickets WHERE tid = $1', [datos.tid]);
    if (!t) return { resultado: 'INVALIDO', motivo: 'Ticket desconocido para este evento' };
    if (t.estado === 'INVALIDADO') return { resultado: 'INVALIDO', motivo: `Ticket anulado: ${t.motivo}` };
    return registrarIngreso(c, t, req.usuario.id, { dispositivo });
  });
});

// RF23, RF34: cada dispositivo autorizado descarga la lista con lo que le toca aceptar sin conexión
app.get('/events/:id/offline-package', {
  preHandler: personal,
  schema: { ...conId, querystring: { type: 'object', required: ['dispositivo'], properties: { dispositivo: CODIGO } } },
}, async (req) => {
  const { dispositivo } = req.query;
  const d = await dispositivoDe(db, req.params.id, dispositivo);
  if (!d) throw error(403, `Este teléfono no está autorizado para el evento. Pide al administrador que registre el código ${dispositivo}`);
  if (d.estado === 'REVOCADO') throw error(403, 'Este dispositivo fue revocado por el administrador');
  // Los tickets aún sin asignación (vendidos antes del reparto) no los acepta nadie sin conexión
  const { rows } = await db.query(`
    SELECT t.tid, t.tipo, t.titular, t.estado, i.ingreso_en AS "ingresoEn",
           coalesce(a.dispositivo = $2, false) AS asignado, x.puerta
      FROM tickets t
      LEFT JOIN ingresos i ON i.tid = t.tid
      LEFT JOIN asignaciones a ON a.tid = t.tid
      LEFT JOIN dispositivos x ON x.evento_id = t.evento_id AND x.codigo = a.dispositivo
     WHERE t.evento_id = $1`, [req.params.id, dispositivo]);
  return { eventoId: req.params.id, clavePublica: clavePublicaJwk, puerta: d.puerta, tickets: rows, generadoEn: new Date() };
});

app.post('/sync', {
  preHandler: personal,
  schema: {
    body: {
      type: 'object',
      required: ['dispositivo', 'registros'],
      properties: {
        dispositivo: CODIGO,
        registros: { type: 'array', maxItems: 500, items: { type: 'object', required: ['tid', 'escaneadoEn'], properties: { tid: { type: 'string', format: 'uuid' }, escaneadoEn: { type: 'string', format: 'date-time' } } } },
      },
    },
  },
}, async (req) => {
  const { dispositivo, registros } = req.body;
  // Primero se autoriza el lote completo: un dispositivo revocado no sincroniza nada
  const { rows: eventos } = await db.query('SELECT DISTINCT evento_id FROM tickets WHERE tid = ANY($1::uuid[])', [registros.map((r) => r.tid)]);
  for (const { evento_id } of eventos) {
    if ((await dispositivoDe(db, evento_id, dispositivo))?.estado !== 'ACTIVO') throw error(403, 'Dispositivo no autorizado o revocado: no puede sincronizar');
  }
  const resultados = [];
  for (const r of registros) {
    resultados.push(await tx(db, async (c) => {
      const { rows: [t] } = await c.query('SELECT * FROM tickets WHERE tid = $1 FOR UPDATE', [r.tid]);
      if (!t) return { tid: r.tid, resultado: 'INVALIDO' };
      const conflicto = (descripcion) => incidencia(c, { eventoId: t.evento_id, tid: t.tid, tipo: 'CONFLICTO', descripcion, nivel: 'ADMIN', creadaPor: req.usuario.nombre });
      if (t.estado === 'INVALIDADO') {
        await conflicto(`Ingreso sin conexión de un ticket anulado, ${r.escaneadoEn} en ${dispositivo}`);
        return { tid: r.tid, resultado: 'INVALIDO' };
      }
      const { rows: [previo] } = await c.query('SELECT ingreso_en, dispositivo FROM ingresos WHERE tid = $1', [t.tid]);
      // Reintento del mismo registro (se cortó la red al responder): no es un conflicto
      if (previo?.dispositivo === dispositivo && previo.ingreso_en.getTime() === Date.parse(r.escaneadoEn)) return { tid: r.tid, resultado: 'ACEPTADO' };
      const res = await registrarIngreso(c, t, req.usuario.id, { ingresoEn: r.escaneadoEn, dispositivo, origen: 'sincronizado' });
      if (res.resultado !== 'VALIDO') {
        // RN-07: el primer ingreso se conserva; el segundo queda registrado como incidencia
        await conflicto(`Segundo ingreso en ${dispositivo} a las ${r.escaneadoEn}; el primero fue en ${previo?.dispositivo ?? 'línea'} a las ${res.primerIngreso.toISOString()}`);
        return { tid: r.tid, ...res, resultado: 'DUPLICADO' };
      }
      const { rows: [a] } = await c.query('SELECT dispositivo FROM asignaciones WHERE tid = $1', [t.tid]);
      if (a && a.dispositivo !== dispositivo) await conflicto(`Aceptado por ${dispositivo} aunque estaba asignado a ${a.dispositivo}`);
      return { tid: r.tid, ...res, resultado: 'ACEPTADO' };
    }));
  }
  return { resultados, duplicados: resultados.filter((r) => r.resultado === 'DUPLICADO').length };
});

app.get('/events/:id/summary', { preHandler: requiere('ACCESO', 'ORGANIZADOR', 'ADMIN'), schema: conId }, async (req) => {
  await exigirEvento(db, req.params.id, req.usuario);
  const { rows: [r] } = await db.query(`
    SELECT count(*) FILTER (WHERE t.estado = 'VALIDO')::int AS emitidos, count(i.tid)::int AS ingresos
      FROM tickets t LEFT JOIN ingresos i ON i.tid = t.tid WHERE t.evento_id = $1`, [req.params.id]);
  return r;
});

// ---------- Dispositivos autorizados (RF34, RF35) ----------

app.get('/events/:id/devices', { preHandler: requiere('ADMIN'), schema: conId }, async (req) => {
  const { rows } = await db.query(`
    SELECT d.codigo, d.puerta, d.responsable, d.estado, count(a.tid)::int AS tickets
      FROM dispositivos d LEFT JOIN asignaciones a ON a.evento_id = d.evento_id AND a.dispositivo = d.codigo
     WHERE d.evento_id = $1 GROUP BY d.evento_id, d.codigo ORDER BY d.creado_en`, [req.params.id]);
  return rows;
});

const texto = { type: 'string', minLength: 2, maxLength: 60 };

app.post('/events/:id/devices', {
  preHandler: requiere('ADMIN'),
  schema: { ...conId, body: { type: 'object', required: ['codigo', 'puerta', 'responsable', 'motivo'], properties: { codigo: CODIGO, puerta: texto, responsable: texto, motivo: MOTIVO } } },
}, async (req, reply) => {
  const { codigo, puerta, responsable, motivo } = req.body;
  await tx(db, async (c) => {
    const { rowCount } = await c.query('INSERT INTO dispositivos (evento_id, codigo, puerta, responsable) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [req.params.id, codigo, puerta, responsable]);
    if (!rowCount) throw error(409, 'Ese dispositivo ya está registrado en el evento');
    await auditar(c, req.usuario, 'REGISTRAR_DISPOSITIVO', motivo, { eventoId: req.params.id, codigo, puerta });
  });
  reply.code(201);
  return { codigo, puerta, responsable, estado: 'ACTIVO' };
});

// Reparto de los tickets del evento entre los dispositivos activos
async function asignar(c, eventoId, regla, soloSinAsignar = false) {
  const { rows: activos } = await c.query("SELECT codigo FROM dispositivos WHERE evento_id = $1 AND estado = 'ACTIVO' ORDER BY creado_en, codigo", [eventoId]);
  if (!activos.length) throw error(409, 'Registra al menos un dispositivo activo');
  if (!soloSinAsignar) await c.query('DELETE FROM asignaciones WHERE evento_id = $1', [eventoId]);
  const { rows: tickets } = await c.query("SELECT tid, tipo FROM tickets WHERE evento_id = $1 AND estado = 'VALIDO' ORDER BY tipo, tid", [eventoId]);
  for (const a of repartir(tickets, activos.map((d) => d.codigo), regla)) {
    await c.query('INSERT INTO asignaciones (tid, evento_id, dispositivo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a.tid, eventoId, a.dispositivo]);
  }
  return tickets.length;
}

app.post('/events/:id/assign', {
  preHandler: requiere('ADMIN'),
  schema: { ...conId, body: { type: 'object', required: ['regla', 'motivo'], properties: { regla: { type: 'string', enum: ['PUERTA', 'TIPO'] }, motivo: MOTIVO } } },
}, async (req) => {
  const { regla, motivo } = req.body;
  return tx(db, async (c) => {
    const tickets = await asignar(c, req.params.id, regla);
    await c.query('UPDATE eventos SET regla = $2 WHERE evento_id = $1', [req.params.id, regla]);
    await auditar(c, req.usuario, 'ASIGNAR_TICKETS', motivo, { eventoId: req.params.id, regla, tickets });
    return { tickets };
  });
});

// Revocar y, si se indica un respaldo, pasarle los tickets del dañado
app.post('/events/:id/devices/:codigo/revoke', {
  preHandler: requiere('ADMIN'),
  schema: {
    params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, codigo: CODIGO } },
    body: { type: 'object', required: ['motivo'], properties: { respaldo: CODIGO, motivo: MOTIVO } },
  },
}, async (req) => {
  const { id, codigo } = req.params;
  const { respaldo, motivo } = req.body;
  return tx(db, async (c) => {
    const { rowCount } = await c.query("UPDATE dispositivos SET estado = 'REVOCADO' WHERE evento_id = $1 AND codigo = $2 AND estado = 'ACTIVO'", [id, codigo]);
    if (!rowCount) throw error(404, 'Dispositivo activo no encontrado');
    let reasignados = 0;
    if (respaldo) {
      if ((await dispositivoDe(c, id, respaldo))?.estado !== 'ACTIVO') throw error(409, 'El dispositivo de respaldo no está registrado o está revocado');
      reasignados = (await c.query('UPDATE asignaciones SET dispositivo = $3 WHERE evento_id = $1 AND dispositivo = $2', [id, codigo, respaldo])).rowCount;
    }
    await auditar(c, req.usuario, respaldo ? 'REEMPLAZAR_DISPOSITIVO' : 'REVOCAR_DISPOSITIVO', motivo, { eventoId: id, codigo, respaldo, reasignados });
    return { codigo, estado: 'REVOCADO', reasignados };
  });
});

// ---------- Incidencias (RF31 · RN-12): puerta -> organizador -> administrador ----------

app.post('/incidents', {
  preHandler: personal,
  schema: {
    body: {
      type: 'object',
      required: ['eventoId', 'descripcion'],
      properties: {
        eventoId: { type: 'string', format: 'uuid' },
        qr: { type: 'string', maxLength: 2000 },
        tipo: { type: 'string', enum: ['PUERTA', 'FRAUDE'], default: 'PUERTA' },
        descripcion: MOTIVO,
      },
    },
  },
}, async (req, reply) => {
  const { eventoId, qr, tipo, descripcion } = req.body;
  const tid = qr ? verificarQr(qr, publica)?.tid ?? null : null;
  // Fraude va directo al administrador; lo demás empieza por el organizador
  const { rows: [i] } = await incidencia(db, { eventoId, tid, tipo, descripcion, nivel: tipo === 'FRAUDE' ? 'ADMIN' : 'ORGANIZADOR', creadaPor: req.usuario.nombre });
  reply.code(201);
  return i;
});

app.get('/incidents', { preHandler: requiere('ORGANIZADOR', 'ADMIN') }, async (req) => {
  const { rows } = await db.query(`
    SELECT i.id, i.tipo, i.descripcion, i.nivel, i.estado, i.creada_por AS "creadaPor", i.resolucion, i.creado_en AS "creadoEn", i.tid, e.titulo AS evento
      FROM incidencias i LEFT JOIN eventos e USING (evento_id)
     WHERE $1::boolean OR e.organizador_id = $2
     ORDER BY (i.estado = 'ABIERTA') DESC, i.creado_en LIMIT 200`, [req.usuario.rol === 'ADMIN', req.usuario.id]);
  return rows;
});

async function abierta(c, id, usuario) {
  const { rows: [i] } = await c.query('SELECT * FROM incidencias WHERE id = $1 FOR UPDATE', [id]);
  if (!i) throw error(404, 'Incidencia no encontrada');
  await exigirEvento(c, i.evento_id, usuario);
  if (i.estado !== 'ABIERTA') throw error(409, 'La incidencia ya está resuelta');
  if (i.nivel === 'ADMIN' && usuario.rol !== 'ADMIN') throw error(403, 'Esta incidencia la resuelve el administrador');
  return i;
}
const conMotivo = { ...conId, body: { type: 'object', required: ['motivo'], properties: { motivo: MOTIVO } } };

app.post('/incidents/:id/resolve', { preHandler: requiere('ORGANIZADOR', 'ADMIN'), schema: conMotivo }, async (req) =>
  tx(db, async (c) => {
    const i = await abierta(c, req.params.id, req.usuario);
    await c.query("UPDATE incidencias SET estado = 'RESUELTA', resolucion = $2, resuelta_por = $3, resuelta_en = now() WHERE id = $1", [i.id, req.body.motivo, req.usuario.nombre]);
    await auditar(c, req.usuario, 'RESOLVER_INCIDENCIA', req.body.motivo, { incidenciaId: i.id, eventoId: i.evento_id });
    return { id: i.id, estado: 'RESUELTA' };
  }));

app.post('/incidents/:id/escalate', { preHandler: requiere('ORGANIZADOR'), schema: conMotivo }, async (req) =>
  tx(db, async (c) => {
    const i = await abierta(c, req.params.id, req.usuario);
    await c.query("UPDATE incidencias SET nivel = 'ADMIN', descripcion = descripcion || ' · Escalada: ' || $2 WHERE id = $1", [i.id, req.body.motivo]);
    await auditar(c, req.usuario, 'ESCALAR_INCIDENCIA', req.body.motivo, { incidenciaId: i.id, eventoId: i.evento_id });
    return { id: i.id, nivel: 'ADMIN' };
  }));

await bus.suscribir(['ticket.emitido', 'ticket.invalidado', 'evento.publicado', 'evento.modificado'], async ({ tipo, datos }, c) => {
  if (tipo === 'ticket.emitido') {
    await c.query('INSERT INTO tickets (tid, evento_id, tipo, titular) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [datos.tid, datos.eventoId, datos.tipo, datos.titular]);
    // Si el evento ya tiene reparto, el ticket nuevo también queda asignado
    const { rows: [e] } = await c.query("SELECT regla FROM eventos e WHERE evento_id = $1 AND regla IS NOT NULL AND EXISTS (SELECT 1 FROM dispositivos d WHERE d.evento_id = e.evento_id AND d.estado = 'ACTIVO')", [datos.eventoId]);
    if (e) await asignar(c, datos.eventoId, e.regla, true);
  } else if (tipo === 'ticket.invalidado') {
    await c.query("UPDATE tickets SET estado = 'INVALIDADO', motivo = $2 WHERE tid = $1", [datos.tid, datos.motivo]);
  } else if (tipo === 'evento.publicado') {
    await c.query('INSERT INTO eventos (evento_id, organizador_id, titulo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [datos.eventoId, datos.organizadorId, datos.titulo]);
  } else {
    await c.query('UPDATE eventos SET titulo = $2 WHERE evento_id = $1', [datos.eventoId, datos.titulo]);
  }
});

await iniciar(app, bus.cerrar);
export default app;
