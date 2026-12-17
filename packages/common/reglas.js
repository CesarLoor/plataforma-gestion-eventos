// Reglas de negocio sin base de datos ni red: se prueban solas (base de la pirámide de pruebas)
export const AFORO_MAXIMO = 2000; // alcance de la versión 1.0
export const HORAS_SIN_REEMBOLSO = 48; // RN-09
export const DIAS_HABILES_RECLAMO = 5; // RN-09

export const centavos = (n) => Math.round(Number(n) * 100);

// RN-10: porcentaje o monto fijo; nunca deja el total en negativo. Recibe y devuelve centavos
export function calcularDescuento(subtotal, d) {
  if (!d) return 0;
  return d.porcentaje ? Math.round((subtotal * d.porcentaje) / 100) : Math.min(subtotal, centavos(d.monto));
}

export const montoReembolso = (total, porcentaje = 100) => Math.round((centavos(total) * porcentaje) / 100) / 100;

// RF04, RF05: devuelve el motivo del rechazo o null si el evento es válido
export function motivoEventoInvalido({ fecha, capacidad, tipos = [] }, ahora = new Date()) {
  if (fecha !== undefined && !(new Date(fecha) > ahora)) return 'fecha: debe ser futura';
  if (capacidad !== undefined && !(capacidad >= 1 && capacidad <= AFORO_MAXIMO)) return `capacidad: debe estar entre 1 y ${AFORO_MAXIMO}`;
  const suma = tipos.reduce((s, t) => s + t.cupo, 0);
  if (capacidad !== undefined && suma > capacidad) return `cupo: la suma (${suma}) supera la capacidad autorizada (${capacidad})`;
  const mal = tipos.find((t) => t.ventaDesde && t.ventaHasta && new Date(t.ventaDesde) >= new Date(t.ventaHasta));
  return mal ? `ventaHasta: en ${mal.nombre} debe ser posterior al inicio de la venta` : null;
}

export const ventaAbierta = (t, ahora = new Date()) =>
  !(t.ventaDesde && new Date(t.ventaDesde) > ahora) && !(t.ventaHasta && new Date(t.ventaHasta) < ahora);

export const aTiempoDeReembolso = (fechaEvento, ahora = new Date()) => new Date(fechaEvento) - ahora >= HORAS_SIN_REEMBOLSO * 3_600_000;

// Plazo del organizador en días hábiles (sin sábados ni domingos, hora de Ecuador = UTC-5)
export function sumarDiasHabiles(desde, dias = DIAS_HABILES_RECLAMO) {
  const f = new Date(desde);
  for (let n = 0; n < dias; ) {
    f.setUTCDate(f.getUTCDate() + 1);
    const dia = new Date(f.getTime() - 5 * 3_600_000).getUTCDay();
    if (dia !== 0 && dia !== 6) n += 1;
  }
  return f;
}

// RF34 · RN-06: cada ticket queda en un solo dispositivo. PUERTA reparte parejo; TIPO manda cada tipo a una puerta
export function repartir(tickets, dispositivos, regla = 'PUERTA') {
  if (!dispositivos.length) return [];
  const tipos = [...new Set(tickets.map((t) => t.tipo))].sort();
  return tickets.map((t, i) => ({ tid: t.tid, dispositivo: dispositivos[(regla === 'TIPO' ? tipos.indexOf(t.tipo) : i) % dispositivos.length] }));
}

// CSV sin inyección de fórmulas: una celda que empieza por = + - @ la ejecutaría la hoja de cálculo
export function celdaCsv(valor) {
  let t = String(valor ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export const csv = (filas) => filas.map((f) => f.map(celdaCsv).join(',')).join('\n');

// RF26: una fila por tipo de entrada; el total de la orden se reparte en proporción (ya con descuento)
export function filasVentas(ordenes) {
  return ordenes.flatMap((o) => {
    const bruto = o.items.reduce((s, i) => s + centavos(i.precio) * i.cantidad, 0);
    return o.items.map((i) => [
      o.orden_id,
      new Date(o.pagada_en).toISOString(),
      o.estado,
      i.nombre,
      i.cantidad,
      (bruto ? (centavos(o.total) * centavos(i.precio) * i.cantidad) / bruto / 100 : 0).toFixed(2),
    ]);
  });
}
