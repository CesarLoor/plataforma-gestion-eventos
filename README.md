# 🎟️ Aforo · Plataforma de Gestión de Eventos

Plataforma web progresiva (**PWA**) diseñada para publicar eventos locales, gestionar reservas y vender entradas de forma segura, evitando la **sobreventa**, emitiendo tickets con **códigos QR firmados** y permitiendo controlar el ingreso **incluso sin conexión a Internet**.

La solución está desarrollada mediante una arquitectura de **microservicios coordinados por eventos**, desplegados con Docker en un único servidor.

---

## 🎓 Información académica

- **Asignatura:** Construcción y evolución del software
- **NRC:** 36847
- **Carrera:** Ingeniería de Software
- **Institución:** Escuela Superior Politécnica del Ejército (ESPE)
- **Tutora:** Mayra Isabel Alvarez Jimenez
- **👥 Equipo de desarrollo:**
  - Cesar Ignacio Loor Mercado
  - Kevin David Asmal Haro

> 🚧 **Estado del proyecto:** Primer prototipo funcional. El stack tecnológico, los microservicios y la arquitectura se encuentran documentados en [`docs/arquitectura.md`](docs/arquitectura.md).

---

## 🛠️ Stack tecnológico

| Componente | Tecnología |
|---|---|
| ⚙️ Backend | Node.js 22 + Fastify 5 |
| 🗄️ Base de datos | PostgreSQL 16 (una base por servicio) |
| 📨 Mensajería y eventos | NATS JetStream |
| 🖥️ Frontend | React 18 + Vite (PWA) |
| 🌐 Proxy inverso | Traefik 3 |
| 🐳 Contenedores | Docker Compose |
| ☁️ Infraestructura | AWS EC2 |
| 🔄 Integración continua | GitHub Actions |
| 🛡️ Seguridad | Trivy y gitleaks |

---

## 🚀 Levantar en local

Para probar el sistema no hace falta el servidor de AWS: todo (servicios, bases, mensajería y correo) corre en tu equipo con Docker. El servidor EC2 solo se usa para la demo pública y puede estar apagado.

### 📋 Requisitos previos

- 🐳 Docker instalado y en ejecución.
- 🟢 Node.js 22 instalado.

### ⚡ Instalación y ejecución

Ejecuta los siguientes comandos desde el directorio raíz del proyecto:

**1. Generar las variables de entorno**

```bash
npm run env
```

Genera el archivo `.env` con contraseñas y claves aleatorias e imprime la contraseña de los usuarios semilla.

**2. Construir e iniciar los servicios**

```bash
docker compose up -d --build
```

Construye las imágenes e inicia los 9 servicios, la PWA, PostgreSQL, NATS, Traefik y Mailpit. La primera vez tarda unos minutos; revisa que todo esté `healthy` con `docker compose ps`.

**3. Ver la contraseña de los usuarios semilla** (si no la anotaste en el paso 1)

```bash
grep SEED_PASSWORD .env          # PowerShell: Select-String SEED_PASSWORD .env
```

### ⏯️ Detener, retomar y reiniciar

| Acción | Comando |
|---|---|
| Detener sin perder datos | `docker compose stop` |
| Retomar | `docker compose up -d` |
| Ver logs de un servicio | `docker compose logs -f <servicio>` |
| Volver a cero (borra bases y datos de prueba) | `docker compose down -v` y luego `docker compose up -d --build` |

No vuelvas a ejecutar `npm run env` sobre un `.env` existente: con `--force` cambia las contraseñas y las bases ya creadas dejan de aceptarlas. Si lo haces, borra también los datos con `docker compose down -v`.

### 🌐 Servicios disponibles

| Servicio | Dirección o comando |
|---|---|
| 🖥️ Aplicación web | **https://localhost** |
| 📧 Correos de prueba (Mailpit): verificación, recuperación y comprobantes | http://localhost:8025 (o el puerto de `MAILPIT_PORT` en `.env`, si el 8025 está ocupado) |
| 📘 Documentación OpenAPI de cada servicio | Comando siguiente |

> ⚠️ **Nota:** En el entorno local, el certificado HTTPS es autofirmado. Acepta la advertencia de seguridad del navegador para acceder a la aplicación.

> 💻 **Alcance local:** la app responde solo en `https://localhost`, desde el mismo equipo; cualquier otra dirección (por ejemplo, la IP de tu PC desde el celular) se redirige a `localhost`. Para el control de acceso usa la cámara del computador o pega el código del QR, y para el modo sin conexión marca **Simular sin conexión**. Probar desde el celular requiere el servidor (`docs/operacion.md`).

#### Problemas frecuentes en local

| Síntoma | Qué revisar |
|---|---|
| `docker compose up` dice que el puerto 80 o 443 está ocupado | Cierra lo que los use (IIS, Skype, otro proxy) o detén esos contenedores |
| Un servicio queda `unhealthy` al primer arranque | Espera a que Postgres termine de crear las bases y ejecuta `docker compose up -d` otra vez |
| La contraseña de los usuarios semilla no funciona | Es la del `.env` de **tu** equipo, no la del servidor |
| No llegan correos | Se ven en Mailpit, http://localhost:8025; no se envían a buzones reales |

### 📘 Consultar la documentación OpenAPI

Para consultar la especificación OpenAPI en formato JSON de un servicio, ejecuta:

```bash
docker compose exec <servicio> wget -qO- localhost:3000/docs/json
```

Sustituye `<servicio>` por el nombre del servicio que deseas consultar.

---

## 👤 Usuarios de prueba

Todos los usuarios utilizan la contraseña definida en la variable `SEED_PASSWORD` del archivo `.env`.

| Rol | Correo electrónico |
|---|---|
| 🎫 Asistente | `asistente@eventos.ec` y `asistente2@eventos.ec` |
| 📅 Organizador | `organizador@eventos.ec` |
| 🚪 Personal de acceso | `acceso@eventos.ec` |
| 🔐 Administración | `admin@eventos.ec` |

> 🔒 **Seguridad:** Las credenciales están destinadas al entorno de pruebas. No compartas el archivo `.env`, ya que contiene contraseñas y claves de configuración.

---

## 🎉 Eventos de ejemplo

La plataforma dispone de eventos de ejemplo para explorar sus funcionalidades:

- 🎷 **Noche de Jazz en La Ronda** — Quito. Evento con disponibilidad de entradas cercana a agotarse.
- 🍽️ **Feria Gastronómica del Valle** — Sangolquí.
- 🎶 **Festival Malecón Sonoro** — Guayaquil. Evento agotado.

El código de descuento `ESPE10` aplica un 10 %.

### Tarjetas de prueba de pago

| Tarjeta | Resultado |
|---|---|
| `4242 4242 4242 4242` | Aprueba |
| `4000 0000 0000 0002` | Rechaza: la orden queda en PAGO_FALLIDO y se puede reintentar |
| `4000 0000 0000 9995` | Aprueba sin enviar el aviso: la plataforma consulta el estado sola |
| `4000 0000 0000 0259` | Aprueba y envía el aviso **dos veces**: no se duplican tickets ni correos |

### Probar el modo sin conexión
1. Entra como `acceso@eventos.ec`, abre **Acceso**, elige el evento y pulsa **Guardar lista**.
2. Activa el modo avión, o marca **Simular sin conexión**.
3. Escanea un QR con la cámara o pega su código. La firma se verifica en el teléfono y el ingreso queda como pendiente.
4. Vuelve a conectarte y pulsa **Sincronizar**. Si otro lector ya registró el mismo ticket, se informa como duplicado.

El asistente ve sus tickets en **Mis tickets** aunque no tenga conexión, porque quedan guardados en el teléfono.

## Pruebas

Siguen la **pirámide de pruebas**: muchas unitarias y rápidas, menos de integración y muy pocas de extremo a extremo.

| Capa | Pruebas | Proporción (referencia) | Qué cubre | Comando |
|---|---|---|---|---|
| Unitarias | 97 | 70 % (~70 %) | Reglas de negocio puras, sesión y roles, firmas, validación sin conexión | `npm test` |
| Integración | 31 | 22 % (~20 %) | Cada servicio con Postgres, NATS y correo reales | `npm run test:integracion` |
| Extremo a extremo | 11 | 8 % (~10 %) | Recorridos críticos PR-01 a PR-06 y 200 compradores sobre 50 cupos | `npm run pruebas` |

- `npm run test:piramide` cuenta las pruebas de cada capa y falla si la pirámide se invierte.
- La integración exige **≥ 70 % de cobertura de líneas en cada servicio** (RNF11); hoy el total es 95 %.
- La proporción 70/20/10 es una guía que se atribuye a Google; la idea de fondo es la de Mike Cohn y Martin Fowler: cuanto más arriba, menos pruebas, porque son lentas y frágiles. Referencias: [Test Pyramid](https://martinfowler.com/bliki/TestPyramid.html) y [Just Say No to More End-to-End Tests](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html).

**Pipeline** (`.github/workflows/ci.yml`): lint y unitarias → integración y cobertura → imágenes con Trivy y extremo a extremo en paralelo → despliegue. Gitleaks corre aparte. Si una capa falla, las siguientes no se ejecutan.

## Trazabilidad

| Pantalla o servicio | RF | CU |
|---|---|---|
| Iniciar sesión · `auth` | RF01, RF03 | CU01, CU18 |
| 1 Catálogo · `catalog` + `inventory` | RF06, RF07 | CU02, CU04 |
| 2 Detalle y entradas · `inventory` | RF05, RF08-RF10, RF13 | CU03, CU05 |
| 3 Reserva y pago · `orders` + `payment-sim` | RF12, RF14, RF16 | CU06 |
| 4 Ticket · `tickets` | RF17, RF18 (RF19 próximamente) | CU07, CU08 |
| 5 Panel y nuevo evento · `catalog` + `reports` | RF04, RF15, RF20, RF25, RF26 | CU10-CU16 |
| 6 Control de acceso · `checkin` | RF21-RF23 | CU20-CU25 |
| Correos · `notifications` | RF16, RF24 | CU06 |

## Seguridad

Cada vulnerabilidad identificada (V1 a V8) tiene su control, alineado con el **OWASP Top 10:2025** (tabla en `docs/arquitectura.md`, sección 9).

- **Gateway (Traefik):**
  - HTTPS con HSTS, CSP estricta y `X-Content-Type-Options`.
  - Límite de peticiones: login y registro, 5 por minuto; reservas, 20 por minuto.
  - Las rutas `/internal` responden 403 desde afuera.
- **Sesiones:** JWT EdDSA de 15 min que vive solo en memoria. La renovación usa una cookie HttpOnly rotativa y detecta si un token se reutiliza. La cuenta se bloquea tras 3 intentos fallidos.
- **Datos:**
  - Cada servicio usa su propia base y su propio usuario de Postgres.
  - Las consultas son parametrizadas y cada ruta valida con JSON Schema, descartando los campos que no declara.
  - Los recursos se buscan por id **y** dueño, sin IDOR.
- **Pagos:** el webhook va firmado con HMAC y es idempotente por id de pago. Los datos de tarjeta nunca llegan a la plataforma.
- **Contenedores:** corren sin root, con sistema de archivos de solo lectura, `cap_drop: ALL` y `no-new-privileges`.
- **Secretos y dependencias:** los secretos están solo en `.env`, que no se versiona. CI ejecuta gitleaks, Trivy (falla con CRITICAL) y `npm audit`.
- **Logs:** se escriben en JSON, sin contraseñas, tokens, QR ni correos. Las acciones críticas quedan marcadas con `accion` (RN10).

## Despliegue en AWS

- `infra/deploy/crear-ec2.sh` crea el servidor con IaC mínima: grupo de seguridad, clave SSH, EC2 con Docker, IP elástica y EC2 Instance Connect Endpoint.
- El puerto 22 no queda abierto a internet; se entra con `ssh eventos-ec2`.
- En el servidor hay que generar el `.env` con `node scripts/generar-env.mjs --domain <ip-con-guiones>.sslip.io` para obtener el certificado de Let's Encrypt.
- El job `desplegar` del pipeline está preparado y se habilita al definir la variable `EC2_INSTANCE_ID`.

## Documentación

| Archivo | Contenido |
|---|---|
| [`docs/arquitectura.md`](docs/arquitectura.md) | Stack tecnológico, microservicios, API, eventos, saga de compra y seguridad (OWASP Top 10:2025) |
| [`docs/usuarios-y-pantallas.md`](docs/usuarios-y-pantallas.md) | Qué puede hacer cada rol, cada pantalla y guion de demostración |
| [`docs/operacion.md`](docs/operacion.md) | Servidor EC2: acceso, encendido, despliegue, respaldos y costos |
| [`docs/procesos/`](docs/procesos/LEEME.md) | BPMN 2.0 y modelos de Bizagi |
| [`docs/entregables/`](docs/entregables/) | PDF de las actividades entregadas |

---

<div align="center">

### 🎟️ Aforo

**Plataforma de Gestión de Eventos**

*Proyecto académico · Ingeniería de Software · ESPE*

</div>
