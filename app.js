/* =========================================================
   UKKP Hospital Baling — Platform Kerja, Komunikasi & Penggera
   Pure Client-Side + Optional Supabase Realtime + Telegram Bot
   ========================================================= */

(() => {
  'use strict';

  const STORAGE_KEY = 'ukkp_baling_state_v1';
  const DEVICE_PREFS_KEY = 'ukkp_baling_device_v1';
  const ADMIN_PRIMARY_EMAIL = 'ukkp.hbaling@moh.gov.my';

  const STEP_TEMPLATES = {
    nsi: [
      'Terima & semak borang WEHU / laporan insiden awal',
      'Hubungi staf terlibat & jadualkan saringan darah (Baseline)',
      'Semak status imunisasi Hepatitis B & beri kaunseling',
      'Rekod tindakan pembetulan & tutup kes dalam daftar UKKP'
    ],
    audit: [
      'Sediakan senarai semak audit keselamatan wad/unit',
      'Jalankan pemeriksaan fizikal di lokasi bersama staf bertugas',
      'Ambil gambar bukti & rekod penemuan ketidakpatuhan',
      'Serahkan laporan ringkas kepada ketua wad untuk tindakan'
    ],
    api: [
      'Semak meter tekanan & pin keselamatan alat pemadam api',
      'Pastikan tarikh pemeriksaan bomba/servis masih sah',
      'Semak laluan kecemasan & papan tanda keluar bebas halangan',
      'Tandatangan kad rekod pemeriksaan & kemaskini inventori'
    ]
  };

  const SQL_SCHEMA_SNIPPET = `-- Jalankan skrip ini dalam Supabase SQL Editor (Project -> SQL Editor)
create table if not exists public.ukkp_staff (
  id text primary key,
  name text not null,
  role text not null default '',
  email text default '',
  is_admin boolean default false,
  color text not null default '#0f766e',
  telegram text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_tasks (
  id text primary key,
  title text not null,
  description text default '',
  category text default 'Keselamatan',
  priority text default 'sederhana',
  status text default 'pending',
  location text default '',
  due_at timestamptz not null,
  pic_id text default '',
  assignee_ids jsonb default '[]'::jsonb,
  steps jsonb default '[]'::jsonb,
  comments jsonb default '[]'::jsonb,
  logs jsonb default '[]'::jsonb,
  warn_sent_at timestamptz,
  last_alarm_sent_at timestamptz,
  created_by text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_daily_routines (
  id text primary key,
  title text not null,
  category text default 'Keselamatan',
  target_time text default '11:00',
  assignee_ids jsonb default '[]'::jsonb,
  today_date text default '',
  today_status text default 'pending',
  updated_by text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_programs (
  id text primary key,
  title text not null,
  program_date text not null,
  location text default '',
  status text default 'planned',
  progress integer default 0,
  assignee_ids jsonb default '[]'::jsonb,
  notes text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_messages (
  id text primary key,
  sender_id text not null,
  sender_name text not null,
  channel text default 'Umum',
  body text not null,
  created_at timestamptz default now()
);

create table if not exists public.ukkp_config (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

-- Buka akses untuk pasukan unit (guna PIN sistem dalam aplikasi untuk kawalan asas)
alter table public.ukkp_staff enable row level security;
alter table public.ukkp_tasks enable row level security;
alter table public.ukkp_daily_routines enable row level security;
alter table public.ukkp_programs enable row level security;
alter table public.ukkp_messages enable row level security;
alter table public.ukkp_config enable row level security;

create policy "ukkp_staff_all" on public.ukkp_staff for all using (true) with check (true);
create policy "ukkp_tasks_all" on public.ukkp_tasks for all using (true) with check (true);
create policy "ukkp_daily_all" on public.ukkp_daily_routines for all using (true) with check (true);
create policy "ukkp_programs_all" on public.ukkp_programs for all using (true) with check (true);
create policy "ukkp_messages_all" on public.ukkp_messages for all using (true) with check (true);
create policy "ukkp_config_all" on public.ukkp_config for all using (true) with check (true);`;

  // ---------- Utility Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateStr(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function toDatetimeLocalValue(isoOrDate) {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDateTimeMy(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('ms-MY', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  }

  function formatTimeMy(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', hour12: true });
  }

  function formatDurationDiff(ms) {
    const abs = Math.abs(ms);
    const totalMins = Math.floor(abs / 60000);
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    const parts = [];
    if (days > 0) parts.push(`${days}h`);
    if (hours > 0) parts.push(`${hours}j`);
    parts.push(`${mins}m`);
    return parts.join(' ');
  }

  function initials(name) {
    const words = String(name || '?').trim().split(/\s+/);
    return words.slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';
  }

  // ---------- Default Demo Seed Data for UKKP Hospital Baling ----------
  function createSeedState() {
    const now = Date.now();
    const today = getLocalDateStr();
    const plusHours = (h) => new Date(now + h * 3600000).toISOString();
    const minusMins = (m) => new Date(now - m * 60000).toISOString();

    const staff = [
      { id: 'staf_ketua', name: 'Ketua Unit UKKP', role: 'Penyelaras / Ketua Unit', email: ADMIN_PRIMARY_EMAIL, is_admin: true, color: '#0f766e', telegram: '' },
      { id: 'staf_1', name: 'Staf 1 (Aiman)', role: 'Pen. Peg. Keselamatan & Kesihatan', email: '', is_admin: false, color: '#0284c7', telegram: '' },
      { id: 'staf_2', name: 'Staf 2 (Nadia)', role: 'Jururawat Kesihatan Pekerjaan', email: '', is_admin: false, color: '#7c3aed', telegram: '' },
      { id: 'staf_3', name: 'Staf 3 (Hafiz)', role: 'Pembantu Kesihatan Awam', email: '', is_admin: false, color: '#d97706', telegram: '' }
    ];

    const tasks = [
      {
        id: uid('tsk'),
        title: 'Siasatan & Susulan Laporan Needle Stick Injury (NSI) Wad Kecemasan',
        description: 'Semak borang WEHU, pastikan staf terlibat telah menjalani saringan darah dan kaunseling pasca-pendedahan.',
        category: 'Laporan Insiden / NSI',
        priority: 'kritikal',
        status: 'in_progress',
        location: 'Unit Kecemasan & Trauma',
        due_at: plusHours(2),
        pic_id: 'staf_2',
        assignee_ids: ['staf_1', 'staf_2'],
        steps: [
          { id: uid('stp'), text: 'Terima & semak borang WEHU dari Unit Kecemasan', done: true, done_by: 'Staf 2 (Nadia)', done_at: minusMins(40) },
          { id: uid('stp'), text: 'Semak rekod imunisasi Hepatitis B staf terlibat', done: true, done_by: 'Staf 1 (Aiman)', done_at: minusMins(25) },
          { id: uid('stp'), text: 'Jadualkan ujian darah baseline & kaunseling doktor', done: false, done_by: '', done_at: '' },
          { id: uid('stp'), text: 'Rekod penutupan kes & hantar rumusan kepada Ketua Unit', done: false, done_by: '', done_at: '' }
        ],
        comments: [
          {
            id: uid('cmt'),
            author_id: 'staf_2',
            author_name: 'Staf 2 (Nadia)',
            text: 'Borang WEHU telah diterima. Sedang semak rekod vaksinasi Hep B bersama Staf 1.',
            created_at: minusMins(25)
          }
        ],
        logs: [
          { text: 'Tugasan dicipta oleh Ketua Unit UKKP', at: minusMins(90) },
          { text: 'Status ditukar ke Sedang Dijalankan oleh Staf 2 (Nadia)', at: minusMins(25) }
        ],
        warn_sent_at: null,
        last_alarm_sent_at: null,
        created_by: 'staf_ketua',
        created_at: minusMins(90),
        updated_at: minusMins(25)
      },
      {
        id: uid('tsk'),
        title: 'Pemeriksaan Alat Pemadam Api & Pintu Kecemasan Blok Wad Lama',
        description: 'Semak tarikh luput tekanan silinder dan pastikan laluan keluar kecemasan bebas halangan katil/troli.',
        category: 'Audit & Pemeriksaan',
        priority: 'tinggi',
        status: 'pending',
        location: 'Blok Wad Lelaki & Perempuan',
        due_at: minusMins(20),
        pic_id: 'staf_1',
        assignee_ids: ['staf_1', 'staf_3'],
        steps: [
          { id: uid('stp'), text: 'Periksa tekanan tolok & pin keselamatan setiap silinder', done: false, done_by: '', done_at: '' },
          { id: uid('stp'), text: 'Pastikan pintu keluar kecemasan & koridor bebas halangan', done: false, done_by: '', done_at: '' },
          { id: uid('stp'), text: 'Tandatangan kad rekod pemeriksaan & lapor kerosakan jika ada', done: false, done_by: '', done_at: '' }
        ],
        comments: [],
        logs: [{ text: 'Tugasan dicipta oleh Ketua Unit UKKP', at: minusMins(180) }],
        warn_sent_at: null,
        last_alarm_sent_at: null,
        created_by: 'staf_ketua',
        created_at: minusMins(180),
        updated_at: minusMins(180)
      },
      {
        id: uid('tsk'),
        title: 'Kemaskini Rekod Imunisasi Influenza & Hepatitis B Staf Baru',
        description: 'Sahkan status dos vaksinasi bagi 12 orang anggota baharu penempatan Disember.',
        category: 'Kesihatan Pekerjaan',
        priority: 'sederhana',
        status: 'pending',
        location: 'Klinik Sejahtera / UKKP',
        due_at: plusHours(6),
        pic_id: 'staf_2',
        assignee_ids: ['staf_2', 'staf_3'],
        steps: [
          { id: uid('stp'), text: 'Dapatkan senarai nama staf baru dari Unit Sumber Manusia', done: true, done_by: 'Staf 2 (Nadia)', done_at: minusMins(50) },
          { id: uid('stp'), text: 'Semak buku/rekod vaksinasi terdahulu setiap staf', done: false, done_by: '', done_at: '' },
          { id: uid('stp'), text: 'Tetapkan tarikh suntikan susulan di Klinik Sejahtera', done: false, done_by: '', done_at: '' }
        ],
        comments: [],
        logs: [{ text: 'Tugasan dicipta oleh Staf 2 (Nadia)', at: minusMins(60) }],
        warn_sent_at: null,
        last_alarm_sent_at: null,
        created_by: 'staf_2',
        created_at: minusMins(60),
        updated_at: minusMins(60)
      },
      {
        id: uid('tsk'),
        title: 'Penghantaran Laporan Bulanan Keselamatan ke JKKP Hospital',
        description: 'Ringkasan audit keselamatan wad dan statistik insiden suku tahun.',
        category: 'Pentadbiran',
        priority: 'sederhana',
        status: 'completed',
        location: 'Pejabat UKKP Hospital Baling',
        due_at: plusHours(10),
        pic_id: 'staf_ketua',
        assignee_ids: ['staf_ketua', 'staf_1'],
        steps: [
          { id: uid('stp'), text: 'Kumpul statistik insiden & audit sepanjang bulan', done: true, done_by: 'Staf 1 (Aiman)', done_at: minusMins(90) },
          { id: uid('stp'), text: 'Semakan & pengesahan oleh Ketua Unit UKKP', done: true, done_by: 'Ketua Unit UKKP', done_at: minusMins(60) },
          { id: uid('stp'), text: 'Hantar laporan rasmi ke sekretariat JKKP Hospital', done: true, done_by: 'Staf 1 (Aiman)', done_at: minusMins(45) }
        ],
        comments: [],
        logs: [
          { text: 'Tugasan dicipta oleh Ketua Unit UKKP', at: minusMins(300) },
          { text: 'Ditanda Selesai oleh Staf 1 (Aiman)', at: minusMins(45) }
        ],
        warn_sent_at: null,
        last_alarm_sent_at: null,
        created_by: 'staf_ketua',
        created_at: minusMins(300),
        updated_at: minusMins(45)
      }
    ];

    const daily_routines = [
      {
        id: uid('dly'),
        title: 'Semakan Peti Aduan & Borang Insiden / NSI Harian',
        category: 'Keselamatan',
        target_time: '09:30',
        assignee_ids: ['staf_1', 'staf_2'],
        today_date: today,
        today_status: 'completed',
        updated_by: 'Staf 1 (Aiman)',
        updated_at: new Date().toISOString()
      },
      {
        id: uid('dly'),
        title: 'Pemantauan Pengurusan Sisa Klinikal & Tong Tajam (Sharp Bin)',
        category: 'Audit & Pemeriksaan',
        target_time: '11:30',
        assignee_ids: ['staf_3', 'staf_1'],
        today_date: today,
        today_status: 'in_progress',
        updated_by: 'Staf 3 (Hafiz)',
        updated_at: new Date().toISOString()
      },
      {
        id: uid('dly'),
        title: 'Semakan Stok PPE & Kebersihan Bilik Isolasi / Stor UKKP',
        category: 'Kesihatan Pekerjaan',
        target_time: '14:30',
        assignee_ids: ['staf_2', 'staf_3'],
        today_date: today,
        today_status: 'pending',
        updated_by: '',
        updated_at: new Date().toISOString()
      },
      {
        id: uid('dly'),
        title: 'Kemaskini Log Harian & Serahan Kerja Pending Petang',
        category: 'Pentadbiran',
        target_time: '16:30',
        assignee_ids: ['staf_ketua', 'staf_1', 'staf_2', 'staf_3'],
        today_date: today,
        today_status: 'pending',
        updated_by: '',
        updated_at: new Date().toISOString()
      }
    ];

    const nextWeek = new Date(now + 7 * 86400000);
    const nextMonth = new Date(now + 20 * 86400000);

    const programs = [
      {
        id: uid('prg'),
        title: 'Latihan Kebakaran & Pengungsian Bangunan (Fire Drill) Hospital Baling',
        program_date: getLocalDateStr(nextWeek),
        location: 'Blok Utama & Tapak Perhimpunan Kecemasan',
        status: 'ongoing',
        progress: 65,
        assignee_ids: ['staf_ketua', 'staf_1', 'staf_3'],
        notes: 'Surat kepada Balai Bomba Baling telah dihantar. Perlu semak sistem pembesar suara kecemasan bersama unit kejuruteraan.',
        updated_at: new Date().toISOString()
      },
      {
        id: uid('prg'),
        title: 'Kempen Kesihatan Pekerjaan: Saringan KOSPEN WOW & Ergonomik Staf',
        program_date: getLocalDateStr(nextMonth),
        location: 'Dewan Serbaguna Hospital Baling',
        status: 'planned',
        progress: 25,
        assignee_ids: ['staf_2', 'staf_1'],
        notes: 'Sediakan borang saringan BMI, tekanan darah dan poster teknik angkat beban selamat.',
        updated_at: new Date().toISOString()
      }
    ];

    const messages = [
      {
        id: uid('msg'),
        sender_id: 'staf_ketua',
        sender_name: 'Ketua Unit UKKP',
        channel: 'Umum',
        body: 'Selamat pagi pasukan UKKP Hospital Baling. Sila kemaskini status tugasan masing-masing dan maklumkan jika perlu bantuan staf lain di wad.',
        created_at: minusMins(120)
      },
      {
        id: uid('msg'),
        sender_id: 'staf_2',
        sender_name: 'Staf 2 (Nadia)',
        channel: 'Urgent',
        body: 'Saya dan Staf 1 (Aiman) sedang uruskan susulan NSI Unit Kecemasan sekarang.',
        created_at: minusMins(24)
      }
    ];

    const config = {
      telegram: {
        botToken: '',
        chatId: '',
        cooldownMinutes: 30,
        warnBeforeMinutes: 30,
        autoEnabled: false,
        notifyStatusChange: true,
        waWebhookUrl: ''
      },
      access: {
        adminEmails: [ADMIN_PRIMARY_EMAIL]
      },
      pin: ''
    };

    return { staff, tasks, daily_routines, programs, messages, config };
  }

  function normalizeState(s) {
    if (!s || typeof s !== 'object') return createSeedState();
    s.config = s.config || {};
    s.config.telegram = s.config.telegram || {};
    s.config.access = s.config.access || { adminEmails: [ADMIN_PRIMARY_EMAIL] };
    if (!Array.isArray(s.config.access.adminEmails)) s.config.access.adminEmails = [ADMIN_PRIMARY_EMAIL];
    const normalizedEmails = Array.from(
      new Set(
        [ADMIN_PRIMARY_EMAIL, ...s.config.access.adminEmails]
          .map((e) => String(e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    s.config.access.adminEmails = normalizedEmails;

    const seed = createSeedState();
    s.staff = (s.staff || []).map((st) => {
      const email = st.email || (st.id === 'staf_ketua' ? ADMIN_PRIMARY_EMAIL : '');
      const isAdmin = Boolean(st.is_admin) || (email && normalizedEmails.includes(email.toLowerCase()));
      return { ...st, email, is_admin: isAdmin };
    });

    s.tasks = (s.tasks || []).map((t) => {
      const assignees = Array.isArray(t.assignee_ids) ? t.assignee_ids : [];
      const picId = t.pic_id || assignees[0] || (s.staff[0] ? s.staff[0].id : '');
      let steps = Array.isArray(t.steps) ? t.steps : [];
      if (steps.length === 0) {
        const matchSeed = seed.tasks.find((st) => st.title === t.title);
        if (matchSeed && Array.isArray(matchSeed.steps)) {
          steps = matchSeed.steps;
        }
      }
      return { ...t, pic_id: picId, assignee_ids: assignees, steps };
    });
    return s;
  }

  // ---------- Application State & Device Preferences ----------
  let state = normalizeState(loadLocalState());
  let devicePrefs = loadDevicePrefs();
  let supabaseClient = null;
  let realtimeChannels = [];
  let syncIntervalId = null;
  let alarmIntervalId = null;
  let lastBeepAt = 0;
  let snoozedUntil = 0;
  let currentView = 'dashboard';
  let taskLayout = 'kanban';
  let activeChatChannel = 'all';
  let currentDetailTaskId = null;
  let draftSteps = [];
  let lastAlarmCheckBusy = false;

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.staff)) return parsed;
      }
    } catch (_) {}
    const seed = createSeedState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  function saveLocalState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function loadDevicePrefs() {
    try {
      const raw = localStorage.getItem(DEVICE_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          activeStaffId: 'staf_ketua',
          audioEnabled: true,
          adminEmail: ADMIN_PRIMARY_EMAIL,
          adminUnlocked: true,
          sbUrl: '',
          sbAnonKey: '',
          ...parsed
        };
      }
    } catch (_) {}
    return {
      activeStaffId: 'staf_ketua',
      audioEnabled: true,
      adminEmail: ADMIN_PRIMARY_EMAIL,
      adminUnlocked: true,
      sbUrl: '',
      sbAnonKey: ''
    };
  }

  function saveDevicePrefs() {
    localStorage.setItem(DEVICE_PREFS_KEY, JSON.stringify(devicePrefs));
  }

  function getActiveStaff() {
    return state.staff.find((s) => s.id === devicePrefs.activeStaffId) || state.staff[0] || { id: 'staf_ketua', name: 'Ketua Unit', color: '#0f766e' };
  }

  function getStaffById(id) {
    return state.staff.find((s) => s.id === id);
  }

  function getAdminEmails() {
    const list = state.config?.access?.adminEmails || [ADMIN_PRIMARY_EMAIL];
    return Array.from(new Set([ADMIN_PRIMARY_EMAIL, ...list.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)]));
  }

  function isAdminActive() {
    const adminEmails = getAdminEmails();
    const active = getActiveStaff();
    const activeEmail = String(active?.email || '').trim().toLowerCase();
    if (devicePrefs.adminUnlocked && devicePrefs.adminEmail && adminEmails.includes(devicePrefs.adminEmail.toLowerCase())) {
      return true;
    }
    if (devicePrefs.adminUnlocked !== false && (active?.is_admin || (activeEmail && adminEmails.includes(activeEmail)))) {
      return true;
    }
    return false;
  }

  function requireAdmin(actionLabel = 'tindakan ini') {
    if (isAdminActive()) return true;
    showToast(`Akses Penuh Admin diperlukan untuk ${actionLabel}. Log masuk menggunakan e-mel ${ADMIN_PRIMARY_EMAIL}.`, 'warning');
    openAdminModal();
    return false;
  }

  // ---------- Toast & Audio ----------
  function showToast(msg, type = 'default') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('#toastContainer').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function playAlarmBeep() {
    if (!devicePrefs.audioEnabled) return;
    if (Date.now() < snoozedUntil) return;
    if (Date.now() - lastBeepAt < 120000) return; // Max sekali setiap 2 minit supaya tidak memekakkan telinga
    lastBeepAt = Date.now();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.25, 0.5].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = offset === 0.25 ? 980 : 780;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + offset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.22);
      });
    } catch (_) {}
  }

  // ---------- Supabase Sync Layer ----------
  function updateSyncBadge(connected, label) {
    const pill = $('#syncStatusPill');
    const dot = pill.querySelector('.dot');
    dot.className = `dot ${connected ? 'online' : 'offline'}`;
    $('#syncStatusText').textContent = label;
    $('#mobileSyncMini').textContent = connected ? 'Sync Online' : 'Tempatan';
  }

  async function initSupabase(url, key, { pullNow = true } = {}) {
    if (!url || !key) {
      supabaseClient = null;
      updateSyncBadge(false, 'Mod Tempatan (Demo)');
      return false;
    }
    if (!window.supabase || !window.supabase.createClient) {
      showToast('Pustaka Supabase sedang dimuatkan, cuba sebentar lagi.', 'warning');
      return false;
    }
    try {
      supabaseClient = window.supabase.createClient(url.trim(), key.trim());
      if (pullNow) {
        await pullAllFromSupabase();
      }
      setupSupabaseRealtime();
      updateSyncBadge(true, 'Sync Online Aktif');
      $('#sbConnectionLog').textContent = `Berjaya disambungkan ke ${url.trim()} pada ${formatTimeMy(new Date().toISOString())}.`;
      return true;
    } catch (err) {
      console.error(err);
      updateSyncBadge(false, 'Ralat Sambungan Cloud');
      $('#sbConnectionLog').textContent = `Ralat sambungan: ${err.message || err}`;
      showToast('Gagal menyambung ke Supabase. Semak URL, Key & SQL Schema.', 'danger');
      return false;
    }
  }

  async function pullAllFromSupabase() {
    if (!supabaseClient) return;
    const [rStaff, rTasks, rDaily, rPrograms, rMsgs, rCfg] = await Promise.all([
      supabaseClient.from('ukkp_staff').select('*'),
      supabaseClient.from('ukkp_tasks').select('*'),
      supabaseClient.from('ukkp_daily_routines').select('*'),
      supabaseClient.from('ukkp_programs').select('*'),
      supabaseClient.from('ukkp_messages').select('*').order('created_at', { ascending: true }).limit(120),
      supabaseClient.from('ukkp_config').select('*').eq('id', 'main').maybeSingle()
    ]);

    const firstErr = [rStaff, rTasks, rDaily, rPrograms, rMsgs, rCfg].find((r) => r.error)?.error;
    if (firstErr) throw firstErr;

    if (rStaff.data && rStaff.data.length > 0) state.staff = rStaff.data;
    if (rTasks.data) state.tasks = rTasks.data;
    if (rDaily.data) state.daily_routines = rDaily.data;
    if (rPrograms.data) state.programs = rPrograms.data;
    if (rMsgs.data) state.messages = rMsgs.data;
    if (rCfg.data && rCfg.data.data) {
      state.config = { ...state.config, ...rCfg.data.data };
    }

    state = normalizeState(state);
    saveLocalState();
    renderAll();
  }

  async function pushAllToSupabase() {
    if (!supabaseClient) {
      showToast('Sila masukkan URL & Anon Key Supabase dahulu.', 'warning');
      return;
    }
    try {
      const ops = [];
      if (state.staff.length) ops.push(supabaseClient.from('ukkp_staff').upsert(state.staff));
      if (state.tasks.length) ops.push(supabaseClient.from('ukkp_tasks').upsert(state.tasks));
      if (state.daily_routines.length) ops.push(supabaseClient.from('ukkp_daily_routines').upsert(state.daily_routines));
      if (state.programs.length) ops.push(supabaseClient.from('ukkp_programs').upsert(state.programs));
      if (state.messages.length) ops.push(supabaseClient.from('ukkp_messages').upsert(state.messages));
      ops.push(supabaseClient.from('ukkp_config').upsert({ id: 'main', data: state.config, updated_at: new Date().toISOString() }));

      const results = await Promise.all(ops);
      const err = results.find((r) => r.error)?.error;
      if (err) throw err;
      showToast('Semua data berjaya dimuat naik ke Supabase Cloud!', 'success');
      await pullAllFromSupabase();
    } catch (err) {
      console.error(err);
      showToast(`Ralat muat naik cloud: ${err.message}`, 'danger');
    }
  }

  async function syncRow(table, row) {
    saveLocalState();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from(table).upsert(row);
    if (error) console.warn(`Sync upsert ${table} gagal:`, error.message);
  }

  async function deleteRow(table, id) {
    saveLocalState();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from(table).delete().eq('id', id);
    if (error) console.warn(`Sync delete ${table} gagal:`, error.message);
  }

  function setupSupabaseRealtime() {
    realtimeChannels.forEach((ch) => supabaseClient?.removeChannel(ch));
    realtimeChannels = [];
    if (!supabaseClient) return;

    const channel = supabaseClient
      .channel('ukkp-baling-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ukkp_tasks' }, () => pullAllFromSupabase().catch(() => {}))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ukkp_daily_routines' }, () => pullAllFromSupabase().catch(() => {}))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ukkp_programs' }, () => pullAllFromSupabase().catch(() => {}))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ukkp_messages' }, () => pullAllFromSupabase().catch(() => {}))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ukkp_staff' }, () => pullAllFromSupabase().catch(() => {}))
      .subscribe();

    realtimeChannels.push(channel);

    if (syncIntervalId) clearInterval(syncIntervalId);
    syncIntervalId = setInterval(() => {
      if (supabaseClient) pullAllFromSupabase().catch(() => {});
    }, 25000);
  }

  // ---------- Telegram & WhatsApp Messaging ----------
  async function sendTelegramMessage(text, { silent = false } = {}) {
    const { botToken, chatId } = state.config.telegram || {};
    if (!botToken || !chatId) {
      if (!silent) showToast('Bot Token atau Chat ID Telegram belum diisi dalam Tetapan.', 'warning');
      return false;
    }
    try {
      const form = new URLSearchParams();
      form.append('chat_id', chatId.trim());
      form.append('text', text);
      form.append('parse_mode', 'HTML');

      const res = await fetch(`https://api.telegram.org/bot${botToken.trim()}/sendMessage`, {
        method: 'POST',
        body: form
      });
      const json = await res.json();
      if (!json.ok) {
        if (!silent) showToast(`Telegram ralat: ${json.description || 'Gagal hantar'}`, 'danger');
        return false;
      }
      if (!silent) showToast('Mesej peringatan berjaya dihantar ke Telegram Group!', 'success');
      return true;
    } catch (err) {
      if (!silent) showToast('Gagal menghubungi API Telegram. Semak sambungan internet.', 'danger');
      return false;
    }
  }

  async function sendWhatsappWebhook(text) {
    const url = (state.config.telegram?.waWebhookUrl || '').trim();
    if (!url) return false;
    try {
      const sep = url.includes('?') ? '&' : '?';
      await fetch(`${url}${sep}text=${encodeURIComponent(text)}`, { mode: 'no-cors' });
      return true;
    } catch (_) {
      return false;
    }
  }

  function formatTaskTelegramAlert(task, mode = 'overdue') {
    const pic = getStaffById(task.pic_id);
    const picLabel = pic ? (pic.telegram ? `${pic.name} (${pic.telegram})` : pic.name) : 'Belum ditetapkan';
    const names = (task.assignee_ids || [])
      .map((id) => {
        const st = getStaffById(id);
        if (!st) return '';
        return st.telegram ? `${st.name} (${st.telegram})` : st.name;
      })
      .filter(Boolean)
      .join(', ') || 'Belum ditetapkan';

    const steps = task.steps || [];
    const doneSteps = steps.filter((s) => s.done).length;
    const stepSummary = steps.length ? `\n☑️ <b>Langkah Kerja:</b> ${doneSteps}/${steps.length} selesai` : '';

    const diffMs = new Date(task.due_at).getTime() - Date.now();
    const header =
      mode === 'overdue'
        ? `🚨 <b>AMARAN LEWAT HAD MASA — UKKP HOSPITAL BALING</b>`
        : mode === 'warn'
        ? `⏰ <b>PERINGATAN HAMPIR TAMAT MASA</b>`
        : `🔔 <b>PERINGATAN TUGASAN UKKP</b>`;

    const timeNote =
      diffMs <= 0
        ? `Lewat: <b>${formatDurationDiff(diffMs)}</b>`
        : `Baki Masa: <b>${formatDurationDiff(diffMs)}</b>`;

    const statusLabel = task.status === 'in_progress' ? 'Sedang Dijalankan' : 'Pending';

    return [
      header,
      ``,
      `📌 <b>Tugasan:</b> ${escapeHtml(task.title)}`,
      `📍 <b>Lokasi:</b> ${escapeHtml(task.location || '-')}`,
      `📊 <b>Status:</b> ${statusLabel}${stepSummary}`,
      `⏱️ <b>Had Masa:</b> ${formatDateTimeMy(task.due_at)} (${timeNote})`,
      `👤 <b>Pegawai Bertanggungjawab (Respon):</b> ${escapeHtml(picLabel)}`,
      `👥 <b>Staf Terlibat:</b> ${escapeHtml(names)}`,
      ``,
      `Mohon kemaskini status dalam sistem UKKP setelah tindakan diambil.`
    ].join('\n');
  }

  function buildWhatsappSummaryText() {
    const overdue = getOverdueTasks();
    const pending = state.tasks.filter((t) => t.status === 'pending');
    const prog = state.tasks.filter((t) => t.status === 'in_progress');
    const today = getLocalDateStr();
    const dailyDone = state.daily_routines.filter((d) => getDailyEffectiveStatus(d) === 'completed').length;

    const lines = [
      `*LAPORAN RINGKAS UKKP HOSPITAL BALING (${today})*`,
      `• Lewat Had Masa: ${overdue.length}`,
      `• Pending: ${pending.length}`,
      `• Sedang Dijalankan: ${prog.length}`,
      `• Kerja Harian Siap: ${dailyDone}/${state.daily_routines.length}`,
      ``
    ];

    if (overdue.length > 0) {
      lines.push(`🚨 *PERLU TINDAKAN SEGERA (LEWAT):*`);
      overdue.forEach((t, i) => {
        const picName = getStaffById(t.pic_id)?.name || '-';
        const staffNames = t.assignee_ids.map((id) => getStaffById(id)?.name || '').filter(Boolean).join(', ');
        lines.push(`${i + 1}. ${t.title} [Respon: ${picName} | Pasukan: ${staffNames}] — Lewat ${formatDurationDiff(Date.now() - new Date(t.due_at).getTime())}`);
      });
      lines.push(``);
    }

    if (prog.length > 0) {
      lines.push(`🔧 *SEDANG DIJALANKAN:*`);
      prog.forEach((t, i) => {
        const staffNames = t.assignee_ids.map((id) => getStaffById(id)?.name || '').filter(Boolean).join(', ');
        lines.push(`${i + 1}. ${t.title} (${staffNames})`);
      });
    }

    return lines.join('\n');
  }

  // ---------- Alarm & SLA Monitoring Engine ----------
  function getOverdueTasks() {
    const now = Date.now();
    return state.tasks.filter((t) => t.status !== 'completed' && new Date(t.due_at).getTime() <= now);
  }

  function getWarnSoonTasks() {
    const now = Date.now();
    const warnMs = ((state.config.telegram?.warnBeforeMinutes) || 30) * 60000;
    return state.tasks.filter((t) => {
      if (t.status === 'completed') return false;
      const diff = new Date(t.due_at).getTime() - now;
      return diff > 0 && diff <= warnMs;
    });
  }

  async function runAlarmMonitor() {
    if (lastAlarmCheckBusy) return;
    lastAlarmCheckBusy = true;
    try {
      const overdue = getOverdueTasks();
      const warnSoon = getWarnSoonTasks();
      const banner = $('#alarmBanner');

      if (overdue.length > 0) {
        banner.classList.remove('hidden');
        const first = overdue[0];
        const lateText = formatDurationDiff(Date.now() - new Date(first.due_at).getTime());
        $('#alarmBannerTitle').textContent = `AMARAN: ${overdue.length} TUGASAN MELEBIHI HAD MASA!`;
        $('#alarmBannerDesc').textContent = `"${first.title}" sudah lewat ${lateText}. Sila ambil tindakan atau kemaskini status.`;
        playAlarmBeep();

        if ('Notification' in window && Notification.permission === 'granted') {
          if (!first._browserNotified) {
            first._browserNotified = true;
            new Notification('UKKP Hospital Baling — Tugasan Lewat!', {
              body: `${first.title} telah melebihi had masa (${lateText}).`
            });
          }
        }
      } else {
        banner.classList.add('hidden');
      }

      // Penghantaran Automatik Telegram jika diaktifkan pada peranti ini
      const tg = state.config.telegram || {};
      if (tg.autoEnabled && tg.botToken && tg.chatId) {
        const cooldownMs = Math.max(5, Number(tg.cooldownMinutes) || 30) * 60000;
        const now = Date.now();

        for (const task of overdue) {
          const lastSent = task.last_alarm_sent_at ? new Date(task.last_alarm_sent_at).getTime() : 0;
          if (!lastSent || now - lastSent >= cooldownMs) {
            const msg = formatTaskTelegramAlert(task, 'overdue');
            const ok = await sendTelegramMessage(msg, { silent: true });
            if (ok) {
              task.last_alarm_sent_at = new Date().toISOString();
              task.updated_at = new Date().toISOString();
              await syncRow('ukkp_tasks', task);
              await sendWhatsappWebhook(msg.replace(/<[^>]+>/g, ''));
            }
          }
        }

        for (const task of warnSoon) {
          if (!task.warn_sent_at) {
            const msg = formatTaskTelegramAlert(task, 'warn');
            const ok = await sendTelegramMessage(msg, { silent: true });
            if (ok) {
              task.warn_sent_at = new Date().toISOString();
              task.updated_at = new Date().toISOString();
              await syncRow('ukkp_tasks', task);
            }
          }
        }
      }
    } finally {
      lastAlarmCheckBusy = false;
    }
  }

  // ---------- Daily Routine Helpers ----------
  function getDailyEffectiveStatus(routine) {
    const today = getLocalDateStr();
    if (routine.today_date !== today) return 'pending';
    return routine.today_status || 'pending';
  }

  function isDailyOverdue(routine) {
    if (getDailyEffectiveStatus(routine) === 'completed') return false;
    if (!routine.target_time) return false;
    const [hh, mm] = routine.target_time.split(':').map(Number);
    const target = new Date();
    target.setHours(hh || 0, mm || 0, 0, 0);
    return Date.now() > target.getTime();
  }

  // ---------- Render Helpers ----------
  function renderStaffCheckboxes(containerId, selectedIds = []) {
    const box = $(containerId);
    box.innerHTML = state.staff
      .map(
        (s) => `
      <label class="assignee-option">
        <input type="checkbox" value="${escapeHtml(s.id)}" ${selectedIds.includes(s.id) ? 'checked' : ''} />
        <span>${escapeHtml(s.name)}</span>
      </label>
    `
      )
      .join('');
  }

  function getCheckedStaffIds(containerId) {
    return $$(`${containerId} input[type="checkbox"]:checked`).map((el) => el.value);
  }

  function renderAssigneeChips(ids = []) {
    if (!ids || ids.length === 0) return '<span class="muted">Tiada staf</span>';
    return `<div class="avatar-stack">${ids
      .map((id) => {
        const s = getStaffById(id);
        if (!s) return '';
        return `<span class="staff-chip"><span class="avatar avatar-sm" style="background:${escapeHtml(s.color)}">${initials(s.name)}</span>${escapeHtml(s.name.split(' (')[0])}</span>`;
      })
      .join('')}</div>`;
  }

  function statusBadgeHtml(status) {
    if (status === 'completed') return '<span class="badge badge-completed">✅ Selesai</span>';
    if (status === 'in_progress') return '<span class="badge badge-progress">🔧 Sedang Dijalankan</span>';
    return '<span class="badge badge-pending">⏳ Pending</span>';
  }

  function priorityBadgeHtml(prio) {
    const labels = {
      kritikal: '🔴 Kritikal',
      tinggi: '🟠 Tinggi',
      sederhana: '🟡 Sederhana',
      rendah: '🟢 Rendah'
    };
    return `<span class="badge prio-${escapeHtml(prio)}">${labels[prio] || prio}</span>`;
  }

  function deadlineBadgeHtml(task) {
    if (task.status === 'completed') {
      return `<span class="badge badge-neutral">Siap pada ${formatTimeMy(task.updated_at)}</span>`;
    }
    const diff = new Date(task.due_at).getTime() - Date.now();
    if (diff <= 0) {
      return `<span class="badge badge-overdue">🚨 LEWAT ${formatDurationDiff(diff)}</span>`;
    }
    const warnMs = ((state.config.telegram?.warnBeforeMinutes) || 30) * 60000;
    if (diff <= warnMs) {
      return `<span class="badge badge-warn-soon">⏰ Baki ${formatDurationDiff(diff)}</span>`;
    }
    return `<span class="badge badge-neutral">🕒 Baki ${formatDurationDiff(diff)}</span>`;
  }

  // ---------- View Rendering ----------
  function renderTopStaffSelector() {
    const sel = $('#activeStaffSelect');
    const filterSel = $('#taskStaffFilter');
    const prevFilter = filterSel.value;

    sel.innerHTML = state.staff
      .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
      .join('');
    if (!state.staff.some((s) => s.id === devicePrefs.activeStaffId) && state.staff[0]) {
      devicePrefs.activeStaffId = state.staff[0].id;
    }
    sel.value = devicePrefs.activeStaffId;

    filterSel.innerHTML = `
      <option value="all">Semua Staf</option>
      <option value="mine">Tugasan Saya Sahaja</option>
      ${state.staff.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
    `;
    if ([...filterSel.options].some((o) => o.value === prevFilter)) {
      filterSel.value = prevFilter;
    }

    $('#audioIcon').textContent = devicePrefs.audioEnabled ? '🔊' : '🔇';
    renderAdminUI();
  }

  function renderAdminUI() {
    const adminOn = isAdminActive();
    const btn = $('#btnAdminAccess');
    btn.classList.toggle('active', adminOn);
    $('#adminBtnIcon').textContent = adminOn ? '🛡️' : '🔒';
    $('#adminBtnText').textContent = adminOn ? 'Admin Penuh' : 'Mod Staf';
    const badge = $('#settingsAdminStatusBadge');
    if (badge) {
      badge.className = `badge ${adminOn ? 'badge-completed' : 'badge-neutral'}`;
      badge.textContent = adminOn ? `Akses Penuh Aktif (${devicePrefs.adminEmail || ADMIN_PRIMARY_EMAIL})` : 'Mod Staf (Akses Terhad)';
    }
  }

  function renderNavBadges() {
    const activeCount = state.tasks.filter((t) => t.status !== 'completed').length;
    $('#badgePendingCount').textContent = activeCount;

    const dailyDone = state.daily_routines.filter((d) => getDailyEffectiveStatus(d) === 'completed').length;
    $('#badgeDailyCount').textContent = `${dailyDone}/${state.daily_routines.length}`;
  }

  function renderDashboard() {
    const overdue = getOverdueTasks();
    const pending = state.tasks.filter((t) => t.status === 'pending');
    const inProg = state.tasks.filter((t) => t.status === 'in_progress');
    const completed = state.tasks.filter((t) => t.status === 'completed');

    $('#kpiOverdue').textContent = overdue.length;
    $('#kpiPending').textContent = pending.length;
    $('#kpiInProgress').textContent = inProg.length;
    $('#kpiCompleted').textContent = completed.length;

    // Urgent list (overdue + earliest due non-completed)
    const urgentTasks = state.tasks
      .filter((t) => t.status !== 'completed')
      .sort((a, b) => new Date(a.due_at) - new Date(b.due_at))
      .slice(0, 5);

    const urgentEl = $('#dashUrgentList');
    if (urgentTasks.length === 0) {
      urgentEl.innerHTML = '<div class="muted">Tiada tugasan aktif atau lewat had masa. Kerja cemerlang! 🎉</div>';
    } else {
      urgentEl.innerHTML = urgentTasks
        .map((t) => {
          const isLate = new Date(t.due_at).getTime() <= Date.now();
          const pic = getStaffById(t.pic_id);
          const steps = t.steps || [];
          const doneSteps = steps.filter((s) => s.done).length;
          const nextBtn =
            t.status === 'pending'
              ? `<button class="btn btn-xs btn-info" onclick="window.__ukkp.setTaskStatus('${t.id}','in_progress')">Mula</button>`
              : `<button class="btn btn-xs btn-success" onclick="window.__ukkp.setTaskStatus('${t.id}','completed')">Selesai</button>`;
          return `
            <div class="compact-item ${isLate ? 'overdue' : ''}">
              <div class="compact-item-main">
                <div class="compact-item-title" style="cursor:pointer" onclick="window.__ukkp.openTaskDetail('${t.id}')">${escapeHtml(t.title)}</div>
                <div class="compact-item-meta">
                  ${statusBadgeHtml(t.status)}
                  ${deadlineBadgeHtml(t)}
                  <span>👤 Respon: <strong>${escapeHtml(pic ? pic.name.split(' (')[0] : '-')}</strong></span>
                  ${steps.length ? `<span>☑️ ${doneSteps}/${steps.length} langkah</span>` : ''}
                  <span>📍 ${escapeHtml(t.location || '-')}</span>
                </div>
              </div>
              <div class="btn-row">${nextBtn}</div>
            </div>
          `;
        })
        .join('');
    }

    // Daily checklist preview
    const today = getLocalDateStr();
    $('#dashDailyDate').textContent = new Date().toLocaleDateString('ms-MY', { weekday: 'short', day: 'numeric', month: 'short' });
    const doneCount = state.daily_routines.filter((d) => getDailyEffectiveStatus(d) === 'completed').length;
    const totalDaily = state.daily_routines.length || 1;
    const pct = Math.round((doneCount / totalDaily) * 100);
    $('#dashDailyProgressFill').style.width = `${pct}%`;
    $('#dashDailyProgressText').textContent = `${doneCount}/${state.daily_routines.length} (${pct}%) selesai`;

    const dashDailyEl = $('#dashDailyList');
    if (state.daily_routines.length === 0) {
      dashDailyEl.innerHTML = '<div class="muted">Tiada rutin harian didaftarkan lagi.</div>';
    } else {
      dashDailyEl.innerHTML = state.daily_routines
        .slice(0, 5)
        .map((d) => {
          const eff = getDailyEffectiveStatus(d);
          const late = isDailyOverdue(d);
          return `
            <div class="compact-item ${late ? 'overdue' : ''}">
              <div class="compact-item-main">
                <div class="compact-item-title">${escapeHtml(d.title)}</div>
                <div class="compact-item-meta">
                  ${statusBadgeHtml(eff)}
                  <span>⏰ Sasaran ${escapeHtml(d.target_time)}</span>
                  ${d.today_date === today && d.updated_by ? `<span>• oleh ${escapeHtml(d.updated_by)}</span>` : ''}
                </div>
              </div>
              <div class="btn-row">
                ${eff !== 'in_progress' && eff !== 'completed' ? `<button class="btn btn-xs btn-info" onclick="window.__ukkp.setDailyStatus('${d.id}','in_progress')">Jalan</button>` : ''}
                ${eff !== 'completed' ? `<button class="btn btn-xs btn-success" onclick="window.__ukkp.setDailyStatus('${d.id}','completed')">Siap</button>` : '<span class="badge badge-completed">✔</span>'}
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Staff workload
    const loadEl = $('#dashStaffLoad');
    loadEl.innerHTML = state.staff
      .map((s) => {
        const assigned = state.tasks.filter((t) => t.status !== 'completed' && (t.assignee_ids || []).includes(s.id));
        const late = assigned.filter((t) => new Date(t.due_at).getTime() <= Date.now()).length;
        return `
          <div class="staff-load-row">
            <span class="avatar" style="background:${escapeHtml(s.color)}">${initials(s.name)}</span>
            <div style="flex:1;min-width:0">
              <strong style="font-size:0.88rem;display:block">${escapeHtml(s.name)}</strong>
              <span class="muted" style="font-size:0.75rem">${escapeHtml(s.role)}</span>
            </div>
            <div class="btn-row">
              <span class="badge badge-neutral">${assigned.length} aktif</span>
              ${late > 0 ? `<span class="badge badge-overdue">${late} lewat</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    // Programs preview
    const progEl = $('#dashProgramsList');
    const upcomingPrograms = [...state.programs].sort((a, b) => a.program_date.localeCompare(b.program_date)).slice(0, 3);
    progEl.innerHTML = upcomingPrograms.length
      ? upcomingPrograms
          .map(
            (p) => `
          <div class="compact-item">
            <div class="compact-item-main">
              <div class="compact-item-title">${escapeHtml(p.title)}</div>
              <div class="compact-item-meta">
                <span>📅 ${escapeHtml(p.program_date)}</span>
                <span>📍 ${escapeHtml(p.location || '-')}</span>
                <span class="badge badge-neutral">${p.progress || 0}% siap</span>
              </div>
            </div>
          </div>
        `
          )
          .join('')
      : '<div class="muted">Tiada program dijadualkan.</div>';

    // Chat preview
    const chatPrev = $('#dashChatPreview');
    const recentMsgs = state.messages.slice(-4);
    chatPrev.innerHTML = recentMsgs.length
      ? recentMsgs
          .map(
            (m) => `
          <div class="comment-item">
            <strong>${escapeHtml(m.sender_name)}</strong>
            <span class="badge badge-neutral">#${escapeHtml(m.channel)}</span>
            <span class="muted" style="font-size:0.72rem">${formatTimeMy(m.created_at)}</span>
            <div>${escapeHtml(m.body)}</div>
          </div>
        `
          )
          .join('')
      : '<div class="muted">Belum ada mesej komunikasi.</div>';
  }

  function getFilteredTasks() {
    const q = ($('#taskSearchInput').value || '').trim().toLowerCase();
    const staffFilter = $('#taskStaffFilter').value;
    const catFilter = $('#taskCategoryFilter').value;
    const prioFilter = $('#taskPriorityFilter').value;
    const myId = getActiveStaff().id;

    return state.tasks
      .filter((t) => {
        if (q) {
          const hay = `${t.title} ${t.description || ''} ${t.location || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (staffFilter === 'mine' && !(t.assignee_ids || []).includes(myId)) return false;
        if (staffFilter !== 'all' && staffFilter !== 'mine' && !(t.assignee_ids || []).includes(staffFilter)) return false;
        if (catFilter !== 'all' && t.category !== catFilter) return false;
        if (prioFilter !== 'all' && t.priority !== prioFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  }

  function renderTaskStepsPreview(task) {
    const steps = task.steps || [];
    if (steps.length === 0) return '';
    const doneCount = steps.filter((s) => s.done).length;
    const previewItems = steps.slice(0, 3);
    return `
      <div class="card-steps-preview">
        <div class="card-steps-head">
          <span>☑️ Langkah Tugasan</span>
          <span>${doneCount}/${steps.length} siap</span>
        </div>
        ${previewItems
          .map(
            (st, idx) => `
          <div class="card-step-mini ${st.done ? 'done' : ''}">
            <span>${st.done ? '✅' : '⬜'}</span>
            <span>${idx + 1}. ${escapeHtml(st.text)}</span>
          </div>
        `
          )
          .join('')}
        ${steps.length > 3 ? `<div class="muted" style="font-size:0.72rem">+${steps.length - 3} langkah lagi (klik Lihat)</div>` : ''}
      </div>
    `;
  }

  function renderTaskCard(t) {
    const isLate = t.status !== 'completed' && new Date(t.due_at).getTime() <= Date.now();
    const commentCount = (t.comments || []).length;
    const pic = getStaffById(t.pic_id);
    return `
      <article class="task-card ${isLate ? 'overdue' : ''}">
        <div class="task-card-top">
          ${priorityBadgeHtml(t.priority)}
          ${deadlineBadgeHtml(t)}
        </div>
        <h4 class="task-title" onclick="window.__ukkp.openTaskDetail('${t.id}')">${escapeHtml(t.title)}</h4>
        <div class="pic-badge">👤 Pegawai Respon: ${escapeHtml(pic ? pic.name : 'Belum ditetapkan')}</div>
        <div class="task-meta-line">
          <span>🏷️ ${escapeHtml(t.category)}</span>
          ${t.location ? `<span>📍 ${escapeHtml(t.location)}</span>` : ''}
          <span>💬 ${commentCount}</span>
        </div>
        ${renderTaskStepsPreview(t)}
        <div>${renderAssigneeChips(t.assignee_ids)}</div>
        <div class="task-card-actions">
          <div class="btn-row">
            ${t.status !== 'pending' ? `<button type="button" class="btn btn-xs btn-outline" onclick="window.__ukkp.setTaskStatus('${t.id}','pending')">Pending</button>` : ''}
            ${t.status !== 'in_progress' ? `<button type="button" class="btn btn-xs btn-info" onclick="window.__ukkp.setTaskStatus('${t.id}','in_progress')">Sedang Jalan</button>` : ''}
            ${t.status !== 'completed' ? `<button type="button" class="btn btn-xs btn-success" onclick="window.__ukkp.setTaskStatus('${t.id}','completed')">Selesai</button>` : ''}
          </div>
          <button type="button" class="btn btn-xs btn-outline" onclick="window.__ukkp.openTaskDetail('${t.id}')">Lihat &amp; Langkah</button>
        </div>
      </article>
    `;
  }

  function renderTasksView() {
    const filtered = getFilteredTasks();
    const pending = filtered.filter((t) => t.status === 'pending');
    const prog = filtered.filter((t) => t.status === 'in_progress');
    const comp = filtered.filter((t) => t.status === 'completed');

    $('#colCountPending').textContent = pending.length;
    $('#colCountProgress').textContent = prog.length;
    $('#colCountCompleted').textContent = comp.length;

    $('#kanbanPending').innerHTML = pending.length ? pending.map(renderTaskCard).join('') : '<div class="muted">Tiada tugasan pending.</div>';
    $('#kanbanProgress').innerHTML = prog.length ? prog.map(renderTaskCard).join('') : '<div class="muted">Tiada tugasan sedang dijalankan.</div>';
    $('#kanbanCompleted').innerHTML = comp.length ? comp.map(renderTaskCard).join('') : '<div class="muted">Belum ada tugasan selesai.</div>';

    // List table view
    $('#tasksTableBody').innerHTML = filtered.length
      ? filtered
          .map((t) => {
            const pic = getStaffById(t.pic_id);
            const steps = t.steps || [];
            const doneSteps = steps.filter((s) => s.done).length;
            return `
          <tr>
            <td>
              <strong style="cursor:pointer" onclick="window.__ukkp.openTaskDetail('${t.id}')">${escapeHtml(t.title)}</strong>
              <div class="muted" style="font-size:0.78rem">${escapeHtml(t.category)} • 📍 ${escapeHtml(t.location || '-')} ${steps.length ? `• ☑️ ${doneSteps}/${steps.length} langkah` : ''}</div>
              <div style="margin-top:0.25rem"><span class="pic-badge">👤 Respon: ${escapeHtml(pic ? pic.name : '-')}</span></div>
            </td>
            <td>${renderAssigneeChips(t.assignee_ids)}</td>
            <td>
              <div>${formatDateTimeMy(t.due_at)}</div>
              <div style="margin-top:0.2rem">${deadlineBadgeHtml(t)}</div>
            </td>
            <td>${statusBadgeHtml(t.status)}</td>
            <td>
              <div class="btn-row wrap">
                ${t.status !== 'in_progress' ? `<button class="btn btn-xs btn-info" onclick="window.__ukkp.setTaskStatus('${t.id}','in_progress')">Sedang Jalan</button>` : ''}
                ${t.status !== 'completed' ? `<button class="btn btn-xs btn-success" onclick="window.__ukkp.setTaskStatus('${t.id}','completed')">Selesai</button>` : ''}
                <button class="btn btn-xs btn-outline" onclick="window.__ukkp.openTaskDetail('${t.id}')">Perincian</button>
              </div>
            </td>
          </tr>
        `;
          })
          .join('')
      : '<tr><td colspan="5" class="muted">Tiada tugasan sepadan dengan penapis.</td></tr>';
  }

  function renderDailyView() {
    const today = getLocalDateStr();
    $('#dailyHeaderDate').textContent = new Date().toLocaleDateString('ms-MY', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    const done = state.daily_routines.filter((d) => getDailyEffectiveStatus(d) === 'completed').length;
    const total = state.daily_routines.length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $('#dailyStatsLabel').textContent = `${done} daripada ${total} rutin selesai (${pct}%)`;
    $('#dailyPageProgressFill').style.width = `${pct}%`;

    const container = $('#dailyRoutineList');
    if (total === 0) {
      container.innerHTML = '<div class="muted">Belum ada rutin harian. Klik "+ Tambah Rutin Harian".</div>';
      return;
    }

    container.innerHTML = state.daily_routines
      .map((d) => {
        const eff = getDailyEffectiveStatus(d);
        const late = isDailyOverdue(d);
        return `
          <article class="daily-card status-${eff} ${late ? 'overdue' : ''}">
            <div class="task-card-top">
              <span class="badge badge-neutral">${escapeHtml(d.category)}</span>
              ${late ? `<span class="badge badge-overdue">⏰ Melebihi ${escapeHtml(d.target_time)}</span>` : `<span class="badge badge-neutral">🕒 Sasaran ${escapeHtml(d.target_time)}</span>`}
            </div>
            <h4 style="margin:0;font-size:0.96rem">${escapeHtml(d.title)}</h4>
            <div>${renderAssigneeChips(d.assignee_ids)}</div>
            <div style="font-size:0.78rem" class="muted">
              Status hari ini: ${statusBadgeHtml(eff)}
              ${d.today_date === today && d.updated_by ? `<br/>Dikemaskini oleh <strong>${escapeHtml(d.updated_by)}</strong> (${formatTimeMy(d.updated_at)})` : ''}
            </div>
            <div class="task-card-actions">
              <div class="btn-row">
                ${eff !== 'pending' ? `<button class="btn btn-xs btn-outline" onclick="window.__ukkp.setDailyStatus('${d.id}','pending')">Pending</button>` : ''}
                ${eff !== 'in_progress' ? `<button class="btn btn-xs btn-info" onclick="window.__ukkp.setDailyStatus('${d.id}','in_progress')">Sedang Jalan</button>` : ''}
                ${eff !== 'completed' ? `<button class="btn btn-xs btn-success" onclick="window.__ukkp.setDailyStatus('${d.id}','completed')">Selesai</button>` : ''}
              </div>
              <div class="btn-row">
                <button class="btn btn-xs btn-outline" onclick="window.__ukkp.editDaily('${d.id}')">✏️</button>
                <button class="btn btn-xs btn-danger-outline" onclick="window.__ukkp.deleteDaily('${d.id}')">🗑️</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderProgramsView() {
    const grid = $('#programsGrid');
    const sorted = [...state.programs].sort((a, b) => a.program_date.localeCompare(b.program_date));
    if (!sorted.length) {
      grid.innerHTML = '<div class="muted">Tiada program UKKP didaftarkan.</div>';
      return;
    }

    const statusMap = {
      planned: '<span class="badge badge-pending">📅 Dirancang</span>',
      ongoing: '<span class="badge badge-progress">🔧 Sedang Berjalan</span>',
      completed: '<span class="badge badge-completed">✅ Selesai</span>'
    };

    grid.innerHTML = sorted
      .map(
        (p) => `
      <article class="program-card">
        <div class="task-card-top">
          ${statusMap[p.status] || statusMap.planned}
          <span class="badge badge-neutral">📅 ${escapeHtml(p.program_date)}</span>
        </div>
        <h3 style="margin:0;font-size:1rem">${escapeHtml(p.title)}</h3>
        <div class="muted" style="font-size:0.8rem">📍 ${escapeHtml(p.location || 'Hospital Baling')}</div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:0.78rem;font-weight:700;margin-bottom:0.25rem">
            <span>Kemajuan Persiapan</span>
            <span>${p.progress || 0}%</span>
          </div>
          <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${Math.min(100, Math.max(0, p.progress || 0))}%"></div></div>
        </div>
        <div>${renderAssigneeChips(p.assignee_ids)}</div>
        ${p.notes ? `<p style="margin:0;font-size:0.82rem;color:var(--text-muted)">${escapeHtml(p.notes)}</p>` : ''}
        <div class="task-card-actions">
          <div class="btn-row">
            ${p.status !== 'ongoing' ? `<button class="btn btn-xs btn-info" onclick="window.__ukkp.setProgramStatus('${p.id}','ongoing')">Berjalan</button>` : ''}
            ${p.status !== 'completed' ? `<button class="btn btn-xs btn-success" onclick="window.__ukkp.setProgramStatus('${p.id}','completed')">Selesai</button>` : ''}
          </div>
          <div class="btn-row">
            <button class="btn btn-xs btn-outline" onclick="window.__ukkp.editProgram('${p.id}')">✏️ Sunting</button>
            <button class="btn btn-xs btn-danger-outline" onclick="window.__ukkp.deleteProgram('${p.id}')">🗑️</button>
          </div>
        </div>
      </article>
    `
      )
      .join('');
  }

  function renderChatView() {
    const me = getActiveStaff();
    const list = $('#chatMessagesContainer');
    const filtered = state.messages.filter((m) => activeChatChannel === 'all' || m.channel === activeChatChannel);

    list.innerHTML = filtered.length
      ? filtered
          .map((m) => {
            const mine = m.sender_id === me.id;
            const urgent = m.channel === 'Urgent';
            return `
              <div class="chat-bubble ${mine ? 'mine' : ''} ${urgent ? 'urgent' : ''}">
                <div class="chat-bubble-head">
                  <strong>${escapeHtml(m.sender_name)}</strong>
                  <span class="badge badge-neutral">#${escapeHtml(m.channel)}</span>
                  <span class="muted" style="font-size:0.72rem">${formatDateTimeMy(m.created_at)}</span>
                </div>
                <div>${escapeHtml(m.body)}</div>
              </div>
            `;
          })
          .join('')
      : '<div class="muted">Tiada mesej dalam saluran ini.</div>';

    list.scrollTop = list.scrollHeight;

    // Directory
    $('#chatStaffDirectory').innerHTML = state.staff
      .map(
        (s) => `
      <button type="button" class="dir-item" onclick="window.__ukkp.mentionInChat('${escapeHtml(s.name.split(' (')[0])}')">
        <span class="avatar avatar-sm" style="background:${escapeHtml(s.color)}">${initials(s.name)}</span>
        <div style="min-width:0">
          <div style="font-weight:700;font-size:0.84rem">${escapeHtml(s.name)}</div>
          <div class="muted" style="font-size:0.72rem">${escapeHtml(s.role)}</div>
        </div>
      </button>
    `
      )
      .join('');
  }

  function renderSettingsView() {
    // Staff editor
    $('#staffEditorList').innerHTML = state.staff
      .map(
        (s) => `
      <div class="staff-edit-row" data-staff-id="${escapeHtml(s.id)}">
        <span class="avatar avatar-sm" style="background:${escapeHtml(s.color)}">${initials(s.name)}</span>
        <input type="text" value="${escapeHtml(s.name)}" data-field="name" placeholder="Nama" />
        <input type="text" value="${escapeHtml(s.role)}" data-field="role" placeholder="Jawatan" />
        <div class="btn-row wrap" style="justify-content:space-between">
          <input type="email" value="${escapeHtml(s.email || '')}" data-field="email" placeholder="E-mel rasmi (@moh.gov.my)" style="flex:1;min-width:170px" />
          <input type="text" value="${escapeHtml(s.telegram || '')}" data-field="telegram" placeholder="@telegram" style="width:110px" />
          <button type="button" class="btn btn-xs btn-primary" onclick="window.__ukkp.saveStaffRow('${s.id}')">Simpan</button>
          ${state.staff.length > 1 ? `<button type="button" class="btn btn-xs btn-danger-outline" onclick="window.__ukkp.removeStaff('${s.id}')">✕</button>` : ''}
        </div>
      </div>
    `
      )
      .join('');

    // Admin email chips
    const emails = getAdminEmails();
    const chipsHtml = emails
      .map(
        (em) => `
      <span class="email-chip">
        <span>🛡️ ${escapeHtml(em)}</span>
        ${em !== ADMIN_PRIMARY_EMAIL ? `<button type="button" title="Buang akses e-mel" onclick="window.__ukkp.removeAdminEmail('${escapeHtml(em)}')">&times;</button>` : '<span class="muted" style="font-size:0.7rem">(Utama)</span>'}
      </span>
    `
      )
      .join('');
    $('#adminEmailChips').innerHTML = chipsHtml;
    const modalList = $('#adminModalEmailList');
    if (modalList) modalList.innerHTML = chipsHtml;

    // Telegram settings
    const tg = state.config.telegram || {};
    $('#tgBotToken').value = tg.botToken || '';
    $('#tgChatId').value = tg.chatId || '';
    $('#tgCooldownMinutes').value = tg.cooldownMinutes || 30;
    $('#tgWarnBeforeMinutes').value = tg.warnBeforeMinutes || 30;
    $('#tgAutoEnabled').checked = Boolean(tg.autoEnabled);
    $('#tgNotifyStatusChange').checked = tg.notifyStatusChange !== false;
    $('#waWebhookUrl').value = tg.waWebhookUrl || '';

    // Supabase settings
    $('#sbUrl').value = devicePrefs.sbUrl || '';
    $('#sbAnonKey').value = devicePrefs.sbAnonKey || '';
    $('#unitPinInput').value = state.config.pin || '';
    renderAdminUI();
  }

  function renderAll() {
    renderTopStaffSelector();
    renderNavBadges();
    renderDashboard();
    renderTasksView();
    renderDailyView();
    renderProgramsView();
    renderChatView();
    renderSettingsView();
    if (currentDetailTaskId) renderTaskDetailModal(currentDetailTaskId);
  }

  // ---------- Modals & Actions ----------
  function openModal(id) {
    $(`#${id}`).classList.remove('hidden');
  }

  function closeModal(id) {
    $(`#${id}`).classList.add('hidden');
    if (id === 'taskDetailModal') currentDetailTaskId = null;
  }

  function openAdminModal() {
    const adminOn = isAdminActive();
    $('#adminCurrentStateBox').innerHTML = adminOn
      ? `✅ <strong>Akses Penuh Admin Aktif</strong> (${escapeHtml(devicePrefs.adminEmail || ADMIN_PRIMARY_EMAIL)}). Anda boleh menyunting/memadam tugasan, mengurus staf, e-mel akses dan tetapan Telegram/Sync.`
      : `🔒 <strong>Mod Staf Biasa</strong>. Anda boleh mencipta tugasan, mengemas kini status, menanda langkah kerja, dan berkomunikasi. Masukkan e-mel Admin (<code>${ADMIN_PRIMARY_EMAIL}</code>) untuk akses penuh.`;
    $('#adminModalEmailList').innerHTML = getAdminEmails()
      .map((em) => `<span class="email-chip">🛡️ ${escapeHtml(em)}</span>`)
      .join('');
    openModal('adminModal');
  }

  function renderDraftSteps() {
    const container = $('#taskStepsBuilder');
    if (!draftSteps.length) {
      container.innerHTML = '<div class="muted" style="font-size:0.8rem">Tiada langkah ditambah lagi. Tambah langkah atau pilih templat pantas di atas.</div>';
      return;
    }
    container.innerHTML = draftSteps
      .map(
        (st, idx) => `
      <div class="step-draft-row">
        <span class="muted" style="font-weight:700;min-width:20px">${idx + 1}.</span>
        <input type="text" value="${escapeHtml(st.text)}" oninput="window.__ukkp.updateDraftStep(${idx}, this.value)" />
        <button type="button" class="btn btn-xs btn-danger-outline" onclick="window.__ukkp.removeDraftStep(${idx})">✕</button>
      </div>
    `
      )
      .join('');
  }

  function openTaskModal(taskId = null, defaultStatus = 'pending') {
    const task = taskId ? state.tasks.find((t) => t.id === taskId) : null;
    if (task && !requireAdmin('menyunting tugasan')) return;

    $('#taskModalTitle').textContent = task ? 'Sunting Tugasan UKKP' : 'Tugasan Baru UKKP';
    $('#taskIdInput').value = task ? task.id : '';
    $('#taskTitleInput').value = task ? task.title : '';
    $('#taskCategoryInput').value = task ? task.category : 'Keselamatan';
    $('#taskPriorityInput').value = task ? task.priority : 'sederhana';
    $('#taskStatusInput').value = task ? task.status : defaultStatus;
    $('#taskLocationInput').value = task ? task.location || '' : '';
    $('#taskDescInput').value = task ? task.description || '' : '';

    const picSel = $('#taskPicInput');
    picSel.innerHTML = state.staff.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');
    picSel.value = task?.pic_id || getActiveStaff().id;

    const defaultDue = task ? task.due_at : new Date(Date.now() + 2 * 3600000).toISOString();
    $('#taskDueInput').value = toDatetimeLocalValue(defaultDue);

    const selected = task ? task.assignee_ids || [] : [getActiveStaff().id];
    renderStaffCheckboxes('#taskAssigneesGroup', selected);

    draftSteps = task && Array.isArray(task.steps)
      ? task.steps.map((s) => ({ ...s }))
      : [];
    renderDraftSteps();
    openModal('taskModal');
  }

  function renderTaskDetailModal(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) {
      closeModal('taskDetailModal');
      return;
    }
    currentDetailTaskId = taskId;
    const pic = getStaffById(task.pic_id);
    $('#detailTaskTitle').textContent = task.title;
    $('#detailTaskMeta').innerHTML = `
      ${statusBadgeHtml(task.status)}
      ${priorityBadgeHtml(task.priority)}
      ${deadlineBadgeHtml(task)}
      <span class="badge badge-neutral">🏷️ ${escapeHtml(task.category)}</span>
      <span class="badge badge-neutral">📍 ${escapeHtml(task.location || '-')}</span>
      <span class="pic-badge">👤 Pegawai Respon: ${escapeHtml(pic ? pic.name : 'Belum ditetapkan')}</span>
      <div style="width:100%;margin-top:0.25rem">${renderAssigneeChips(task.assignee_ids)}</div>
    `;
    $('#detailTaskDesc').textContent = task.description || 'Tiada perincian tambahan.';

    const steps = task.steps || [];
    const doneSteps = steps.filter((s) => s.done).length;
    $('#detailStepsProgress').textContent = `${doneSteps}/${steps.length} selesai`;
    $('#detailStepsList').innerHTML = steps.length
      ? steps
          .map(
            (st, idx) => `
          <div class="step-check-row ${st.done ? 'done' : ''}">
            <label>
              <input type="checkbox" ${st.done ? 'checked' : ''} onchange="window.__ukkp.toggleTaskStep('${task.id}', '${st.id}')" />
              <div>
                <span class="step-text">${idx + 1}. ${escapeHtml(st.text)}</span>
                ${st.done && st.done_by ? `<div class="muted" style="font-size:0.72rem">✔ oleh ${escapeHtml(st.done_by)} (${formatTimeMy(st.done_at)})</div>` : ''}
              </div>
            </label>
            <button type="button" class="btn btn-xs btn-danger-outline" title="Padam langkah" onclick="window.__ukkp.deleteTaskStep('${task.id}', '${st.id}')">✕</button>
          </div>
        `
          )
          .join('')
      : '<div class="muted" style="font-size:0.82rem">Tiada senarai langkah lagi. Tambah langkah di bawah.</div>';

    const comments = task.comments || [];
    $('#detailCommentsList').innerHTML = comments.length
      ? comments
          .map(
            (c) => `
          <div class="comment-item">
            <strong>${escapeHtml(c.author_name)}</strong>
            <span class="muted" style="font-size:0.72rem">${formatDateTimeMy(c.created_at)}</span>
            <div>${escapeHtml(c.text)}</div>
          </div>
        `
          )
          .join('')
      : '<div class="muted">Belum ada nota kerja.</div>';

    const logs = task.logs || [];
    $('#detailLogsList').innerHTML = logs.length
      ? [...logs]
          .reverse()
          .map(
            (l) => `
          <div class="log-item">
            <div>${escapeHtml(l.text)}</div>
            <div class="muted" style="font-size:0.72rem">${formatDateTimeMy(l.at)}</div>
          </div>
        `
          )
          .join('')
      : '<div class="muted">Tiada log lagi.</div>';
  }

  function openTaskDetail(taskId) {
    renderTaskDetailModal(taskId);
    openModal('taskDetailModal');
  }

  async function setTaskStatus(taskId, newStatus) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || task.status === newStatus) return;

    const actor = getActiveStaff();
    const labelMap = {
      pending: 'Pending',
      in_progress: 'Sedang Dijalankan',
      completed: 'Selesai'
    };

    task.status = newStatus;
    task.updated_at = new Date().toISOString();
    task.logs = task.logs || [];
    task.logs.push({
      text: `Status ditukar ke "${labelMap[newStatus]}" oleh ${actor.name}`,
      at: task.updated_at
    });

    await syncRow('ukkp_tasks', task);
    renderAll();
    runAlarmMonitor();
    showToast(`Tugasan dikemaskini: ${labelMap[newStatus]}`, 'success');

    if (newStatus === 'completed' && state.config.telegram?.notifyStatusChange && state.config.telegram?.botToken) {
      const msg = `✅ <b>TUGASAN SELESAI — UKKP HOSPITAL BALING</b>\n\n📌 ${escapeHtml(task.title)}\n👤 Dikemaskini oleh: ${escapeHtml(actor.name)}\n🕒 Masa: ${formatDateTimeMy(task.updated_at)}`;
      sendTelegramMessage(msg, { silent: true });
    }
  }

  async function setDailyStatus(dailyId, newStatus) {
    const routine = state.daily_routines.find((d) => d.id === dailyId);
    if (!routine) return;
    const actor = getActiveStaff();
    routine.today_date = getLocalDateStr();
    routine.today_status = newStatus;
    routine.updated_by = actor.name;
    routine.updated_at = new Date().toISOString();
    await syncRow('ukkp_daily_routines', routine);
    renderAll();
    showToast(`Rutin harian dikemaskini (${newStatus === 'completed' ? 'Selesai' : newStatus === 'in_progress' ? 'Sedang Jalan' : 'Pending'}).`, 'success');
  }

  function openDailyModal(dailyId = null) {
    const item = dailyId ? state.daily_routines.find((d) => d.id === dailyId) : null;
    $('#dailyIdInput').value = item ? item.id : '';
    $('#dailyTitleInput').value = item ? item.title : '';
    $('#dailyTargetTimeInput').value = item ? item.target_time || '11:00' : '11:00';
    $('#dailyCategoryInput').value = item ? item.category : 'Keselamatan';
    renderStaffCheckboxes('#dailyAssigneesGroup', item ? item.assignee_ids || [] : [getActiveStaff().id]);
    openModal('dailyModal');
  }

  function openProgramModal(programId = null) {
    const item = programId ? state.programs.find((p) => p.id === programId) : null;
    $('#programModalTitle').textContent = item ? 'Sunting Program UKKP' : 'Daftar Program UKKP';
    $('#programIdInput').value = item ? item.id : '';
    $('#programTitleInput').value = item ? item.title : '';
    $('#programDateInput').value = item ? item.program_date : getLocalDateStr(new Date(Date.now() + 7 * 86400000));
    $('#programLocationInput').value = item ? item.location || '' : '';
    $('#programStatusInput').value = item ? item.status : 'planned';
    $('#programProgressInput').value = item ? item.progress ?? 0 : 20;
    $('#programNotesInput').value = item ? item.notes || '' : '';
    renderStaffCheckboxes('#programAssigneesGroup', item ? item.assignee_ids || [] : [getActiveStaff().id]);
    openModal('programModal');
  }

  async function postChatMessage(body, channel = 'Umum', forwardTelegram = false) {
    const text = (body || '').trim();
    if (!text) return;
    const sender = getActiveStaff();
    const msg = {
      id: uid('msg'),
      sender_id: sender.id,
      sender_name: sender.name,
      channel,
      body: text,
      created_at: new Date().toISOString()
    };
    state.messages.push(msg);
    await syncRow('ukkp_messages', msg);
    renderAll();

    if (forwardTelegram) {
      await sendTelegramMessage(`💬 <b>[${escapeHtml(channel)}] ${escapeHtml(sender.name)}:</b>\n${escapeHtml(text)}`);
    }
  }

  // ---------- Navigation ----------
  function switchView(viewName) {
    currentView = viewName;
    $$('.view-section').forEach((sec) => sec.classList.toggle('active', sec.id === `view-${viewName}`));
    $$('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === viewName));
    $$('.mnav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === viewName));

    const titles = {
      dashboard: ['Papan Utama UKKP', 'Ringkasan tugasan, kerja harian, program & pemantauan had masa'],
      tasks: ['Tugasan & Kerja Pending', 'Urus agihan kerja bersama staf dan pantau status Pending / Sedang Jalan / Selesai'],
      daily: ['Kerja Harian & Rutin', 'Senarai semak operasi harian UKKP Hospital Baling'],
      programs: ['Program & Aktiviti UKKP', 'Perancangan program kesihatan pekerjaan, audit & latihan kebakaran'],
      chat: ['Komunikasi Pasukan UKKP', 'Perbincangan pantas antara Ketua & 3 orang Staf'],
      settings: ['Tetapan Sync, Telegram & Staf', 'Sambungan online pelbagai peranti dan penggera automatik']
    };
    const [t, sub] = titles[viewName] || titles.dashboard;
    $('#pageTitle').textContent = t;
    $('#pageSubtitle').textContent = sub;
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    // Nav switching
    $$('.nav-item, .mnav-item, [data-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = el.dataset.view || el.dataset.nav;
        if (target) switchView(target);
      });
    });

    // KPI click -> go to tasks
    $$('.kpi-card[data-goto-filter]').forEach((card) => {
      card.addEventListener('click', () => switchView('tasks'));
    });

    // Close modals
    $$('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', () => closeModal(el.dataset.closeModal));
    });

    // Active staff switcher
    $('#activeStaffSelect').addEventListener('change', (e) => {
      devicePrefs.activeStaffId = e.target.value;
      const selectedStaff = getActiveStaff();
      const adminEmails = getAdminEmails();
      const stEmail = String(selectedStaff?.email || '').trim().toLowerCase();
      if (selectedStaff?.is_admin || (stEmail && adminEmails.includes(stEmail))) {
        devicePrefs.adminUnlocked = true;
        devicePrefs.adminEmail = stEmail || ADMIN_PRIMARY_EMAIL;
      } else {
        devicePrefs.adminUnlocked = false;
      }
      saveDevicePrefs();
      renderAll();
      showToast(`Aktif sebagai: ${selectedStaff.name}`);
    });

    // Admin access modal & login
    $('#btnAdminAccess').addEventListener('click', openAdminModal);

    $('#adminLoginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const email = ($('#adminEmailLoginInput').value || '').trim().toLowerCase();
      const pinVal = ($('#adminPinLoginInput').value || '').trim();
      const configuredPin = String(state.config.pin || '').trim();
      const allowed = getAdminEmails();

      if (!allowed.includes(email)) {
        showToast(`E-mel ${email} tiada dalam senarai akses penuh Admin.`, 'danger');
        return;
      }
      if (configuredPin && pinVal && pinVal !== configuredPin) {
        showToast('Kod PIN Admin tidak tepat.', 'danger');
        return;
      }
      if (configuredPin && !pinVal) {
        showToast('Sila masukkan Kod PIN unit untuk pengesahan.', 'warning');
        return;
      }

      devicePrefs.adminUnlocked = true;
      devicePrefs.adminEmail = email;
      const matchedStaff = state.staff.find((s) => String(s.email || '').trim().toLowerCase() === email);
      if (matchedStaff) devicePrefs.activeStaffId = matchedStaff.id;
      saveDevicePrefs();
      $('#adminPinLoginInput').value = '';
      closeModal('adminModal');
      renderAll();
      showToast(`Akses Penuh Admin diaktifkan untuk ${email}!`, 'success');
    });

    $('#btnAdminLogout').addEventListener('click', () => {
      devicePrefs.adminUnlocked = false;
      saveDevicePrefs();
      closeModal('adminModal');
      renderAll();
      showToast('Bertukar ke Mod Staf Biasa.');
    });

    // Audio toggle
    $('#btnAudioToggle').addEventListener('click', () => {
      devicePrefs.audioEnabled = !devicePrefs.audioEnabled;
      saveDevicePrefs();
      $('#audioIcon').textContent = devicePrefs.audioEnabled ? '🔊' : '🔇';
      if (devicePrefs.audioEnabled && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
      showToast(devicePrefs.audioEnabled ? 'Bunyi penggera diaktifkan.' : 'Bunyi penggera dimatikan.');
    });

    // Quick buttons
    $('#btnQuickNewTask').addEventListener('click', () => openTaskModal());
    $$('.col-add-btn').forEach((b) => b.addEventListener('click', () => openTaskModal(null, b.dataset.addStatus)));

    $('#btnOpenWhatsappReport').addEventListener('click', () => {
      const text = buildWhatsappSummaryText();
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    });

    // Alarm banner buttons
    $('#btnAlarmViewTasks').addEventListener('click', () => switchView('tasks'));
    $('#btnAlarmSnooze').addEventListener('click', () => {
      snoozedUntil = Date.now() + 15 * 60000;
      showToast('Bunyi penggera disenyapkan selama 15 minit.');
    });
    $('#btnAlarmSendTelegram').addEventListener('click', async () => {
      const overdue = getOverdueTasks();
      if (!overdue.length) return;
      const lines = overdue.map((t) => formatTaskTelegramAlert(t, 'overdue')).join('\n\n──────────────\n\n');
      await sendTelegramMessage(lines);
    });

    // Task filters & layout
    ['#taskSearchInput', '#taskStaffFilter', '#taskCategoryFilter', '#taskPriorityFilter'].forEach((sel) => {
      $(sel).addEventListener('input', renderTasksView);
      $(sel).addEventListener('change', renderTasksView);
    });

    $$('.seg-btn[data-task-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        taskLayout = btn.dataset.taskLayout;
        $$('.seg-btn[data-task-layout]').forEach((b) => b.classList.toggle('active', b === btn));
        $('#tasksKanbanContainer').classList.toggle('hidden', taskLayout !== 'kanban');
        $('#tasksListContainer').classList.toggle('hidden', taskLayout !== 'list');
      });
    });

    $('#btnPrintTasks').addEventListener('click', () => window.print());

    // SLA preset buttons inside Task Modal
    $$('[data-sla-hours], [data-sla-today], [data-sla-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = new Date();
        if (btn.dataset.slaHours) {
          d.setTime(d.getTime() + Number(btn.dataset.slaHours) * 3600000);
        } else if (btn.dataset.slaToday) {
          const [h, m] = btn.dataset.slaToday.split(':').map(Number);
          d.setHours(h, m, 0, 0);
        } else if (btn.dataset.slaDays) {
          d.setDate(d.getDate() + Number(btn.dataset.slaDays));
          d.setHours(17, 0, 0, 0);
        }
        $('#taskDueInput').value = toDatetimeLocalValue(d);
      });
    });

    // Draft steps builder inside Task Modal
    $('#btnAddDraftStep').addEventListener('click', () => {
      const inp = $('#newStepDraftInput');
      const txt = inp.value.trim();
      if (!txt) return;
      draftSteps.push({ id: uid('stp'), text: txt, done: false, done_by: '', done_at: '' });
      inp.value = '';
      renderDraftSteps();
    });

    $$('[data-step-template]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const list = STEP_TEMPLATES[btn.dataset.stepTemplate] || [];
        list.forEach((txt) => {
          draftSteps.push({ id: uid('stp'), text: txt, done: false, done_by: '', done_at: '' });
        });
        renderDraftSteps();
      });
    });

    // Save Task Form
    $('#taskForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#taskIdInput').value;
      const picId = $('#taskPicInput').value;
      const assignees = getCheckedStaffIds('#taskAssigneesGroup');
      if (assignees.length === 0 && picId) assignees.push(picId);
      if (assignees.length === 0) {
        showToast('Sila pilih sekurang-kurangnya seorang staf.', 'warning');
        return;
      }
      const pendingDraft = $('#newStepDraftInput').value.trim();
      if (pendingDraft) {
        draftSteps.push({ id: uid('stp'), text: pendingDraft, done: false, done_by: '', done_at: '' });
        $('#newStepDraftInput').value = '';
      }
      const cleanSteps = draftSteps.filter((s) => String(s.text || '').trim().length > 0);
      const actor = getActiveStaff();
      const dueIso = new Date($('#taskDueInput').value).toISOString();
      const nowIso = new Date().toISOString();

      if (id) {
        const existing = state.tasks.find((t) => t.id === id);
        if (!existing) return;
        existing.title = $('#taskTitleInput').value.trim();
        existing.category = $('#taskCategoryInput').value;
        existing.priority = $('#taskPriorityInput').value;
        existing.status = $('#taskStatusInput').value;
        existing.location = $('#taskLocationInput').value.trim();
        existing.due_at = dueIso;
        existing.pic_id = picId;
        existing.assignee_ids = assignees;
        existing.steps = cleanSteps;
        existing.description = $('#taskDescInput').value.trim();
        existing.updated_at = nowIso;
        existing.warn_sent_at = null;
        existing.last_alarm_sent_at = null;
        existing.logs = existing.logs || [];
        existing.logs.push({ text: `Tugasan disunting oleh ${actor.name}`, at: nowIso });
        await syncRow('ukkp_tasks', existing);
        showToast('Tugasan berjaya dikemaskini!', 'success');
      } else {
        const newTask = {
          id: uid('tsk'),
          title: $('#taskTitleInput').value.trim(),
          category: $('#taskCategoryInput').value,
          priority: $('#taskPriorityInput').value,
          status: $('#taskStatusInput').value,
          location: $('#taskLocationInput').value.trim(),
          due_at: dueIso,
          pic_id: picId,
          assignee_ids: assignees,
          steps: cleanSteps,
          description: $('#taskDescInput').value.trim(),
          comments: [],
          logs: [{ text: `Tugasan baru dicipta oleh ${actor.name}`, at: nowIso }],
          warn_sent_at: null,
          last_alarm_sent_at: null,
          created_by: actor.id,
          created_at: nowIso,
          updated_at: nowIso
        };
        state.tasks.unshift(newTask);
        await syncRow('ukkp_tasks', newTask);
        showToast('Tugasan baru berjaya ditambah!', 'success');

        if (state.config.telegram?.notifyStatusChange && state.config.telegram?.botToken) {
          const picName = getStaffById(picId)?.name || '-';
          const staffNames = assignees.map((sid) => getStaffById(sid)?.name || '').filter(Boolean).join(', ');
          sendTelegramMessage(
            `🆕 <b>TUGASAN BARU UKKP HOSPITAL BALING</b>\n\n📌 ${escapeHtml(newTask.title)}\n📍 Lokasi: ${escapeHtml(newTask.location || '-')}\n👤 Pegawai Respon: ${escapeHtml(picName)}\n👥 Staf Terlibat: ${escapeHtml(staffNames)}\n☑️ Langkah: ${cleanSteps.length}\n⏱️ Had Masa: ${formatDateTimeMy(newTask.due_at)}`,
            { silent: true }
          );
        }
      }

      closeModal('taskModal');
      renderAll();
      runAlarmMonitor();
    });

    // Task Detail Modal actions
    $$('[data-detail-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (currentDetailTaskId) setTaskStatus(currentDetailTaskId, btn.dataset.detailStatus);
      });
    });

    $('#detailAddStepForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentDetailTaskId) return;
      const task = state.tasks.find((t) => t.id === currentDetailTaskId);
      const txt = $('#detailNewStepInput').value.trim();
      if (!task || !txt) return;
      task.steps = task.steps || [];
      task.steps.push({ id: uid('stp'), text: txt, done: false, done_by: '', done_at: '' });
      task.updated_at = new Date().toISOString();
      $('#detailNewStepInput').value = '';
      await syncRow('ukkp_tasks', task);
      renderAll();
    });

    $('#detailCommentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentDetailTaskId) return;
      const task = state.tasks.find((t) => t.id === currentDetailTaskId);
      const text = $('#detailCommentInput').value.trim();
      if (!task || !text) return;
      const actor = getActiveStaff();
      task.comments = task.comments || [];
      task.comments.push({
        id: uid('cmt'),
        author_id: actor.id,
        author_name: actor.name,
        text,
        created_at: new Date().toISOString()
      });
      task.updated_at = new Date().toISOString();
      $('#detailCommentInput').value = '';
      await syncRow('ukkp_tasks', task);
      renderAll();
    });

    $('#btnDetailEdit').addEventListener('click', () => {
      const id = currentDetailTaskId;
      closeModal('taskDetailModal');
      if (id) openTaskModal(id);
    });

    $('#btnDetailDelete').addEventListener('click', async () => {
      if (!requireAdmin('memadam tugasan')) return;
      if (!currentDetailTaskId) return;
      if (!confirm('Padam tugasan ini daripada rekod?')) return;
      const id = currentDetailTaskId;
      state.tasks = state.tasks.filter((t) => t.id !== id);
      closeModal('taskDetailModal');
      await deleteRow('ukkp_tasks', id);
      renderAll();
      runAlarmMonitor();
      showToast('Tugasan dipadam.');
    });

    $('#btnDetailRemindTg').addEventListener('click', async () => {
      const task = state.tasks.find((t) => t.id === currentDetailTaskId);
      if (!task) return;
      await sendTelegramMessage(formatTaskTelegramAlert(task, 'manual'));
    });

    // Daily routine actions
    $('#btnAddDailyRoutine').addEventListener('click', () => openDailyModal());
    $('#btnResetTodayDaily').addEventListener('click', async () => {
      const today = getLocalDateStr();
      for (const d of state.daily_routines) {
        d.today_date = today;
        d.today_status = 'pending';
        d.updated_by = '';
        d.updated_at = new Date().toISOString();
        await syncRow('ukkp_daily_routines', d);
      }
      renderAll();
      showToast('Semua rutin harian hari ini telah ditetapkan semula kepada Pending.');
    });

    $('#dailyForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#dailyIdInput').value;
      const assignees = getCheckedStaffIds('#dailyAssigneesGroup');
      const nowIso = new Date().toISOString();

      if (id) {
        const item = state.daily_routines.find((d) => d.id === id);
        if (!item) return;
        item.title = $('#dailyTitleInput').value.trim();
        item.target_time = $('#dailyTargetTimeInput').value;
        item.category = $('#dailyCategoryInput').value;
        item.assignee_ids = assignees;
        item.updated_at = nowIso;
        await syncRow('ukkp_daily_routines', item);
      } else {
        const item = {
          id: uid('dly'),
          title: $('#dailyTitleInput').value.trim(),
          category: $('#dailyCategoryInput').value,
          target_time: $('#dailyTargetTimeInput').value,
          assignee_ids: assignees,
          today_date: getLocalDateStr(),
          today_status: 'pending',
          updated_by: '',
          updated_at: nowIso
        };
        state.daily_routines.push(item);
        await syncRow('ukkp_daily_routines', item);
      }
      closeModal('dailyModal');
      renderAll();
      showToast('Rutin harian disimpan!', 'success');
    });

    // Program actions
    $('#btnNewProgram').addEventListener('click', () => openProgramModal());
    $('#programForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#programIdInput').value;
      const assignees = getCheckedStaffIds('#programAssigneesGroup');
      const nowIso = new Date().toISOString();
      if (id) {
        const p = state.programs.find((x) => x.id === id);
        if (!p) return;
        p.title = $('#programTitleInput').value.trim();
        p.program_date = $('#programDateInput').value;
        p.location = $('#programLocationInput').value.trim();
        p.status = $('#programStatusInput').value;
        p.progress = Number($('#programProgressInput').value) || 0;
        p.assignee_ids = assignees;
        p.notes = $('#programNotesInput').value.trim();
        p.updated_at = nowIso;
        await syncRow('ukkp_programs', p);
      } else {
        const p = {
          id: uid('prg'),
          title: $('#programTitleInput').value.trim(),
          program_date: $('#programDateInput').value,
          location: $('#programLocationInput').value.trim(),
          status: $('#programStatusInput').value,
          progress: Number($('#programProgressInput').value) || 0,
          assignee_ids: assignees,
          notes: $('#programNotesInput').value.trim(),
          updated_at: nowIso
        };
        state.programs.push(p);
        await syncRow('ukkp_programs', p);
      }
      closeModal('programModal');
      renderAll();
      showToast('Program UKKP berjaya disimpan!', 'success');
    });

    // Chat actions
    $('#dashQuickChatForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#dashQuickChatInput');
      await postChatMessage(input.value, 'Umum', false);
      input.value = '';
    });

    $('#chatForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#chatMessageInput');
      const channel = $('#chatChannelSelect').value;
      const forward = $('#chatForwardTelegram').checked;
      await postChatMessage(input.value, channel, forward);
      input.value = '';
    });

    $$('#chatChannelFilter .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activeChatChannel = pill.dataset.channel;
        $$('#chatChannelFilter .pill').forEach((p) => p.classList.toggle('active', p === pill));
        renderChatView();
      });
    });

    $$('.template-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('#chatMessageInput').value = btn.dataset.template;
        $('#chatMessageInput').focus();
      });
    });

    // Settings: Add Staff & Admin Emails
    $('#addStaffForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireAdmin('menambah staf unit')) return;
      const colors = ['#0f766e', '#0284c7', '#7c3aed', '#d97706', '#dc2626', '#16a34a'];
      const email = ($('#newStaffEmail').value || '').trim().toLowerCase();
      const newStaff = {
        id: uid('staf'),
        name: $('#newStaffName').value.trim(),
        role: $('#newStaffRole').value.trim(),
        email,
        is_admin: getAdminEmails().includes(email),
        color: colors[state.staff.length % colors.length],
        telegram: ''
      };
      state.staff.push(newStaff);
      $('#newStaffName').value = '';
      $('#newStaffRole').value = '';
      $('#newStaffEmail').value = '';
      await syncRow('ukkp_staff', newStaff);
      renderAll();
      showToast('Staf baru ditambah.', 'success');
    });

    $('#addAdminEmailForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireAdmin('memberi akses e-mel admin')) return;
      const em = ($('#newAdminEmailInput').value || '').trim().toLowerCase();
      if (!em) return;
      const list = getAdminEmails();
      if (!list.includes(em)) {
        list.push(em);
        state.config.access = { adminEmails: list };
        state.staff.forEach((st) => {
          if (String(st.email || '').trim().toLowerCase() === em) st.is_admin = true;
        });
        await syncRow('ukkp_config', { id: 'main', data: state.config, updated_at: new Date().toISOString() });
        renderAll();
      }
      $('#newAdminEmailInput').value = '';
      showToast(`Akses penuh Admin diberikan kepada ${em}.`, 'success');
    });

    // Settings: Telegram
    $('#telegramSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireAdmin('mengubah tetapan Telegram & Penggera')) return;
      state.config.telegram = {
        botToken: $('#tgBotToken').value.trim(),
        chatId: $('#tgChatId').value.trim(),
        cooldownMinutes: Number($('#tgCooldownMinutes').value) || 30,
        warnBeforeMinutes: Number($('#tgWarnBeforeMinutes').value) || 30,
        autoEnabled: $('#tgAutoEnabled').checked,
        notifyStatusChange: $('#tgNotifyStatusChange').checked,
        waWebhookUrl: $('#waWebhookUrl').value.trim()
      };
      await syncRow('ukkp_config', { id: 'main', data: state.config, updated_at: new Date().toISOString() });
      showToast('Tetapan Penggera & Telegram disimpan!', 'success');
      runAlarmMonitor();
    });

    $('#btnTestTelegram').addEventListener('click', async () => {
      state.config.telegram.botToken = $('#tgBotToken').value.trim();
      state.config.telegram.chatId = $('#tgChatId').value.trim();
      await sendTelegramMessage(
        `✅ <b>Ujian Sistem UKKP Hospital Baling Berjaya!</b>\n\nBot penggera automatik telah berjaya disambungkan ke kumpulan Telegram ini pada ${formatDateTimeMy(new Date().toISOString())}.`
      );
    });

    // Settings: Supabase
    $('#supabaseSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      devicePrefs.sbUrl = $('#sbUrl').value.trim();
      devicePrefs.sbAnonKey = $('#sbAnonKey').value.trim();
      saveDevicePrefs();
      const ok = await initSupabase(devicePrefs.sbUrl, devicePrefs.sbAnonKey, { pullNow: true });
      if (ok) showToast('Berjaya disambungkan ke Supabase Cloud!', 'success');
    });

    $('#btnPushLocalToCloud').addEventListener('click', pushAllToSupabase);

    $('#btnCopySqlSchema').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(SQL_SCHEMA_SNIPPET);
        showToast('Kod SQL Supabase telah disalin ke papan keratan!', 'success');
      } catch (_) {
        showToast('Sila buka fail supabase-schema.sql untuk salin kod.', 'warning');
      }
    });

    // Settings: PIN & Backup
    $('#pinSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireAdmin('mengubah Kod PIN unit')) return;
      state.config.pin = $('#unitPinInput').value.trim();
      await syncRow('ukkp_config', { id: 'main', data: state.config, updated_at: new Date().toISOString() });
      showToast(state.config.pin ? 'Kod PIN unit disimpan.' : 'Kod PIN dipadam.', 'success');
    });

    $('#btnExportJson').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ukkp-hospital-baling-backup-${getLocalDateStr()}.json`;
      a.click();
    });

    $('#importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed.tasks || !parsed.staff) throw new Error('Format fail tidak sah');
          state = parsed;
          saveLocalState();
          renderAll();
          if (supabaseClient) await pushAllToSupabase();
          showToast('Data sandaran berjaya diimport!', 'success');
        } catch (err) {
          showToast(`Gagal import: ${err.message}`, 'danger');
        }
      };
      reader.readAsText(file);
    });

    $('#btnResetDemoData').addEventListener('click', () => {
      if (!requireAdmin('memuat semula data contoh')) return;
      if (!confirm('Muat semula semua data contoh UKKP Hospital Baling? Data tempatan semasa akan diganti.')) return;
      const keepConfig = state.config;
      state = createSeedState();
      state.config = keepConfig;
      saveLocalState();
      renderAll();
      runAlarmMonitor();
      showToast('Data contoh dimuat semula.');
    });

    // PIN Unlock
    $('#pinUnlockForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = $('#pinUnlockInput').value.trim();
      if (val === String(state.config.pin || '').trim()) {
        sessionStorage.setItem('ukkp_pin_ok', val);
        $('#pinLockOverlay').classList.add('hidden');
        $('#pinErrorMsg').classList.add('hidden');
      } else {
        $('#pinErrorMsg').classList.remove('hidden');
      }
    });
  }

  // ---------- Global Inline Handlers ----------
  window.__ukkp = {
    openTaskDetail,
    setTaskStatus,
    setDailyStatus,
    updateDraftStep: (idx, val) => {
      if (draftSteps[idx]) draftSteps[idx].text = val;
    },
    removeDraftStep: (idx) => {
      draftSteps.splice(idx, 1);
      renderDraftSteps();
    },
    toggleTaskStep: async (taskId, stepId) => {
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task || !Array.isArray(task.steps)) return;
      const step = task.steps.find((s) => s.id === stepId);
      if (!step) return;
      const actor = getActiveStaff();
      step.done = !step.done;
      step.done_by = step.done ? actor.name : '';
      step.done_at = step.done ? new Date().toISOString() : '';
      task.updated_at = new Date().toISOString();
      task.logs = task.logs || [];
      task.logs.push({
        text: `${step.done ? 'Menyiapkan' : 'Membuka semula'} langkah "${step.text}" oleh ${actor.name}`,
        at: task.updated_at
      });
      await syncRow('ukkp_tasks', task);
      renderAll();
    },
    deleteTaskStep: async (taskId, stepId) => {
      if (!requireAdmin('memadam langkah tugasan')) return;
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) return;
      task.steps = (task.steps || []).filter((s) => s.id !== stepId);
      task.updated_at = new Date().toISOString();
      await syncRow('ukkp_tasks', task);
      renderAll();
    },
    editDaily: (id) => {
      if (!requireAdmin('menyunting rutin harian')) return;
      openDailyModal(id);
    },
    deleteDaily: async (id) => {
      if (!requireAdmin('memadam rutin harian')) return;
      if (!confirm('Padam rutin harian ini?')) return;
      state.daily_routines = state.daily_routines.filter((d) => d.id !== id);
      await deleteRow('ukkp_daily_routines', id);
      renderAll();
    },
    editProgram: (id) => {
      if (!requireAdmin('menyunting program')) return;
      openProgramModal(id);
    },
    deleteProgram: async (id) => {
      if (!requireAdmin('memadam program')) return;
      if (!confirm('Padam program ini?')) return;
      state.programs = state.programs.filter((p) => p.id !== id);
      await deleteRow('ukkp_programs', id);
      renderAll();
    },
    setProgramStatus: async (id, status) => {
      const p = state.programs.find((x) => x.id === id);
      if (!p) return;
      p.status = status;
      if (status === 'completed') p.progress = 100;
      p.updated_at = new Date().toISOString();
      await syncRow('ukkp_programs', p);
      renderAll();
    },
    mentionInChat: (shortName) => {
      const inp = $('#chatMessageInput');
      inp.value = `${inp.value ? inp.value + ' ' : ''}@${shortName} `;
      inp.focus();
    },
    saveStaffRow: async (id) => {
      if (!requireAdmin('mengemaskini profil staf')) return;
      const row = $(`.staff-edit-row[data-staff-id="${id}"]`);
      const s = getStaffById(id);
      if (!row || !s) return;
      s.name = row.querySelector('[data-field="name"]').value.trim() || s.name;
      s.role = row.querySelector('[data-field="role"]').value.trim();
      s.email = (row.querySelector('[data-field="email"]')?.value || '').trim().toLowerCase();
      s.is_admin = getAdminEmails().includes(s.email);
      s.telegram = row.querySelector('[data-field="telegram"]').value.trim();
      await syncRow('ukkp_staff', s);
      renderAll();
      showToast(`Profil ${s.name} dikemaskini.`, 'success');
    },
    removeStaff: async (id) => {
      if (!requireAdmin('membuang profil staf')) return;
      if (!confirm('Buang profil staf ini?')) return;
      state.staff = state.staff.filter((s) => s.id !== id);
      await deleteRow('ukkp_staff', id);
      renderAll();
    },
    removeAdminEmail: async (email) => {
      if (!requireAdmin('membuang akses e-mel admin')) return;
      if (email === ADMIN_PRIMARY_EMAIL) return;
      state.config.access = {
        adminEmails: getAdminEmails().filter((e) => e !== email)
      };
      await syncRow('ukkp_config', { id: 'main', data: state.config, updated_at: new Date().toISOString() });
      renderAll();
      showToast(`Akses admin bagi ${email} dibuang.`);
    }
  };

  // ---------- Live Clock & Boot ----------
  function startClock() {
    const tick = () => {
      const now = new Date();
      $('#liveClock').textContent = now.toLocaleTimeString('ms-MY', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      $('#liveDate').textContent = now.toLocaleDateString('ms-MY', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    };
    tick();
    setInterval(tick, 1000);
  }

  function checkPinGate() {
    const pin = String(state.config.pin || '').trim();
    if (!pin) return;
    if (sessionStorage.getItem('ukkp_pin_ok') === pin) return;
    $('#pinLockOverlay').classList.remove('hidden');
  }

  async function boot() {
    bindEvents();
    startClock();
    renderAll();
    checkPinGate();
    runAlarmMonitor();

    if (alarmIntervalId) clearInterval(alarmIntervalId);
    alarmIntervalId = setInterval(() => {
      renderDashboard();
      renderTasksView();
      runAlarmMonitor();
    }, 20000);

    if (devicePrefs.sbUrl && devicePrefs.sbAnonKey) {
      setTimeout(() => {
        initSupabase(devicePrefs.sbUrl, devicePrefs.sbAnonKey, { pullNow: true });
      }, 350);
    }

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
