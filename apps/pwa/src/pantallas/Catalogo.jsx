import { useEffect, useState } from 'react';
import { api, dinero, fechaCorta } from '../api.js';
import { Alerta, Icono } from '../comunes.jsx';
import { Anuncio, Patrocinadores } from '../anuncios.jsx';

const CATEGORIAS = ['Todos', 'Música', 'Gastronomía', 'Teatro', 'Universidad', 'Deportes', 'Otro'];
const ICONO = { Música: 'musica', Gastronomía: 'comida' };
const diaMes = (f) => ({
  dia: new Date(f).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric' }),
  mes: new Date(f).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', month: 'short' }).replace('.', ''),
});

// Pantalla 1 · CU02, CU04 · RF06, RF07: búsqueda con filtros y cupos al momento
export default function Catalogo() {
  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState('Todos');
  const [extra, setExtra] = useState({ ciudad: '', desde: '', hasta: '', precioMax: '' });
  const [eventos, setEventos] = useState(null);
  const [cupos, setCupos] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    const filtros = new URLSearchParams({ ...(q && { q }), ...(categoria !== 'Todos' && { categoria }), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)) });
    const t = setTimeout(async () => {
      try {
        const lista = await api(`/catalog/events?${filtros}`);
        setEventos(lista);
        setError('');
        if (lista.length) setCupos(await api(`/inventory/availability?eventos=${lista.map((e) => e.id).join(',')}`));
      } catch (e) {
        setError(e.message);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, categoria, extra]);

  return (
    <div className="pantalla">
      <section className="catalogo-intro" aria-labelledby="titulo-catalogo">
        <span className="etiqueta">Descubre experiencias</span>
        <h1 id="titulo-catalogo">Eventos cerca de ti</h1>
        <p>Encuentra música, gastronomía y planes para disfrutar en tu ciudad.</p>
        <span className="ubicacion">Ecuador</span>
      </section>
      <div className="buscador">
        <label htmlFor="buscar" className="oculto">Buscar eventos</label>
        <Icono nombre="buscar" />
        <input id="buscar" type="search" placeholder="Buscar por nombre, ciudad o lugar" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
      </div>
      <div className="chips" role="group" aria-label="Categorías">
        {CATEGORIAS.map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={categoria === c} onClick={() => setCategoria(c)}>{c}</button>
        ))}
      </div>
      <details className="accion">
        <summary className="enlace">Más filtros: ciudad, fecha y precio</summary>
        <div className="filtros" style={{ paddingTop: 10 }}>
          {[['ciudad', 'Ciudad', 'text'], ['desde', 'Desde', 'date'], ['hasta', 'Hasta', 'date'], ['precioMax', 'Precio máximo $', 'number']].map(([campo, texto, tipo]) => (
            <label className="campo" key={campo}>
              <span className="leyenda">{texto}</span>
              <input type={tipo} min={tipo === 'number' ? 0 : undefined} maxLength={40} value={extra[campo]} onChange={(e) => setExtra({ ...extra, [campo]: e.target.value })} />
            </label>
          ))}
        </div>
      </details>
      <Anuncio id="bici" />
      {error && <Alerta>{error}</Alerta>}
      {!eventos && !error && <p className="cargando">Cargando eventos…</p>}
      {eventos?.length === 0 && <p className="vacio">No hay eventos con esos filtros.</p>}
      <div className="rejilla">
      {eventos?.map((e) => {
        const c = cupos[e.id];
        const agotado = c && c.disponible === 0;
        const contenido = (
          <>
            <div className={`banda ${agotado ? 'agotado' : e.categoria}`} style={agotado ? { height: 68 } : undefined}>
              {!agotado && <Icono nombre={ICONO[e.categoria] ?? 'ticket'} tam={60} grosor={1.5} />}
              <span className="fecha-chip" aria-hidden="true"><strong>{diaMes(e.fecha).dia}</strong>{diaMes(e.fecha).mes}</span>
              {e.categoria}
            </div>
            <div className="evento-cuerpo">
              <span className="evento-nombre" style={agotado ? { color: 'var(--tenue)' } : undefined}>{e.titulo}</span>
              <span className="evento-datos">{fechaCorta(e.fecha)} · {e.lugar}, {e.ciudad}</span>
              <div className="fila" style={{ marginTop: 4 }}>
                <strong style={{ fontSize: 15 }}>Desde {dinero(e.precioDesde)}</strong>
                {c && (agotado
                  ? <span className="insignia gris">Agotado</span>
                  : c.disponible <= 50 ? <span className="insignia ambar">Últimos {c.disponible} cupos</span>
                  : <span className="insignia verde">{c.disponible} disponibles</span>)}
              </div>
            </div>
          </>
        );
        // Agotado: visible pero no comprable
        return agotado
          ? <div key={e.id} className="evento" aria-disabled="true">{contenido}</div>
          : <a key={e.id} className="evento" href={`#/evento/${e.id}`}>{contenido}</a>;
      })}
      </div>
      <Anuncio id="cafe" />
      <Patrocinadores titulo="Patrocinadores de la temporada" />
    </div>
  );
}
