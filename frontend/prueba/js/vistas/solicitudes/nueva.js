// Pedir: lineas rapidas con cantidad y producto. Lo demas es opcional y queda
// escondido hasta que hace falta. Se guarda solo en el telefono mientras se
// escribe, asi una llamada o un corte de señal no borra el pedido.

import { confirmar } from "../../compartido/dialogo.js";
import { esAngosto } from "../../compartido/dispositivo.js";
import { productoIgual } from "../../compartido/coincidencias.js";
import { esperarPausa, mostrar, pintar } from "../../compartido/dom.js";
import { icono } from "../../compartido/iconos.js";
import { contar, escapar, normalizar } from "../../compartido/texto.js";
import { unidadPara } from "../../compartido/unidades.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { empresaActual } from "../../nucleo/empresa.js";
import { esOficina, estado } from "../../nucleo/estado.js";
import { intentar, intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";
import { irA } from "../../nucleo/navegacion.js";
import * as datos from "./datos.js";
import { catalogoDe, completarProducto, olvidarCatalogo } from "./catalogo.js";
import { leerLista } from "./textos.js";

const EXTRAS = ["codigo_referencia", "usuario_final", "comentario"];
const CAMPOS = ["cantidad", "nombre_item", "unidad_medida", ...EXTRAS];
const CUANTOS_FRECUENTES = 14;

const claveBorrador = () => `prueba_pedido:${estado.user?.id}:${estado.empresa || ""}`;

function leerBorrador() {
  try {
    const borrador = JSON.parse(localStorage.getItem(claveBorrador()) || "null");
    return borrador?.items?.length ? borrador : null;
  } catch {
    return null;
  }
}

// Lo que se pone uno lleva talla; el resto, unidad. Con la pista correcta la
// talla queda en su campo y no metida en el nombre del producto.
const LLEVA_TALLA =
  /zapat|\bbota|bot[ií]n|chaleco|pantal[oó]n|chaquet|parka|overol|buzo|polera|polar\b|camisa|jardinera|traje/i;
const pistaDeUnidad = (nombre) => (LLEVA_TALLA.test(nombre) ? "Talla" : "Unidad");

// El numero de parte se ve sin abrir los detalles: si no es ese, se nota.
const rotuloDeExtras = (codigo) => (codigo ? `N° ${codigo}` : "Detalles");

function lineaHtml(linea) {
  const valor = (campo) => escapar(linea[campo]);
  const conExtras = Boolean(linea.usuario_final || linea.comentario);
  return `
    <div class="linea-base">
      <div class="cantidad">
        <button type="button" data-sumar="-1" aria-label="Uno menos">${icono("menos", 18)}</button>
        <input name="cantidad" inputmode="numeric" autocomplete="off" maxlength="5" value="${valor("cantidad")}" aria-label="Cantidad" />
        <button type="button" data-sumar="1" aria-label="Uno más">${icono("mas", 18)}</button>
      </div>
      <input class="linea-nombre" name="nombre_item" maxlength="200" placeholder="Producto" value="${valor("nombre_item")}" aria-label="Producto" enterkeyhint="next" />
      <input class="linea-unidad" name="unidad_medida" maxlength="60" placeholder="${pistaDeUnidad(linea.nombre_item || "")}" value="${valor("unidad_medida")}" aria-label="Unidad o talla" />
      <button type="button" class="boton fantasma chico linea-mas" data-extras aria-expanded="${conExtras}"><span>${escapar(rotuloDeExtras(linea.codigo_referencia))}</span>${icono("abajo", 15)}</button>
      <button type="button" class="boton-icono linea-quitar" data-quitar aria-label="Quitar esta línea">${icono("cerrar", 18)}</button>
    </div>
    <p class="linea-pista hidden" role="status"></p>
    <div class="linea-extras${conExtras ? "" : " hidden"}">
      <label class="campo"><span>Número de parte</span><input name="codigo_referencia" maxlength="80" autocomplete="off" spellcheck="false" value="${valor("codigo_referencia")}" /></label>
      <label class="campo"><span>Para quién</span><input name="usuario_final" maxlength="120" autocomplete="off" placeholder="Persona o cuadrilla" value="${valor("usuario_final")}" /></label>
      <label class="campo"><span>Detalle</span><input name="comentario" maxlength="1000" autocomplete="off" placeholder="Marca, color, urgencia" value="${valor("comentario")}" /></label>
    </div>`;
}

export function abrirPedido({ caja, repetir = null, alEnviar }) {
  const control = new AbortController();
  const { signal } = control;
  const equipos = empresaActual()?.equipos || [];
  let clientId = datos.nuevoIdDePedido();
  let catalogo = [];

  caja.innerHTML = `
    <form class="pedido" novalidate autocomplete="off">
      <header class="pedido-cabeza">
        <button type="button" class="boton-icono" data-volver aria-label="Volver">${icono("atras", 24)}</button>
        <div>
          <h1>Nueva solicitud</h1>
          ${esOficina() ? "" : `<p>Para ${escapar(estado.user?.equipo_nombre || "tu equipo")}</p>`}
        </div>
        <button type="submit" class="boton">Enviar pedido</button>
      </header>
      <div class="pedido-cuerpo">
        <aside class="pedido-frecuentes hidden">
          <h2>Lo que más se pide</h2>
          <div class="frecuentes"></div>
        </aside>
        <div class="pedido-principal">
          <p class="aviso-nota pedido-aviso hidden" role="status"></p>
          ${
            esOficina()
              ? `<label class="campo pedido-equipo"><span>¿Para qué equipo?</span>
                  <select name="equipo_id"><option value="">Elige un equipo</option>${equipos
                    .map(({ id, nombre_equipo: nombre }) => `<option value="${id}">${escapar(nombre)}</option>`)
                    .join("")}</select></label>`
              : ""
          }
          <ul class="lineas"></ul>
          <div class="fila-botones">
            <button type="button" class="boton suave" data-otra>${icono("mas", 18)}Otro producto</button>
            <button type="button" class="boton fantasma" data-pegar>Pegar una lista</button>
          </div>
          <label class="campo pedido-comentario"><span>Comentario <em>(opcional)</em></span>
            <textarea name="comentario_general" rows="3" maxlength="2000" placeholder="Algo que deba saber quien lo gestione"></textarea></label>
        </div>
      </div>
    </form>`;

  const formulario = caja.querySelector("form");
  const lista = caja.querySelector(".lineas");
  const aviso = caja.querySelector(".pedido-aviso");
  const selectorEquipo = formulario.elements.equipo_id || null;
  const comentario = formulario.elements.comentario_general;
  const botonEnviar = formulario.querySelector("[type=submit]");
  const campoDe = (linea, nombre) => linea.querySelector(`[name="${nombre}"]`);

  // ── Lineas ─────────────────────────────────────────────────────────────────

  const leerLinea = (elemento) =>
    Object.fromEntries(CAMPOS.map((nombre) => [nombre, campoDe(elemento, nombre).value.trim()]));
  const leerLineas = () => [...lista.children].map(leerLinea);
  const estaVacia = (linea) => CAMPOS.every((campo) => campo === "cantidad" || !linea[campo]);

  function completar(linea) {
    const conocido = productoIgual(catalogo, linea.nombre_item);
    return conocido
      ? {
          ...linea,
          nombre_item: conocido.nombre,
          unidad_medida: linea.unidad_medida || conocido.unidad_medida || "",
          codigo_referencia: linea.codigo_referencia || conocido.codigo_referencia || "",
        }
      : linea;
  }

  function mostrarExtras(elemento, abrir) {
    mostrar(elemento.querySelector(".linea-extras"), abrir);
    elemento.querySelector("[data-extras]").setAttribute("aria-expanded", String(abrir));
  }

  function hacerQueSeComplete(elemento) {
    completarProducto({
      campos: {
        nombre: campoDe(elemento, "nombre_item"),
        unidad: campoDe(elemento, "unidad_medida"),
        codigo: campoDe(elemento, "codigo_referencia"),
        cantidad: campoDe(elemento, "cantidad"),
      },
      pista: elemento.querySelector(".linea-pista"),
      productos: () => catalogo,
      alCompletar: alCambiarAlgo,
      senal: signal,
    });
  }

  function agregar(lineas, { enfocar = false } = {}) {
    // Una linea en blanco al final es para llenarla, no para dejarla de hoyo.
    const ultima = lista.lastElementChild;
    if (lineas.some((linea) => linea.nombre_item) && ultima && estaVacia(leerLinea(ultima))) {
      ultima.remove();
    }
    let elemento = null;
    for (const linea of lineas) {
      elemento = document.createElement("li");
      elemento.className = "linea";
      elemento.innerHTML = lineaHtml({ cantidad: 1, ...linea });
      lista.appendChild(elemento);
      hacerQueSeComplete(elemento);
    }
    alCambiarAlgo();
    if (enfocar && elemento) {
      campoDe(elemento, "nombre_item").focus();
    }
    return elemento;
  }

  function agregarFrecuente(producto) {
    const igual = [...lista.children].find(
      (elemento) => normalizar(campoDe(elemento, "nombre_item").value) === normalizar(producto.nombre)
    );
    if (igual) {
      sumar(igual, 1);
      igual.scrollIntoView({ block: "nearest" });
      return;
    }
    agregar([
      {
        nombre_item: producto.nombre,
        unidad_medida: producto.unidad_medida || "",
        codigo_referencia: producto.codigo_referencia || "",
      },
    ]);
  }

  /** 1 caja, 2 cajas. */
  function ajustarUnidad(elemento) {
    const { cantidad, unidad_medida: unidad } = leerLinea(elemento);
    campoDe(elemento, "unidad_medida").value = unidadPara(cantidad, unidad);
  }

  function sumar(elemento, cuanto) {
    const campo = campoDe(elemento, "cantidad");
    campo.value = String(Math.max(1, (parseInt(campo.value, 10) || 0) + cuanto));
    campo.removeAttribute("aria-invalid");
    ajustarUnidad(elemento);
    alCambiarAlgo();
  }

  // ── Borrador ───────────────────────────────────────────────────────────────

  function leerPedido() {
    return {
      equipo_id: Number(selectorEquipo?.value) || null,
      comentario: comentario.value.trim(),
      items: leerLineas().filter((linea) => !estaVacia(linea)),
    };
  }

  function guardarBorrador() {
    const pedido = leerPedido();
    if (pedido.items.length || pedido.comentario) {
      localStorage.setItem(claveBorrador(), JSON.stringify({ ...pedido, client_request_id: clientId }));
    } else {
      localStorage.removeItem(claveBorrador());
    }
  }
  const guardarPronto = esperarPausa(guardarBorrador, 300);

  function alCambiarAlgo() {
    const cuantos = leerLineas().filter((linea) => linea.nombre_item).length;
    pintar(botonEnviar, cuantos ? `Enviar ${contar(cuantos, "producto")}` : "Enviar pedido");
    for (const elemento of lista.children) {
      elemento.querySelector("[data-extras] span").textContent = rotuloDeExtras(
        campoDe(elemento, "codigo_referencia").value.trim()
      );
    }
    mostrar(lista, lista.children.length > 0);
    guardarPronto();
  }

  function cargar(pedido, texto) {
    lista.replaceChildren();
    if (selectorEquipo && pedido.equipo_id) {
      selectorEquipo.value = String(pedido.equipo_id);
    }
    comentario.value = pedido.comentario || "";
    agregar(pedido.items.map((item) => Object.fromEntries(CAMPOS.map((campo) => [campo, item[campo] ?? ""]))));
    pintar(aviso, `${escapar(texto)} <button type="button" data-de-cero>Empezar de cero</button>`);
    mostrar(aviso, true);
  }

  function empezarDeCero() {
    clientId = datos.nuevoIdDePedido();
    lista.replaceChildren();
    comentario.value = "";
    mostrar(aviso, false);
    localStorage.removeItem(claveBorrador());
    agregar([{}], { enfocar: !esAngosto() });
  }

  // ── Los nombres de siempre ─────────────────────────────────────────────────────

  async function traerCatalogo() {
    const productos = await catalogoDe(Number(selectorEquipo?.value) || null);
    if (signal.aborted) {
      return;
    }
    catalogo = productos;
    const delEquipo = productos.filter(({ veces }) => veces > 0).slice(0, CUANTOS_FRECUENTES);
    pintar(
      caja.querySelector(".frecuentes"),
      delEquipo
        .map(
          (producto, indice) =>
            `<button type="button" class="chip" data-frecuente="${indice}">${icono("mas", 15)}${escapar(producto.nombre)}</button>`
        )
        .join("")
    );
    mostrar(caja.querySelector(".pedido-frecuentes"), delEquipo.length > 0);
  }

  // ── Pegar una lista ────────────────────────────────────────────────────────

  function agregarLista(texto) {
    const lineas = leerLista(texto).map(completar);
    if (lineas.length) {
      agregar(lineas);
      mostrarMensaje(`${contar(lineas.length, "producto agregado", "productos agregados")}. Revisa las cantidades.`);
    }
    return lineas.length;
  }

  function abrirPegar() {
    const ventana = crearVentana({
      titulo: "Pegar una lista",
      bajada: "Un producto por línea, con su cantidad",
      clase: "ventana-angosta",
      cuerpo: `<label class="campo"><span class="sr-only">Lista</span>
        <textarea rows="9" data-foco placeholder="2 guantes&#10;3 cajas de clavos&#10;aceite 2T x4"></textarea></label>`,
      pie: `
        <button type="button" class="boton suave" data-cerrar>Cancelar</button>
        <button type="button" class="boton" data-usar>Agregar al pedido</button>`,
    });
    const campo = ventana.querySelector("textarea");
    ventana.querySelector("[data-usar]").addEventListener("click", () => {
      if (agregarLista(campo.value)) {
        cerrarVentana(ventana);
      } else {
        campo.focus();
      }
    });
  }

  // ── Enviar ─────────────────────────────────────────────────────────────────

  function marcarFalta(campo, texto) {
    campo.setAttribute("aria-invalid", "true");
    campo.focus();
    mostrarMensaje(texto, { error: true });
  }

  function revisar() {
    caja.querySelectorAll("[aria-invalid]").forEach((campo) => campo.removeAttribute("aria-invalid"));
    if (selectorEquipo && !selectorEquipo.value) {
      marcarFalta(selectorEquipo, "Elige para qué equipo es");
      return false;
    }
    const llenas = [...lista.children].filter((elemento) => !estaVacia(leerLinea(elemento)));
    if (!llenas.length) {
      if (!lista.children.length) {
        agregar([{}]);
      }
      marcarFalta(campoDe(lista.firstElementChild, "nombre_item"), "Agrega al menos un producto");
      return false;
    }
    for (const elemento of llenas) {
      const { nombre_item: nombre, cantidad } = leerLinea(elemento);
      if (!nombre) {
        marcarFalta(campoDe(elemento, "nombre_item"), "Escribe qué producto es");
        return false;
      }
      if (!/^[1-9]\d*$/.test(cantidad)) {
        marcarFalta(campoDe(elemento, "cantidad"), `Revisa la cantidad de ${nombre}`);
        return false;
      }
    }
    return true;
  }

  async function enviar() {
    const pedido = leerPedido();
    const respuesta = await datos.crearSolicitud({
      client_request_id: clientId,
      ...(pedido.equipo_id && { equipo_id: pedido.equipo_id }),
      comentario: pedido.comentario,
      items: pedido.items.map((linea) => ({
        ...linea,
        cantidad: Number(linea.cantidad),
        client_request_id: datos.nuevoIdDeProducto(),
      })),
    });
    guardarPronto.cancelar();
    localStorage.removeItem(claveBorrador());
    enviado = true;
    olvidarCatalogo();
    if (respuesta) {
      mostrarMensaje(`Pedido enviado: solicitud #${respuesta.data.id}`);
    }
    await alEnviar(respuesta?.data || null);
  }

  // ── Oyentes ────────────────────────────────────────────────────────────────

  let enviado = false;

  formulario.addEventListener(
    "submit",
    (evento) => {
      evento.preventDefault();
      if (revisar()) {
        intentarCon(botonEnviar, enviar);
      }
    },
    { signal }
  );

  formulario.addEventListener(
    "click",
    async (evento) => {
      const boton = evento.target.closest("button");
      const linea = boton?.closest(".linea");
      if (!boton) {
        return;
      }
      if (boton.dataset.sumar) {
        sumar(linea, Number(boton.dataset.sumar));
      } else if (boton.dataset.frecuente) {
        agregarFrecuente(catalogo[Number(boton.dataset.frecuente)]);
      } else if ("extras" in boton.dataset) {
        mostrarExtras(linea, boton.getAttribute("aria-expanded") !== "true");
      } else if ("quitar" in boton.dataset) {
        const vecina = linea.nextElementSibling || linea.previousElementSibling;
        linea.remove();
        if (!lista.children.length) {
          agregar([{}]);
        }
        alCambiarAlgo();
        (vecina || lista.firstElementChild)?.querySelector("[data-quitar]").focus();
      } else if ("otra" in boton.dataset) {
        agregar([{}], { enfocar: true });
      } else if ("pegar" in boton.dataset) {
        abrirPegar();
      } else if ("deCero" in boton.dataset) {
        const seguro = await confirmar({
          titulo: "¿Empezar de cero?",
          mensaje: "Se borra lo que ya está escrito.",
          aceptar: "Borrar",
          peligro: true,
        });
        if (seguro) {
          empezarDeCero();
        }
      } else if ("volver" in boton.dataset) {
        guardarBorrador();
        irA("/solicitudes", { reemplazar: true });
      }
    },
    { signal }
  );

  formulario.addEventListener(
    "input",
    (evento) => {
      evento.target.removeAttribute("aria-invalid");
      if (evento.target.name === "cantidad") {
        evento.target.value = evento.target.value.replace(/\D/g, "");
      } else if (evento.target.name === "nombre_item") {
        campoDe(evento.target.closest(".linea"), "unidad_medida").placeholder = pistaDeUnidad(
          evento.target.value
        );
      }
      alCambiarAlgo();
    },
    { signal }
  );

  formulario.addEventListener(
    "change",
    (evento) => {
      const linea = evento.target.closest(".linea");
      if (evento.target === selectorEquipo) {
        traerCatalogo();
      } else if (evento.target.name === "unidad_medida" || evento.target.name === "cantidad") {
        ajustarUnidad(linea);
      }
    },
    { signal }
  );

  // Enter pasa a la linea siguiente, o abre otra: se anota una lista completa sin
  // tocar el mouse. Ctrl + Enter envia.
  formulario.addEventListener(
    "keydown",
    (evento) => {
      const linea = evento.target.closest(".linea");
      if (evento.key !== "Enter" || evento.target.matches("button, textarea")) {
        return;
      }
      evento.preventDefault();
      if (evento.ctrlKey || evento.metaKey) {
        formulario.requestSubmit();
      } else if (linea && campoDe(linea, "nombre_item").value.trim()) {
        const siguiente = linea.nextElementSibling;
        if (siguiente) {
          campoDe(siguiente, "nombre_item").focus();
        } else {
          agregar([{}], { enfocar: true });
        }
      }
    },
    { signal }
  );

  formulario.addEventListener(
    "paste",
    (evento) => {
      const texto = evento.clipboardData?.getData("text") || "";
      if (evento.target.name === "nombre_item" && leerLista(texto).length > 1) {
        evento.preventDefault();
        agregarLista(texto);
      }
    },
    { signal }
  );

  window.addEventListener("pagehide", () => !enviado && guardarBorrador(), { signal });

  // ── Con que parte ──────────────────────────────────────────────────────────

  function partir() {
    const borrador = leerBorrador();
    if (borrador) {
      clientId = borrador.client_request_id || clientId;
      cargar(borrador, "Aquí está lo que dejaste a medias.");
    } else {
      if (selectorEquipo && equipos.length === 1) {
        selectorEquipo.value = String(equipos[0].id);
      }
      agregar([{}], { enfocar: !esAngosto() && !selectorEquipo });
    }
    traerCatalogo();
  }

  if (repetir) {
    intentar(async () => {
      const anterior = await datos.traerSolicitud(repetir, signal);
      cargar({ ...anterior, comentario: "" }, `Copiado de la solicitud #${repetir}.`);
      traerCatalogo();
    }).then((copiada) => {
      // Si no se pudo copiar, igual queda la hoja lista para pedir.
      if (!copiada && !signal.aborted) {
        partir();
      }
    });
  } else {
    partir();
  }

  return {
    cerrar() {
      if (signal.aborted) {
        return;
      }
      guardarPronto.cancelar();
      if (!enviado) {
        guardarBorrador();
      }
      control.abort();
      caja.replaceChildren();
    },
  };
}
