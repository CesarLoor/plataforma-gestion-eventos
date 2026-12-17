# Pendientes (16/12/2026)

Referencia: `docs/entregables/05-definicion-proyecto-especificacion-requisitos`. El guion de la demo está en `docs/usuarios-y-pantallas.md`, sección 4.

## Antes de presentar
- [ ] Ensayar el guion completo una vez.
- [ ] Probar en el navegador las pantallas nuevas que aún no se han pulsado a mano: verificar correo, restablecer contraseña, aprobar un reembolso, resolver una incidencia, editar evento, reembolso parcial y anular ticket. Su API sí tiene pruebas.
- [ ] Desplegar en el servidor (`bash infra/deploy/desplegar.sh`, necesita el commit) y probar la cámara desde un celular.
- [ ] Decidir si se vacía la base local, que tiene eventos y cuentas de pruebas anteriores (`docker compose down -v` borra todos los datos locales).

## Sin construir
- [ ] RF11 lista de espera y RF19 transferencia de tickets (*Could*).
- [ ] Personal de acceso limitado a "sus eventos asignados" (hoy ve todos los publicados).
- [ ] Foto opcional del comprobante en la incidencia (RF31).
- [ ] Descuento por monto fijo desde la pantalla (la API ya lo admite; la pantalla crea porcentajes).

## Evidencias que pide el documento y no existen
- [ ] RNF01: prueba k6 de 2 minutos (hoy hay una ráfaga de 200 reservas).
- [ ] RNF04: 50 compras con `notifications` detenido.
- [ ] RNF05: escaneo OWASP ZAP.
- [ ] RNF08: 5 usuarios y cuestionario SUS.
- [ ] RNF09 y RNF15: 30 escaneos en celular y 2 dispositivos en modo avión.
- [ ] RNF10: Lighthouse y navegación por teclado.
- [ ] RNF12: medir el tiempo de despliegue.
- [ ] Carpeta `docs/evidencias` con los reportes CP-XX.
- [ ] BPMN 05 con la variante sin conexión.
