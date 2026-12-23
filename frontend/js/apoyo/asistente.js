// PumAI, el asistente. En el computador es un panel que deja seguir usando el
// portal; en el celular ocupa la pantalla.

import { esAngosto } from "../compartido/dispositivo.js";
import { icono } from "../compartido/iconos.js";
import { escapar } from "../compartido/texto.js";
import { crearVentana } from "../compartido/ventanas.js";
import { apiRequest } from "../nucleo/api.js";
import { escuchar } from "../nucleo/eventos.js";

const SALUDO =
  "Hola, soy PumAI. Pregúntame por el estado de una solicitud o por cómo hacer algo en el portal.";

const MARCA = `<span class="asistente-marca">${icono("puma", 24)}</span>`;

let conversacion = [];
let charla = null;
let panel = null;

/** Negrita, listas y parrafos. Se escapa antes de dar formato. */
function conFormato(texto) {
  const bloques = [];
  let lista = [];
  const cerrarLista = () => {
    if (lista.length) {
      bloques.push(`<ul>${lista.join("")}</ul>`);
      lista = [];
    }
  };
  for (const linea of escapar(texto).split("\n")) {
    const limpia = linea.trim().replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    const punto = limpia.match(/^(?:[-•*]|\d+\.)\s+(.+)/);
    if (punto) {
      lista.push(`<li>${punto[1]}</li>`);
    } else if (limpia) {
      cerrarLista();
      bloques.push(`<p>${limpia}</p>`);
    }
  }
  cerrarLista();
  return bloques.join("");
}

function explicar(error) {
  const motivo = error?.message || "";
  if (error?.sinRed) {
    return motivo;
  }
  if (/API_KEY|no configurado/i.test(motivo)) {
    return "PumAI todavía no está activado. Administración tiene que configurarlo en el servidor.";
  }
  if (/credit|billing|quota|insufficient/i.test(motivo)) {
    return "PumAI se quedó sin saldo. Avísale a administración.";
  }
  return "No pude responder ahora. Espera unos segundos y vuelve a preguntar.";
}

function agregar(quien, texto) {
  const mensajes = charla.querySelector(".charla-mensajes");
  const globo = document.createElement("article");
  globo.className = quien === "user" ? "es-mia" : "";
  globo.innerHTML = quien === "user" ? `<p>${escapar(texto)}</p>` : conFormato(texto);
  mensajes.appendChild(globo);
  mensajes.scrollTop = mensajes.scrollHeight;
  return globo;
}

async function preguntar(texto) {
  const boton = charla.querySelector(".boton");
  conversacion.push({ role: "user", content: texto });
  agregar("user", texto);
  boton.disabled = true;
  const espera = agregar("assistant", "");
  espera.className = "charla-pensando";
  espera.innerHTML = "<i></i><i></i><i></i>";
  try {
    const { data } = await apiRequest("/api/ai/chat", {
      method: "POST",
      body: { messages: conversacion },
    });
    const respuesta = data?.reply || "No tengo una respuesta para eso.";
    conversacion.push({ role: "assistant", content: respuesta });
    espera.remove();
    agregar("assistant", respuesta);
  } catch (error) {
    // La pregunta sin respuesta no se manda de nuevo con la siguiente.
    conversacion.pop();
    espera.remove();
    agregar("assistant", explicar(error));
  } finally {
    boton.disabled = false;
  }
}

function crearCharla() {
  charla = document.createElement("div");
  charla.className = "charla";
  charla.innerHTML = `
    <div class="charla-mensajes" role="log" aria-live="polite"></div>
    <form autocomplete="off">
      <textarea rows="1" placeholder="Escribe tu pregunta" aria-label="Tu pregunta"></textarea>
      <button class="boton" type="submit" aria-label="Enviar">${icono("enviar", 18)}</button>
    </form>`;
  const campo = charla.querySelector("textarea");
  charla.querySelector("form").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const texto = campo.value.trim();
    if (texto && !charla.querySelector(".boton").disabled) {
      campo.value = "";
      campo.style.height = "";
      preguntar(texto);
    }
  });
  campo.addEventListener("input", () => {
    campo.style.height = "auto";
    campo.style.height = `${campo.scrollHeight + 2}px`;
  });
  campo.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" && !evento.shiftKey && !evento.isComposing) {
      evento.preventDefault();
      charla.querySelector("form").requestSubmit();
    }
  });
  conversacion = [{ role: "assistant", content: SALUDO }];
  agregar("assistant", SALUDO);
}

function cerrarPanel() {
  panel?.remove();
  panel = null;
}

export function alternarAsistente() {
  if (panel) {
    cerrarPanel();
    return;
  }
  if (!charla) {
    crearCharla();
  }
  if (esAngosto()) {
    const ventana = crearVentana({ titulo: "PumAI", cuerpo: "" });
    ventana.querySelector(".ventana-cabeza").insertAdjacentHTML("afterbegin", MARCA);
    ventana.querySelector(".ventana-cuerpo").appendChild(charla);
    return;
  }
  panel = document.createElement("aside");
  panel.className = "asistente";
  panel.setAttribute("aria-label", "PumAI, asistente del portal");
  panel.innerHTML = `
    <header>
      ${MARCA}
      <h2>PumAI</h2>
      <button class="boton-icono" type="button" aria-label="Cerrar PumAI">${icono("cerrar", 20)}</button>
    </header>`;
  panel.appendChild(charla);
  panel.querySelector("header button").addEventListener("click", cerrarPanel);
  panel.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") {
      cerrarPanel();
    }
  });
  document.getElementById("portal").appendChild(panel);
  charla.querySelector("textarea").focus();
}

// Otra empresa u otra persona parten con la conversacion en blanco.
function olvidarCharla() {
  cerrarPanel();
  charla = null;
}
escuchar("empresa", olvidarCharla);
escuchar("sesion-cerrada", olvidarCharla);
