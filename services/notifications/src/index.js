// notifications: verificación, comprobante, reembolso, cambios y recordatorio (RF02, RF16, RF24, RN-13)
// Es un servicio secundario: si cae, la compra sigue (RNF-04) y los correos salen al volver.
import nodemailer from 'nodemailer';
import { crearApp, crearDb, crearBus, migrar, env, iniciar } from '@plataforma/common';

const PUBLIC_URL = env('PUBLIC_URL');
const correo = nodemailer.createTransport({ host: env('SMTP_HOST', 'mailpit'), port: Number(env('SMTP_PORT', 1025)), secure: false });
const db = crearDb();
await migrar(db, `
CREATE TABLE IF NOT EXISTS compras (
  orden_id uuid PRIMARY KEY,
  evento_id uuid NOT NULL,
  correo text NOT NULL,
  nombre text NOT NULL,
  evento jsonb NOT NULL);
-- Cola de avisos: cada uno se envía y se marca por separado, así un reintento no duplica (CP-24)
CREATE TABLE IF NOT EXISTS avisos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orden_id uuid NOT NULL,
  clave text NOT NULL,
  para text NOT NULL,
  asunto text NOT NULL,
  texto text NOT NULL,
  enviado_en timestamptz,
  UNIQUE (orden_id, clave));
`);

const app = await crearApp('notifications', 'Correos automáticos');
const bus = await crearBus('notifications', db, app.log);

const dinero = (n) => `$${Number(n).toFixed(2)}`;
const cuando = (e) => `${new Date(e.fecha).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })} · ${e.lugar}, ${e.ciudad}`;
const enviar = (para, asunto, texto) => correo.sendMail({ from: '"Aforo" <no-responder@aforo.ec>', to: para, subject: asunto, text: texto });
const avisar = (c, compra, clave, asunto, texto) =>
  c.query('INSERT INTO avisos (orden_id, clave, para, asunto, texto) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [compra.orden_id, clave, compra.correo, asunto, texto]);

// RF24: recordatorio 24 h antes, y envío de lo pendiente
export async function despachar() {
  const { rows: proximas } = await db.query("SELECT * FROM compras WHERE (evento->>'fecha')::timestamptz BETWEEN now() AND now() + interval '24 hours'");
  for (const c of proximas) {
    await avisar(db, c, 'recordatorio', `Mañana: ${c.evento.titulo}`, `Hola ${c.nombre}, te esperamos.\n\n${c.evento.titulo}\n${cuando(c.evento)}\n\nTus tickets: ${PUBLIC_URL}/#/tickets`);
  }
  const { rows } = await db.query('SELECT * FROM avisos WHERE enviado_en IS NULL LIMIT 100');
  for (const a of rows) {
    await enviar(a.para, a.asunto, a.texto);
    await db.query('UPDATE avisos SET enviado_en = now() WHERE id = $1', [a.id]);
  }
}
let ocupado = false;
const temporizador = setInterval(async () => {
  if (ocupado) return;
  ocupado = true;
  await despachar().catch((e) => app.log.warn({ err: e }, 'envío de avisos; se reintentará'));
  ocupado = false;
}, 15_000);

await bus.suscribir(['usuario.registrado', 'usuario.verificacion', 'usuario.recuperacion', 'orden.pagada', 'orden.reembolsada', 'evento.modificado', 'evento.cancelado'], async ({ id, tipo, datos }, c) => {
  if (tipo === 'usuario.registrado' || tipo === 'usuario.verificacion') {
    await enviar(datos.correo, 'Verifica tu correo en Aforo',
      `Hola ${datos.nombre}, para comprar o publicar primero verifica tu correo (enlace de un solo uso, válido 24 horas):\n\n${PUBLIC_URL}/#/verificar/${datos.token}`);
  } else if (tipo === 'usuario.recuperacion') {
    await enviar(datos.correo, 'Recupera tu contraseña',
      `Hola ${datos.nombre}, este enlace es de un solo uso y vence en 30 minutos:\n\n${PUBLIC_URL}/#/restablecer/${datos.token}\n\nSi no lo pediste, ignora este correo.`);
  } else if (tipo === 'orden.pagada') {
    await c.query('INSERT INTO compras (orden_id, evento_id, correo, nombre, evento) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [datos.ordenId, datos.eventoId, datos.correo, datos.nombre, datos.evento]);
    const lineas = datos.items.map((i) => `  ${i.cantidad} × ${i.nombre} (${dinero(i.precio)})`).join('\n');
    await enviar(datos.correo, `Comprobante: ${datos.evento.titulo}`,
      `Hola ${datos.nombre}, tu pago fue aprobado.\n\n${datos.evento.titulo}\n${cuando(datos.evento)}\n\n${lineas}\nTotal pagado: ${dinero(datos.total)}\nOrden: ${datos.ordenId}\n\nTus tickets con QR están en ${PUBLIC_URL}/#/tickets y también funcionan sin conexión.`);
  } else if (tipo === 'orden.reembolsada') {
    await c.query('DELETE FROM compras WHERE orden_id = $1', [datos.ordenId]);
    await enviar(datos.correo, 'Reembolso de tu compra', `Hola ${datos.nombre}, registramos un reembolso de ${dinero(datos.monto)}.\nMotivo: ${datos.motivo}\nOrden: ${datos.ordenId}\n\nTus tickets de esa orden quedaron anulados.`);
  } else if (tipo === 'evento.modificado') {
    const evento = { titulo: datos.titulo, fecha: datos.fecha, lugar: datos.lugar, ciudad: datos.ciudad };
    const { rows } = await c.query('UPDATE compras SET evento = evento || $2::jsonb WHERE evento_id = $1 RETURNING *', [datos.eventoId, JSON.stringify(evento)]);
    if (datos.movido) {
      for (const compra of rows) await avisar(c, compra, id, `Cambio en ${datos.titulo}`, `Hola ${compra.nombre}, el evento cambió de fecha o lugar:\n\n${cuando(evento)}\n\nTus tickets siguen siendo válidos. Revisa tus compras en ${PUBLIC_URL}/#/cuenta`);
    }
  } else {
    const { rows } = await c.query('SELECT * FROM compras WHERE evento_id = $1', [datos.eventoId]);
    for (const compra of rows) await avisar(c, compra, 'cancelado', `Cancelado: ${compra.evento.titulo}`, `Hola ${compra.nombre}, el evento fue cancelado. Motivo: ${datos.motivo}\nTu compra se reembolsa automáticamente.`);
  }
  app.log.info({ tipo }, 'evento de correo procesado');
});

await iniciar(app, async () => {
  clearInterval(temporizador);
  await bus.cerrar();
});
export default app;
