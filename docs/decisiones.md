# Decisiones (ADR cortos)

## ADR-001 · Laboratorio 01 en Fastify, no en NestJS (2026-11-24)

**Contexto.** La guía del segundo parcial usa NestJS + TypeORM. Aforo ya tiene 9 microservicios en Fastify 5 con SQL directo, outbox y pruebas de integración.

**Decisión.** El CRUD se construye en el servicio `auth` que ya existe. El esquema JSON de cada ruta cumple el papel del DTO y la migración SQL al arrancar el de la entidad TypeORM.

**Consecuencias.** Un solo stack que mantener y ningún servicio duplicado. Lo que no se ve es la estructura de módulos de NestJS que muestra la guía.

## ADR-002 · Persona, usuario y roles separados (2026-11-24)

**Contexto.** `usuarios` mezclaba datos personales y credenciales, y el rol era texto con `CHECK`: un usuario solo podía tener un rol y agregar uno nuevo obligaba a cambiar el esquema.

**Decisión.** Las tablas quedan `personas` 1:0..1 `usuarios` N:M `roles` (vía `usuario_roles` con `UNIQUE (usuario_id, rol_id)`). La vista `cuentas` entrega nombre y rol vigente, así el login y el JWT no cambian. Las bases existentes se migran una sola vez al arrancar, dentro de la misma transacción.

**Consecuencias.** Los roles pasan a ser datos y una persona puede existir sin cuenta. Por ahora la aplicación usa un rol vigente por usuario; habilitar varios a la vez obliga a que el JWT lleve la lista de roles (incremento UsuarioRol).

## ADR-003 · Pirámide de pruebas en el pipeline (2026-12-16)

**Contexto.** Casi todo se comprobaba con dos guiones de extremo a extremo que levantaban los 13 contenedores: lentos, difíciles de diagnosticar y con solo 5 pruebas unitarias debajo (pirámide invertida).

**Decisión.** Tres capas, con ~70 % unitarias, ~20 % integración por servicio y ~10 % extremo a extremo. Las reglas de negocio se sacan a `packages/common/reglas.js` para probarlas sin base de datos. El pipeline corre las capas en ese orden.

**Consecuencias.** El detalle falla en segundos y señala el servicio. Las E2E quedan solo para los recorridos críticos.

## ADR-004 · Dispositivos autorizados para validar sin conexión (2026-12-16)

**Contexto.** Dos teléfonos sin red podían aceptar el mismo ticket (RSK-06).

**Decisión.** El administrador autoriza cada teléfono por evento y reparte los tickets (por puerta o por tipo). Sin conexión, un teléfono solo acepta los suyos (RN-06); al sincronizar, los segundos ingresos quedan como incidencia sin borrar nada (RN-07).

**Consecuencias.** Antes de abrir puertas hay que registrar los teléfonos y repartir. Los tickets vendidos después de descargar la lista exigen actualizarla.

