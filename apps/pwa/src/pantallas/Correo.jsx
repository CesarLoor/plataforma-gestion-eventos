import { useState } from 'react';
import { api, renovar } from '../api.js';
import { Alerta, ir, useAviso } from '../comunes.jsx';

// RF02: verificación de correo y recuperación de contraseña. El enlace se usa al pulsar el botón,
// no al abrir la página, para que un antivirus que visita enlaces no lo gaste
export function Verificar({ token }) {
  const [aviso, ejecutar] = useAviso();
  const [listo, setListo] = useState(false);
  async function verificar() {
    const bien = await ejecutar(async () => {
      await api('/auth/verify', { method: 'POST', body: { token } });
      await renovar(); // el token nuevo ya dice que el correo está verificado
    }, 'Correo verificado: ya puedes comprar y publicar.');
    setListo(bien);
  }
  return (
    <div className="pantalla">
      <h1 className="titulo">Verifica tu correo</h1>
      {aviso}
      {listo ? <a className="boton" href="#/catalogo">Ver eventos</a> : <button className="boton" onClick={verificar}>Verificar mi correo</button>}
    </div>
  );
}

export function Restablecer({ token }) {
  const [aviso, ejecutar] = useAviso();
  async function guardar(e) {
    e.preventDefault();
    const { password } = Object.fromEntries(new FormData(e.currentTarget));
    if (await ejecutar(() => api('/auth/password/reset', { method: 'POST', body: { token, password } }), 'Contraseña cambiada. Inicia sesión.')) setTimeout(() => ir('login'), 1200);
  }
  return (
    <form className="pantalla" onSubmit={guardar}>
      <h1 className="titulo">Nueva contraseña</h1>
      {aviso}
      <label className="campo"><span className="leyenda">Contraseña (mínimo 8 caracteres)</span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} /></label>
      <button className="boton">Guardar contraseña</button>
    </form>
  );
}

// RN-11: sin verificar no se puede comprar ni publicar
export function AvisoVerificacion() {
  const [aviso, ejecutar] = useAviso();
  return (
    <div className="pantalla" style={{ paddingBottom: 0, gap: 8 }}>
      <Alerta tipo="info">
        Revisa tu correo y abre el enlace de verificación para poder comprar o publicar.{' '}
        <button className="enlace" onClick={() => ejecutar(() => api('/auth/verify/resend', { method: 'POST' }), 'Te enviamos un enlace nuevo.')}>Reenviar enlace</button>
      </Alerta>
      {aviso}
    </div>
  );
}
