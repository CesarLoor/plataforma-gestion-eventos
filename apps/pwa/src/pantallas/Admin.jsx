import { useEffect, useState } from 'react';
import { api, fechaCorta, fechaHora } from '../api.js';
import { Accion, Sello, useAviso } from '../comunes.jsx';
import { Incidencias, Reclamos } from './Bandejas.jsx';

// Pantalla 7 · CU17-CU19, CU26, CU27 · RF03, RF27, RF28, RF32-RF35
const ROLES = { ASISTENTE: 'Asistente', ORGANIZADOR: 'Organizador', ACCESO: 'Personal de acceso', ADMIN: 'Administración' };
const PESTANAS = { usuarios: 'Usuarios y roles', eventos: 'Eventos', dispositivos: 'Dispositivos', incidencias: 'Incidencias', bitacora: 'Bitácora' };

function Usuarios({ yo }) {
  const [usuarios, setUsuarios] = useState(null);
  const [filtro, setFiltro] = useState('');
  const [rol, setRol] = useState('');
  const [aviso, ejecutar] = useAviso();
  const cargar = () => api('/auth/users').then(setUsuarios).catch(() => setUsuarios([]));
  useEffect(() => {
    cargar();
  }, []);

  const cambiar = async (ruta, body, exito) => {
    const bien = await ejecutar(() => api(ruta, { method: 'PATCH', body }), exito);
    cargar();
    return bien;
  };
  const f = filtro.toLowerCase();
  const lista = usuarios?.filter((u) => `${u.nombre} ${u.correo}`.toLowerCase().includes(f) && (!rol || u.rol === rol));

  return (
    <>
      <div className="filtros">
        <label className="campo"><span className="leyenda">Buscar cuenta</span><input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Nombre o correo" /></label>
        <label className="campo"><span className="leyenda">Rol</span>
          <select value={rol} onChange={(e) => setRol(e.target.value)}><option value="">Todos</option>{Object.entries(ROLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
      </div>
      {aviso}
      {!lista && <p className="sub">Cargando…</p>}
      {lista?.map((u) => (
        <div className="tarjeta" key={u.id}>
          <div className="fila">
            <strong>{u.nombre}</strong>
            <span className={`insignia ${!u.activa || u.bloqueado ? 'ambar' : 'verde'}`}>{!u.activa ? 'Suspendida' : u.bloqueado ? 'Bloqueada' : ROLES[u.rol]}</span>
          </div>
          <span className="sub">{u.correo} · {ROLES[u.rol]} · desde {fechaCorta(u.creado_en)}{u.verificado ? '' : ' · correo sin verificar'}</span>
          {u.id !== yo && (
            <div className="botones" style={{ alignItems: 'flex-start' }}>
              <Accion titulo="Cambiar rol" boton="Guardar rol"
                campos={[{ nombre: 'rol', etiqueta: 'Nuevo rol', defaultValue: u.rol, opciones: Object.entries(ROLES) }]}
                onEnviar={(d) => cambiar(`/auth/users/${u.id}/role`, d, `${u.nombre} ahora es ${ROLES[d.rol]}.`)} />
              <Accion titulo={u.activa ? 'Suspender' : 'Reactivar'} clase={u.activa ? 'peligro' : 'contorno'}
                onEnviar={({ motivo }) => cambiar(`/auth/users/${u.id}/status`, { activa: !u.activa, motivo }, u.activa ? 'Cuenta suspendida.' : 'Cuenta reactivada.')} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function useEventos() {
  const [eventos, setEventos] = useState(null);
  const cargar = () => api('/catalog/mine').then(setEventos).catch(() => setEventos([]));
  useEffect(() => {
    cargar();
  }, []);
  return [eventos, cargar];
}

function Eventos() {
  const [eventos, cargar] = useEventos();
  const [aviso, ejecutar] = useAviso();
  const moderar = (e, ruta, exito) => async (d) => {
    const bien = await ejecutar(() => api(`/catalog/events/${e.id}/${ruta}`, { method: 'POST', body: d }), exito);
    cargar();
    return bien;
  };
  return (
    <>
      {aviso}
      {!eventos && <p className="sub">Cargando…</p>}
      {eventos?.map((e) => (
        <div className="tarjeta" key={e.id}>
          <div className="fila"><strong>{e.titulo}</strong><span className={`insignia ${e.estado === 'PUBLICADO' ? 'verde' : 'gris'}`}>{e.estado.toLowerCase()}</span></div>
          <span className="sub">{e.organizador} · {e.ciudad} · {fechaCorta(e.fecha)} · capacidad {e.capacidad}</span>
          {e.estado === 'PUBLICADO' && <Accion titulo="Detener venta" clase="peligro" onEnviar={moderar(e, 'suspend', 'Venta detenida: el evento ya no aparece en el catálogo.')} />}
          {e.estado === 'SUSPENDIDO' && <Accion titulo="Reanudar venta" onEnviar={moderar(e, 'resume', 'Venta reanudada.')} />}
          <a className="enlace" href="#/panel">Ajustar cupo, ventas y cancelación en el panel</a>
        </div>
      ))}
    </>
  );
}

function Dispositivos() {
  const [eventos] = useEventos();
  const [elegido, setElegido] = useState('');
  const [lista, setLista] = useState([]);
  const [aviso, ejecutar] = useAviso();
  const publicados = eventos?.filter((e) => e.estado !== 'BORRADOR' && e.estado !== 'CANCELADO' && new Date(e.fecha) > Date.now() - 12 * 3_600_000) ?? [];
  const eventoId = elegido || publicados[0]?.id;
  const cargar = () => eventoId && api(`/checkin/events/${eventoId}/devices`).then(setLista).catch(() => setLista([]));
  useEffect(() => {
    cargar();
  }, [eventoId]);

  const enviar = async (ruta, body, exito) => {
    const bien = await ejecutar(() => api(`/checkin/events/${eventoId}/${ruta}`, { method: 'POST', body }), exito);
    cargar();
    return bien;
  };
  const activos = lista.filter((d) => d.estado === 'ACTIVO');

  return (
    <>
      <label className="campo"><span className="leyenda">Evento</span>
        <select value={eventoId ?? ''} onChange={(e) => setElegido(e.target.value)}>{publicados.map((e) => <option key={e.id} value={e.id}>{e.titulo}</option>)}</select>
      </label>
      {aviso}
      <Accion titulo="Registrar dispositivo" boton="Autorizar teléfono" clase=""
        campos={[
          { nombre: 'codigo', etiqueta: 'Código del teléfono (se ve en la pantalla Acceso)', pattern: '[A-Za-z0-9\\-]{4,60}' },
          { nombre: 'puerta', etiqueta: 'Puerta', minLength: 2, maxLength: 60 },
          { nombre: 'responsable', etiqueta: 'Responsable', minLength: 2, maxLength: 60 },
        ]}
        onEnviar={(d) => enviar('devices', d, 'Dispositivo autorizado. Ahora reparte los tickets.')} />
      {activos.length > 0 && (
        <Accion titulo="Repartir tickets entre dispositivos" boton="Repartir"
          campos={[{ nombre: 'regla', etiqueta: 'Regla de reparto', opciones: [['PUERTA', 'En partes iguales por puerta'], ['TIPO', 'Cada tipo de entrada en una puerta']] }]}
          onEnviar={(d) => enviar('assign', d, (r) => `${r.tickets} tickets repartidos. Cada teléfono debe actualizar su lista.`)} />
      )}
      {lista.length === 0 && <p className="vacio">No hay dispositivos autorizados para este evento.</p>}
      {lista.map((d) => (
        <div className="tarjeta" key={d.codigo}>
          <div className="fila"><strong>{d.puerta} · {d.codigo}</strong><span className={`insignia ${d.estado === 'ACTIVO' ? 'verde' : 'gris'}`}>{d.estado.toLowerCase()}</span></div>
          <span className="sub">{d.responsable} · {d.tickets} tickets asignados</span>
          {d.estado === 'ACTIVO' && (
            <Accion titulo="Revocar o reemplazar" clase="peligro"
              campos={[{ nombre: 'respaldo', etiqueta: 'Pasar sus tickets a', opciones: [['', 'Nadie (solo revocar)'], ...activos.filter((x) => x.codigo !== d.codigo).map((x) => [x.codigo, `${x.puerta} · ${x.codigo}`])] }]}
              onEnviar={({ respaldo, motivo }) => enviar(`devices/${d.codigo}/revoke`, { motivo, ...(respaldo && { respaldo }) }, 'Dispositivo revocado.')} />
          )}
        </div>
      ))}
    </>
  );
}

function Bitacora() {
  const [filtro, setFiltro] = useState({ usuario: '', desde: '', hasta: '' });
  const [lista, setLista] = useState(null);
  useEffect(() => {
    const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v));
    const t = setTimeout(() => api(`/auth/audit?${q}`).then(setLista).catch(() => setLista([])), 300);
    return () => clearTimeout(t);
  }, [filtro]);

  return (
    <>
      <div className="filtros">
        {[['usuario', 'Usuario', 'text'], ['desde', 'Desde', 'date'], ['hasta', 'Hasta', 'date']].map(([campo, texto, tipo]) => (
          <label className="campo" key={campo}><span className="leyenda">{texto}</span><input type={tipo} value={filtro[campo]} onChange={(e) => setFiltro({ ...filtro, [campo]: e.target.value })} /></label>
        ))}
      </div>
      {lista?.length === 0 && <p className="vacio">Sin registros.</p>}
      {lista?.map((b) => (
        <div className="tarjeta" key={b.id} style={{ gap: 4 }}>
          <div className="fila"><strong>{b.accion.replace(/_/g, ' ')}</strong><span className="sub" style={{ fontSize: 13 }}>{fechaHora(b.creadoEn)}</span></div>
          <span className="sub" style={{ fontSize: 13 }}>{b.nombre} ({b.rol.toLowerCase()}) · {b.motivo}</span>
          <span className="ayuda">{Object.entries(b.detalle).filter(([k, v]) => !k.endsWith('Id') && v != null).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>
        </div>
      ))}
    </>
  );
}

export default function Admin({ usuario }) {
  const [pestana, setPestana] = useState('usuarios');
  return (
    <div className="pantalla">
      <h1 className="titulo">Administración</h1>
      <div className="pestanas" role="tablist">
        {Object.entries(PESTANAS).map(([id, texto]) => (
          <button key={id} role="tab" aria-selected={pestana === id} className={`boton ${pestana === id ? '' : 'contorno'}`} onClick={() => setPestana(id)}>{texto}</button>
        ))}
      </div>
      {pestana === 'usuarios' && <Usuarios yo={usuario.id} />}
      {pestana === 'eventos' && <Eventos />}
      {pestana === 'dispositivos' && <Dispositivos />}
      {pestana === 'incidencias' && <><Incidencias admin /><Reclamos /></>}
      {pestana === 'bitacora' && <Bitacora />}
      <Sello titulo="Acciones críticas" lineas={[
        ['escudo', 'Solo el administrador ve esta pantalla. Nadie puede cambiar su propio rol.'],
        ['reloj', 'Cada cambio guarda quién lo hizo, cuándo y el motivo. La bitácora no se puede editar ni borrar.'],
      ]} />
    </div>
  );
}
