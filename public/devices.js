'use strict';

const installButton = document.getElementById('install-app');
const installHelp = document.getElementById('install-help');
installHelp.hidden = window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches ||
    navigator.standalone === true;
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
    installHelp.hidden = true;
});
installButton.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    installButton.hidden = true;
    try {
        await prompt.prompt();
    } finally {
        installHelp.hidden = window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches;
    }
});
window.addEventListener('appinstalled', () => { installButton.hidden = installHelp.hidden = true; });

const tvButton = document.getElementById('tv-mode');
const isTelevision = /Android TV|Google TV|GoogleTV|Smart[- ]?TV|\bTV\b|AFT[A-Z0-9]+/i.test(navigator.userAgent);
const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const arrowCodes = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown' };
const focusable = 'summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]';
const scopes = ['screen-login', 'screen-app', 'series-modal-overlay', 'player-overlay']
    .map(id => document.getElementById(id));
let scope;
const previousFocus = new WeakMap();

document.addEventListener('focusin', event => {
    const root = activeScope();
    if (root.contains(event.target)) previousFocus.set(root, event.target);
});

function setTvMode(active) {
    document.body.classList.toggle('tv-mode', active);
    tvButton.setAttribute('aria-pressed', String(active));
    tvButton.textContent = active ? 'Salir de modo TV' : 'Modo TV';
}

function candidates(root) {
    return Array.from(root.querySelectorAll(focusable)).filter(element =>
        element.tabIndex >= 0 && !element.closest('[hidden], [inert]') &&
        element.getClientRects().length && getComputedStyle(element).visibility === 'visible'
    );
}

function activeScope() {
    return scopes.slice().reverse().find(element => !element.closest('[hidden]')) || document.body;
}

function syncFocus() {
    const next = activeScope();
    if (next === scope) return;
    const current = document.activeElement;
    if (scope && scope.contains(current) && current !== document.body) previousFocus.set(scope, current);
    scope = next;
    if (!document.body.classList.contains('tv-mode')) return;
    const visible = candidates(scope);
    const saved = previousFocus.get(scope);
    const first = scope.matches('[role="dialog"]') ? visible[0] : scope.querySelector('.sidebar__type.is-active');
    const target = visible.includes(saved) ? saved : visible.includes(first) ? first : visible[0];
    if (target) target.focus();
}

const tvSetting = document.getElementById('settings-tv');
try {
    const mode = localStorage.getItem('quilla-tv-mode');
    if (mode === 'on' || mode === 'off') tvSetting.value = mode;
} catch {}
function applyTvSetting(mode) {
    tvSetting.value = mode;
    setTvMode(mode === 'on' || (mode === 'auto' && isTelevision));
    try { localStorage.setItem('quilla-tv-mode', mode); } catch {}
}
setTvMode(tvSetting.value === 'on' || (tvSetting.value === 'auto' && isTelevision));
tvSetting.addEventListener('change', () => applyTvSetting(tvSetting.value));
tvButton.addEventListener('click', () => applyTvSetting(document.body.classList.contains('tv-mode') ? 'off' : 'on'));
scopes.forEach(element => new MutationObserver(syncFocus).observe(element, {
    attributes: true, attributeFilter: ['hidden']
}));
syncFocus();

document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const remoteKeys = { 166: 'BrowserBack' };
    const key = event.key && event.key !== 'Unidentified' ? event.key : remoteKeys[event.keyCode] || arrowCodes[event.keyCode];
    const direction = directions[key] || directions[arrowCodes[event.keyCode]];
    const current = document.activeElement;
    const editing = current.matches('input,textarea,select,video,[contenteditable]');
    const root = activeScope();
    const isBack = key === 'Escape' || key === 'BrowserBack' || key === 'GoBack' ||
        [4, 461, 10009].includes(event.keyCode);
    if (document.fullscreenElement) return;
    if (isBack && root.matches('[role="dialog"]')) {
        const menu = root.querySelector('#player-quick-toggle[aria-expanded="true"]');
        const episodes = root.querySelector('#player-episode-toggle[aria-expanded="true"]');
        const close = root.querySelector('#player-close, #series-modal-close');
        if (menu || episodes || close) {
            event.preventDefault();
            event.stopImmediatePropagation();
            (menu || episodes || close).click();
        }
        return;
    }
    if (!document.body.classList.contains('tv-mode')) {
        if (tvSetting.value === 'off' || !direction || editing || !matchMedia('(hover: none) and (pointer: coarse)').matches ||
            innerWidth < 850 || innerWidth < innerHeight) return;
        setTvMode(true);
    }
    if (root.id === 'player-overlay') {
        const shortcut = {
            ChannelUp: 'player-channel-next', ChannelDown: 'player-channel-prev',
            MediaRewind: 'player-backward', MediaFastForward: 'player-forward'
        }[key];
        const control = shortcut && document.getElementById(shortcut);
        if (control && !control.hidden && !control.disabled) {
            event.preventDefault();
            control.click();
            return;
        }
    }
    if ((key === 'MediaPlayPause' || event.keyCode === 179) && root.id === 'player-overlay') {
        event.preventDefault();
        const video = document.getElementById('video-player');
        if (video.paused) video.play().catch(() => {});
        else video.pause();
        return;
    }
    if (!direction || (editing && (current.matches('select,video,input[type="range"]') || direction[0]))) return;
    const visible = candidates(root);
    if (!visible.includes(current)) {
        if (visible.length) { event.preventDefault(); visible[0].focus(); }
        return;
    }
    const [dx, dy] = direction;
    const start = current.getBoundingClientRect();
    let nearest = null;
    let best = Infinity;
    for (const element of visible) {
        if (element === current) continue;
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2 - start.left - start.width / 2;
        const y = rect.top + rect.height / 2 - start.top - start.height / 2;
        const forward = x * dx + y * dy;
        const side = Math.abs(x * dy - y * dx);
        const score = forward + side * 3;
        if (forward > 1 && score < best) { nearest = element; best = score; }
    }
    if (nearest) { event.preventDefault(); nearest.focus(); }
}, true);