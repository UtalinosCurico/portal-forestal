# Portal de Solicitudes

Las faenas piden repuestos y materiales desde el teléfono; la oficina los compra,
los despacha y todos ven en qué va cada cosa. Atiende a dos empresas que no se
ven entre sí.

- **Backend:** Node.js y Express (`backend/`)
- **Frontend:** HTML, CSS y JavaScript, sin framework ni paso de compilación (`frontend/`)
- **Base de datos:** SQLite en local, PostgreSQL publicado
- **Publicación:** Vercel, con cada `push` a `main`

## Partir

Node 20 o superior.

```bash
npm install
```

```bash
npm --prefix backend install
```

```bash
npm start
```

Queda en `http://localhost:3000/web`. La base local se crea sola.

### Cuentas de prueba

| Rol | Correo | Clave |
|---|---|---|
| ADMIN | `admin@forestal.cl` | `Admin123!` |
| SUPERVISOR | `supervisor@forestal.cl` | `Supervisor123!` |
| JEFE_FAENA | `jefe@forestal.cl` | `Jefe123!` |
| OPERADOR | `operador@forestal.cl` | `Operador123!` |

Son para trabajar en local. Al publicar con una base nueva, lo primero es crear las
cuentas reales y archivar estas.

## Pruebas

```bash
npm test
```

Las mismas pruebas corren sobre PostgreSQL, cada una en un esquema propio que se
borra al terminar:

```bash
PRUEBA_PG_URL=postgres://usuario@127.0.0.1:5432/pruebas npm test
```

Vale la pena antes de publicar: lo que falla solo en PostgreSQL no se ve en
local. Nunca apuntarla a la base de producción.

## Cómo está armado

### Frontend

```text
frontend/
  index.html            la única página: menú, barra y un hueco para cada pantalla
  sw.js                 service worker: abrir y leer con mala señal, avisos del celular
  css/                  base (colores y medidas), piezas (botones, ventanas...),
                        marco (menú y barra) y una hoja por pantalla
  views/                el HTML de cada pantalla
  js/
    nucleo/             lo que siempre está: sesión, empresa, servidor, direcciones,
                        cola sin señal, avisos, buscador
    compartido/         piezas sin estado: ventanas, menús, fechas, íconos, gráficos
    apoyo/              asistente, novedades, ideas y errores
    vistas/             un archivo o carpeta por pantalla
```

**Una pantalla nueva** son tres cosas: su HTML en `views/`, un módulo en
`js/vistas/` que exporte `montar({ raiz, ruta, senal })`, y su línea en `VISTAS`
y `MODULOS` de `js/nucleo/navegacion.js`. Todo lo que se registre con `senal` se
desconecta solo al salir.

Cada cosa tiene su dirección (`#/solicitudes/78`), así que se puede volver atrás
o mandar el enlace.

### Backend

```text
backend/
  server.js             arma la aplicación, la seguridad y los archivos
  routes/               qué se puede pedir y quién (authorize)
  services/             las reglas
    solicitudes/        lectura, reglas, pedidos, productos, mensajes, avisos, catálogo de nombres
  db/consulta.js        una consulta escrita una vez para los dos motores
  utils/                fechas, estadística, nombres de productos, PDF
  tests/                npm test
```

`/api/inventario` y `/api/envios` siguen funcionando, pero hoy no tienen pantalla.

Todo pasa por `db/consulta.js`: las consultas se escriben una vez, con los
marcadores de PostgreSQL, y corren en los dos motores. Lo que se guarda junto va
dentro de `enTransaccion()`, y lo poco que cambia entre motores está en
`dialecto`. Una prueba avisa si alguien vuelve a hacer una copia por motor.

### Quién ve qué

| | Solicitudes | Reportes | Usuarios | Power BI |
|---|---|---|---|---|
| ADMIN | de la empresa elegida | sí | sí | sí |
| SUPERVISOR | de la empresa elegida | sí | sí, menos administradores | sí |
| JEFE_FAENA, MECANICO, OPERADOR | de su equipo | no | no | no |

El servidor decide siempre; la pantalla solo esconde lo que no corresponde. A
qué empresa pertenece cada equipo está en `config/empresas.js`. En el ingreso no
se nombra a ninguna.

### Mala señal

- El service worker guarda una versión completa del portal y la última copia de
  lo que cada persona leyó. Si la red no contesta en unos segundos se muestra esa
  copia, y una franja lo dice.
- Lo que se pide o se escribe sin señal queda en una cola del teléfono
  (`js/nucleo/cola.js`) y se envía solo. Los pedidos llevan `client_request_id` y
  los mensajes reenviados una marca: el servidor no los repite.
- Lo que el servidor rechaza no se borra: queda en “por enviar” con el motivo.
- En local el service worker no guarda nada. Para probarlo:
  `VERCEL_GIT_COMMIT_SHA=prueba01 npm start`.

### Versiones

Todo lo que carga la página vive en `/v/<versión>/...`, donde la versión son los
primeros ocho caracteres del commit. Un cambio publicado nunca se mezcla con lo
que quedó guardado. Quien tenga el portal abierto ve “Hay una versión nueva” y
decide cuándo actualizar: **la página nunca se recarga sola**.

## Reportes

Cada pestaña responde una pregunta: qué es lo importante (Resumen), qué comprar,
qué se pide (Productos) y cómo va cada equipo (Equipos).

- **Frente a antes.** Se compara con los mismos días justo anteriores. Si el
  portal recién empezaba a usarse, no se compara. `utils/panorama.js`.
- **Demora.** Días desde que se pide hasta que se confirma la recepción, con al
  menos 3 entregas. No separa el despacho: hasta diciembre de 2026 confirmar la
  recepción pisaba esa fecha.
- **Se cuentan solicitudes, no unidades,** en lo general: pares, rollos y litros
  no se suman.
- **Nombres.** Cada persona escribe el producto a mano. `utils/productoKey.js`
  junta lo que es lo mismo con certeza (mayúsculas, tildes, espacios). Lo parecido
  solo se sugiere, y decide una persona: `cadena 18` y `cadena 20` son productos
  distintos. Unir o cambiar un nombre no toca las solicitudes, vale también para
  lo que se escriba después, y se puede deshacer.
- **Cuánto mantener.** El mínimo es lo que se pide en una semana (o mes) normal: la
  mediana. El máximo alcanza para 9 de cada 10. Los pedidos fuera de lo normal no
  entran en esa cuenta.
- **Pedidos fuera de lo normal.** Si una cantidad se escapa de lo habitual, la
  oficina recibe un aviso. Con menos de 5 pedidos anteriores no hay base para
  decir nada y no avisa. El criterio es uno solo: `utils/estadistica.js`.

## PumAI

El asistente responde con los datos del portal (“¿cuánto papel higiénico
necesito?”). Necesita `ANTHROPIC_API_KEY`; el modelo se elige con
`ANTHROPIC_MODEL`.

Solo lee, con tres consultas acotadas (`services/aiToolsService.js`): no tiene
acceso a la base ni puede crear nada. Hereda los permisos de quien pregunta: un
jefe de faena sigue viendo solo su equipo aunque pida otro. Está probado en
`tests/ai.test.js`.

## Publicar

`main` se publica sola en Vercel. `vercel.json` manda la API y la página al
backend y entrega los archivos directo.

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | PostgreSQL. Sin ella los datos no duran y Usuarios queda bloqueado |
| `PGSSLMODE` | `require` en la nube, `disable` en local |
| `JWT_SECRET` | Firma de las sesiones |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Avisos al celular |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | PumAI |

**Novedades.** Lo que se cuenta a las personas se escribe a mano: en el portal
(Novedades → Publicar) o en `backend/data/changelog.json`. El flujo “Actualizar
Novedades” de GitHub convierte los mensajes de commit en novedades y solo corre
si alguien lo lanza.

**Errores.** En Solicitudes → ⋯ → Errores del servidor están los últimos.

## Solicitudes duplicadas de antes

El portal ya no las crea. Para limpiar las históricas hay dos revisiones; ninguna
cambia nada sin `:apply`, y antes dejan un respaldo en `backups/`.

```bash
npm run dedupe:preview
```

```bash
npm run dedupe:progressive:preview
```

La primera busca la misma solicitud enviada dos veces (`--window-minutes 15`); la
segunda, las que arrastraban los productos de la anterior (`--window-hours 72`).
Toman `DATABASE_URL` del entorno o de `.env.production`.
