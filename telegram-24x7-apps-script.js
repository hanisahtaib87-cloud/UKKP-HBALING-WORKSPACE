/**
 * =====================================================================
 * PENGGERA TELEGRAM AUTOMATIK 24/7 — UKKP HOSPITAL BALING
 * Google Apps Script (Percuma — berjalan walaupun PC pejabat ditutup)
 *
 * Cara Setup:
 * 1. Buka https://script.google.com -> New Project
 * 2. Padam kod asal dan tampal semua kod ini
 * 3. Isi SUPABASE_URL, SUPABASE_ANON_KEY, TG_BOT_TOKEN, TG_CHAT_ID
 * 4. Klik Triggers (ikon jam di kiri) -> Add Trigger:
 *    - Function: semakDanHantarPenggera
 *    - Event source: Time-driven
 *    - Type: Minutes timer -> Every 5 minutes
 * 5. (Pilihan) Tambah satu lagi Trigger harian jam 8:00-9:00 AM untuk
 *    fungsi `hantarRingkasanPagi` supaya kumpulan Telegram dapat senarai
 *    kerja harian & pending setiap pagi!
 * =====================================================================
 */

const CONFIG = {
  SUPABASE_URL: 'https://XXXXX.supabase.co',
  SUPABASE_ANON_KEY: 'EYJ_ANON_KEY_ANDA',
  TG_BOT_TOKEN: '123456789:AAH_TOKEN_BOT_ANDA',
  TG_CHAT_ID: '-1001234567890',
  COOLDOWN_MINUTES: 30,
  WARN_BEFORE_MINUTES: 30
};

function sbFetch_(path, method, payload) {
  const url = `${CONFIG.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`;
  const options = {
    method: method || 'get',
    headers: {
      apikey: CONFIG.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    muteHttpExceptions: true
  };
  if (payload) {
    options.payload = JSON.stringify(payload);
  }
  const res = UrlFetchApp.fetch(url, options);
  const code = res.getResponseCode();
  if (code >= 400) {
    throw new Error(`Supabase error ${code}: ${res.getContentText()}`);
  }
  return JSON.parse(res.getContentText() || '[]');
}

function sendTelegram_(htmlText) {
  const url = `https://api.telegram.org/bot${CONFIG.TG_BOT_TOKEN}/sendMessage`;
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: CONFIG.TG_CHAT_ID,
      text: htmlText,
      parse_mode: 'HTML'
    }),
    muteHttpExceptions: true
  });
  const data = JSON.parse(res.getContentText() || '{}');
  return Boolean(data.ok);
}

function formatDuration_(ms) {
  const mins = Math.floor(Math.abs(ms) / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}j ${m}m` : `${m}m`;
}

function semakDanHantarPenggera() {
  const tasks = sbFetch_('ukkp_tasks?status=neq.completed&select=*');
  const staff = sbFetch_('ukkp_staff?select=*');
  const staffMap = {};
  staff.forEach((s) => {
    staffMap[s.id] = s;
  });

  const now = Date.now();
  const cooldownMs = CONFIG.COOLDOWN_MINUTES * 60000;
  const warnMs = CONFIG.WARN_BEFORE_MINUTES * 60000;

  tasks.forEach((t) => {
    const dueMs = new Date(t.due_at).getTime();
    const diff = dueMs - now;
    const pic = staffMap[t.pic_id];
    const picLabel = pic ? (pic.telegram ? `${pic.name} (${pic.telegram})` : pic.name) : '-';
    const names = (t.assignee_ids || [])
      .map((id) => {
        const s = staffMap[id];
        if (!s) return '';
        return s.telegram ? `${s.name} (${s.telegram})` : s.name;
      })
      .filter(Boolean)
      .join(', ') || '-';
    const steps = Array.isArray(t.steps) ? t.steps : [];
    const doneSteps = steps.filter((st) => st.done).length;
    const stepText = steps.length ? `\n☑️ <b>Langkah:</b> ${doneSteps}/${steps.length} siap` : '';

    if (diff <= 0) {
      const lastAlarm = t.last_alarm_sent_at ? new Date(t.last_alarm_sent_at).getTime() : 0;
      if (!lastAlarm || now - lastAlarm >= cooldownMs) {
        const text = [
          '🚨 <b>AMARAN LEWAT HAD MASA — UKKP HOSPITAL BALING</b>',
          '',
          `📌 <b>Tugasan:</b> ${t.title}`,
          `📍 <b>Lokasi:</b> ${t.location || '-'}${stepText}`,
          `⏱️ <b>Lewat:</b> ${formatDuration_(diff)}`,
          `👤 <b>Pegawai Respon:</b> ${picLabel}`,
          `👥 <b>Staf Terlibat:</b> ${names}`,
          '',
          'Mohon kemaskini status kepada <b>Sedang Dijalankan</b> atau <b>Selesai</b> dalam sistem.'
        ].join('\n');

        if (sendTelegram_(text)) {
          sbFetch_(`ukkp_tasks?id=eq.${encodeURIComponent(t.id)}`, 'patch', {
            last_alarm_sent_at: new Date().toISOString()
          });
        }
      }
    } else if (diff <= warnMs && !t.warn_sent_at) {
      const text = [
        '⏰ <b>PERINGATAN HAMPIR TAMAT MASA — UKKP HOSPITAL BALING</b>',
        '',
        `📌 <b>Tugasan:</b> ${t.title}`,
        `📍 <b>Lokasi:</b> ${t.location || '-'}${stepText}`,
        `🕒 <b>Baki Masa:</b> ${formatDuration_(diff)}`,
        `👤 <b>Pegawai Respon:</b> ${picLabel}`,
        `👥 <b>Staf Terlibat:</b> ${names}`
      ].join('\n');

      if (sendTelegram_(text)) {
        sbFetch_(`ukkp_tasks?id=eq.${encodeURIComponent(t.id)}`, 'patch', {
          warn_sent_at: new Date().toISOString()
        });
      }
    }
  });
}

function hantarRingkasanPagi() {
  const tasks = sbFetch_('ukkp_tasks?status=neq.completed&select=*');
  const routines = sbFetch_('ukkp_daily_routines?select=*');
  const today = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');

  const lines = [
    `☀️ <b>RINGKASAN PAGI UKKP HOSPITAL BALING (${today})</b>`,
    '',
    `📋 <b>Tugasan Pending / Berjalan:</b> ${tasks.length}`,
    `🔄 <b>Rutin Harian Perlu Dilakukan:</b> ${routines.length}`,
    ''
  ];

  routines.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r.title} (Sasaran: ${r.target_time})`);
  });

  if (tasks.length > 0) {
    lines.push('', '<b>Tugasan Aktif:</b>');
    tasks.slice(0, 8).forEach((t, idx) => {
      lines.push(`${idx + 1}. [${t.status === 'in_progress' ? 'Sedang Jalan' : 'Pending'}] ${t.title}`);
    });
  }

  sendTelegram_(lines.join('\n'));
}
