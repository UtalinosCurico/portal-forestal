// Iconos de trazo. Toman el color del texto y se ven igual en todos los
// telefonos, a diferencia de los emojis.

const TRAZOS = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h5v-6h4v6h5V9"/>',
  solicitudes: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>',
  reportes: '<path d="M4 4v16h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/>',
  usuarios: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.6a6.5 6.5 0 0 1 3 5.4"/>',
  tendencia: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  ayuda: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.3c-.7.3-1.1.9-1.1 1.7M12 17h.01"/>',
  campana: '<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
  buscar: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  cerrar: '<path d="M6 6l12 12M18 6 6 18"/>',
  visto: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  puntos: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></g>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  atras: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  abajo: '<path d="m6 9 6 6 6-6"/>',
  arriba: '<path d="m6 15 6-6 6 6"/>',
  derecha: '<path d="m9 6 6 6-6 6"/>',
  afuera: '<path d="M14 5h5v5M19 5l-8 8"/><path d="M18 14v5H5V6h5"/>',
  mensaje: '<path d="M4 5h16v11H9l-5 4z"/>',
  reloj: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  camion: '<path d="M2.5 6h11v10h-11zM13.5 9.5H18l3.5 3.5v3h-8z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
  carro: '<path d="M3 4h2.5l2.3 11h9.7l2-8H6.5"/><circle cx="9" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/>',
  lapiz: '<path d="M4 20l1-4L16.5 4.5l3 3L8 19z"/>',
  basura: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/>',
  archivo: '<path d="M4 8v12h16V8M3 4h18v4H3zM10 12h4"/>',
  descargar: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  repetir: '<path d="M4 11a8 8 0 0 1 14-4.5L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.5L4 15M4 20v-5h5"/>',
  actualizar: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/>',
  filtro: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  adjuntar: '<path d="M19 11.5 11.5 19a4.6 4.6 0 0 1-6.5-6.5l8-8a3.1 3.1 0 0 1 4.4 4.4l-7.9 7.9a1.5 1.5 0 0 1-2.2-2.2l7.2-7.2"/>',
  enviar: '<path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z"/>',
  salir: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/>',
  megafono: '<path d="M4 10v4h3l7 4V6l-7 4zM17.5 9a4 4 0 0 1 0 6"/>',
  idea: '<path d="M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/>',
  alerta: '<path d="M12 4 2.8 20h18.4zM12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  equipo: '<path d="M4 20V9l8-5 8 5v11zM9 20v-6h6v6"/>',
  // Llave de Feather Icons (licencia MIT).
  herramientas: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  sinSenal: '<path d="M3 3l18 18M5 12.5a10 10 0 0 1 4-2.3M19 12.5a10 10 0 0 0-5.5-2.7M8.5 16a5 5 0 0 1 6 -.6M12 19.5h.01"/>',
  ojo: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  ojoCerrado: '<path d="M4 4l16 16M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.3 7.6A16.5 16.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4-.9M10 10a2.8 2.8 0 0 0 4 4"/>',
  llave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>',
  // PumAI. El hocico parte del leon de Griddy Icons (licencia MIT, Zuzana Benova).
  puma:
    '<path d="M10.9 7.3 8.3 6.9 5.7 4.9a1.2 1.2 0 0 0-2 .9v8.7L5.3 17a2.2 2.2 0 0 0 1.8 1h1.6a2.2 2.2 0 0 0 2.4-1.8A2.2 2.2 0 0 0 13.5 18h1.6a2.2 2.2 0 0 0 1.8-1l1.6-2.5v-1.6"/>' +
    '<path d="M8.2 18.4a2.2 2.2 0 0 0 2.2 2.5h1.4a2.2 2.2 0 0 0 2.2-2.5M11.1 15v1.2M7 10.6l2 1M15.2 10.6l-2 1"/>' +
    '<path d="M9.9 13.7h2.4L11.1 15z" fill="currentColor"/>' +
    '<path d="M18.2 1.3c.5 3.3 1.8 4.6 5.1 5.1-3.3.5-4.6 1.8-5.1 5.1-.5-3.3-1.8-4.6-5.1-5.1 3.3-.5 4.6-1.8 5.1-5.1z" fill="currentColor" stroke="none"/>',
};

export function icono(nombre, medida = 18) {
  return `<svg class="icono" viewBox="0 0 24 24" width="${medida}" height="${medida}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRAZOS[nombre] || ""}</svg>`;
}
