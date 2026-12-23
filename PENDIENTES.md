# Pendientes

Para quien retome el portal: qué falta y qué conviene no repetir.

## Por hacer

### 1. Stock por QR

La idea grande. Hoy el portal responde cuánto conviene mantener, pero no cuánto
pedir hoy, porque **no existe el stock** de lo que se consume: la tabla
`inventario` solo tiene 3 repuestos mecánicos y ninguno de los productos que la
gente pide.

La decisión de fondo no es técnica: **qué representa cada código QR** (la bandeja,
el producto, o el par producto y bandeja). De eso depende todo el modelo. Los
códigos se pueden generar en el navegador sin servicios pagados.

### 2. Novedades automáticas

Que cada cambio aparezca solo en Novedades, corto y como lo escribiría una
persona. Generar ese texto desde los commits va a sonar exactamente a lo que no se
quiere: conviene una plantilla corta por tipo de cambio, escrita a mano una vez.

### 3. Borrar lo que quedó por el portal anterior

Unas semanas después de publicar: `listPendingItems` y su ruta
`/api/solicitudes/items/pendientes`. Solo sirven a pestañas viejas abiertas.

## Lo que estaba pendiente y se resolvió con el rediseño

- **Las solicitudes no cargaban hasta apretar “Actualizar”.** La lista se escribió
  de nuevo: si falla, lo dice y ofrece “Reintentar”.
- **El chat dejaba la pantalla mal puesta al cerrarse.** Ya no es un panel que se
  abre y se cierra: es una parte de la solicitud.
- **No había dónde leer el feedback.** Está en “Ideas y errores”, para ADMIN.
- **El mismo producto escrito de diez formas.** Al pedir, el nombre se completa
  solo y se guarda como siempre se ha escrito. Lo que no se puede saber (que
  “confort” es papel higiénico) lo decide un ADMIN en Reportes, en “Nombres”.
- **El video de “Cómo usar” estaba en otro sitio** y no se podía corregir. Ahora
  vive en `frontend/assets/video`, uno con el color de cada empresa y sin
  nombrarla. La voz se hizo con Qwen3-TTS (Apache 2.0) y la música es propia:
  se pueden usar sin pagar ni dar crédito. Si la pantalla de pedir cambia, hay que grabarlo de nuevo.
- **Guardar una solicitud estaba escrito dos veces**, igual que los avisos y el
  resumen de Inicio: una copia para cada base de datos. Ahora hay una sola.
- **Dos personas a la vez podían dejar mal una solicitud:** con el estado cambiado
  o sin ningún producto. Ahora la segunda espera a que termine la primera.
- **Buscar en la lista daba error 500 publicado.** Solo pasaba en PostgreSQL.

## Cosas que conviene no repetir

**Lo que solo falla en PostgreSQL no aparece en local.** Pasó con dos columnas
acentuadas y con el buscador de la lista. Antes de publicar algo que toque SQL,
correr las pruebas con `PRUEBA_PG_URL` (ver README).

**Los reemplazos masivos de texto necesitan verse ejecutando.** Un script de tildes
pasó la revisión de sintaxis y 54 pruebas, y aun así rompió dos columnas SQL y 64
atributos HTML. Eso se vio abriendo la aplicación.

**Un detector de código muerto no ve las clases que se arman al ejecutar.** Varias
se construyen con el estado (`data-tono`, por ejemplo): borrarlas habría dejado
los estados sin color.

**La página nunca se recarga sola.** Costó encontrar por qué el login se recargaba
sin parar: dos versiones del portal dando vueltas. Por eso cada versión vive en su
propia dirección y actualizar lo decide la persona.
