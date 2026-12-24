# Zona de prueba del formato nuevo

`/prueba` muestra el portal nuevo (commit `f1ebe9d`) sin tocar el portal real.

- Corre entero en el navegador de cada persona: `frontend/prueba/zona/servidor.js`
  es el backend nuevo empaquetado, con SQLite adentro (sql.js).
- Los datos son inventados (`datos.bin`) y lo que cada persona cambia queda solo
  en su equipo. `pagina/entrar.js` atiende todo lo que va a `/api`.
- Lo único que llega al portal real es la opinión: entra en Feedback.
- Lo que guarda en el navegador usa otros nombres (`prueba_...`), para no pisar
  la sesión del portal real.

`frontend/prueba` se genera; no se edita a mano. Para rehacerla:

```
npm install --prefix prueba
node prueba/armar.js f1ebe9d
```

Para sacarla: borrar `prueba/`, `frontend/prueba/`, sus dos rutas en
`vercel.json`, la de `backend/server.js` y el botón de `frontend/index.html`.
