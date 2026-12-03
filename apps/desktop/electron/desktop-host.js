import {app, BrowserWindow, dialog, globalShortcut, ipcMain, screen, shell} from 'electron';
import {mkdirSync, appendFileSync, readFileSync, statSync, renameSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DesktopState, fitBounds, isOrbPlacement, snapBounds} from './desktop-state.js';
import {placeOrb} from './placement.js';
import {createLoginItemHost} from './login-item-host.js';
import {lowerOwnDesktopWindow} from './native-desktop-component.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
export function createDesktopHost({onOrbPlacementChanged} = {}) {
  const loginItem=createLoginItemHost({app});
  const state = new DesktopState(path.join(app.getPath('userData'), 'desktop-state.json'));
  const logFile = path.join(app.getPath('userData'), 'logs', 'desktop.log');
  const windows = new Map();
  const lowering = new Map();
  let settingsWindow;
  let recoveryPrompt = false;
  async function recover(win, mode) {
    if (mode !== 'desktop-settings') { openSettings(); return; }
    if (recoveryPrompt || win.isDestroyed()) return;
    recoveryPrompt = true;
    try {
      const {response} = await dialog.showMessageBox({type: 'warning', title: 'Synstar', message: '桌面设置未响应或已中断 / Desktop settings interrupted', detail: '重新加载会丢失未保存的设置。Reload discards unsaved settings.', buttons: ['重新加载 / Reload', '取消 / Cancel'], defaultId: 1, cancelId: 1});
      if (response === 0 && !win.isDestroyed()) win.webContents.reload();
    } finally { recoveryPrompt = false; }
  }
  const accelerator = 'CommandOrControl+Shift+Space';
  function shortcut(enabled) {
    if (enabled && !globalShortcut.isRegistered(accelerator) && !globalShortcut.register(accelerator, () => {
      const target = [...windows.values()].find(item => item.mode === 'orb');
      if (target) { target.win.show(); target.win.focus(); } else openSettings();
    })) throw Error('Ctrl+Shift+Space is already used by another application');
    if (!enabled) globalShortcut.unregister(accelerator);
  }
  app.on('will-quit', () => globalShortcut.unregister(accelerator));
  function log(event, mode, detail = '') {
    try {
      mkdirSync(path.dirname(logFile), {recursive: true});
      if (statSync(logFile, {throwIfNoEntry: false})?.size > 256 * 1024) renameSync(logFile, logFile + '.previous');
      // Only host-owned event labels and allowlisted diagnostic fields; never page messages or task text.
      appendFileSync(logFile, JSON.stringify({time: new Date().toISOString(), event, window: mode, detail}) + '\n');
    } catch { /* Diagnostics must not take down desktop windows. */ }
  }
  function logAgentArtsFailure(receipt) {
    // Read own data once: diagnostics must not invoke external accessors or
    // substitute a private value between validation and serialization.
    const data=(target,key)=>{try {return target&&typeof target==='object'
      ?Object.getOwnPropertyDescriptor(target,key)?.value:undefined;}catch{return undefined;}};
    const stages = new Set(['authorization', 'catalog_guard', 'export_guard', 'transport',
      'http_response', 'response_body', 'response_schema', 'application_schema']);
    const codes = new Set(['INVALID_ARGUMENT', 'UNSUPPORTED_CAPABILITY', 'UNAUTHORIZED',
      'EXTERNAL_FAILURE', 'CANCELLED', 'TIMEOUT', 'RATE_LIMITED']);
    const stage=data(receipt,'stage'),code=data(receipt,'code');
    if (!stages.has(stage) || !codes.has(code)) return;
    const detail = {stage,code};
    const requestId=data(receipt,'requestId'),httpStatus=data(receipt,'httpStatus'),contentType=data(receipt,'contentType');
    const resultUnknown=data(receipt,'resultUnknown'),transportPhase=data(receipt,'transportPhase');
    if(typeof resultUnknown==='boolean')detail.resultUnknown=resultUnknown;
    if(['wss_upgrade','wss_connect','wss_ready','wss_invoke'].includes(transportPhase))detail.transportPhase=transportPhase;
    const closeCode=data(receipt,'closeCode'),closeReason=data(receipt,'closeReason'),socketErrorCode=data(receipt,'socketErrorCode');
    if(Number.isInteger(closeCode)&&closeCode>=1000&&closeCode<=4999)detail.closeCode=closeCode;
    if(['normal','going_away','protocol_error','abnormal','server_error','other'].includes(closeReason))detail.closeReason=closeReason;
    if(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','EPIPE',
      'CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(socketErrorCode))detail.socketErrorCode=socketErrorCode;
    if (typeof requestId === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) detail.requestId=requestId;
    if (Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) detail.httpStatus=httpStatus;
    if (['json', 'sse', 'missing', 'other'].includes(contentType)) detail.contentType=contentType;
    const terminalEvents=data(receipt,'terminalEvents'),taskEnd=data(terminalEvents,'taskEnd'),end=data(terminalEvents,'end');
    if (typeof taskEnd === 'boolean' && typeof end === 'boolean') detail.terminalEvents={taskEnd,end};
    const schemaCategory=data(receipt,'schemaCategory');
    if (['body_limit', 'body_shape', 'utf8', 'content_type', 'event_order', 'event_shape',
      'provider_failure', 'no_text', 'json_shape', 'application_json',
      'application_contract', 'other'].includes(schemaCategory)) detail.schemaCategory=schemaCategory;
    if (detail.schemaCategory === 'provider_failure') {
      const providerFailureField=data(receipt,'providerFailureField'),providerFailureToken=data(receipt,'providerFailureToken');
      const providerErrorCode=data(receipt,'providerErrorCode');
      if (['event', 'type', 'status', 'data.event', 'data.type', 'data.status']
        .includes(providerFailureField)) detail.providerFailureField=providerFailureField;
      if (['error', 'failed', 'failure'].includes(providerFailureToken)) detail.providerFailureToken=providerFailureToken;
      if (typeof providerErrorCode === 'string'
        && /^[A-Z][A-Z0-9_]{1,31}\.[0-9]{3,8}$/.test(providerErrorCode)) detail.providerErrorCode=providerErrorCode;
    }
    log('agentarts-failure', 'runtime', JSON.stringify(detail));
  }
  function area(bounds) { return screen.getDisplayMatching(bounds).workArea; }
  function restore(mode, fallback) {
    const saved = state.value.windows[mode];
    if (!saved) return fallback;
    const bounds = mode === 'orb' ? {...saved, width: fallback.width, height: fallback.height} : saved;
    return fitBounds(bounds, area(bounds));
  }
  function applyAlwaysOnTop(win) {
    // Electron's Windows "floating" level reinserts the HWND after the
    // taskbar on activation. This may demote it to the ordinary z-order.
    const level = process.platform === 'win32' ? 'pop-up-menu' : 'floating';
    win.setAlwaysOnTop(state.value.settings.alwaysOnTop, level);
  }
  async function lowerWhenIdle(win, mode) {
    if (process.platform !== 'win32' || state.value.settings.orbPlacement !== 'bottom'
      || win.isDestroyed() || !win.isVisible() || (mode === 'panel' && win.isFocused())) return;
    if (lowering.has(win)) return lowering.get(win).request;
    const controller = new AbortController();
    const request = lowerOwnDesktopWindow(win, {electronDir: dir, packaged: app.isPackaged,
      resourcesPath: process.resourcesPath, signal: controller.signal}).then(() => {
      // The native command can finish after a user reopens the panel. Restore
      // its stacking order only while it still owns focus; moveTop does not activate it.
      if (mode === 'panel' && state.value.settings.orbPlacement === 'bottom' &&
          !win.isDestroyed() && win.isVisible() && win.isFocused()) win.moveTop();
    }).finally(() => lowering.delete(win));
    lowering.set(win, {controller, request});
    return request;
  }
  async function cancelLowering() {
    const pending = [...lowering.values()];
    for (const {controller} of pending) controller.abort();
    await Promise.allSettled(pending.map(({request}) => request));
  }
  function attach(win, mode, {remember = true} = {}) {
    const contentsId = win.webContents.id;
    windows.set(contentsId, {win, mode});
    const publishWindowState = () => {
      if (['admin','workspace'].includes(mode) && !win.isDestroyed()) {
        win.webContents.send('desktop:window-state', {maximized:win.isMaximized()});
      }
    };
    win.on('maximize', publishWindowState);
    win.on('unmaximize', publishWindowState);
    win.on('restore', publishWindowState);
    let saveTimer;
    const save = () => {
      if (!remember || mode === 'panel' || win.isDestroyed() || win.isMinimized()
        || (mode === 'orb' && state.value.settings.orbPlacement === 'right')) return;
      try { state.remember(mode, win.getNormalBounds()); } catch { log('settings-write-failed', mode); }
    };
    const changed = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 200); };
    win.on('move', changed);
    win.on('resize', changed);
    win.on('close', save);
    win.on('closed', () => { clearTimeout(saveTimer); lowering.get(win)?.controller.abort(); windows.delete(contentsId); });
    win.webContents.on('did-finish-load', () => {
      const fontScale = state.value.settings.fontScale;
      if (!['orb', 'panel'].includes(mode) && win.webContents.getZoomFactor() !== fontScale) {
        win.webContents.setZoomFactor(fontScale);
      }
      log('loaded', mode);
      publishWindowState();
    });
    win.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => { if (mainFrame) log('load-failed', mode, String(code)); });
    win.webContents.on('render-process-gone', (_event, details) => {
      log('renderer-gone', mode, details.reason);
      // Recovery stays explicit: never reload a form behind the user's back.
      void recover(win, mode);
    });
    win.on('unresponsive', () => { log('unresponsive', mode); void recover(win, mode); });
    if (mode === 'orb' || mode === 'panel') {
      applyAlwaysOnTop(win);
      const lower = () => { void lowerWhenIdle(win, mode).catch(() => {
        if (state.value.settings.orbPlacement === 'bottom' && !win.isDestroyed()) log('orb-placement-lower-failed', mode);
      }); };
      win.on('blur', lower);
      if (mode === 'orb') win.on('show', lower);
    }
    log('created', mode);
  }
  function openSettings() {
    if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.restore(); settingsWindow.show(); settingsWindow.focus(); return; }
    const display = screen.getPrimaryDisplay().workArea;
    settingsWindow = new BrowserWindow({...restore('desktop-settings', {width: Math.min(780, display.width), height: Math.min(700, display.height)}), title: 'Synstar · 桌面设置', autoHideMenuBar: true, roundedCorners: true,
      webPreferences: {preload: path.join(dir, 'desktop-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false}});
    attach(settingsWindow, 'desktop-settings');
    settingsWindow.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    settingsWindow.webContents.on('will-navigate', event => event.preventDefault());
    settingsWindow.loadFile(path.join(dir, '../src/desktop-settings/index.html'));
  }
  ipcMain.handle('desktop-local', async (event, name, payload) => {
    const owner = windows.get(event.sender.id);
    if (!owner || event.senderFrame !== owner.win.webContents.mainFrame) throw Error('Untrusted desktop sender');
    if (name === 'open') { openSettings(); return; }
    if (name === 'preferences') return {settings: state.value.settings, locale: app.getLocale()};
    if (name === 'window-state') {
      if (!['admin','workspace'].includes(owner.mode)) throw Error('Window controls unavailable for this window');
      return {maximized:owner.win.isMaximized()};
    }
    if (name === 'renderer-error') { log('renderer-error', owner.mode, ['error','unhandledrejection'].includes(payload) ? payload : 'unknown'); return; }
    if (owner.mode !== 'desktop-settings') throw Error('Desktop settings window required');
    if (name === 'read') {
      let logs = '';
      try { logs = readFileSync(logFile, 'utf8').split('\n').slice(-80).join('\n'); } catch {}
      return {settings: state.value.settings, locale: app.getLocale(), version: app.getVersion(), electron: process.versions.electron, platform: process.platform, arch: process.arch,
        displays: screen.getAllDisplays().map(display => ({width: display.workArea.width, height: display.workArea.height, scale: display.scaleFactor})),
        windows: [...windows.values()].filter(item => item.mode !== 'desktop-settings').map(({win, mode}) => ({id: win.webContents.id, mode, visible: win.isVisible()})), logs};
    }
    if (name === 'save') {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Error('Invalid desktop settings');
      if (Object.hasOwn(payload, 'orbPlacement') && !isOrbPlacement(payload.orbPlacement)) throw Error('悬浮球位置无效');
      const before = {...state.value.settings};
      const requestedPlacement = payload.orbPlacement ?? (typeof payload.alwaysOnTop === 'boolean'
        ? (payload.alwaysOnTop ? 'top' : 'bottom') : before.orbPlacement);
      const floatingWindows = [...windows.values()].filter(({mode}) => mode === 'orb' || mode === 'panel');
      const orb = floatingWindows.find(({mode}) => mode === 'orb')?.win;
      if (before.orbPlacement !== 'right' && requestedPlacement === 'right' && orb && !orb.isDestroyed()) {
        state.remember('orb', orb.getContentBounds());
      }
      const settings = state.update(payload);
      try {
        shortcut(settings.shortcut);
        if (settings.orbPlacement !== before.orbPlacement) {
          await cancelLowering();
          for (const {win, mode} of floatingWindows) {
            if (win.isDestroyed()) continue;
            applyAlwaysOnTop(win);
            await lowerWhenIdle(win, mode);
          }
          onOrbPlacementChanged?.(before.orbPlacement);
        }
      } catch (error) {
        state.update(before);
        shortcut(before.shortcut);
        for (const {win} of floatingWindows) if (!win.isDestroyed()) applyAlwaysOnTop(win);
        throw error;
      }
      for (const {win, mode} of windows.values()) {
        if (!['orb', 'panel'].includes(mode) && win.webContents.getZoomFactor() !== settings.fontScale) win.webContents.setZoomFactor(settings.fontScale);
        if (mode === 'admin' || mode === 'workspace') win.webContents.send('desktop:preferences', {settings, locale:app.getLocale()});
      }
      log('settings-saved', 'desktop-settings');
      return settings;
    }
    if (name === 'logs') return shell.openPath(path.dirname(logFile));
    if (name === 'window') {
      const target = windows.get(payload?.id);
      if (!target || !['show', 'reload', 'minimize', 'maximize'].includes(payload?.action)) throw Error('Unknown desktop window action');
      if (payload.action === 'reload') { target.win.webContents.reload(); log('manual-reload', target.mode); }
      if (payload.action === 'show') { target.win.restore(); target.win.show(); target.win.focus(); }
      if (payload.action === 'minimize') target.win.minimize();
      if (payload.action === 'maximize' && !['orb', 'panel'].includes(target.mode)) { if (target.win.isMaximized()) target.win.unmaximize(); else target.win.maximize(); }
      return;
    }
    throw Error('Unknown desktop action');
  });
  function reposition() {
    for (const {win, mode} of windows.values()) {
      if (mode === 'orb' || mode === 'panel' || win.isDestroyed() || win.isMaximized()) continue;
      const current = win.getNormalBounds();
      win.setBounds(fitBounds(current, area(current)));
    }
  }
  screen.on('display-removed', reposition);
  screen.on('display-metrics-changed', reposition);
  try { shortcut(state.value.settings.shortcut); } catch { state.update({shortcut:false}); log('shortcut-unavailable','desktop-settings'); }
  function updateAppearance(patch) {
    const settings = state.update({theme: patch.theme, calm: patch.calm === true});
    for (const {win} of windows.values()) {
      if (!win.isDestroyed()) win.webContents.send('desktop:preferences', {settings, locale: app.getLocale()});
    }
    log('appearance-saved', 'admin');
    return settings;
  }
  return {attach, restore, openSettings, updateAppearance, logAgentArtsFailure,
    logBrowserDiagnostic({action,stage,code,reason,httpStatus}){
      if(!['open','preview','back','forward','reload','click','type','select','press','scroll','close','present','worker_open'].includes(action))return;
      if(!['resolve','start','action','navigate','document_response','document_content','observation','preview','preview_controls','preview_history','preview_frame','preflight','read','execute'].includes(stage))return;
      const detail={action,stage,code:/^(?:INVALID_ARGUMENT|UNSUPPORTED_CAPABILITY|NOT_FOUND|PROTOCOL_MISMATCH|UNAUTHORIZED|REVISION_CONFLICT|CANCELLED|TIMEOUT|EXTERNAL_FAILURE|RESULT_UNKNOWN|ENOENT|EACCES|EPERM|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT)$/.test(code)?code:'EXTERNAL_FAILURE'};
      if(/^(?:ERR_(?:INVALID_AUTH_CREDENTIALS|PROXY_AUTH_REQUESTED|NAME_NOT_RESOLVED|CERT_[A-Z_]{1,28}|CONNECTION_(?:RESET|REFUSED|CLOSED|TIMED_OUT|ABORTED|FAILED)|TUNNEL_CONNECTION_FAILED|PROXY_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|ABORTED|BLOCKED_BY_CLIENT|TIMED_OUT|HTTP2_PROTOCOL_ERROR|FAILED|NETWORK_CHANGED|EMPTY_RESPONSE)|DOCUMENT_CHANGED|TARGET_CLOSED|FONTS_PENDING|DEADLINE|CAPTURE_FAILED|DRIVER_PROTOCOL|PAGE_REFERENCE|PAGE_TYPE)$/.test(reason))detail.reason=reason;
      if(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599)detail.httpStatus=httpStatus;
      log('browser-workspace-failure','workspace',JSON.stringify(detail));
    },
    configureShadowPreview(enabled) { return state.update({shadowPreview: enabled}).shadowPreview; },
    loginItemSnapshot:loginItem.snapshot,readLoginItem:loginItem.read,configureLoginItem:loginItem.configure,
    hasSavedBounds: mode => Boolean(state.value.windows[mode]),
    logVoicePlayback(phase) {
      if (['dispatched','decoding','resuming','started','completed','stopped','error','release_failed'].includes(phase)) {
        log('voice-playback', 'panel', phase);
      }
    },
    get settings() { return state.value.settings; },
    get userNamespace() { return state.ensureHostUserNamespace(); },
    snap(win) {
      if (!state.value.settings.snap) return;
      const isOrb = windows.get(win.webContents.id)?.mode === 'orb';
      if (isOrb && state.value.settings.orbPlacement === 'right') return;
      const current = isOrb ? win.getContentBounds() : win.getBounds();
      const bounds = snapBounds(current, area(current));
      if (isOrb) placeOrb(win, bounds); else win.setPosition(bounds.x, bounds.y);
    },
  };
}
