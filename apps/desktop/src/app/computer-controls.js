const safeReason = (value, fallback) => typeof value === 'string' && value.trim() ? value
  .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu, '[凭据已遮蔽]')
  .replace(/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]+/giu, '$1[凭据已遮蔽]')
  .replace(/\bsk-[\w-]{8,}/gu, '[凭据已遮蔽]')
  .replace(/(?:\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|token|authorization|password|secret|cookie|set-cookie)|("?(?:密钥|密码|令牌)"?))(["']?\s*[:=：]\s*)(?!\[(?:凭据|正文|路径)已遮蔽\](?=[\s,&;，；}\]]|$))(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,&;，；]+)/giu, (_all, key, chinese, separator) => `${key ?? chinese}${separator}[凭据已遮蔽]`)
  .replace(/(?:\b((?:response[ _-]?|request[ _-]?|email[ _-]?)?body|content|text|prompt|stdout|stderr|html|page[_-]?text|window[_-]?text)|((?:邮件)?正文))(["']?\s*[:=：]\s*)(?!\[(?:凭据|正文|路径)已遮蔽\](?=[\s,&;，；}\]]|$))(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s;；][^;；\r\n]*)/giu, (_all, key, chinese, separator) => `${key ?? chinese}${separator}[正文已遮蔽]`)
  .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu, '$1[凭据已遮蔽]@')
  .replace(/\bfile:\/\/[^\s"'<>，；。！？,;)\]}]+/giu, '[路径已遮蔽]')
  .replace(/(["'])(?:[A-Za-z]:[\\/]|\\\\|\/)[^\r\n]*?\1/gu, '[路径已遮蔽]')
  .replace(/\b[A-Za-z]:[\\/][^\s"'<>，；。！？,;)\]}]+/gu, '[路径已遮蔽]')
  .replace(/\\\\[^\s\\]+\\[^\s"'<>，；。！？,;)\]}]+/gu, '[路径已遮蔽]')
  .replace(/(?<![:/\w])\/(?:[^/\s"'<>，；。！？,;)\]}]+\/)*[^/\s"'<>，；。！？,;)\]}]+/gu, '[路径已遮蔽]') : fallback;
/** Only Main's bounded, sanitized computer action diagnostic bypasses generic classification. */
export function readComputerControlDiagnostic(value, action) {
  if(typeof action!=='string'||!action.startsWith('computer.control.')||!value||typeof value!=='object'
    ||value.kind!=='computer-control'||value.stage!==action||typeof value.code!=='string'
    ||!/^[A-Z][A-Z0-9_]{0,63}$/.test(value.code)||typeof value.message!=='string'
    ||!value.message.trim()||value.message.length>8192)return;
  return {code:value.code,stage:value.stage,message:safeReason(value.message,'电脑操作失败')};
}

function formatFailure(cause) {
  const code = typeof cause?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(cause.code) ? cause.code : 'EXTERNAL_FAILURE';
  const stage = typeof cause?.stage === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(cause.stage) ? cause.stage : 'computer.control.configure';
  return `[${code} · ${stage}] ${safeReason(cause?.message, '保存设置失败')}`;
}

export function mountComputerControls(root, invoke) {
  const document = root.ownerDocument;
  const section = document.createElement('section');
  section.className = 'sheet';
  section.innerHTML = `<h2>本机权限</h2>
    <label class="computer-control-toggle"><input type="checkbox" name="enabled" disabled>允许工人操作本机</label>
    <label class="computer-control-toggle"><input type="checkbox" name="allowObservationExport" disabled>允许任务模型读取目标窗口内容</label>
    <p role="status" aria-live="polite" hidden></p>`;
  root.append(section);
  const enabled = section.querySelector('[name="enabled"]');
  const observation = section.querySelector('[name="allowObservationExport"]');
  const status = section.querySelector('[role="status"]');
  let state, pending = false, closed = false, error = '';
  function render(next) {
    if (closed) return;
    state = next;
    const ready = Number.isSafeInteger(state?.preferenceRevision);
    enabled.checked = state?.enabled === true;
    observation.checked = state?.observationPreference === true;
    enabled.disabled = !ready || pending;
    observation.disabled = !ready || !enabled.checked || pending;
    section.setAttribute('aria-busy',String(pending));
    const failure = enabled.checked && state?.failure;
    status.textContent = error || (failure ? formatFailure(failure) : '');
    status.hidden = !status.textContent;
  }
  async function change(event) {
    const field = event.target;
    if ((field !== enabled && field !== observation) || field.disabled || pending) return;
    const key = field === enabled ? 'enabled' : 'allowObservationExport';
    const payload = {expectedRevision:state.preferenceRevision, [key]:field.checked};
    pending = true;
    error = '';
    render(state);
    try {
      const result = await invoke('computer.control.configure',payload);
      if (closed) return;
      if (result?.computerControl?.preferenceRevision >= state.preferenceRevision) state = result.computerControl;
    } catch (cause) {
      if (!closed) error = formatFailure(cause);
    } finally {
      pending = false;
      render(state);
    }
  }
  section.addEventListener('change',change);
  return {render,show(visible){section.hidden = !visible;},dispose(){closed = true; section.removeEventListener('change',change);}};
}

export function mountBrowserConnections(root, invoke) {
  const section = root.ownerDocument.createElement('section');
  section.className = 'sheet';
  section.innerHTML = `<h2>浏览器连接</h2>
    <p data-managed role="status"></p><button type="button" class="btn" data-open-browser>打开内置浏览器</button>
    <p data-connected role="status"></p><button type="button" class="btn" data-probe-extension>检测现有浏览器扩展</button>`;
  root.append(section);
  const open = section.querySelector('[data-open-browser]');
  const probe = section.querySelector('[data-probe-extension]');
  const managed = section.querySelector('[data-managed]');
  const connected = section.querySelector('[data-connected]');
  let state, pending = false, closed = false, error = '', openError = '', revision = 0;
  function paint() {
    const browser = state?.browser;
    managed.textContent = openError || '内置受控浏览器 · ' + (browser?.available ? '已就绪' : safeReason(browser?.reason, '尚未就绪'));
    const link = browser?.connected;
    connected.textContent = error || (link?.extension?.connected || link?.extension?.available || link?.available
      ? '现有浏览器扩展已连通' : safeReason(link?.guide || link?.extension?.guide || link?.reason, '等待检测现有浏览器扩展'));
    probe.disabled = !state?.enabled || pending;
  }
  open.onclick = async () => {
    if (closed || open.disabled) return;
    open.disabled = true;
    openError = '';
    paint();
    try { await invoke('browser.workspace.open'); }
    catch (cause) { openError = safeReason(cause?.message, '内置浏览器打开失败'); }
    finally {
      if (!closed) { open.disabled = false; paint(); }
    }
  };
  probe.onclick = async () => {
    if (probe.disabled || closed) return;
    const before = revision;
    pending = true;
    error = '';
    paint();
    try {
      const result = await invoke('computer.control.probeConnectedBrowser', {});
      if (!closed && revision === before && result?.computerControl) state = result.computerControl;
    } catch (cause) {
      error = safeReason(cause?.message, '扩展检测失败');
    } finally {
      pending = false;
      if (!closed) paint();
    }
  };
  return {render(value){if (!closed) {state = value; revision++; paint();}},
    show(visible){section.hidden = !visible;}, dispose(){closed = true; open.onclick = null; probe.onclick = null;}};
}

export function mountDesktopEngineControls(root, invoke) {
  const section = root.ownerDocument.createElement('section');
  section.className = 'sheet computer-engines-sheet';
  section.setAttribute('aria-label', '电脑操控引擎');
  section.innerHTML = `<div class="ce-head">
      <div><h2>电脑操控引擎</h2><p class="muted" data-ce-summary>Windows 原生 UIA 与开源 Skydive（DeskDive）视觉操控共享同一套权限与急停租约。</p></div>
      <div class="ce-head-actions"><span class="ce-badge" data-ce-overall data-tone="off">未连接</span><button type="button" class="btn btn-sm btn-danger" data-ce-stop disabled>急停所有操控</button></div>
    </div>
    <div class="ce-grid">
      <article class="ce-card" data-ce-native>
        <div class="ce-card-head"><strong>Windows 原生桌面</strong><span class="ce-dot" data-ce-native-dot data-tone="off"></span></div>
        <p class="ce-meta" data-ce-native-status role="status">等待连接…</p>
        <div class="ce-tags"><span>应用启动</span><span>UIA 控件树</span><span>精准输入</span><span>局部截图</span></div>
        <div class="ce-actions"><button type="button" class="btn btn-sm" data-ce-prepare-native disabled>准备原生组件</button></div>
      </article>
      <article class="ce-card" data-ce-skydive>
        <div class="ce-card-head"><strong>Skydive 视觉引擎 · DeskDive</strong><span class="ce-dot" data-ce-skydive-dot data-tone="off"></span></div>
        <p class="ce-meta" data-ce-skydive-status role="status">等待连接…</p>
        <div class="ce-tags"><span>无 HUD 截屏</span><span>穿透屏幕标注</span><span>物理接管急停</span><span>stdio MCP</span></div>
        <div class="ce-actions">
          <button type="button" class="btn btn-sm" data-ce-prepare-skydive disabled>准备 / 启动 DeskDive</button>
          <button type="button" class="btn btn-sm" data-ce-test-overlay disabled>测试屏幕标注</button>
        </div>
      </article>
    </div>
    <p class="ce-feedback" data-ce-feedback role="status" aria-live="polite" hidden></p>`;
  root.append(section);

  const overall = section.querySelector('[data-ce-overall]');
  const stopBtn = section.querySelector('[data-ce-stop]');
  const nativeDot = section.querySelector('[data-ce-native-dot]');
  const nativeStatus = section.querySelector('[data-ce-native-status]');
  const prepareNativeBtn = section.querySelector('[data-ce-prepare-native]');
  const skydiveDot = section.querySelector('[data-ce-skydive-dot]');
  const skydiveStatus = section.querySelector('[data-ce-skydive-status]');
  const prepareSkydiveBtn = section.querySelector('[data-ce-prepare-skydive]');
  const testOverlayBtn = section.querySelector('[data-ce-test-overlay]');
  const feedback = section.querySelector('[data-ce-feedback]');

  let state, pending = false, closed = false, notice = '', revision = 0;

  function toneFor(ready, blocked, preparing) {
    if (blocked) return 'danger';
    if (ready) return 'ok';
    if (preparing) return 'warn';
    return 'off';
  }

  function paint() {
    const enabled = state?.enabled === true;
    const blocked = state?.state === 'blocked' || state?.input?.writeBlocked === true;
    const preparing = state?.state === 'preparing';
    const nativeReady = enabled && state?.providerAvailable === true;
    const skydive = state?.skydive;
    const skydiveVersion = skydive?.upstream?.version ? `v${skydive.upstream.version}` : 'v0.4.1';
    const skydiveBlocked = skydive?.state === 'blocked';
    const skydiveReady = enabled && skydive?.providerAvailable === true;

    const anyReady = nativeReady || skydiveReady;
    overall.textContent = !state ? '等待连接' : blocked ? '待核实（已封锁）' : !enabled ? '已停用' : anyReady ? '已就绪' : preparing ? '准备中' : '待准备';
    overall.dataset.tone = toneFor(anyReady, blocked, preparing);

    nativeDot.dataset.tone = toneFor(nativeReady, state?.state === 'blocked', preparing);
    nativeStatus.textContent = !state ? '等待 Runtime 连接'
      : nativeReady ? `WindowsHost.Desktop · 已就绪${state?.observationExportAllowed ? '（允许观察导出）' : '（仅本地观察）'}`
      : safeReason(state?.reason, '原生组件尚未就绪');

    skydiveDot.dataset.tone = toneFor(skydiveReady, skydiveBlocked, false);
    skydiveStatus.textContent = !skydive ? `DeskDive ${skydiveVersion} · 尚未装配`
      : skydiveReady ? `DeskDive ${skydiveVersion} · 已就绪（支持无 HUD 截屏与屏幕穿透标注）`
      : safeReason(skydive?.reason, `DeskDive ${skydiveVersion} · 尚未启动`);

    stopBtn.disabled = pending || !state || (!enabled && !anyReady);
    prepareNativeBtn.disabled = pending || !enabled || preparing || state?.state === 'blocked';
    prepareSkydiveBtn.disabled = pending || !enabled || skydiveBlocked;
    prepareSkydiveBtn.textContent = skydiveReady ? '重新连接 DeskDive' : '准备 / 启动 DeskDive';
    testOverlayBtn.disabled = pending || !skydiveReady;
    section.setAttribute('aria-busy', String(pending));

    feedback.textContent = notice;
    feedback.hidden = !notice;
  }

  async function runAction(actionName, busyMessage, successFormatter) {
    if (pending || closed) return;
    const before = revision;
    pending = true;
    notice = busyMessage;
    paint();
    try {
      const result = await invoke(actionName, {});
      if (closed) return;
      if (revision === before && result?.computerControl) state = result.computerControl;
      notice = successFormatter(result);
    } catch (cause) {
      if (!closed) notice = formatFailure({code: cause?.code, message: cause?.message, stage: cause?.stage || actionName});
    } finally {
      pending = false;
      if (!closed) paint();
    }
  }

  prepareNativeBtn.onclick = () => runAction(
    'computer.control.prepare',
    '正在准备 Windows 原生桌面组件…',
    res => res?.computerControl?.providerAvailable ? 'Windows 原生桌面组件已就绪。' : safeReason(res?.computerControl?.reason, '原生组件状态已更新。'),
  );
  prepareSkydiveBtn.onclick = () => runAction(
    'computer.control.prepareDeskDive',
    '正在校验并启动 DeskDive（开源 Skydive 引擎）…',
    res => res?.computerControl?.skydive?.providerAvailable ? 'DeskDive（开源 Skydive 引擎）已启动就绪。' : safeReason(res?.computerControl?.skydive?.reason, 'DeskDive 状态已更新。'),
  );
  testOverlayBtn.onclick = () => runAction(
    'computer.control.testDeskDiveOverlay',
    '正在屏幕顶部绘制 1 秒穿透标注自检…',
    res => res?.overlayTest?.ok ? `屏幕穿透标注自检通过（DeskDive v${res.overlayTest.version} · ${res.overlayTest.sessionState}）。` : '屏幕标注自检已完成。',
  );
  stopBtn.onclick = () => runAction(
    'computer.control.stop',
    '正在急停所有电脑操控进程…',
    () => '已停止 Windows 原生桌面、DeskDive 与受控浏览器输入。',
  );

  paint();
  return {
    render(value) { if (!closed) { state = value; revision++; paint(); } },
    show(visible) { section.hidden = !visible; },
    dispose() {
      closed = true;
      prepareNativeBtn.onclick = null;
      prepareSkydiveBtn.onclick = null;
      testOverlayBtn.onclick = null;
      stopBtn.onclick = null;
    },
  };
}
