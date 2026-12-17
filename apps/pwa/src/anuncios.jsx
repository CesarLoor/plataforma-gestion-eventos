import { Icono } from './comunes.jsx';

// Publicidad de demostración: marcas inventadas, sin enlaces ni rastreo. Sirve para ver cómo convive
// la publicidad con el contenido del evento. Cada anuncio dice que es publicidad (accesibilidad y transparencia)
const ANUNCIOS = {
  cafe: { marca: 'Café Volcán', titulo: 'Tu energía para la noche', texto: '2×1 en café de altura mostrando tu ticket.', accion: 'Ver promoción', icono: 'taza', tono: 'ambar' },
  bici: { marca: 'Andes Bike', titulo: 'Llega pedaleando al evento', texto: 'Bicicletas eléctricas desde $3 la hora, sin filas de parqueo.', accion: 'Reservar bici', icono: 'bici', tono: 'verde' },
  viaje: { marca: 'Ruta Quito Tours', titulo: 'Fin de semana en el Valle', texto: 'Paquetes con transporte y hospedaje cerca de tu evento.', accion: 'Conocer paquetes', icono: 'maleta', tono: 'azul' },
};
export const PATROCINADORES = ['Café Volcán', 'Andes Bike', 'Ruta Quito Tours', 'Cacao Nube', 'Sonidos del Valle'];

// variante: 'banner' (ancho, con botón), 'tarjeta' (cabe en la rejilla) o 'linea' (una fila discreta)
export function Anuncio({ id, variante = 'banner' }) {
  const a = ANUNCIOS[id];
  return (
    <aside className={`anuncio ${variante} tono-${a.tono}`} aria-label={`Publicidad: ${a.marca}`}>
      <span className="anuncio-icono"><Icono nombre={a.icono} tam={variante === 'linea' ? 22 : 30} grosor={1.8} /></span>
      <div className="anuncio-texto">
        <span className="anuncio-etiqueta">Publicidad · {a.marca}</span>
        <strong>{a.titulo}</strong>
        {variante !== 'linea' && <span>{a.texto}</span>}
      </div>
      {variante === 'banner' && <span className="anuncio-accion" aria-hidden="true">{a.accion} →</span>}
    </aside>
  );
}

export function Patrocinadores({ titulo = 'Con el apoyo de' }) {
  return (
    <section className="patrocinadores" aria-label={titulo}>
      <span className="etiqueta">{titulo}</span>
      <ul>{PATROCINADORES.map((p) => <li key={p}>{p}</li>)}</ul>
      <span className="ayuda">Marcas y anuncios ficticios de demostración.</span>
    </section>
  );
}
