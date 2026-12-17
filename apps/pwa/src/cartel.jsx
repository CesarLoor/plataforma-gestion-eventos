// El cartel del evento: no hay fotos, así que lo arma la tipografía (fecha enorme y título) sobre un patrón por categoría
const CATEGORIAS = ['Música', 'Gastronomía', 'Teatro', 'Universidad', 'Deportes'];

export const diaMes = (f) => ({
  dia: new Date(f).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric' }),
  mes: new Date(f).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', month: 'short' }).replace('.', ''),
});

// Los tickets no guardan la categoría: el color sale del título, así un mismo evento siempre se ve igual
export const categoriaDe = (titulo) => CATEGORIAS[[...titulo].reduce((s, c) => s + c.charCodeAt(0), 0) % CATEGORIAS.length];

export function Cartel({ titulo, categoria, fecha, ciudad, agotado }) {
  const { dia, mes } = diaMes(fecha);
  return (
    <div className={`cartel cat-${categoria}${agotado ? ' cartel-agotado' : ''}`}>
      <span className="cartel-fecha" aria-hidden="true"><strong>{dia}</strong>{mes}</span>
      {agotado && <span className="cinta">Agotado</span>}
      <h3 className="cartel-titulo">{titulo}</h3>
      <span className="cartel-ciudad">{ciudad}</span>
    </div>
  );
}
