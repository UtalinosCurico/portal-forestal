// Las dos ventanas que cambian como se llama un producto en los reportes:
// ponerle otro nombre y juntar dos que son el mismo. No tocan las solicitudes.

import { mostrar, pintar } from "../../compartido/dom.js";
import { contar, escapar, normalizar, numero } from "../../compartido/texto.js";
import { cerrarVentana, crearVentana } from "../../compartido/ventanas.js";
import { apiRequest } from "../../nucleo/api.js";
import { intentarCon, mostrarMensaje } from "../../nucleo/mensajes.js";

export function abrirRenombrar({ clave, nombre, nombre_personalizado: puesto }, alGuardar) {
  const ventana = crearVentana({
    titulo: "Cambiar nombre",
    bajada: "Cambia en los reportes y el Excel. Las solicitudes quedan como están.",
    foco: "input",
    cuerpo: `
      <form id="form-nombre">
        <div class="campo"><label for="nombre-producto">Nombre</label>
          <input id="nombre-producto" type="text" maxlength="80" required autocomplete="off" value="${escapar(nombre)}" /></div>
      </form>`,
    pie: `
      ${puesto ? '<button type="button" class="boton fantasma al-inicio" data-quitar>Volver al original</button>' : ""}
      <button type="button" class="boton suave" data-cerrar>Cancelar</button>
      <button type="submit" class="boton" form="form-nombre">Guardar</button>`,
  });

  ventana.querySelector("form").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const nuevo = ventana.querySelector("input").value.trim();
    if (!nuevo) {
      return;
    }
    intentarCon(evento.submitter, async () => {
      await apiRequest("/api/reportes/nombres", { method: "POST", body: { clave, nombre: nuevo } });
      cerrarVentana(ventana);
      mostrarMensaje("Nombre guardado");
      await alGuardar(nuevo);
    });
  });
  ventana.querySelector("[data-quitar]")?.addEventListener("click", (evento) => {
    intentarCon(evento.currentTarget, async () => {
      const { data } = await apiRequest("/api/reportes/nombres");
      const guardado = (data || []).find((fila) => fila.clave === clave);
      if (guardado) {
        await apiRequest(`/api/reportes/nombres/${guardado.id}`, { method: "DELETE" });
      }
      cerrarVentana(ventana);
      mostrarMensaje("Volvió a su nombre original");
      await alGuardar("");
    });
  });
}

/** `claves` son los dos productos que vienen elegidos; puede venir uno, o ninguno. */
export function abrirUnificar({ productos, claves = [], alGuardar }) {
  const porNombre = [...productos].sort((a, b) => normalizar(a.nombre).localeCompare(normalizar(b.nombre)));
  const opciones = (elegida) =>
    `<option value="">Elige un producto</option>${porNombre
      .map(
        ({ clave, nombre, total_unidades: total }) =>
          `<option value="${escapar(clave)}"${clave === elegida ? " selected" : ""}>${escapar(nombre)} (${numero(total)})</option>`
      )
      .join("")}`;

  const ventana = crearVentana({
    titulo: "Unificar productos",
    bajada: "Son el mismo, escrito distinto. De aquí en adelante se cuentan juntos.",
    cuerpo: `
      <form id="form-unificar" class="rejilla">
        <div class="campo mitad"><label for="unificar-a">Producto</label>
          <select id="unificar-a" name="a" required>${opciones(claves[0])}</select></div>
        <div class="campo mitad"><label for="unificar-b">Es el mismo que</label>
          <select id="unificar-b" name="b" required>${opciones(claves[1])}</select></div>
        <fieldset class="rep-elegir hidden"><legend>¿Con qué nombre quedan?</legend><div></div></fieldset>
        <p class="aviso-nota hidden">Elige dos productos distintos.</p>
      </form>`,
    pie: `
      <button type="button" class="boton suave" data-cerrar>Cancelar</button>
      <button type="submit" class="boton" form="form-unificar">Unificar</button>`,
  });
  const formulario = ventana.querySelector("form");
  const guardar = ventana.querySelector('[type="submit"]');
  const elegidos = () =>
    ["a", "b"].map((campo) => productos.find(({ clave }) => clave === formulario.elements[campo].value));

  function revisar() {
    const [a, b] = elegidos();
    const listos = Boolean(a && b && a !== b);
    guardar.disabled = !listos;
    mostrar(ventana.querySelector(".aviso-nota"), Boolean(a && b && a === b));
    mostrar(ventana.querySelector("fieldset"), listos);
    if (listos) {
      pintar(
        ventana.querySelector("fieldset > div"),
        [a, b]
          .map(
            ({ clave, nombre, total_solicitudes: veces }, i) => `
              <label class="casilla"><input type="radio" name="canonico" value="${escapar(clave)}"${i ? "" : " checked"} />
                <span>${escapar(nombre)}<small>En ${contar(veces, "solicitud", "solicitudes")}</small></span></label>`
          )
          .join("")
      );
    }
  }

  formulario.addEventListener("change", (evento) => {
    if (evento.target.matches("select")) {
      revisar();
    }
  });
  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const canonico = productos.find(({ clave }) => clave === formulario.elements.canonico.value);
    const variante = elegidos().find((producto) => producto !== canonico);
    intentarCon(guardar, async () => {
      const { mensaje, aviso } = await apiRequest("/api/reportes/alias", {
        method: "POST",
        body: {
          claveVariante: variante.clave,
          claveCanonica: canonico.clave,
          nombreCanonico: canonico.nombre,
        },
      });
      cerrarVentana(ventana);
      // Si las unidades no calzan (litros con unidades) el servidor lo advierte.
      mostrarMensaje(mensaje || "Productos unificados", { error: Boolean(aviso) });
      await alGuardar(canonico.nombre);
    });
  });
  revisar();
}
