import { useEffect, useState } from 'react';
import { api, dinero, fechaCorta } from '../api.js';
import { Alerta, Icono } from '../comunes.jsx';
import { Anuncio, Patrocinadores } from '../anuncios.jsx';
import { Cartel } from '../cartel.jsx';

const CATEGORIAS = ['Todos', 'Música', 'Gastronomía', 'Teatro', 'Universidad', 'Deportes', 'Otro'];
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
      {eventos?.length > 0 && (
        <section className="escaparate" aria-label="Eventos">
          <h2>{eventos.length === 1 ? '1 evento' : `${eventos.length} eventos`}</h2>
          <div className="carteles">
            {eventos.map((e) => {
              const c = cupos[e.id];
              const agotado = c && c.disponible === 0;
              const contenido = (
                <>
                  <Cartel titulo={e.titulo} categoria={e.categoria} fecha={e.fecha} ciudad={e.ciudad} agotado={agotado} />
                  <div className="cartel-datos">
                    <span>{fechaCorta(e.fecha)}</span>
                    <span>{e.lugar}</span>
                    <div className="fila">
                      <strong>Desde {dinero(e.precioDesde)}</strong>
                      {c && !agotado && (c.disponible <= 50 ? <span className="insignia ambar">Últimos {c.disponible}</span> : <span className="insignia verde">{c.disponible} libres</span>)}
                    </div>
                  </div>
                </>
              );
              // Agotado: visible pero no comprable
              return agotado
                ? <div key={e.id} className="cartel-enlace" aria-disabled="true">{contenido}</div>
                : <a key={e.id} className="cartel-enlace" href={`#/evento/${e.id}`} aria-label={`${e.titulo}, ${fechaCorta(e.fecha)}`}>{contenido}</a>;
            })}
          </div>
        </section>
      )}
      <Anuncio id="cafe" />
      <Patrocinadores titulo="Patrocinadores de la temporada" />
    </div>
  );
}
