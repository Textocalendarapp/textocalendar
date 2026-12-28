# Textocalendar

Agenda, calendario y tareas en español. Se escribe una frase como «Llamar al banco mañana 10:00» y se convierte en tarea.

- `index.html`: la app.
- `web/`: cuentas y guardado en la nube (Firebase). Los datos del proyecto van en `web/config.js`.
- `firestore.rules`: reglas que impiden leer o cambiar agendas ajenas.
- `docs/`: el sitio listo para publicar. Se genera con `npm install` y `node web/build.mjs`.
