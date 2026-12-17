import { useEffect, useState } from 'react';
import { api, dinero, fechaHora } from '../api.js';
import { Accion, useAviso } from '../comunes.jsx';

// Bandejas que comparten el panel del organizador y la administración (RF31, RF33). El servidor filtra por dueño
function useBandeja(ruta) {
  const [lista, setLista] = useState(null);
  const cargar = () => api(ruta).then(setLista).catch(() => setLista([]));
  useEffect(() => {
    cargar();
    const t = setInterval(cargar, 10_000);
    return () => clearInterval(t);
  }, [ruta]);
  const [aviso, ejecutar] = useAviso();
  const enviar = async (url, body, exito) => {
    const bien = await ejecutar(() => api(url, { method: 'POST', body }), exito);
    cargar();
    return bien;
  };
  return { lista, aviso, enviar };
}

export function Reclamos() {
  const { lista, aviso, enviar } = useBandeja('/orders/claims');
  const resolver = (r, aprobar) => (d) => enviar(`/orders/claims/${r.id}/resolve`, { aprobar, motivo: d.motivo, ...(aprobar && { porcentaje: Number(d.porcentaje) }) }, aprobar ? 'Reembolso aprobado.' : 'Solicitud rechazada.');
  return (
    <>
      <h2 style={{ margin: 0, fontSize: 17 }}>Solicitudes de reembolso</h2>
      {aviso}
      {lista?.length === 0 && <p className="vacio">No hay solicitudes.</p>}
      {lista?.map((r) => (
        <div className="tarjeta" key={r.id}>
          <div className="fila">
            <strong>{r.evento} · {dinero(r.total)}</strong>
            <span className={`insignia ${r.estado === 'PENDIENTE' ? 'ambar' : 'gris'}`}>{r.estado === 'PENDIENTE' && r.vencido ? 'Vencido' : r.estado.toLowerCase()}</span>
          </div>
          <span className="sub" style={{ fontSize: 13 }}>{fechaHora(r.creadoEn)} · {r.motivo} · responder antes del {fechaHora(r.venceEn)}</span>
          {r.resolucion && <span className="sub" style={{ fontSize: 13 }}>Resolución: {r.resolucion}{r.porcentaje ? ` (${r.porcentaje} %)` : ''}</span>}
          {r.estado === 'PENDIENTE' && (
            <div className="botones" style={{ alignItems: 'flex-start' }}>
              <Accion titulo="Aprobar" campos={[{ nombre: 'porcentaje', etiqueta: 'Porcentaje a devolver', type: 'number', min: 1, max: 100, defaultValue: 100 }]} onEnviar={resolver(r, true)} />
              <Accion titulo="Rechazar" onEnviar={resolver(r, false)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

const TIPOS = { PUERTA: 'No pudo entrar', FRAUDE: 'Posible fraude', CONFLICTO: 'Doble ingreso' };

export function Incidencias({ admin = false }) {
  const { lista, aviso, enviar } = useBandeja('/checkin/incidents');
  return (
    <>
      <h2 style={{ margin: 0, fontSize: 17 }}>Incidencias</h2>
      {aviso}
      {lista?.length === 0 && <p className="vacio">No hay incidencias.</p>}
      {lista?.map((i) => (
        <div className="tarjeta" key={i.id}>
          <div className="fila">
            <strong>{TIPOS[i.tipo]} · {i.evento}</strong>
            <span className={`insignia ${i.estado === 'ABIERTA' ? 'ambar' : 'gris'}`}>{i.estado === 'ABIERTA' ? `Abierta · ${i.nivel === 'ADMIN' ? 'administrador' : 'organizador'}` : 'Resuelta'}</span>
          </div>
          <span className="sub" style={{ fontSize: 13 }}>{fechaHora(i.creadoEn)} · {i.creadaPor}{i.tid ? ` · ticket ${i.tid.slice(0, 8).toUpperCase()}` : ''}</span>
          <span style={{ fontSize: 14 }}>{i.descripcion}</span>
          {i.resolucion && <span className="sub" style={{ fontSize: 13 }}>Resolución: {i.resolucion}</span>}
          {i.estado === 'ABIERTA' && (admin || i.nivel === 'ORGANIZADOR') && (
            <div className="botones" style={{ alignItems: 'flex-start' }}>
              <Accion titulo="Resolver" onEnviar={(d) => enviar(`/checkin/incidents/${i.id}/resolve`, d, 'Incidencia resuelta.')} />
              {!admin && <Accion titulo="Escalar al administrador" onEnviar={(d) => enviar(`/checkin/incidents/${i.id}/escalate`, d, 'Incidencia escalada.')} />}
            </div>
          )}
        </div>
      ))}
    </>
  );
}
