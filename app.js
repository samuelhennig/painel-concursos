/* ============================================================================
   CICLO CONTÍNUO OAB • 1ª FASE (7 SESSÕES · 140q/VOLTA · 1H30/SESSÃO)
   100% Funcional • Offline-First + Sincronização em Nuvem Firebase Firestore
   ============================================================================ */

const STORAGE_KEY = 'painel_oab_7sessoes_v4';
const THEME_KEY = 'painel_concursos_theme_v1';
const AUTH_SESSION_KEY = 'concursos_auth_unlocked';
const MASTER_PASSWORD_HASH = '18d0ad0531b8cd6dc040dc00655927a38df980fd4428f32aae3aa90c02f52905';

let state = {
  voltaNumero: 1,
  sessoesUser: {},
  miniSimulados: {
    sim1: { feito: false, acertos: '', data: '' },
    sim2: { feito: false, acertos: '', data: '' }
  },
  historicoVoltas: []
};

let computed = {
  sessoes: [],
  sessoesConcluidas: 0,
  proximaSessao: null,
  totalPrevistas: 140,
  totalFeitas: 0,
  totalAcertos: 0,
  pctGlobal: null,
  metaAtual: 0.5,
  diasParaProva: 0,
  diasParaSemanaFinal: 0,
  emSemanaFinal: false
};

// Cronômetro (padrão 90 min = 1h30)
let timerPresetMinutes = 90;
let timerSeconds = 90 * 60;
let timerInterval = null;
let timerRunning = false;

// ============================================================================
// 1. INICIALIZAÇÃO E PERSISTÊNCIA (LOCALSTORAGE + BACKUP JSON)
// ============================================================================

function initStateFromDefault() {
  state.voltaNumero = 1;
  state.sessoesUser = {};
  (INITIAL_DATA.cicloOab || []).forEach(s => {
    state.sessoesUser[s.sessao] = {
      concluida: false,
      data: '',
      feitas: '',
      acertos: '',
      diagnostico: ''
    };
  });
  state.miniSimulados = {
    sim1: { feito: false, acertos: '', data: '' },
    sim2: { feito: false, acertos: '', data: '' }
  };
  state.historicoVoltas = [];
}

function loadState() {
  initStateFromDefault();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.voltaNumero) state.voltaNumero = Number(saved.voltaNumero) || 1;
      if (saved.sessoesUser) {
        Object.keys(saved.sessoesUser).forEach(k => {
          if (state.sessoesUser[k]) {
            state.sessoesUser[k] = { ...state.sessoesUser[k], ...saved.sessoesUser[k] };
          }
        });
      }
      if (saved.miniSimulados) {
        state.miniSimulados = {
          sim1: { ...state.miniSimulados.sim1, ...(saved.miniSimulados.sim1 || {}) },
          sim2: { ...state.miniSimulados.sim2, ...(saved.miniSimulados.sim2 || {}) }
        };
      }
      if (Array.isArray(saved.historicoVoltas)) {
        state.historicoVoltas = saved.historicoVoltas;
      }
    }
  } catch (e) {
    console.error('Erro ao carregar estado salvo:', e);
  }
}

function saveStateLocalOnly() {
  try {
    const toSave = {
      voltaNumero: state.voltaNumero,
      sessoesUser: state.sessoesUser,
      miniSimulados: state.miniSimulados,
      historicoVoltas: state.historicoVoltas,
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (e) {
    console.error('Erro ao salvar estado:', e);
  }
}

function saveState() {
  saveStateLocalOnly();
  if (!isRemoteUpdating) {
    scheduleCloudSave();
  }
}

// ============================================================================
// 2. SINCRONIZAÇÃO EM NUVEM EM TEMPO REAL (FIREBASE FIRESTORE)
// ============================================================================
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyD75NtGDqznSy5xl66uYKFcVCgseiiYDwg",
  authDomain: "painel-concurso.firebaseapp.com",
  projectId: "painel-concurso",
  storageBucket: "painel-concurso.firebasestorage.app",
  messagingSenderId: "246345586528",
  appId: "1:246345586528:web:fbd0f9a782cdc84c593005",
  measurementId: "G-RQYX1ZGN0C"
};

let firestoreDb = null;
let isRemoteUpdating = false;
let cloudSaveDebounceTimer = null;
const MY_CLIENT_ID = 'client_' + Math.random().toString(36).substr(2, 9);

function updateSyncStatus(status, text) {
  const badge = document.getElementById('syncStatusBadge');
  if (!badge) return;
  badge.className = `sync-status-badge ${status}`;
  const txt = badge.querySelector('.sync-text');
  if (txt) txt.textContent = text;
}

function initFirebaseSync() {
  if (typeof firebase === 'undefined') {
    updateSyncStatus('offline', 'Modo Local (Offline)');
    return;
  }

  try {
    if (!firebase.apps || !firebase.apps.length) {
      firebase.initializeApp(FIREBASE_CONFIG);
    }
    firestoreDb = firebase.firestore();
    const docRef = firestoreDb.collection('estudos').doc('samuel_progresso');

    docRef.onSnapshot((docSnapshot) => {
      if (docSnapshot && docSnapshot.exists) {
        const remote = docSnapshot.data();
        if (remote && remote.oab7Sessoes && remote.lastClientId !== MY_CLIENT_ID) {
          applyRemoteSync(remote.oab7Sessoes);
        }
        updateSyncStatus('synced', '🟢 Nuvem Sincronizada');
      } else {
        saveStateToCloud();
      }
    }, (error) => {
      console.warn('Conexão Firestore:', error);
      updateSyncStatus('offline', 'Modo Local (Offline)');
    });
  } catch (err) {
    console.error('Falha ao inicializar Firebase:', err);
    updateSyncStatus('offline', 'Modo Local (Offline)');
  }
}

function applyRemoteSync(remoteData) {
  isRemoteUpdating = true;
  try {
    if (remoteData.voltaNumero) state.voltaNumero = Number(remoteData.voltaNumero) || 1;
    if (remoteData.sessoesUser) {
      Object.keys(remoteData.sessoesUser).forEach(k => {
        if (state.sessoesUser[k]) {
          state.sessoesUser[k] = { ...state.sessoesUser[k], ...remoteData.sessoesUser[k] };
        }
      });
    }
    if (remoteData.miniSimulados) {
      state.miniSimulados = {
        sim1: { ...state.miniSimulados.sim1, ...(remoteData.miniSimulados.sim1 || {}) },
        sim2: { ...state.miniSimulados.sim2, ...(remoteData.miniSimulados.sim2 || {}) }
      };
    }
    if (Array.isArray(remoteData.historicoVoltas)) {
      state.historicoVoltas = remoteData.historicoVoltas;
    }

    saveStateLocalOnly();
    recalculateAll();
    renderMain();
    showToast('☁️ Progresso sincronizado da nuvem!');
  } finally {
    isRemoteUpdating = false;
  }
}

function scheduleCloudSave() {
  if (!firestoreDb) return;
  updateSyncStatus('syncing', '🔄 Sincronizando...');
  if (typeof clearTimeout === 'function') clearTimeout(cloudSaveDebounceTimer);
  if (typeof setTimeout === 'function') {
    cloudSaveDebounceTimer = setTimeout(() => saveStateToCloud(), 500);
  } else {
    saveStateToCloud();
  }
}

function saveStateToCloud() {
  if (!firestoreDb) return;
  const docRef = firestoreDb.collection('estudos').doc('samuel_progresso');
  const payload = {
    oab7Sessoes: {
      voltaNumero: state.voltaNumero,
      sessoesUser: state.sessoesUser,
      miniSimulados: state.miniSimulados,
      historicoVoltas: state.historicoVoltas
    },
    lastClientId: MY_CLIENT_ID,
    updatedAt: new Date().toISOString()
  };

  docRef.set(payload, { merge: true })
    .then(() => updateSyncStatus('synced', '🟢 Nuvem Sincronizada'))
    .catch((err) => {
      console.warn('Erro ao salvar no Firestore:', err);
      updateSyncStatus('offline', 'Modo Local (Offline)');
    });
}

// ============================================================================
// 3. CONTROLE DE ACESSO / LOGIN POR SENHA BLINDADO
// ============================================================================

async function hashPassword(str) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const enc = new TextEncoder().encode(str);
      const buf = await crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {}
  }
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return 'h_' + Math.abs(hash).toString(16);
}

function checkAuthOnStartup() {
  const isUnlocked = localStorage.getItem(AUTH_SESSION_KEY) === 'true' || sessionStorage.getItem(AUTH_SESSION_KEY) === 'true';
  const overlay = document.getElementById('authOverlay');
  if (!overlay) return;

  if (isUnlocked) {
    overlay.setAttribute('hidden', '');
    return;
  }
  overlay.removeAttribute('hidden');
}

async function handleAuthSubmit(e) {
  if (e) e.preventDefault();
  const pwdInput = document.getElementById('authPasswordInput');
  const rememberCheckbox = document.getElementById('authRememberCheckbox');
  const pwd = (pwdInput?.value || '').trim();
  if (!pwd) return;

  const hashed = await hashPassword(pwd);
  if (hashed === MASTER_PASSWORD_HASH) {
    if (rememberCheckbox?.checked) {
      localStorage.setItem(AUTH_SESSION_KEY, 'true');
    } else {
      sessionStorage.setItem(AUTH_SESSION_KEY, 'true');
    }
    const overlay = document.getElementById('authOverlay');
    if (overlay) overlay.setAttribute('hidden', '');
    if (pwdInput) pwdInput.value = '';
    const errorMsg = document.getElementById('authErrorMsg');
    if (errorMsg) errorMsg.setAttribute('hidden', '');
    showToast('🔓 Acesso liberado!', 'success');
  } else {
    const errorMsg = document.getElementById('authErrorMsg');
    if (errorMsg) {
      errorMsg.textContent = 'Senha incorreta. Acesso não autorizado.';
      errorMsg.removeAttribute('hidden');
    }
    if (pwdInput) {
      pwdInput.value = '';
      pwdInput.focus();
    }
  }
}

function lockApp() {
  localStorage.removeItem(AUTH_SESSION_KEY);
  sessionStorage.removeItem(AUTH_SESSION_KEY);
  const overlay = document.getElementById('authOverlay');
  if (overlay) {
    overlay.removeAttribute('hidden');
    const pwdInput = document.getElementById('authPasswordInput');
    if (pwdInput) {
      pwdInput.value = '';
      pwdInput.focus();
    }
  }
  showToast('🔒 Painel bloqueado!');
}

function togglePasswordVisibility() {
  const pwdInput = document.getElementById('authPasswordInput');
  const btn = document.getElementById('btnTogglePwd');
  if (!pwdInput) return;
  const isPass = pwdInput.type === 'password';
  pwdInput.type = isPass ? 'text' : 'password';
  if (btn) btn.textContent = isPass ? '🙈' : '👁';
}

// ============================================================================
// 4. MOTOR DE CÁLCULO REATIVO DO CICLO OAB
// ============================================================================

function recalculateAll() {
  const metaAtual = state.voltaNumero >= 3 ? 0.65 : 0.50;
  let foundNext = false;

  computed.sessoes = (INITIAL_DATA.cicloOab || []).map(s => {
    const u = state.sessoesUser[s.sessao] || { concluida: false, data: '', feitas: '', acertos: '', diagnostico: '' };
    const feitasNum = u.feitas !== '' && u.feitas !== null ? Number(u.feitas) : null;
    const acertosNum = u.acertos !== '' && u.acertos !== null ? Number(u.acertos) : null;
    const isConcluida = Boolean(u.concluida) || (feitasNum !== null && feitasNum > 0);
    const pctAcerto = (feitasNum && feitasNum > 0 && acertosNum !== null) ? (acertosNum / feitasNum) : null;

    let isNext = false;
    if (!isConcluida && !foundNext) {
      isNext = true;
      foundNext = true;
    }

    let statusMeta = 'Pendente';
    if (pctAcerto !== null) {
      statusMeta = pctAcerto >= metaAtual ? 'Meta Atingida ✓' : 'Reforçar Lei Seca';
    } else if (isConcluida) {
      statusMeta = 'Concluída ✓';
    } else if (isNext) {
      statusMeta = '▶ Próxima';
    }

    return {
      ...s,
      concluida: isConcluida,
      isNext,
      data: u.data || '',
      feitas: u.feitas !== undefined ? u.feitas : '',
      acertos: u.acertos !== undefined ? u.acertos : '',
      diagnostico: u.diagnostico || '',
      pctAcerto,
      statusMeta
    };
  });

  computed.sessoesConcluidas = computed.sessoes.filter(s => s.concluida).length;
  computed.proximaSessao = computed.sessoes.find(s => s.isNext) || null;
  computed.totalPrevistas = computed.sessoes.reduce((acc, s) => acc + (Number(s.previstas) || 20), 0);
  computed.totalFeitas = computed.sessoes.reduce((acc, s) => acc + (Number(s.feitas) || 0), 0);
  computed.totalAcertos = computed.sessoes.reduce((acc, s) => acc + (Number(s.acertos) || 0), 0);
  computed.pctGlobal = computed.totalFeitas > 0 ? (computed.totalAcertos / computed.totalFeitas) : null;
  computed.metaAtual = metaAtual;

  // Datas estratégicas
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const prova = new Date('2027-01-10T00:00:00');
  const semanaFinal = new Date('2027-01-03T00:00:00');
  computed.diasParaProva = Math.max(0, Math.ceil((prova - hoje) / (1000 * 60 * 60 * 24)));
  computed.diasParaSemanaFinal = Math.ceil((semanaFinal - hoje) / (1000 * 60 * 60 * 24));
  computed.emSemanaFinal = hoje >= semanaFinal;

  // Atualizar label do cronômetro
  const lbl = document.getElementById('pomodoroBlockLabel');
  if (lbl) {
    lbl.textContent = computed.proximaSessao
      ? `${computed.proximaSessao.sessao} • ${computed.proximaSessao.previstas}q (1h30)`
      : `Volta #${state.voltaNumero} Concluída ✓`;
  }
}

// ============================================================================
// 5. UTILITÁRIOS E RENDERIZAÇÃO PRINCIPAL
// ============================================================================

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtPct(val, decimals = 1) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return (val * 100).toFixed(decimals).replace('.', ',') + '%';
}

function getStatusPillClass(status) {
  if (status.includes('Meta Atingida') || status.includes('Concluída')) return 'status-consolidado';
  if (status.includes('Reforçar')) return 'status-reforco';
  if (status.includes('Próxima')) return 'status-em-curso';
  return 'status-pendente';
}

function renderMain() {
  const root = document.getElementById('cicloOabRoot');
  if (!root) return;

  const totalSessoes = computed.sessoes.length || 7;
  const pctVolta = totalSessoes ? computed.sessoesConcluidas / totalSessoes : 0;
  const metaPctLabel = Math.round(computed.metaAtual * 100);
  const sim1 = state.miniSimulados.sim1 || { feito: false, acertos: '', data: '' };
  const sim2 = state.miniSimulados.sim2 || { feito: false, acertos: '', data: '' };

  root.innerHTML = `
    <!-- 4 KPI CARDS DE TOPO -->
    <div class="oab-hero-grid">
      <!-- KPI 1: Volta Atual & Fila das 7 Sessões -->
      <div class="oab-kpi-card highlight">
        <div class="oab-kpi-top">
          <span class="oab-kpi-label">Volta #${state.voltaNumero} • Fila Contínua</span>
          <span class="status-pill ${computed.sessoesConcluidas === totalSessoes ? 'status-consolidado' : 'status-em-curso'}">
            ${computed.sessoesConcluidas} / ${totalSessoes} sessões
          </span>
        </div>
        <div class="oab-kpi-value">${fmtPct(pctVolta, 0)}</div>
        <div class="oab-sessions-strip" title="Clique em qualquer sessão para marcar/desmarcar">
          ${computed.sessoes.map((s, idx) => `
            <button type="button"
              class="oab-session-pill ${s.concluida ? 'done' : (s.isNext ? 'next' : '')}"
              onclick="toggleSessaoConcluida('${s.sessao}')"
              title="${escapeHtml(s.sessao)}: ${escapeHtml(s.divisao)}">
              <span>S0${idx + 1}</span>
              <span>${s.concluida ? '✓' : (s.isNext ? '▶' : '·')}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <!-- KPI 2: Questões Previstas x Realizadas -->
      <div class="oab-kpi-card">
        <div class="oab-kpi-top">
          <span class="oab-kpi-label">Questões na Volta</span>
          <span class="text-xs text-muted">1h30 / sessão</span>
        </div>
        <div class="oab-kpi-value">${computed.totalFeitas} <span style="font-size:15px; font-weight:600; color:var(--text-muted);">/ ${computed.totalPrevistas}q</span></div>
        <div>
          <div class="progress-bar-container" style="height:7px;">
            <div class="progress-bar-fill" style="width:${Math.min(100, Math.round((computed.totalFeitas / computed.totalPrevistas) * 100))}%;"></div>
          </div>
          <div class="oab-kpi-sub mt-1">
            Acertos: <strong>${computed.totalAcertos}</strong> · Global: <strong>${computed.pctGlobal !== null ? fmtPct(computed.pctGlobal, 1) : '—'}</strong>
          </div>
        </div>
      </div>

      <!-- KPI 3: Meta de Acerto Progressiva -->
      <div class="oab-kpi-card">
        <div class="oab-kpi-top">
          <span class="oab-kpi-label">Meta de Acerto</span>
          <button type="button" class="btn btn-ghost btn-tiny" onclick="ajustarNumeroVolta()" title="Ajustar número da volta">
            Volta #${state.voltaNumero} ✎
          </button>
        </div>
        <div class="oab-kpi-value" style="color:${computed.pctGlobal !== null ? (computed.pctGlobal >= computed.metaAtual ? 'var(--color-success)' : 'var(--color-warning)') : 'var(--text-primary)'};">
          ≥ ${metaPctLabel}%
        </div>
        <div class="oab-kpi-sub">
          ${state.voltaNumero < 3
            ? 'Voltas 1–2: foco em ≥ 50%. Sobe para ≥ 65% na 3ª volta.'
            : '3ª+ volta ativa: meta elevada para ≥ 65% de acerto.'}
        </div>
      </div>

      <!-- KPI 4: Contagem até 10/01/2027 -->
      <div class="oab-kpi-card">
        <div class="oab-kpi-top">
          <span class="oab-kpi-label">Alvo Final • 10/01/2027</span>
          <span class="status-pill ${computed.emSemanaFinal ? 'status-reforco' : 'status-pendente'}">
            ${computed.emSemanaFinal ? 'Semana Final' : 'Em Curso'}
          </span>
        </div>
        <div class="oab-kpi-value">${computed.diasParaProva} <span style="font-size:15px; font-weight:600; color:var(--text-muted);">dias</span></div>
        <div class="oab-kpi-sub">
          1h10 TEC + 20m Lei Seca/Revisão por sessão.
          ${computed.diasParaSemanaFinal > 0 ? `Semana Final em ${computed.diasParaSemanaFinal}d.` : ''}
        </div>
      </div>
    </div>

    <!-- REGRA DA SEMANA FINAL (A PARTIR DE 03/01/2027) -->
    <div class="oab-semana-final-banner">
      <div style="flex:1; min-width:260px;">
        <div style="font-size:13px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
          <span>⏱️ Regra da Semana Final (a partir de 03/01/2027)</span>
        </div>
        <div class="text-xs text-secondary mt-1">
          Substitua duas sessões quaisquer por <strong>dois mini-simulados cronometrados de 30 questões mistas</strong> (1h30 sem consultar comentários durante a resolução).
        </div>
      </div>
      <div class="oab-mini-sim-grid">
        <div class="oab-mini-sim-box ${sim1.feito ? 'done' : ''}">
          <button type="button" class="stage-check-btn ${sim1.feito ? 'stage-ok' : ''}" onclick="toggleMiniSim('sim1')">
            ${sim1.feito ? '✓' : '☐'}
          </button>
          <div>
            <strong>Mini-Simulado 1</strong> <span class="text-muted">(30q · 1h30)</span>
          </div>
          <input type="number" min="0" max="30" class="input-inline text-center" style="width:52px;"
            placeholder="0/30" value="${escapeHtml(sim1.acertos)}"
            onchange="updateMiniSimAcertos('sim1', this.value)" title="Acertos de 30" />
        </div>
        <div class="oab-mini-sim-box ${sim2.feito ? 'done' : ''}">
          <button type="button" class="stage-check-btn ${sim2.feito ? 'stage-ok' : ''}" onclick="toggleMiniSim('sim2')">
            ${sim2.feito ? '✓' : '☐'}
          </button>
          <div>
            <strong>Mini-Simulado 2</strong> <span class="text-muted">(30q · 1h30)</span>
          </div>
          <input type="number" min="0" max="30" class="input-inline text-center" style="width:52px;"
            placeholder="0/30" value="${escapeHtml(sim2.acertos)}"
            onchange="updateMiniSimAcertos('sim2', this.value)" title="Acertos de 30" />
        </div>
      </div>
    </div>

    <!-- BARRA DE AÇÕES DA TABELA -->
    <div class="toolbar-card">
      <div class="toolbar-left">
        <span class="toolbar-stat">
          <strong>Fila Contínua (Volta #${state.voltaNumero}):</strong>
          ${computed.proximaSessao
            ? `Próxima: <strong>${escapeHtml(computed.proximaSessao.sessao)}</strong> — ${escapeHtml(computed.proximaSessao.divisao)}`
            : 'Todas as 7 sessões concluídas! Clique ao lado para iniciar a próxima volta.'}
        </span>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn btn-primary btn-sm" onclick="concluirVoltaEIniciarNova()">
          ↺ Concluir Volta #${state.voltaNumero} e Iniciar Próxima
        </button>
      </div>
    </div>

    <!-- TABELA DAS 7 SESSÕES -->
    <div class="table-card mb-4">
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:110px;">Sessão</th>
              <th style="width:56px;" class="text-center">Feita</th>
              <th style="width:130px;">Data</th>
              <th>Divisão Diária — 20 Questões/Sessão (1h10 TEC + 20m Lei Seca/Revisão)</th>
              <th>Sinergia com Concursos / Foco</th>
              <th class="text-center" style="width:76px;">Prev.</th>
              <th class="text-center" style="width:82px;">Feitas</th>
              <th class="text-center" style="width:82px;">Acertos</th>
              <th class="text-center" style="width:86px;">% Acerto</th>
              <th class="text-center" style="width:140px;">Status (≥${metaPctLabel}%)</th>
              <th style="min-width:190px;">Diagnóstico / Erros (Lei Seca)</th>
            </tr>
          </thead>
          <tbody>
            ${computed.sessoes.map(s => `
              <tr class="${s.isNext ? 'row-next-session' : (s.concluida ? 'row-done' : '')}">
                <td><strong>${escapeHtml(s.sessao)}</strong></td>
                <td class="text-center">
                  <button type="button" class="stage-check-btn ${s.concluida ? 'stage-ok' : ''}"
                    onclick="toggleSessaoConcluida('${s.sessao}')" title="Marcar sessão como concluída">
                    ${s.concluida ? '✓' : '☐'}
                  </button>
                </td>
                <td>
                  <input type="date" class="input-inline" value="${escapeHtml(s.data)}"
                    onchange="updateSessaoField('${s.sessao}', 'data', this.value)" />
                </td>
                <td><strong>${escapeHtml(s.divisao)}</strong></td>
                <td class="text-xs text-muted">${escapeHtml(s.sinergia)}</td>
                <td class="text-center font-semibold">${s.previstas}</td>
                <td class="text-center">
                  <input type="number" min="0" max="200" class="input-inline text-center"
                    placeholder="20" value="${escapeHtml(s.feitas)}"
                    onchange="updateSessaoField('${s.sessao}', 'feitas', this.value)" />
                </td>
                <td class="text-center">
                  <input type="number" min="0" max="200" class="input-inline text-center"
                    placeholder="0" value="${escapeHtml(s.acertos)}"
                    onchange="updateSessaoField('${s.sessao}', 'acertos', this.value)" />
                </td>
                <td class="text-center">
                  <strong style="color:${s.pctAcerto !== null ? (s.pctAcerto >= computed.metaAtual ? 'var(--color-success)' : 'var(--color-warning)') : 'inherit'};">
                    ${s.pctAcerto !== null ? fmtPct(s.pctAcerto, 1) : '—'}
                  </strong>
                </td>
                <td class="text-center">
                  <span class="status-pill ${getStatusPillClass(s.statusMeta)}">${escapeHtml(s.statusMeta)}</span>
                </td>
                <td>
                  <input type="text" class="input-inline" placeholder="Artigos/pontos a revisar..."
                    value="${escapeHtml(s.diagnostico)}"
                    onchange="updateSessaoField('${s.sessao}', 'diagnostico', this.value)" />
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${state.historicoVoltas && state.historicoVoltas.length > 0 ? `
      <div class="card">
        <div class="card-header flex-between">
          <div>
            <h4 class="card-title">Histórico de Voltas Concluídas (${state.historicoVoltas.length})</h4>
            <span class="text-xs text-muted">Evolução do seu desempenho entre as voltas</span>
          </div>
        </div>
        <div class="card-body">
          <div class="oab-history-grid">
            ${state.historicoVoltas.map(h => `
              <div class="oab-history-item">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong>Volta #${h.volta}</strong>
                  <span class="status-pill ${h.pct >= h.meta ? 'status-consolidado' : 'status-reforco'}">${fmtPct(h.pct, 1)} (Meta ≥${Math.round(h.meta * 100)}%)</span>
                </div>
                <div class="text-xs text-muted">${escapeHtml(h.dataConclusao)} · ${h.acertos}/${h.feitas} acertos</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    ` : ''}
  `;
}

// ============================================================================
// 6. AÇÕES DO USUÁRIO
// ============================================================================

function toggleSessaoConcluida(sessao) {
  if (!state.sessoesUser[sessao]) return;
  const curr = Boolean(state.sessoesUser[sessao].concluida);
  state.sessoesUser[sessao].concluida = !curr;
  if (!curr && !state.sessoesUser[sessao].data) {
    state.sessoesUser[sessao].data = new Date().toISOString().slice(0, 10);
  }
  saveState();
  recalculateAll();
  renderMain();
}

function updateSessaoField(sessao, field, val) {
  if (!state.sessoesUser[sessao]) return;
  state.sessoesUser[sessao][field] = val;
  if (field === 'feitas' && Number(val) > 0) {
    state.sessoesUser[sessao].concluida = true;
    if (!state.sessoesUser[sessao].data) {
      state.sessoesUser[sessao].data = new Date().toISOString().slice(0, 10);
    }
  }
  saveState();
  recalculateAll();
  renderMain();
}

function toggleMiniSim(key) {
  if (!state.miniSimulados[key]) return;
  state.miniSimulados[key].feito = !state.miniSimulados[key].feito;
  saveState();
  renderMain();
}

function updateMiniSimAcertos(key, val) {
  if (!state.miniSimulados[key]) return;
  state.miniSimulados[key].acertos = val;
  if (val !== '' && Number(val) >= 0) {
    state.miniSimulados[key].feito = true;
  }
  saveState();
  renderMain();
}

function ajustarNumeroVolta() {
  const input = prompt('Informe o número da volta atual (1, 2, 3...):', String(state.voltaNumero));
  if (input === null) return;
  const num = parseInt(input, 10);
  if (!isNaN(num) && num >= 1) {
    state.voltaNumero = num;
    saveState();
    recalculateAll();
    renderMain();
    showToast(`Volta ajustada para #${num} (Meta ≥ ${num >= 3 ? '65%' : '50%'}).`, 'info');
  }
}

function concluirVoltaEIniciarNova() {
  const feitas = computed.totalFeitas;
  const acertos = computed.totalAcertos;
  const msg = feitas > 0
    ? `Arquivar a Volta #${state.voltaNumero} (${acertos}/${feitas} = ${fmtPct(computed.pctGlobal, 1)}) e iniciar a Volta #${state.voltaNumero + 1}?`
    : `Iniciar a Volta #${state.voltaNumero + 1} com as 7 sessões limpas?`;

  if (!confirm(msg)) return;

  if (feitas > 0) {
    state.historicoVoltas.unshift({
      volta: state.voltaNumero,
      dataConclusao: new Date().toLocaleDateString('pt-BR'),
      feitas,
      acertos,
      pct: acertos / feitas,
      meta: computed.metaAtual
    });
  }

  state.voltaNumero += 1;
  (INITIAL_DATA.cicloOab || []).forEach(s => {
    state.sessoesUser[s.sessao] = {
      concluida: false,
      data: '',
      feitas: '',
      acertos: '',
      diagnostico: ''
    };
  });

  saveState();
  recalculateAll();
  renderMain();
  showToast(`Volta #${state.voltaNumero} iniciada! Meta: ≥ ${state.voltaNumero >= 3 ? '65%' : '50%'}.`, 'success');
}

// ============================================================================
// 7. CRONÔMETRO, BACKUP JSON, RESET E TEMA
// ============================================================================

function updateTimerDisplay() {
  const el = document.getElementById('pomodoroDisplay');
  if (!el) return;
  const mins = Math.floor(timerSeconds / 60);
  const secs = timerSeconds % 60;
  el.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function setTimerPreset(mins, btnEl) {
  if (timerRunning) {
    clearInterval(timerInterval);
    timerRunning = false;
    const toggleBtn = document.getElementById('btnTimerToggle');
    if (toggleBtn) toggleBtn.textContent = '▶';
  }
  timerPresetMinutes = mins;
  timerSeconds = mins * 60;
  document.querySelectorAll('.timer-preset-btn').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  updateTimerDisplay();
}

function toggleTimer() {
  const btn = document.getElementById('btnTimerToggle');
  if (timerRunning) {
    clearInterval(timerInterval);
    timerRunning = false;
    if (btn) btn.textContent = '▶';
  } else {
    timerRunning = true;
    if (btn) btn.textContent = '⏸';
    timerInterval = setInterval(() => {
      if (timerSeconds > 0) {
        timerSeconds--;
        updateTimerDisplay();
      } else {
        clearInterval(timerInterval);
        timerRunning = false;
        if (btn) btn.textContent = '▶';
        showToast(`Tempo concluído (${timerPresetMinutes} min)!`, 'success');
      }
    }, 1000);
  }
}

function resetTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  timerSeconds = timerPresetMinutes * 60;
  const btn = document.getElementById('btnTimerToggle');
  if (btn) btn.textContent = '▶';
  updateTimerDisplay();
}

function exportBackupJson() {
  const payload = {
    voltaNumero: state.voltaNumero,
    sessoesUser: state.sessoesUser,
    miniSimulados: state.miniSimulados,
    historicoVoltas: state.historicoVoltas,
    exportedAt: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ciclo-oab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup JSON exportado!', 'success');
}

function importBackupJson(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed.sessoesUser) {
        state.voltaNumero = Number(parsed.voltaNumero) || 1;
        Object.keys(parsed.sessoesUser).forEach(k => {
          if (state.sessoesUser[k]) {
            state.sessoesUser[k] = { ...state.sessoesUser[k], ...parsed.sessoesUser[k] };
          }
        });
        if (parsed.miniSimulados) state.miniSimulados = parsed.miniSimulados;
        if (Array.isArray(parsed.historicoVoltas)) state.historicoVoltas = parsed.historicoVoltas;
        saveState();
        recalculateAll();
        renderMain();
        showToast('Backup restaurado com sucesso!', 'success');
      } else {
        showToast('Arquivo JSON inválido para este painel.', 'danger');
      }
    } catch (err) {
      showToast('Erro ao ler o arquivo JSON.', 'danger');
    }
  };
  reader.readAsText(file);
}

function resetToDefault() {
  if (!confirm('Deseja apagar todas as marcações e voltar para a Volta #1 zerada?')) return;
  initStateFromDefault();
  saveState();
  recalculateAll();
  renderMain();
  showToast('Painel restaurado para a Volta #1.', 'info');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  if (typeof setTimeout === 'function') {
    setTimeout(() => el.remove(), 3200);
  }
}

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
}

// ============================================================================
// 8. BOOTSTRAP NO DOM
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  loadState();
  recalculateAll();
  renderMain();
  updateTimerDisplay();

  document.getElementById('btnTimerToggle')?.addEventListener('click', toggleTimer);
  document.getElementById('btnTimerReset')?.addEventListener('click', resetTimer);
  document.getElementById('btnExportBackup')?.addEventListener('click', exportBackupJson);
  document.getElementById('inputImportBackup')?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      importBackupJson(e.target.files[0]);
      e.target.value = '';
    }
  });
  document.getElementById('btnResetState')?.addEventListener('click', resetToDefault);
  document.getElementById('btnThemeToggle')?.addEventListener('click', toggleTheme);

  initFirebaseSync();
  checkAuthOnStartup();
});
