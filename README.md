# IPTV Quilla

## Vinculación por QR

Instala las dependencias con `npm ci` e inicia el servidor con `npm start`.
Para publicar, define `QUILLA_ORIGIN` con la URL HTTPS pública de IPTV Quilla y
envía el tráfico de esa URL al puerto local del servidor (8096 por defecto,
configurable con `PORT`). Sirve la aplicación y las rutas `/api/pair/` bajo el
mismo origen, en la raíz. El servidor escucha en la interfaz local para que el
proxy de Nexus se encargue de HTTPS.

En la TV, selecciona **Vincular con el celular**. Escanea el código con el
celular, elige **Enviar mi conexión a la TV** y confirma en la TV. Si el enlace
se abre en otra pestaña del mismo navegador, puedes autorizarlo en la pestaña
donde tienes abierta tu conexión. También puedes abrir una conexión guardada
en el celular. La vinculación admite Xtream y listas M3U por URL.

Para probar en un PC, abre `http://localhost:8096` en dos pestañas. Para probar
entre dispositivos usa la URL HTTPS pública. El servicio conserva el mensaje
cifrado en memoria hasta su primera lectura o el vencimiento del código.
