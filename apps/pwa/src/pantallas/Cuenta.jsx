import { useEffect, useState } from 'react';
import { api, dinero, fechaCorta, salir } from '../api.js';
import { Accion, Sello, ir, useAviso } from '../comunes.jsx';

const ROLES = { ASISTENTE: 'Asistente', ORGANIZADOR: 'Organizador', ACCESO: 'Personal de acceso', ADMIN: 'Administración' };

const ESTADOS = { PENDIENTE_PAGO: 'Pendiente de pago', PAGADA: 'Pagada', PAGO_FALLIDO: 'Pago rechazado', EXPIRADA: 'Vencida', REEMBOLSADA: 'Reembolsada' };

// CU06, CU16 · RF12, RF30: historial de compras y solicitud de reembolso
function Compras() {
  const [ordenes, setOrdenes] = useState(null);
  const [aviso, ejecutar] = useAviso();
  const cargar = () => api('/orders/me/orders').then(setOrdenes).catch(() => setOrdenes([]));
  useEffect(() => {
    cargar();
  }, []);

  const pedir = (o) => async ({ motivo }) => {
    const bien = await ejecutar(() => api(`/orders/orders/${o.id}/claim`, { method: 'POST', body: { motivo } }),
      (r) => (r.estado === 'APROBADO' ? `Reembolso del ${r.porcentaje} % realizado.` : 'Solicitud enviada: el organizador tiene 5 días hábiles para responder.'));
    setTimeout(cargar, 1500);
    return bien;
  };

  return (
    <>
      <h2 style={{ margin: 0, fontSize: 17 }}>Mis compras</h2>
      {aviso}
      {ordenes?.length === 0 && <p className="vacio">Aún no tienes compras.</p>}
      {ordenes?.map((o) => (
        <div className="tarjeta" key={o.id}>
          <div className="fila"><strong>{o.evento.titulo}</strong><span className={`insignia ${o.estado === 'PAGADA' ? 'verde' : 'gris'}`}>{ESTADOS[o.estado]}</span></div>
          <span className="sub" style={{ fontSize: 13 }}>{fechaCorta(o.evento.fecha)} · {o.items.map((i) => `${i.cantidad} × ${i.nombre}`).join(', ')} · {dinero(o.total)}</span>
          {o.estado === 'PAGADA' && <Accion titulo="Pedir reembolso" boton="Enviar solicitud" onEnviar={pedir(o)} />}
        </div>
      ))}
    </>
  );
}

export default function Cuenta({ usuario }) {
  return (
    <div className="pantalla">
      <h1 className="titulo">Cuenta</h1>
      <div className="tarjeta">
        <strong style={{ fontSize: 18 }}>{usuario.nombre}</strong>
        <span className="sub">{usuario.correo}</span>
        <span className="insignia verde" style={{ alignSelf: 'flex-start' }}>{ROLES[usuario.rol]}</span>
      </div>
      {usuario.rol === 'ASISTENTE' && <Compras />}
      <button className="boton contorno" onClick={async () => { await salir(); ir('login'); }}>Cerrar sesión</button>
      <Sello titulo="Tus datos" lineas={[
        ['candado', 'Solo guardamos tu nombre, correo y compras (LOPDP). Nunca los datos de tu tarjeta.'],
        ['reloj', 'Cerrar sesión invalida tu sesión también en el servidor.'],
      ]} />
    </div>
  );
}
