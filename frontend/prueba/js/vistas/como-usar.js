// Como usar: lo minimo para partir, segun lo que hace cada quien. Los estados
// se muestran con las mismas piezas del portal, asi nunca quedan atrasados.

import { abrirFeedback } from "../apoyo/feedback.js";
import { ESTADO_PRODUCTO, pildoraProducto } from "../compartido/estados.js";
import { esOficina, estado } from "../nucleo/estado.js";

const PASOS_FAENA = [
  {
    titulo: "Pide",
    texto: "Escribe y el nombre se completa solo. Lo que tu equipo pide seguido ya aparece arriba.",
    enlace: ["Hacer una solicitud", "/solicitudes/nueva"],
  },
  {
    titulo: "Mira en qué va",
    texto: "Cada producto muestra su estado. Las dudas se escriben en Mensajes, dentro de la solicitud.",
    enlace: ["Ver las solicitudes", "/solicitudes"],
  },
  {
    titulo: "Confirma cuando llegue",
    texto: "Abre la solicitud y toca Confirmar recepción. Si faltó algo, avísalo en Mensajes.",
    enlace: ["Ver las que vienen en camino", "/solicitudes?bandeja=despacho"],
  },
  {
    titulo: "Sin señal, pide igual",
    texto: "La solicitud queda guardada en el teléfono y se envía sola cuando vuelve la señal.",
  },
];

const PASOS_OFICINA = [
  {
    titulo: "Atiende lo nuevo",
    texto: "Abre una solicitud y avanza cada producto con un toque. Faena ve el cambio.",
    enlace: ["Ver las pendientes", "/solicitudes?bandeja=pendientes"],
  },
  {
    titulo: "Avanza varios juntos",
    texto: "Dentro de la solicitud, elige varios productos y cámbialos de una vez.",
    enlace: ["Ver las que están en gestión", "/solicitudes?bandeja=gestion"],
  },
  {
    titulo: "Despacha",
    texto: "Al marcar enviado, faena recibe un aviso. Cuando llega, ellos confirman y la solicitud se cierra.",
    enlace: ["Ver las que van en camino", "/solicitudes?bandeja=despacho"],
  },
  {
    titulo: "Revisa lo detenido",
    texto: "Ahí caen las que llevan 3 días o más sin que nadie las mueva.",
    enlace: ["Ver las detenidas", "/solicitudes?bandeja=detenidas"],
  },
];

const SIGNIFICA = {
  POR_GESTIONAR: "Nadie lo ha tomado todavía.",
  GESTIONADO: "Ya se está comprando o preparando.",
  ENVIADO: "Va en camino a faena.",
  ENTREGADO: "Llegó.",
  RESUELTO_FAENA: "Se consiguió en faena: no se envía.",
  NO_APLICA: "No se va a comprar.",
};

export function montar({ raiz }) {
  const buscar = (id) => raiz.querySelector(`#${id}`);

  buscar("ayuda-pasos").innerHTML = (esOficina() ? PASOS_OFICINA : PASOS_FAENA)
    .map(
      ({ titulo, texto, enlace }) => `
        <li><h2>${titulo}</h2><p>${texto}</p>${enlace ? `<a href="#${enlace[1]}">${enlace[0]}</a>` : ""}</li>`
    )
    .join("");

  buscar("ayuda-estados").innerHTML = Object.keys(ESTADO_PRODUCTO)
    .map((codigo) => `<div><dt>${pildoraProducto(codigo)}</dt><dd>${SIGNIFICA[codigo]}</dd></div>`)
    .join("");

  // El correo lleva el nombre de una empresa: en la otra no se muestra.
  buscar("ayuda-contacto").innerHTML =
    estado.empresa === "MAULE_NORTE"
      ? 'Escríbele a Diego Astete, <a href="mailto:diego.astete@maulenorte.cl">diego.astete@maulenorte.cl</a>, o cuéntalo por aquí.'
      : "Cuéntalo por aquí.";
  buscar("ayuda-escribir").addEventListener("click", abrirFeedback);

  // Uno con el color de cada empresa; ninguno nombra a la otra. Se descarga solo
  // si alguien lo quiere ver.
  const video = buscar("ayuda-video");
  const color = estado.empresa === "FOREST_SAINT" ? "morado" : "verde";
  video.poster = `/prueba/assets/video/pedir-${color}.jpg`;
  video.src = `/prueba/assets/video/pedir-${color}.mp4`;
}
