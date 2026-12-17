import { useEffect, useState } from 'react';
import { api, dinero } from '../api.js';
import { Accion, useAviso } from '../comunes.jsx';

// Fecha ISO -> valor de <input type="datetime-local"> en la hora del equipo
const paraCampo = (f) => new Date(new Date(f) - new Date(f).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const ESTADOS = { VALIDO: 'válido', USADO: 'usado', INVALIDADO: 'anulado' };

// Gestión de un evento: editar (RF04), cupos (RF29), descuentos (RF13), reembolso parcial (RF30) y tickets (RF20)
export default function Gestion({ evento, alCambiar }) {
  const [descuentos, setDescuentos] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [aviso, ejecutar] = useAviso();

  const cargar = () => {
    api(`/catalog/events/${evento.id}/discounts`).then(setDescuentos).catch(() => {});
    api(`/tickets/events/${evento.id}/tickets`).then(setTickets).catch(() => {});
  };
  useEffect(cargar, [evento.id]);

  const enviar = async (ruta, method, body, exito) => {
    const bien = await ejecutar(() => api(ruta, { method, body }), exito);
    if (bien) {
      cargar();
      alCambiar();
    }
    return bien;
  };
  const base = `/catalog/events/${evento.id}`;

  return (
    <div className="tarjeta" style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Gestionar evento</h2>
      {aviso}

      <Accion titulo="Editar fecha, lugar o nombre" boton="Guardar cambios" motivo={false}
        campos={[
          { nombre: 'titulo', etiqueta: 'Nombre', defaultValue: evento.titulo, minLength: 3, maxLength: 100 },
          { nombre: 'ciudad', etiqueta: 'Ciudad', defaultValue: evento.ciudad, maxLength: 40 },
          { nombre: 'lugar', etiqueta: 'Lugar', defaultValue: evento.lugar, maxLength: 120 },
          { nombre: 'fecha', etiqueta: 'Fecha y hora', type: 'datetime-local', defaultValue: paraCampo(evento.fecha) },
        ]}
        onEnviar={(d) => enviar(base, 'PATCH', { ...d, fecha: new Date(d.fecha).toISOString() }, 'Cambios guardados. Si cambió la fecha o el lugar, se avisa por correo a los compradores.')} />

      <Accion titulo="Cambiar cupo de un tipo" boton="Cambiar cupo"
        campos={[
          { nombre: 'tipoId', etiqueta: `Tipo de entrada (capacidad del recinto: ${evento.capacidad})`, opciones: evento.tipos.map((t) => [t.id, `${t.nombre} · cupo actual ${t.cupo}`]) },
          { nombre: 'cupo', etiqueta: 'Nuevo cupo', type: 'number', min: 1 },
        ]}
        onEnviar={({ tipoId, cupo, motivo }) => enviar(`${base}/types/${tipoId}`, 'PATCH', { cupo: Number(cupo), motivo }, 'Cupo actualizado.')} />

      <Accion titulo="Crear código de descuento" boton="Crear código" motivo={false}
        campos={[
          { nombre: 'codigo', etiqueta: 'Código (letras y números)', pattern: '[A-Za-z0-9]{3,20}' },
          { nombre: 'porcentaje', etiqueta: 'Porcentaje de descuento', type: 'number', min: 1, max: 100 },
          { nombre: 'limiteUsos', etiqueta: 'Límite de usos (opcional)', type: 'number', min: 1, opcional: true },
        ]}
        onEnviar={(d) => enviar(`${base}/discounts`, 'POST', { codigo: d.codigo, porcentaje: Number(d.porcentaje), ...(d.limiteUsos && { limiteUsos: Number(d.limiteUsos) }) }, 'Código creado.')} />
      {descuentos.length > 0 && (
        <span className="ayuda">Códigos: {descuentos.map((d) => `${d.codigo} (${d.porcentaje ? `${d.porcentaje} %` : dinero(d.monto)}, ${d.usos}${d.limiteUsos ? `/${d.limiteUsos}` : ''} usos)`).join(' · ')}</span>
      )}

      {evento.cambiadoEn && (
        <Accion titulo={evento.reembolsoParcial ? `Reembolso parcial autorizado: ${evento.reembolsoParcial} %` : 'Autorizar reembolso parcial por el cambio'} boton="Autorizar"
          campos={[{ nombre: 'porcentaje', etiqueta: 'Porcentaje a devolver', type: 'number', min: 1, max: 100, defaultValue: evento.reembolsoParcial ?? 50 }]}
          onEnviar={(d) => enviar(`${base}/partial-refund`, 'POST', { porcentaje: Number(d.porcentaje), motivo: d.motivo }, 'Reembolso parcial autorizado para quien lo solicite.')} />
      )}

      {tickets.some((t) => t.estado !== 'INVALIDADO') && (
        <Accion titulo="Anular un ticket (fraude u otra causa)" boton="Anular ticket"
          campos={[{ nombre: 'id', etiqueta: 'Ticket', opciones: tickets.filter((t) => t.estado !== 'INVALIDADO').map((t) => [t.id, `${t.id.slice(0, 8).toUpperCase()} · ${t.tipo} · ${t.titular} · ${ESTADOS[t.estado]}`]) }]}
          onEnviar={({ id, motivo }) => enviar(`/tickets/tickets/${id}/invalidate`, 'POST', { motivo }, 'Ticket anulado: en la puerta saldrá inválido.')} />
      )}
    </div>
  );
}
