const state = { overview: null, diagnostic: null, devices: [], devicesLoaded: false, topology: null, page: 'overview' };
const $ = (id) => document.getElementById(id);

function toast(message, ms = 3600) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), ms);
}

async function api(path, options = {}, retried = false) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = sessionStorage.getItem('meshops_token');
  if (token) headers['X-MeshOps-Token'] = token;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !retried) {
    const entered = window.prompt('This MeshOps agent requires its access token. Enter the token configured in the agent .env file:');
    if (entered) {
      sessionStorage.setItem('meshops_token', entered.trim());
      return api(path, options, true);
    }
  }
  if (!response.ok) throw new Error(data.detail || `Request failed (${response.status})`);
  return data;
}

function go(page) {
  state.page = page;
  document.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === `page-${page}`));
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));
  $('page-crumb').textContent = ({ overview: 'Overview', diagnostics: 'Diagnostics', devices: 'Device inspector', topology: 'Network topology', events: 'Alerts & events', unifi: 'UniFi integration', audit: 'Activity log' })[page] || page;
  if (page === 'devices' && !state.devicesLoaded) loadLatestDevices();
  if (page === 'unifi') loadUniFiStatus();
  if (page === 'audit') loadAudit();
  if (page === 'events') loadEvents();
  if (page === 'topology' && !state.topology) loadExistingTopology();
}

document.querySelectorAll('[data-page]').forEach(el => el.addEventListener('click', () => go(el.dataset.page)));
document.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => go(el.dataset.go)));

function valueOrDash(value, suffix = '') { return value === null || value === undefined || value === '' ? '—' : `${value}${suffix}`; }
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadOverview() {
  const data = await api('/api/overview');
  state.overview = data;
  $('network-name').textContent = data.network || 'Private network detected';
  $('network-subtitle').textContent = `${data.hostname} · ${data.os} · ${data.architecture}`;
  $('overview-ip').textContent = valueOrDash(data.ipv4);
  $('overview-gateway').textContent = valueOrDash(data.gateway);
  $('overview-interface').textContent = valueOrDash(data.interface);
  $('overview-network').textContent = valueOrDash(data.network);
  $('last-updated').textContent = `Updated ${new Date(data.timestamp).toLocaleTimeString()}`;
  $('snapshot-time').textContent = `Snapshot · ${new Date(data.timestamp).toLocaleString()}`;
  const wifi = data.wifi || {};
  $('metric-rssi').textContent = wifi.rssi_dbm ? `${wifi.rssi_dbm} dBm` : '—';
  $('metric-snr').textContent = wifi.snr_db !== null && wifi.snr_db !== undefined ? `SNR ${wifi.snr_db} dB · ${wifi.channel || 'Channel unknown'}` : (wifi.note || 'Radio metrics unavailable');
  $('metric-tx').textContent = wifi.tx_rate_mbps || '—';
  $('metric-phy').textContent = `${wifi.phy_mode || 'PHY mode unavailable'} · ${wifi.channel || 'No channel'}`;
  $('metric-nmap').textContent = data.nmap_available ? 'Nmap + service discovery' : 'ARP + service discovery';
  $('metric-discovery').textContent = data.nmap_available ? 'Host, mDNS and SSDP clues' : 'Install Nmap for broader host discovery';
  const unifi = await api('/api/unifi/status');
  $('metric-unifi').textContent = unifi.configured ? 'Configured' : 'Not set';
  $('health-score').textContent = '—';
  $('health-title').textContent = 'Awaiting assessment';
  $('health-copy').textContent = 'Run diagnostics to establish a measured network baseline.';
  $('connection-label').textContent = 'Local agent connected';
  $('version').textContent = `v${(await api('/api/status')).version}`;
  $('scan-scope-copy').textContent = data.network ? `Detected active network: ${data.network}. Discovery is restricted to a private IPv4 /24 or smaller.` : 'Active network could not be detected.';
}

function severityLabel(severity) { return ({ critical: '!', warning: '!', success: '✓', info: 'i' })[severity] || 'i'; }
function renderDiagnostic(data) {
  state.diagnostic = data;
  $('diagnostic-empty').classList.add('hidden');
  $('diagnostic-results').classList.remove('hidden');
  $('diag-date').textContent = new Date(data.started_at).toLocaleString();
  $('diag-duration').textContent = `Completed in ${data.duration_seconds}s · ${data.overview.interface || 'Interface unavailable'}`;
  $('findings-list').innerHTML = (data.findings || []).map(f => `<div class="finding ${f.severity}"><div class="finding-mark">${severityLabel(f.severity)}</div><div><strong>${escapeHtml(f.title)}</strong><p>${escapeHtml(f.detail)}</p></div></div>`).join('');
  $('ping-table').innerHTML = (data.pings || []).map(p => `<tr><td>${escapeHtml(p.target)}</td><td>${p.avg_ms == null ? '—' : `${p.avg_ms.toFixed(1)} ms`}</td><td>${p.packet_loss_percent == null ? '—' : `${p.packet_loss_percent}%`}</td><td><span class="pill ${p.status === 'ok' ? '' : 'danger'}">${escapeHtml(p.status || 'unknown')}</span></td></tr>`).join('') || '<tr><td colspan="4">No ping data</td></tr>';
  $('dns-list').innerHTML = (data.dns || []).map(d => `<div class="detail-row"><span>${escapeHtml(d.hostname)}</span><strong>${d.duration_ms == null ? '—' : `${d.duration_ms} ms`} · ${escapeHtml(d.status || '')}</strong></div>`).join('');
  $('https-table').innerHTML = (data.https || []).map(h => `<tr><td>${escapeHtml(new URL(h.url).hostname)}</td><td>${h.status ?? '—'}</td><td>${h.tls == null ? '—' : `${(h.tls * 1000).toFixed(0)} ms`}</td><td>${h.total == null ? '—' : `${(h.total * 1000).toFixed(0)} ms`}</td></tr>`).join('');
  $('route-list').innerHTML = (data.traceroute?.hops || []).map((h, i) => `<div class="route-hop"><span>${i + 1}</span><span>${escapeHtml(h.trim())}</span></div>`).join('') || `<div class="detail-row"><span>${escapeHtml(data.traceroute?.message || 'Route trace unavailable')}</span></div>`;
  const q = data.network_quality || {};
  if (q.status === 'ok') {
    $('quality-panel').classList.remove('hidden');
    $('quality-panel').innerHTML = `<div class="panel-heading"><div><h2>Bandwidth & responsiveness</h2><p>Active network-quality test</p></div><span class="pill">Measured</span></div><div class="quality-summary"><div><strong>${q.downlink_mbps ?? '—'} Mbps</strong><span>Download</span></div><div><strong>${q.uplink_mbps ?? '—'} Mbps</strong><span>Upload</span></div><div><strong>${q.idle_latency_ms ?? '—'} ms</strong><span>Idle latency</span></div><div><strong>${q.responsiveness_rpm ?? '—'} RPM</strong><span>Responsiveness</span></div></div>`;
  } else $('quality-panel').classList.add('hidden');
  const critical = data.findings.filter(f => f.severity === 'critical').length;
  const warnings = data.findings.filter(f => f.severity === 'warning').length;
  $('health-score').textContent = critical || warnings ? '!' : '✓';
  $('health-title').textContent = critical ? 'Issues require attention' : warnings ? 'Some indicators need review' : 'No major issue detected';
  $('health-copy').textContent = `${critical} critical · ${warnings} warnings in latest assessment`;
}

$('run-diagnostics').addEventListener('click', async () => {
  const btn = $('run-diagnostics');
  btn.disabled = true;
  btn.textContent = 'Running assessment…';
  try {
    const result = await api('/api/diagnostics/run', { method: 'POST', body: JSON.stringify({ include_bandwidth: $('include-bandwidth').checked }) });
    renderDiagnostic(result);
    toast('Diagnostic assessment completed.');
  } catch (error) { toast(error.message, 5500); }
  finally { btn.disabled = false; btn.innerHTML = '<span>▶</span> Start assessment'; }
});

$('download-report').addEventListener('click', () => {
  if (!state.diagnostic) return;
  const blob = new Blob([JSON.stringify(state.diagnostic, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `meshops-diagnostic-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
});

function renderDevices(devices) {
  state.devices = devices || [];
  state.devicesLoaded = true;
  $('device-count').textContent = state.devices.length;
  const filter = $('device-filter').value.toLowerCase();
  const filtered = state.devices.filter(d => [d.name, d.ip, d.mac, d.vendor, d.type, ...(d.services || [])].join(' ').toLowerCase().includes(filter));
  $('device-table').innerHTML = filtered.map(d => {
    const label = d.label || d.name || 'Unidentified host';
    const trust = d.trust_status || 'unreviewed';
    const trustText = trust === 'production' ? 'Production' : trust === 'trusted' ? 'Trusted' : 'Unreviewed';
    const actions = d.mac ? `<div class="device-actions"><button class="device-action" data-trust="trusted" data-mac="${escapeHtml(d.mac)}">Trust</button><button class="device-action" data-trust="production" data-mac="${escapeHtml(d.mac)}">Production</button></div>` : '<span class="muted">No MAC</span>';
    const services = [...(d.services || []), ...(d.identity_notes || [])].slice(0, 4).join(' · ') || '—';
    return `<tr><td><span class="device-name">${escapeHtml(label)}</span><span class="device-type">${escapeHtml(d.type || 'Unknown')} · ${escapeHtml(d.source || 'Discovery')}</span></td><td>${escapeHtml(d.ip || '—')}</td><td class="mac-cell">${escapeHtml(d.mac || '—')}</td><td>${escapeHtml(d.vendor || 'Unknown')}<div class="device-type">${escapeHtml(d.model || d.identification_confidence || 'low confidence')}</div></td><td class="service-cell">${escapeHtml(services)}</td><td><span class="trust-tag ${trust}">${trustText}</span></td><td>${actions}</td></tr>`;
  }).join('') || '<tr><td colspan="7" class="table-empty">No matching devices. Try clearing the filter or run another discovery scan.</td></tr>';
  document.querySelectorAll('[data-trust][data-mac]').forEach(btn => btn.addEventListener('click', async () => {
    const mac = btn.dataset.mac;
    const status = btn.dataset.trust;
    try {
      await api(`/api/devices/${encodeURIComponent(mac)}/annotation`, { method: 'PUT', body: JSON.stringify({ label: '', trust_status: status }) });
      const device = state.devices.find(x => x.mac === mac);
      if (device) device.trust_status = status;
      renderDevices(state.devices);
      toast(`Device marked ${status}. No router access policy was changed.`);
    } catch (error) { toast(error.message); }
  }));
}

function maybeNotifyNewDevices(events) {
  if (!events?.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const first = events[0];
  const extra = events.length > 1 ? ` and ${events.length - 1} more device(s)` : '';
  new Notification('MeshOps: new network device', { body: `${first.payload?.name || first.payload?.vendor || 'An unidentified device'} was observed${extra}. Review Alerts & events.` });
}

$('scan-devices').addEventListener('click', async () => {
  if (!$('scan-authorized').checked) { toast('Confirm that you are authorised to inspect this network.'); return; }
  const btn = $('scan-devices');
  btn.disabled = true;
  btn.textContent = 'Discovering services and hosts…';
  try {
    const result = await api('/api/devices/scan', { method: 'POST', body: JSON.stringify({ authorized: true, cidr: $('scan-cidr').value.trim() || null, include_service_discovery: true }) });
    renderDevices(result.devices);
    $('device-method').textContent = `${result.method} · ${result.network} · ${result.count} devices found`;
    if (result.new_events?.length) {
      toast(`${result.new_events.length} newly observed device(s). Review Alerts & events.`, 6000);
      maybeNotifyNewDevices(result.new_events);
    } else {
      toast(result.warning || result.scope_notice, 5500);
    }
    if (result.warnings?.length) console.info('Discovery notes:', result.warnings);
    loadEvents();
  } catch (error) { toast(error.message, 5500); }
  finally { btn.disabled = false; btn.textContent = '⌕ Scan network'; }
});
$('device-filter').addEventListener('input', () => renderDevices(state.devices));

async function loadLatestDevices() {
  try {
    const snapshot = await api('/api/devices/latest');
    if (snapshot.captured_at) {
      renderDevices(snapshot.devices);
      $('device-method').textContent = `${snapshot.method} · ${snapshot.network} · last scan ${new Date(snapshot.captured_at).toLocaleString()}`;
    } else {
      renderDevices([]);
      $('device-method').textContent = 'No discovery snapshot yet';
    }
  } catch (error) { toast(error.message); }
}

function nodeColor(kind) {
  return ({ internet: '#dbeafe', gateway: '#d1fae5', segment: '#ede9fe', switch: '#cffafe', access_point: '#e0f2fe', network_device: '#e2e8f0', client: '#f1f5f9' })[kind] || '#f1f5f9';
}
function renderTopology(data) {
  state.topology = data;
  const nodes = data.nodes || [];
  const edges = data.edges || [];
  const layers = [...new Set(nodes.map(n => Number(n.layer ?? 3)))].sort((a, b) => a - b);
  const layerY = { 0: 55, 1: 155, 2: 260, 3: 365, 4: 485 };
  const positions = {};
  let maxWidth = 1050;
  for (const layer of layers) {
    const items = nodes.filter(n => Number(n.layer ?? 3) === layer);
    const width = Math.max(1050, items.length * 190 + 80);
    maxWidth = Math.max(maxWidth, width);
    items.forEach((node, index) => {
      const spacing = width / (items.length + 1);
      positions[node.id] = { x: spacing * (index + 1), y: layerY[layer] ?? 365 };
    });
  }
  const paths = edges.map(edge => {
    const from = positions[edge.from], to = positions[edge.to];
    if (!from || !to) return '';
    const middle = (from.y + to.y) / 2;
    const dashed = edge.kind === 'physical_candidate' ? '' : ' stroke-dasharray="6 5"';
    return `<path d="M ${from.x} ${from.y + 29} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${to.y - 29}" fill="none" stroke="#9aa9bb" stroke-width="2"${dashed}><title>${escapeHtml(edge.evidence || edge.kind)}</title></path>`;
  }).join('');
  const cards = nodes.map(node => {
    const pos = positions[node.id];
    const x = pos.x - 78, y = pos.y - 29;
    const title = String(node.name || node.id).slice(0, 24);
    const detail = String(node.detail || node.source || '').slice(0, 34);
    return `<g><rect x="${x}" y="${y}" width="156" height="58" rx="11" fill="${nodeColor(node.kind)}" stroke="#b8c6d6"/><text x="${pos.x}" y="${pos.y - 3}" text-anchor="middle" font-size="12" font-weight="700" fill="#172438">${escapeHtml(title)}</text><text x="${pos.x}" y="${pos.y + 15}" text-anchor="middle" font-size="9" fill="#536579">${escapeHtml(detail)}</text><title>${escapeHtml(`${node.name} · ${node.kind} · ${node.source || ''}`)}</title></g>`;
  }).join('');
  const height = Math.max(540, (Math.max(...layers, 4) + 1) * 105 + 40);
  $('topology-map').innerHTML = `<div class="topology-scroll"><svg class="topology-svg" width="${maxWidth}" height="${height}" viewBox="0 0 ${maxWidth} ${height}" role="img" aria-label="Evidence-labelled network topology">${paths}${cards}</svg></div><div class="topology-legend"><span><i class="legend-dot internet"></i>Internet</span><span><i class="legend-dot gateway"></i>Gateway</span><span><i class="legend-dot infra"></i>Infrastructure</span><span><i class="legend-dot client"></i>Endpoint</span><span>Solid line: controller-reported uplink candidate · Dashed line: logical membership</span></div>`;
  $('topology-summary').innerHTML = `<div class="metric-card"><div class="metric-label">Managed infrastructure</div><div class="metric-value">${data.summary?.infrastructure ?? 0}</div></div><div class="metric-card"><div class="metric-label">Observed endpoints</div><div class="metric-value">${data.summary?.endpoints ?? 0}</div></div><div class="metric-card"><div class="metric-label">Relationships</div><div class="metric-value">${data.summary?.relationships ?? edges.length}</div></div>`;
  $('topology-meta').textContent = `${nodes.length} nodes · ${edges.length} relationships · ${data.network || 'No subnet snapshot'}${data.captured_at ? ` · discovery ${new Date(data.captured_at).toLocaleString()}` : ''}`;
  const warnings = data.warnings || [];
  $('topology-warnings').classList.toggle('hidden', !warnings.length);
  $('topology-warnings').innerHTML = warnings.length ? `<strong>Topology notes</strong><ul>${warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : '';
}

async function loadExistingTopology() {
  try {
    const data = await api('/api/topology');
    renderTopology(data);
  } catch (error) { toast(error.message); }
}
$('refresh-topology').addEventListener('click', async () => {
  const button = $('refresh-topology');
  button.disabled = true;
  button.textContent = 'Building map…';
  try {
    const data = await api('/api/topology/refresh', { method: 'POST', body: JSON.stringify({ include_unifi: true }) });
    renderTopology(data);
    toast(data.unifi_connected ? `Topology refreshed with ${data.unifi_counts.infrastructure} UniFi infrastructure device(s).` : 'Local topology refreshed. Configure UniFi to enrich adopted infrastructure.');
  } catch (error) { toast(error.message, 5500); }
  finally { button.disabled = false; button.textContent = '↻ Build topology'; }
});

async function loadEvents() {
  try {
    const [data, sightings] = await Promise.all([api('/api/events?limit=100'), api('/api/devices/history')]);
    $('event-open-count').textContent = data.unacknowledged_count;
    $('event-device-count').textContent = sightings.length;
    $('event-list').innerHTML = (data.events || []).map(event => {
      const payload = event.payload || {};
      const details = [payload.ip, payload.mac, payload.vendor, payload.model].filter(Boolean).join(' · ');
      return `<article class="event-card ${event.acknowledged_at ? 'acknowledged' : 'unacknowledged'}"><div class="event-mark">${event.event_type === 'new_device' ? '＋' : '•'}</div><div class="event-content"><div class="event-title-row"><strong>${escapeHtml(event.title)}</strong><span class="pill ${event.acknowledged_at ? '' : 'warning'}">${event.acknowledged_at ? 'Acknowledged' : 'Needs review'}</span></div><p>${escapeHtml(event.message)}</p><small>${escapeHtml(details)} · ${escapeHtml(new Date(event.created_at).toLocaleString())}</small></div>${event.acknowledged_at ? '' : `<button class="device-action" data-ack-event="${event.id}">Acknowledge</button>`}</article>`;
    }).join('') || '<div class="empty-state"><div class="empty-illustration">◉</div><h3>No events recorded</h3><p>Run a discovery scan. The first scan establishes the baseline; later first-seen devices appear here.</p></div>';
    document.querySelectorAll('[data-ack-event]').forEach(button => button.addEventListener('click', async () => {
      try { await api(`/api/events/${button.dataset.ackEvent}/acknowledge`, { method: 'POST', body: '{}' }); loadEvents(); toast('Event acknowledged.'); }
      catch (error) { toast(error.message); }
    }));
  } catch (error) { toast(error.message); }
}
$('refresh-events').addEventListener('click', loadEvents);
$('enable-notifications').addEventListener('click', async () => {
  if (!('Notification' in window)) { toast('This browser does not support desktop notifications.'); return; }
  const permission = await Notification.requestPermission();
  toast(permission === 'granted' ? 'Browser notifications enabled.' : 'Notification permission was not granted.');
});

async function loadUniFiStatus() {
  try {
    const status = await api('/api/unifi/status');
    const ready = status.configured;
    $('unifi-status-badge').textContent = ready ? 'Configured' : 'Not configured';
    $('unifi-status-badge').className = `status-pill ${ready ? 'success' : 'warning'}`;
    $('key-present').textContent = status.api_key_set ? 'Present' : 'Missing';
    $('base-present').textContent = status.base_url_set ? 'Set' : 'Missing';
    $('site-present').textContent = status.site_id_set ? 'Set' : 'Missing';
  } catch (error) { toast(error.message); }
}
$('test-unifi').addEventListener('click', async () => {
  const button = $('test-unifi');
  button.disabled = true;
  button.textContent = 'Connecting…';
  try {
    const result = await api('/api/unifi/test', { method: 'POST', body: '{}' });
    $('unifi-clients-panel').classList.remove('hidden');
    $('unifi-client-count').textContent = `${result.count} clients returned · total ${result.total_count}`;
    $('unifi-client-table').innerHTML = result.clients.map(client => `<tr><td>${escapeHtml(client.name || 'Unnamed client')}</td><td>${escapeHtml(client.ip || '—')}</td><td class="mac-cell">${escapeHtml(client.mac || '—')}</td><td>${escapeHtml(client.type || '—')}</td><td>${escapeHtml(client.connected_at || '—')}</td></tr>`).join('') || '<tr><td colspan="5" class="table-empty">No connected clients returned.</td></tr>';
    $('unifi-infra-panel').classList.remove('hidden');
    $('unifi-infra-count').textContent = `${result.infrastructure_count} adopted devices returned · ${result.topology_detail_reads || 0} device detail records read`;
    $('unifi-infra-table').innerHTML = result.infrastructure.map(device => `<tr><td>${escapeHtml(device.name || 'Unnamed UniFi device')}</td><td>${escapeHtml(device.model || '—')}</td><td>${escapeHtml(device.ip || '—')}</td><td class="mac-cell">${escapeHtml(device.mac || '—')}</td><td><span class="pill ${device.state === 'ONLINE' ? '' : 'warning'}">${escapeHtml(device.state || 'Unknown')}</span></td><td>${escapeHtml(device.firmware_version || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="table-empty">No adopted infrastructure devices returned.</td></tr>';
    toast(`UniFi connection successful: ${result.count} clients and ${result.infrastructure_count} adopted devices.`);
  } catch (error) { toast(error.message, 6000); }
  finally { button.disabled = false; button.textContent = 'Test connection & read clients'; }
});

async function loadAudit() {
  try {
    const rows = await api('/api/audit');
    $('audit-table').innerHTML = rows.map(row => `<tr><td>${escapeHtml(row.created_at)}</td><td>${escapeHtml(row.action)}</td><td>${escapeHtml(row.target || '—')}</td><td>${escapeHtml(row.details || '{}')}</td></tr>`).join('') || '<tr><td colspan="4" class="table-empty">No activity recorded yet.</td></tr>';
  } catch (error) { toast(error.message); }
}
$('refresh-audit').addEventListener('click', loadAudit);
$('refresh-top').addEventListener('click', async () => { try { await loadOverview(); toast('Overview refreshed.'); } catch (error) { toast(error.message); } });

(async () => {
  try {
    await api('/api/status');
    await loadOverview();
    $('connection-label').textContent = 'Local agent connected';
  } catch (error) {
    $('connection-label').textContent = 'Agent unavailable';
    toast(error.message, 6000);
  }
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
