// catalog: eventos, tipos de entrada, descuentos, búsqueda y moderación (RF04-RF06, RF13, RF27, RF29, RF30, RF32)
import {
  crearApp, crearDb, crearBus, migrar, tx, encolar, auditar, SISTEMA, MOTIVO, requiere, verificada, soloServicios, usuarioDe,
  llamar, error, env, iniciar, conId, AFORO_MAXIMO, centavos, calcularDescuento, motivoEventoInvalido, ventaAbierta,
} from '@plataforma/common';

const INVENTORY = env('INVENTORY_URL', 'http://inventory:3000');
const db = crearDb();

const ORG = '00000000-0000-4000-8000-000000000002';
const SEMILLAS = ['1', '2', '3'].map((n) => `'10000000-0000-4000-8000-00000000000${n}'`).join(',');
await migrar(db, `
CREATE TABLE IF NOT EXISTS eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizador_id uuid NOT NULL,
  organizador_nombre text NOT NULL,
  titulo text NOT NULL,
  descripcion text NOT NULL DEFAULT '',
  categoria text NOT NULL,
  ciudad text NOT NULL,
  lugar text NOT NULL,
  fecha timestamptz NOT NULL,
  estado text NOT NULL DEFAULT 'BORRADOR',
  creado_en timestamptz NOT NULL DEFAULT now());
ALTER TABLE eventos ADD COLUMN IF NOT EXISTS capacidad int NOT NULL DEFAULT ${AFORO_MAXIMO};
ALTER TABLE eventos ADD COLUMN IF NOT EXISTS cambiado_en timestamptz;
ALTER TABLE eventos ADD COLUMN IF NOT EXISTS reembolso_parcial int;
ALTER TABLE eventos DROP CONSTRAINT IF EXISTS eventos_estado_check;
ALTER TABLE eventos ADD CONSTRAINT eventos_estado_check CHECK (estado IN ('BORRADOR','PUBLICADO','SUSPENDIDO','CANCELADO'));
CREATE TABLE IF NOT EXISTS tipos_entrada (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evento_id uuid NOT NULL REFERENCES eventos(id),
  nombre text NOT NULL,
  precio numeric(10,2) NOT NULL CHECK (precio >= 0),
  cupo int NOT NULL CHECK (cupo > 0),
  venta_desde timestamptz,
  venta_hasta timestamptz);
CREATE TABLE IF NOT EXISTS descuentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evento_id uuid NOT NULL REFERENCES eventos(id),
  codigo text NOT NULL,
  porcentaje int CHECK (porcentaje BETWEEN 1 AND 100),
  monto numeric(10,2) CHECK (monto > 0),
  vigente_hasta timestamptz,
  limite_usos int,
  usos int NOT NULL DEFAULT 0,
  UNIQUE (evento_id, codigo));

-- Semilla (ficticia): mismos ids en inventory, reports y checkin
INSERT INTO eventos (id, organizador_id, organizador_nombre, titulo, descripcion, categoria, ciudad, lugar, fecha, capacidad, estado) VALUES
 ('10000000-0000-4000-8000-000000000001', '${ORG}', 'Colectivo Jazz UIO', 'Noche de Jazz en La Ronda', 'Tres bandas locales de jazz y bossa nova en una noche al aire libre en el Centro Histórico.', 'Música', 'Quito', 'Calle La Ronda, Centro Histórico', date_trunc('day', now()) + interval '30 days 25 hours', 300, 'PUBLICADO'),
 ('10000000-0000-4000-8000-000000000002', '${ORG}', 'Colectivo Jazz UIO', 'Feria Gastronómica del Valle', 'Productores y cocineros del Valle de los Chillos con degustaciones y música en vivo.', 'Gastronomía', 'Sangolquí', 'Campus ESPE', date_trunc('day', now()) + interval '45 days 15 hours', 600, 'PUBLICADO'),
 ('10000000-0000-4000-8000-000000000003', '${ORG}', 'Colectivo Jazz UIO', 'Festival Malecón Sonoro', 'Festival de música urbana y tropical frente al río Guayas.', 'Música', 'Guayaquil', 'Malecón 2000', date_trunc('day', now()) + interval '60 days 23 hours', 400, 'PUBLICADO')
ON CONFLICT DO NOTHING;
-- Los eventos de ejemplo siempre quedan en el futuro, también en una base creada hace meses
UPDATE eventos SET fecha = date_trunc('day', now()) + interval '30 days 25 hours' + right(id::text, 1)::int * interval '9 days' WHERE id IN (${SEMILLAS}) AND fecha < now();
INSERT INTO tipos_entrada (id, evento_id, nombre, precio, cupo) VALUES
 ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', 'General', 15, 200),
 ('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000001', 'VIP', 35, 50),
 ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000002', 'Entrada general', 5, 400),
 ('20000000-0000-4000-8000-000000000022', '10000000-0000-4000-8000-000000000002', 'Degustación completa', 12, 100),
 ('20000000-0000-4000-8000-000000000031', '10000000-0000-4000-8000-000000000003', 'General', 25, 300),
 ('20000000-0000-4000-8000-000000000032', '10000000-0000-4000-8000-000000000003', 'Preferencia', 45, 80)
ON CONFLICT DO NOTHING;
INSERT INTO descuentos (evento_id, codigo, porcentaje, vigente_hasta, limite_usos)
SELECT id, 'ESPE10', 10, now() + interval '90 days', 500 FROM eventos WHERE id IN (${SEMILLAS})
ON CONFLICT (evento_id, codigo) DO UPDATE SET vigente_hasta = greatest(descuentos.vigente_hasta, excluded.vigente_hasta);
`);

const app = await crearApp('catalog', 'Eventos, tipos de entrada, descuentos, búsqueda y moderación');
const bus = await crearBus('catalog', db, app.log);

async function propio(id, usuario) {
  const { rows: [e] } = await db.query('SELECT * FROM eventos WHERE id = $1', [id]);
  if (!e || (e.organizador_id !== usuario.id && usuario.rol !== 'ADMIN')) throw error(404, 'Evento no encontrado');
  return e;
}

const DETALLE = `
  SELECT e.id, e.titulo, e.descripcion, e.categoria, e.ciudad, e.lugar, e.fecha, e.estado, e.capacidad,
         e.cambiado_en AS "cambiadoEn", e.reembolso_parcial AS "reembolsoParcial",
         e.organizador_id AS "organizadorId", e.organizador_nombre AS "organizador",
         json_agg(json_build_object('id', t.id, 'nombre', t.nombre, 'precio', t.precio::float, 'cupo', t.cupo, 'ventaDesde', t.venta_desde, 'ventaHasta', t.venta_hasta) ORDER BY t.precio) AS tipos
    FROM eventos e JOIN tipos_entrada t ON t.evento_id = e.id`;

// Descuento vigente (RN-10): devuelve null si no existe, venció o llegó al límite de usos
async function descuentoVigente(eventoId, codigo) {
  const { rows: [d] } = await db.query(`
    SELECT codigo, porcentaje, monto::float AS monto FROM descuentos
     WHERE evento_id = $1 AND codigo = upper($2) AND (vigente_hasta IS NULL OR vigente_hasta > now()) AND (limite_usos IS NULL OR usos < limite_usos)`, [eventoId, codigo]);
  return d ?? null;
}

app.get('/events', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        q: { type: 'string', maxLength: 80 },
        categoria: { type: 'string', maxLength: 40 },
        ciudad: { type: 'string', maxLength: 40 },
        desde: { type: 'string', format: 'date' },
        hasta: { type: 'string', format: 'date' },
        precioMax: { type: 'number', minimum: 0 },
      },
    },
  },
}, async (req) => {
  const { q, categoria, ciudad, desde, hasta, precioMax } = req.query;
  const { rows } = await db.query(`
    SELECT e.id, e.titulo, e.categoria, e.ciudad, e.lugar, e.fecha, min(t.precio)::float AS "precioDesde", sum(t.cupo)::int AS aforo
      FROM eventos e JOIN tipos_entrada t ON t.evento_id = e.id
     WHERE e.estado = 'PUBLICADO' AND e.fecha > now() - interval '12 hours'
       AND ($1::text IS NULL OR e.titulo ILIKE '%' || $1 || '%' OR e.lugar ILIKE '%' || $1 || '%' OR e.ciudad ILIKE '%' || $1 || '%')
       AND ($2::text IS NULL OR e.categoria = $2)
       AND ($3::text IS NULL OR e.ciudad ILIKE $3)
       AND ($4::date IS NULL OR e.fecha >= $4::date::timestamp AT TIME ZONE 'America/Guayaquil')
       AND ($5::date IS NULL OR e.fecha < ($5::date + 1)::timestamp AT TIME ZONE 'America/Guayaquil')
     GROUP BY e.id
    HAVING ($6::numeric IS NULL OR min(t.precio) <= $6)
     ORDER BY e.fecha`, [q || null, categoria || null, ciudad || null, desde || null, hasta || null, precioMax ?? null]);
  return rows;
});

app.get('/events/:id', { schema: conId }, async (req) => {
  const { rows: [e] } = await db.query(`${DETALLE} WHERE e.id = $1 GROUP BY e.id`, [req.params.id]);
  if (!e) throw error(404, 'Evento no encontrado');
  if (e.estado === 'BORRADOR' || e.estado === 'SUSPENDIDO') {
    const u = await usuarioDe(req).catch(() => null);
    if (!u || (u.id !== e.organizadorId && u.rol !== 'ADMIN')) throw error(404, 'Evento no encontrado');
  }
  return e;
});

// CU17: el administrador ve todos los eventos; el organizador, los suyos
app.get('/mine', { preHandler: requiere('ORGANIZADOR', 'ADMIN') }, async (req) => {
  const { rows } = await db.query(`${DETALLE} WHERE $1::boolean OR e.organizador_id = $2 GROUP BY e.id ORDER BY e.fecha`, [req.usuario.rol === 'ADMIN', req.usuario.id]);
  return rows;
});

const CAMPOS = {
  titulo: { type: 'string', minLength: 3, maxLength: 100 },
  descripcion: { type: 'string', maxLength: 1000 },
  categoria: { type: 'string', enum: ['Música', 'Gastronomía', 'Teatro', 'Universidad', 'Deportes', 'Otro'] },
  ciudad: { type: 'string', minLength: 2, maxLength: 40 },
  lugar: { type: 'string', minLength: 2, maxLength: 120 },
  fecha: { type: 'string', format: 'date-time' },
};

app.post('/events', {
  preHandler: [requiere('ORGANIZADOR'), verificada],
  schema: {
    body: {
      type: 'object',
      required: ['titulo', 'categoria', 'ciudad', 'lugar', 'fecha', 'tipos'],
      properties: {
        ...CAMPOS,
        descripcion: { ...CAMPOS.descripcion, default: '' },
        capacidad: { type: 'integer', minimum: 1, maximum: AFORO_MAXIMO },
        tipos: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: {
            type: 'object',
            required: ['nombre', 'precio', 'cupo'],
            properties: {
              nombre: { type: 'string', minLength: 2, maxLength: 40 },
              precio: { type: 'number', minimum: 0, maximum: 10000 },
              cupo: { type: 'integer', minimum: 1, maximum: AFORO_MAXIMO },
              ventaDesde: { type: 'string', format: 'date-time' },
              ventaHasta: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
    },
  },
}, async (req, reply) => {
  const b = req.body;
  const capacidad = b.capacidad ?? b.tipos.reduce((s, t) => s + t.cupo, 0);
  const motivo = motivoEventoInvalido({ fecha: b.fecha, capacidad, tipos: b.tipos });
  if (motivo) throw error(400, motivo);
  const id = await tx(db, async (c) => {
    const { rows: [e] } = await c.query(
      'INSERT INTO eventos (organizador_id, organizador_nombre, titulo, descripcion, categoria, ciudad, lugar, fecha, capacidad) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
      [req.usuario.id, req.usuario.nombre, b.titulo, b.descripcion, b.categoria, b.ciudad, b.lugar, b.fecha, capacidad]);
    for (const t of b.tipos) {
      await c.query('INSERT INTO tipos_entrada (evento_id, nombre, precio, cupo, venta_desde, venta_hasta) VALUES ($1, $2, $3, $4, $5, $6)',
        [e.id, t.nombre, t.precio, t.cupo, t.ventaDesde ?? null, t.ventaHasta ?? null]);
    }
    return e.id;
  });
  reply.code(201);
  return { id, estado: 'BORRADOR' };
});

// RF04: editar. Si un evento publicado cambia de fecha o lugar, queda registrado (habilita RF30) y se avisa (RF24)
app.patch('/events/:id', {
  preHandler: requiere('ORGANIZADOR', 'ADMIN'),
  schema: { ...conId, body: { type: 'object', minProperties: 1, additionalProperties: false, properties: CAMPOS } },
}, async (req) => {
  const antes = await propio(req.params.id, req.usuario);
  if (antes.estado === 'CANCELADO') throw error(409, 'Un evento cancelado no se puede editar');
  const b = req.body;
  if (b.fecha && motivoEventoInvalido({ fecha: b.fecha })) throw error(400, 'fecha: debe ser futura');
  const publicado = antes.estado !== 'BORRADOR';
  const movido = publicado && Boolean((b.fecha && Date.parse(b.fecha) !== antes.fecha.getTime())
    || (b.lugar && b.lugar !== antes.lugar) || (b.ciudad && b.ciudad !== antes.ciudad));
  return tx(db, async (c) => {
    const { rows: [e] } = await c.query(`
      UPDATE eventos SET titulo = COALESCE($2, titulo), descripcion = COALESCE($3, descripcion), categoria = COALESCE($4, categoria),
             ciudad = COALESCE($5, ciudad), lugar = COALESCE($6, lugar), fecha = COALESCE($7, fecha),
             cambiado_en = CASE WHEN $8::boolean THEN now() ELSE cambiado_en END
       WHERE id = $1 RETURNING id, titulo, fecha, lugar, ciudad, estado`,
      [antes.id, b.titulo, b.descripcion, b.categoria, b.ciudad, b.lugar, b.fecha, movido]);
    if (publicado) await encolar(c, 'evento.modificado', { eventoId: e.id, titulo: e.titulo, fecha: e.fecha, lugar: e.lugar, ciudad: e.ciudad, movido });
    return e;
  });
});

app.post('/events/:id/publish', { preHandler: [requiere('ORGANIZADOR', 'ADMIN'), verificada], schema: conId }, async (req) => {
  const actual = await propio(req.params.id, req.usuario);
  if (motivoEventoInvalido({ fecha: actual.fecha })) throw error(400, 'fecha: debe ser futura');
  return tx(db, async (c) => {
    const { rows: [e] } = await c.query("UPDATE eventos SET estado = 'PUBLICADO' WHERE id = $1 AND estado = 'BORRADOR' RETURNING *", [req.params.id]);
    if (!e) throw error(409, 'Solo se puede publicar un evento en borrador');
    const { rows: tipos } = await c.query('SELECT id, nombre, precio::float AS precio, cupo, venta_desde AS "ventaDesde", venta_hasta AS "ventaHasta" FROM tipos_entrada WHERE evento_id = $1', [e.id]);
    await encolar(c, 'evento.publicado', { eventoId: e.id, organizadorId: e.organizador_id, titulo: e.titulo, fecha: e.fecha, tiposEntrada: tipos });
    return { id: e.id, estado: e.estado };
  });
});

const conMotivo = { ...conId, body: { type: 'object', required: ['motivo'], properties: { motivo: MOTIVO } } };

app.post('/events/:id/cancel', { preHandler: requiere('ORGANIZADOR', 'ADMIN'), schema: conMotivo }, async (req) => {
  await propio(req.params.id, req.usuario);
  return tx(db, async (c) => {
    const { rows: [e] } = await c.query("UPDATE eventos SET estado = 'CANCELADO' WHERE id = $1 AND estado IN ('PUBLICADO','SUSPENDIDO') RETURNING id, titulo, estado", [req.params.id]);
    if (!e) throw error(409, 'Solo se puede cancelar un evento publicado');
    await encolar(c, 'evento.cancelado', { eventoId: e.id, titulo: e.titulo, motivo: req.body.motivo });
    await auditar(c, req.usuario, 'CANCELAR_EVENTO', req.body.motivo, { eventoId: e.id, evento: e.titulo }); // RN-09
    return e;
  });
});

// RF27, RF32: suspender oculta el evento y detiene la venta; reanudar la vuelve a abrir
async function suspender(c, id, motivo, usuario) {
  const { rows: [e] } = await c.query("UPDATE eventos SET estado = 'SUSPENDIDO' WHERE id = $1 AND estado = 'PUBLICADO' RETURNING id, titulo, estado", [id]);
  if (!e) return null;
  await encolar(c, 'evento.suspendido', { eventoId: e.id, motivo });
  await auditar(c, usuario, 'DETENER_VENTA', motivo, { eventoId: e.id, evento: e.titulo });
  return e;
}

app.post('/events/:id/suspend', { preHandler: requiere('ADMIN'), schema: conMotivo }, async (req) =>
  tx(db, async (c) => {
    const e = await suspender(c, req.params.id, req.body.motivo, req.usuario);
    if (!e) throw error(409, 'Solo se puede detener la venta de un evento publicado');
    return e;
  }));

app.post('/events/:id/resume', { preHandler: requiere('ADMIN'), schema: conMotivo }, async (req) =>
  tx(db, async (c) => {
    const { rows: [e] } = await c.query("UPDATE eventos SET estado = 'PUBLICADO' WHERE id = $1 AND estado = 'SUSPENDIDO' RETURNING id, titulo, estado", [req.params.id]);
    if (!e) throw error(409, 'El evento no está suspendido');
    await encolar(c, 'evento.reanudado', { eventoId: e.id });
    await auditar(c, req.usuario, 'REANUDAR_VENTA', req.body.motivo, { eventoId: e.id, evento: e.titulo });
    return e;
  }));

// RF29 · RN-08: cambiar el cupo ya publicado. El mínimo (vendido + reservado) lo decide inventory
app.patch('/events/:id/types/:tipoId', {
  preHandler: requiere('ORGANIZADOR', 'ADMIN'),
  schema: {
    params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, tipoId: { type: 'string', format: 'uuid' } } },
    body: { type: 'object', required: ['cupo', 'motivo'], properties: { cupo: { type: 'integer', minimum: 1, maximum: 100000 }, motivo: MOTIVO } },
  },
}, async (req) => {
  const { id, tipoId } = req.params;
  const { cupo, motivo } = req.body;
  await propio(id, req.usuario);
  return tx(db, async (c) => {
    const { rows: [e] } = await c.query('SELECT estado, capacidad, titulo FROM eventos WHERE id = $1 FOR UPDATE', [id]);
    const { rows: tipos } = await c.query('SELECT id, nombre, cupo FROM tipos_entrada WHERE evento_id = $1', [id]);
    const tipo = tipos.find((t) => t.id === tipoId);
    if (!tipo) throw error(404, 'Tipo de entrada no encontrado');
    if (e.estado === 'CANCELADO') throw error(409, 'El evento está cancelado');
    const suma = tipos.reduce((s, t) => s + (t.id === tipoId ? cupo : t.cupo), 0);
    // Solo el administrador puede superar la capacidad del recinto, y queda en la bitácora con su motivo
    if (suma > e.capacidad && req.usuario.rol !== 'ADMIN') throw error(409, `La suma de cupos (${suma}) supera la capacidad autorizada (${e.capacidad})`);
    await c.query('UPDATE tipos_entrada SET cupo = $2 WHERE id = $1', [tipoId, cupo]);
    if (e.estado !== 'BORRADOR') {
      // shortcut: si el COMMIT fallara tras esta llamada, repetir el cambio deja ambos servicios iguales
      const r = await llamar('catalog', `${INVENTORY}/internal/cupos/${tipoId}`, { method: 'PUT', body: { cupo } });
      if (!r.ok) throw error(r.status, r.datos?.mensaje ?? 'No se pudo cambiar el cupo');
      await encolar(c, 'evento.cupo_cambiado', { eventoId: id, tipoEntradaId: tipoId, cupo });
    }
    await auditar(c, req.usuario, 'CAMBIAR_AFORO', motivo, { eventoId: id, evento: e.titulo, tipo: tipo.nombre, antes: tipo.cupo, despues: cupo });
    return { tipoEntradaId: tipoId, cupo };
  });
});

// RF30: solo se autoriza un reembolso parcial si hay un cambio de fecha o lugar registrado
app.post('/events/:id/partial-refund', {
  preHandler: requiere('ORGANIZADOR', 'ADMIN'),
  schema: { ...conId, body: { type: 'object', required: ['porcentaje', 'motivo'], properties: { porcentaje: { type: 'integer', minimum: 1, maximum: 100 }, motivo: MOTIVO } } },
}, async (req) => {
  const e = await propio(req.params.id, req.usuario);
  if (!e.cambiado_en) throw error(409, 'No hay un cambio de fecha o lugar registrado en este evento');
  const { porcentaje, motivo } = req.body;
  return tx(db, async (c) => {
    await c.query('UPDATE eventos SET reembolso_parcial = $2 WHERE id = $1', [e.id, porcentaje]);
    await encolar(c, 'evento.reembolso_parcial', { eventoId: e.id, porcentaje });
    await auditar(c, req.usuario, 'AUTORIZAR_REEMBOLSO_PARCIAL', motivo, { eventoId: e.id, evento: e.titulo, porcentaje });
    return { porcentaje };
  });
});

app.post('/events/:id/discounts', {
  preHandler: requiere('ORGANIZADOR', 'ADMIN'),
  schema: {
    ...conId,
    body: {
      type: 'object',
      required: ['codigo'],
      properties: {
        codigo: { type: 'string', pattern: '^[A-Za-z0-9]{3,20}$' },
        porcentaje: { type: 'integer', minimum: 1, maximum: 100 },
        monto: { type: 'number', exclusiveMinimum: 0 },
        vigenteHasta: { type: 'string', format: 'date-time' },
        limiteUsos: { type: 'integer', minimum: 1 },
      },
    },
  },
}, async (req, reply) => {
  await propio(req.params.id, req.usuario);
  const b = req.body;
  if (Boolean(b.porcentaje) === Boolean(b.monto)) throw error(400, 'Indica un porcentaje o un monto, no ambos');
  const { rows: [d] } = await db.query(`
    INSERT INTO descuentos (evento_id, codigo, porcentaje, monto, vigente_hasta, limite_usos) VALUES ($1, upper($2), $3, $4, $5, $6)
    ON CONFLICT DO NOTHING RETURNING codigo`, [req.params.id, b.codigo, b.porcentaje ?? null, b.monto ?? null, b.vigenteHasta ?? null, b.limiteUsos ?? null]);
  if (!d) throw error(409, 'Ese código ya existe en el evento');
  reply.code(201);
  return d;
});

app.get('/events/:id/discounts', { preHandler: requiere('ORGANIZADOR', 'ADMIN'), schema: conId }, async (req) => {
  await propio(req.params.id, req.usuario);
  return (await db.query('SELECT codigo, porcentaje, monto::float AS monto, vigente_hasta AS "vigenteHasta", limite_usos AS "limiteUsos", usos FROM descuentos WHERE evento_id = $1 ORDER BY codigo', [req.params.id])).rows;
});

app.get('/events/:id/discounts/:codigo', {
  schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, codigo: { type: 'string', pattern: '^[A-Za-z0-9]{1,20}$' } } } },
}, async (req) => {
  const d = await descuentoVigente(req.params.id, req.params.codigo);
  return d ? { valido: true, ...d } : { valido: false };
});

// Cotización para armar la orden: precios, ventana de venta y descuento
app.post('/internal/quote', {
  preHandler: soloServicios('orders'),
  schema: {
    body: {
      type: 'object',
      required: ['eventoId', 'items'],
      properties: {
        eventoId: { type: 'string', format: 'uuid' },
        codigo: { type: 'string', maxLength: 20 },
        items: { type: 'array', minItems: 1, items: { type: 'object', required: ['tipoEntradaId', 'cantidad'], properties: { tipoEntradaId: { type: 'string', format: 'uuid' }, cantidad: { type: 'integer', minimum: 1 } } } },
      },
    },
  },
}, async (req) => {
  const { eventoId, items, codigo } = req.body;
  const { rows: [e] } = await db.query(`${DETALLE} WHERE e.id = $1 GROUP BY e.id`, [eventoId]);
  if (!e || e.estado !== 'PUBLICADO') throw error(409, 'El evento no está a la venta');
  const lineas = items.map((i) => {
    const t = e.tipos.find((x) => x.id === i.tipoEntradaId);
    if (!t) throw error(400, 'Tipo de entrada no pertenece al evento');
    if (!ventaAbierta(t)) throw error(409, `La venta de ${t.nombre} no está abierta`);
    return { tipoEntradaId: t.id, nombre: t.nombre, precio: t.precio, cantidad: i.cantidad };
  });
  const subtotal = lineas.reduce((s, l) => s + centavos(l.precio) * l.cantidad, 0);
  const d = codigo ? await descuentoVigente(eventoId, codigo) : null;
  const descuento = calcularDescuento(subtotal, d);
  return {
    evento: { id: e.id, titulo: e.titulo, fecha: e.fecha, lugar: e.lugar, ciudad: e.ciudad, organizadorId: e.organizadorId },
    items: lineas,
    subtotal: subtotal / 100,
    descuento: descuento / 100,
    total: (subtotal - descuento) / 100,
    codigo: d?.codigo ?? null,
    codigoRechazado: Boolean(codigo && !d),
  };
});

// Usos del código al pagar la orden · RF27: suspender a un organizador retira sus eventos de la venta
await bus.suscribir(['orden.pagada', 'usuario.suspendido'], async ({ tipo, datos }, c) => {
  if (tipo === 'orden.pagada') {
    if (datos.codigo) await c.query('UPDATE descuentos SET usos = usos + 1 WHERE evento_id = $1 AND codigo = $2', [datos.eventoId, datos.codigo]);
    return;
  }
  const { rows } = await c.query("SELECT id FROM eventos WHERE organizador_id = $1 AND estado = 'PUBLICADO'", [datos.usuarioId]);
  for (const { id } of rows) await suspender(c, id, `Organizador suspendido: ${datos.motivo}`, SISTEMA);
});

await iniciar(app, bus.cerrar);
export default app;
