import { describe, expect, it } from 'vitest';
import {
  AFORO_MAXIMO, aTiempoDeReembolso, calcularDescuento, celdaCsv, centavos, csv, filasVentas, montoReembolso,
  motivoEventoInvalido, repartir, sumarDiasHabiles, ventaAbierta,
} from './reglas.js';

const AHORA = new Date('2026-12-16T12:00:00-05:00'); // miércoles
const FUTURO = '2027-01-10T20:00:00-05:00';

describe('dinero y descuentos (RF13, RN-10)', () => {
  it.each([[0, 0], [15, 1500], ['35.5', 3550], [0.1 + 0.2, 30]])('centavos(%s) = %i', (entrada, salida) => {
    expect(centavos(entrada)).toBe(salida);
  });
  it.each([
    ['sin código', 2000, null, 0],
    ['10 % de $20', 2000, { porcentaje: 10 }, 200],
    ['100 %', 2000, { porcentaje: 100 }, 2000],
    ['redondea al centavo', 1999, { porcentaje: 10 }, 200],
    ['monto fijo', 2000, { monto: 5 }, 500],
    ['monto mayor que el total no deja saldo negativo', 300, { monto: 5 }, 300],
  ])('%s', (_n, subtotal, d, esperado) => {
    expect(calcularDescuento(subtotal, d)).toBe(esperado);
  });
  it.each([[18, undefined, 18], [18, 50, 9], [10, 33, 3.3], [0.05, 50, 0.03], [100, 1, 1]])('reembolso de $%s al %s %% = %s', (total, p, esperado) => {
    expect(montoReembolso(total, p)).toBe(esperado);
  });
});

describe('validación del evento (RF04, RF05)', () => {
  const tipos = [{ nombre: 'General', cupo: 80 }, { nombre: 'VIP', cupo: 20 }];
  it('acepta un evento futuro dentro de la capacidad', () => {
    expect(motivoEventoInvalido({ fecha: FUTURO, capacidad: 100, tipos }, AHORA)).toBeNull();
  });
  it.each([
    ['fecha pasada', { fecha: '2026-12-15T19:00:00-05:00' }, 'fecha'],
    ['fecha igual a ahora', { fecha: AHORA.toISOString() }, 'fecha'],
    ['fecha ilegible', { fecha: 'mañana' }, 'fecha'],
    ['capacidad cero', { capacidad: 0 }, 'capacidad'],
    ['capacidad sobre el máximo', { capacidad: AFORO_MAXIMO + 1 }, 'capacidad'],
    ['cupos sobre la capacidad', { capacidad: 99, tipos }, 'cupo'],
    ['venta que termina antes de empezar', { tipos: [{ nombre: 'VIP', cupo: 1, ventaDesde: FUTURO, ventaHasta: '2027-01-01T00:00:00Z' }] }, 'ventaHasta'],
  ])('rechaza %s indicando el campo', (_n, evento, campo) => {
    expect(motivoEventoInvalido(evento, AHORA)).toMatch(new RegExp(`^${campo}`));
  });
  it.each([
    ['sin fechas de venta', {}, true],
    ['venta que aún no empieza', { ventaDesde: FUTURO }, false],
    ['venta ya cerrada', { ventaHasta: '2026-12-01T00:00:00Z' }, false],
    ['dentro de la ventana', { ventaDesde: '2026-12-01T00:00:00Z', ventaHasta: FUTURO }, true],
  ])('%s', (_n, tipo, abierta) => {
    expect(ventaAbierta(tipo, AHORA)).toBe(abierta);
  });
});

describe('reembolsos y reclamos (RN-09)', () => {
  it.each([[49, true], [48, true], [47, false], [0, false], [-24, false]])('a %i h del evento se puede pedir: %s', (horas, puede) => {
    expect(aTiempoDeReembolso(new Date(AHORA.getTime() + horas * 3_600_000), AHORA)).toBe(puede);
  });
  it.each([
    ['miércoles + 5 hábiles salta el fin de semana', '2026-12-16T12:00:00-05:00', 5, '2026-12-23'],
    ['viernes + 1 es lunes', '2026-12-18T12:00:00-05:00', 1, '2026-12-21'],
    ['sábado + 1 es lunes', '2026-12-19T12:00:00-05:00', 1, '2026-12-21'],
    ['de noche en Ecuador cuenta el día local', '2026-12-18T23:00:00-05:00', 1, '2026-12-21'],
  ])('%s', (_n, desde, dias, esperado) => {
    const f = sumarDiasHabiles(new Date(desde), dias);
    expect(new Date(f.getTime() - 5 * 3_600_000).toISOString().slice(0, 10)).toBe(esperado);
  });
});

describe('reparto de tickets entre dispositivos (RF34, RN-06)', () => {
  const tickets = Array.from({ length: 100 }, (_, i) => ({ tid: `t${i}`, tipo: i < 70 ? 'General' : 'VIP' }));
  it('cada ticket queda en un solo dispositivo', () => {
    const r = repartir(tickets, ['a', 'b']);
    expect(new Set(r.map((x) => x.tid)).size).toBe(100);
    expect(r).toHaveLength(100);
  });
  it('por puerta reparte en partes iguales', () => {
    expect(repartir(tickets, ['a', 'b']).filter((x) => x.dispositivo === 'a')).toHaveLength(50);
  });
  it('por tipo, cada tipo entra por una sola puerta', () => {
    const r = repartir(tickets, ['a', 'b'], 'TIPO');
    expect(new Set(r.slice(0, 70).map((x) => x.dispositivo))).toEqual(new Set(['a']));
    expect(new Set(r.slice(70).map((x) => x.dispositivo))).toEqual(new Set(['b']));
  });
  it('con un solo dispositivo todo va a él', () => {
    expect(repartir(tickets, ['a'], 'TIPO').every((x) => x.dispositivo === 'a')).toBe(true);
  });
  it('sin dispositivos no asigna nada', () => {
    expect(repartir(tickets, [])).toEqual([]);
  });
});

describe('exportación CSV (RF26)', () => {
  it.each([
    ['texto simple', 'General', 'General'],
    ['número', 3, '3'],
    ['vacío', null, ''],
    ['coma', 'Pista, baja', '"Pista, baja"'],
    ['comillas', 'La "buena"', '"La ""buena"""'],
    ['fórmula con =', '=HYPERLINK(1)', "'=HYPERLINK(1)"],
    ['fórmula con +', '+1+1', "'+1+1"],
    ['fórmula con -', '-2+3', "'-2+3"],
    ['fórmula con @', '@SUM(A1)', "'@SUM(A1)"],
  ])('escapa %s', (_n, valor, esperado) => {
    expect(celdaCsv(valor)).toBe(esperado);
  });
  it('arma filas separadas por salto de línea', () => {
    expect(csv([['a', 'b'], [1, 2]])).toBe('a,b\n1,2');
  });
  const orden = { orden_id: 'o1', pagada_en: '2026-12-16T00:00:00Z', estado: 'PAGADA', total: 45, items: [{ nombre: 'General', precio: 10, cantidad: 2 }, { nombre: 'VIP', precio: 30, cantidad: 1 }] };
  it('una fila por tipo con cantidad y total, repartiendo el descuento', () => {
    expect(filasVentas([orden])).toEqual([
      ['o1', '2026-12-16T00:00:00.000Z', 'PAGADA', 'General', 2, '18.00'],
      ['o1', '2026-12-16T00:00:00.000Z', 'PAGADA', 'VIP', 1, '27.00'],
    ]);
  });
  it('una orden gratuita no divide por cero', () => {
    expect(filasVentas([{ ...orden, total: 0, items: [{ nombre: 'Libre', precio: 0, cantidad: 1 }] }])[0][5]).toBe('0.00');
  });
  it('sin ventas no hay filas', () => {
    expect(filasVentas([])).toEqual([]);
  });
});
