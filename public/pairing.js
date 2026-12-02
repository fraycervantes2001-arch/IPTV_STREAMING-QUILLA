(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const panel = $('pair-tv-panel');
  const status = $('pair-tv-status');
  const qr = $('pair-qr');
  const start = $('pair-tv');
  const send = $('pair-send');
  const confirm = $('pair-confirm');
  const transferStatus = $('pair-phone-status');
  let invitation;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('quilla-tv-pair') : null;
  function validInvite(value) {
    return value && typeof value.id === 'string' && typeof value.key === 'string' &&
      /^[\w-]{32}$/.test(value.id) && /^[\w-]{87}$/.test(value.key);
  }
  function showInvite(value) {
    if (!validInvite(value)) return;
    invitation = value;
    $('pair-phone-panel').hidden = false;
    transferStatus.textContent = '';
    send.disabled = !window.quillaPairing.connection();
  }
  function readInvite() {
    const params = new URLSearchParams(location.hash.slice(1));
    const value = {id: params.get('pair'), key: params.get('key')};
    if (!validInvite(value)) return;
    history.replaceState(null, '', location.pathname + location.search);
    $('pair-phone-login').hidden = false;
    showInvite(value);
    channel?.postMessage(value);
  }
  if (channel) channel.onmessage = event => {
    if (window.quillaPairing.connection()) showInvite(event.data);
  };
  readInvite();
  window.addEventListener('hashchange', readInvite);
  const encoder = new TextEncoder();
  const curve = {name: 'ECDH', namedCurve: 'P-256'};
  let session;
  let received;
  let applying = false;

  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const decode = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), letter => letter.charCodeAt(0));
  const makeKeys = () => crypto.subtle.generateKey(curve, false, ['deriveKey']);
  const publicKey = async keys => encode(await crypto.subtle.exportKey('raw', keys.publicKey));

  async function derive(keys, other, usage) {
    const remote = await crypto.subtle.importKey('raw', decode(other), curve, false, []);
    return crypto.subtle.deriveKey({name: 'ECDH', public: remote}, keys.privateKey,
      {name: 'AES-GCM', length: 256}, false, [usage]);
  }

  async function request(action, data) {
    const response = await fetch('./api/pair/' + action, {
      method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data), signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function clearQR() {
    if (qr.src.startsWith('blob:')) URL.revokeObjectURL(qr.src);
    qr.removeAttribute('src');
    qr.hidden = true;
  }

  async function receive(current) {
    try {
      const {payload} = await request('receive', current.ticket);
      if (session !== current) return;
      if (!payload) {
        current.timer = setTimeout(() => receive(current), 2000);
        return;
      }
      const key = await derive(current.keys, payload.key, 'decrypt');
      const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: decode(payload.iv),
        additionalData: encoder.encode(current.ticket.id)}, key, decode(payload.cipher));
      if (session !== current) return;
      received = JSON.parse(new TextDecoder().decode(plain));
      current.timer = setTimeout(() => {
        cancel();
        status.textContent = 'La confirmación venció. Genera un nuevo código.';
      }, 120000);
      clearQR();
      confirm.hidden = false;
      status.textContent = 'Conexión recibida. Confirma para abrirla en esta TV.';
      confirm.focus();
    } catch (error) {
      if (session !== current) return;
      clearQR();
      status.textContent = error.message === '410' ? 'El código venció. Genera uno nuevo.' :
        'Se interrumpió la vinculación. Genera otro código e inténtalo de nuevo.';
    }
  }

  function cancel() {
    if (session) clearTimeout(session.timer);
    if (session?.ticket) request('cancel', session.ticket).catch(() => {});
    session = received = null;
    confirm.hidden = true;
    clearQR();
  }

  start.onclick = async () => {
    cancel();
    const current = {};
    session = current;
    panel.hidden = false;
    status.textContent = 'Generando código…';
    try {
      current.keys = await makeKeys();
      const {id, receiver, qr: svg} = await request('create', {key: await publicKey(current.keys)});
      current.ticket = {id, receiver};
      if (session !== current) {
        request('cancel', current.ticket).catch(() => {});
        return;
      }
      qr.src = URL.createObjectURL(new Blob([svg], {type: 'image/svg+xml'}));
      qr.hidden = false;
      status.textContent = 'Escanea con el celular. El código vence en 3 minutos.';
      receive(current);
    } catch {
      if (session === current) status.textContent = 'La vinculación requiere abrir IPTV Quilla desde su servidor HTTPS.';
    }
  };

  $('pair-cancel').onclick = () => {
    cancel();
    panel.hidden = true;
    start.focus();
  };

  window.addEventListener('quilla:connection', event => {
    send.disabled = !event.detail;
    if (invitation) transferStatus.textContent = event.detail ? '' :
      'La vinculación admite conexiones Xtream y listas M3U por URL.';
    if (event.detail) {
      cancel();
      panel.hidden = true;
    }
  });

  confirm.onclick = async () => {
    if (!received || applying) return;
    applying = confirm.disabled = true;
    try {
      if (!await window.quillaPairing.connect(received)) {
        status.textContent = 'La TV no pudo abrir esta conexión. Revisa el aviso de la app o vuelve a vincular.';
      }
    } catch {
      status.textContent = 'No se pudo abrir la conexión recibida.';
    } finally {
      applying = confirm.disabled = false;
    }
  };

  send.onclick = async () => {
    const connection = window.quillaPairing.connection();
    if (!connection || !invitation) return;
    const activeInvitation = invitation;
    send.disabled = true;
    try {
      const keys = await makeKeys();
      const key = await derive(keys, activeInvitation.key, 'encrypt');
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt({name: 'AES-GCM', iv,
        additionalData: encoder.encode(activeInvitation.id)}, key, encoder.encode(JSON.stringify(connection)));
      await request('send', {id: activeInvitation.id, key: await publicKey(keys), iv: encode(iv), cipher: encode(cipher)});
      transferStatus.textContent = 'Conexión enviada. Confirma en tu televisor.';
    } catch {
      transferStatus.textContent = 'No se pudo enviar. Si el código venció, escanea uno nuevo.';
      send.disabled = false;
    }
  };
})();

