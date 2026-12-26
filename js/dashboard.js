/**
 * DashboardManager - Admin Auth, Stats, Leaflet Map, Filters, CSV/JSON/PDF Export & GAS Sync
 */
const DashboardManager = (() => {
  const AUTH_KEY = 'dulur_keswa_admin_auth';
  const PASS_HASH_KEY = 'dulur_keswa_pass_hash';
  const ADMIN_USER = 'admin';
  const DEFAULT_PASS_HASH = 'c6ed0eae583e9e0b1d96fd6bd22cfdc9b9bff7d0bdfa0972d4ddd38055c32d6c';
  const TELAGASARI_CENTER = [-6.3333, 107.4000];

  async function sha256(text) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  let map = null;
  let markersLayer = null;
  let allVisits = [];
  let filteredVisits = [];

  function isLoggedIn() {
    return sessionStorage.getItem(AUTH_KEY) === '1';
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initMap() {
    if (map) {
      setTimeout(() => map.invalidateSize(), 150);
      return;
    }
    const mapEl = document.getElementById('map');
    if (!mapEl || typeof L === 'undefined') return;

    map = L.map('map').setView(TELAGASARI_CENTER, 13);
    const esriSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: '&copy; Esri World Imagery'
    });
    const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: '&copy; Esri World Topo'
    });
    const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    });

    esriSat.addTo(map);
    L.control.layers({
      'Satelit (Esri)': esriSat,
      'Medan (Topografi)': esriTopo,
      'Peta Jalan (OSM)': osmLayer
    }, null, { position: 'topright' }).addTo(map);

    markersLayer = L.layerGroup().addTo(map);
    setTimeout(() => map.invalidateSize(), 200);
  }

  function updateAuthUI() {
    const loginView = document.getElementById('admin-login-view');
    const dashView = document.getElementById('admin-dashboard-view');
    const lockIcon = document.getElementById('tab-lock-icon');

    if (isLoggedIn()) {
      loginView.classList.add('hidden');
      dashView.classList.remove('hidden');
      if (lockIcon) {
        lockIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />';
      }
      initMap();
      refreshData();
    } else {
      loginView.classList.remove('hidden');
      dashView.classList.add('hidden');
      if (lockIcon) {
        lockIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />';
      }
    }
  }

  async function refreshData() {
    if (!isLoggedIn()) return;
    allVisits = await DulurKeswaDB.getAllVisits();
    populateFilterOptions();
    applyFilters();
  }

  function populateFilterOptions() {
    const desaSelect = document.getElementById('filter-desa');
    const petugasSelect = document.getElementById('filter-petugas');

    const currentDesa = desaSelect.value;
    const currentPetugas = petugasSelect.value;

    const desaSet = new Set(allVisits.map((v) => v.desa).filter(Boolean));
    const petugasSet = new Set(allVisits.map((v) => v.petugas).filter(Boolean));

    desaSelect.innerHTML = '<option value="">Semua Desa</option>';
    Array.from(desaSet).sort().forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      desaSelect.appendChild(opt);
    });
    if (desaSet.has(currentDesa)) desaSelect.value = currentDesa;

    petugasSelect.innerHTML = '<option value="">Semua Petugas</option>';
    Array.from(petugasSet).sort().forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = p;
      petugasSelect.appendChild(opt);
    });
    if (petugasSet.has(currentPetugas)) petugasSelect.value = currentPetugas;
  }

  function getCurrentMonthPrefix() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function updateStats() {
    const monthPrefix = getCurrentMonthPrefix();
    const monthVisits = allVisits.filter((v) => (v.waktuKunjungan || '').startsWith(monthPrefix));

    const teratur = allVisits.filter((v) => v.kepatuhanObat === 'Minum Obat Teratur').length;
    const putus = allVisits.filter((v) => v.kepatuhanObat === 'Putus Obat').length;
    const tindakLanjut = allVisits.filter(
      (v) =>
        v.kepatuhanObat === 'Putus Obat' ||
        v.kepatuhanObat === 'Rujuk RSJ' ||
        v.kondisiPasien === 'Gelisah / Kambuh' ||
        v.kondisiPasien === 'Pasung / Terlantar'
    ).length;

    document.getElementById('stat-total-month').textContent = monthVisits.length;
    document.getElementById('stat-teratur').textContent = teratur;
    document.getElementById('stat-putus').textContent = putus;
    document.getElementById('stat-tindak-lanjut').textContent = tindakLanjut;
  }

  function applyFilters() {
    const fBulan = document.getElementById('filter-bulan').value;
    const fDesa = document.getElementById('filter-desa').value;
    const fPetugas = document.getElementById('filter-petugas').value;

    filteredVisits = allVisits.filter((v) => {
      if (fBulan && !(v.waktuKunjungan || '').startsWith(fBulan)) return false;
      if (fDesa && v.desa !== fDesa) return false;
      if (fPetugas && v.petugas !== fPetugas) return false;
      return true;
    });

    updateStats();
    renderMapMarkers();
    renderTable();
  }

  function renderMapMarkers() {
    if (!map || !markersLayer) return;
    markersLayer.clearLayers();

    let pinCount = 0;
    const bounds = [];

    filteredVisits.forEach((v) => {
      const lat = parseFloat(v.latitude);
      const lng = parseFloat(v.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      pinCount++;
      bounds.push([lat, lng]);

      const marker = L.marker([lat, lng]);
      const fotoHtml = v.photoDataUrl
        ? `<img src="${v.photoDataUrl}" alt="Foto Kunjungan" class="w-full h-28 object-cover rounded-lg mt-2 border border-slate-200 cursor-pointer" onclick="DashboardManager.showDetail('${escapeHtml(v.id)}')" />`
        : `<p class="text-[11px] text-slate-400 italic mt-1">Tidak ada foto</p>`;

      const popupHtml = `
        <div class="text-xs space-y-1 min-w-[200px] max-w-[240px]">
          <p class="font-bold text-teal-800 text-sm">${escapeHtml(v.namaPasien)}</p>
          <p class="text-slate-600"><strong>Desa:</strong> ${escapeHtml(v.desa)}</p>
          <p class="text-slate-600"><strong>Waktu:</strong> ${escapeHtml(WatermarkManager.formatDateTimeWIB(v.waktuKunjungan))}</p>
          <p class="text-slate-600"><strong>Obat:</strong> ${escapeHtml(v.kepatuhanObat)}</p>
          <p class="text-slate-600"><strong>Kondisi:</strong> ${escapeHtml(v.kondisiPasien)}</p>
          <p class="text-slate-600"><strong>Petugas:</strong> ${escapeHtml(v.petugas)}</p>
          ${fotoHtml}
        </div>
      `;
      marker.bindPopup(popupHtml);
      markersLayer.addLayer(marker);
    });

    document.getElementById('map-pin-count').textContent = `${pinCount} Titik`;
    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
    } else {
      map.setView(TELAGASARI_CENTER, 13);
    }
  }

  function getBadgeClass(value) {
    if (value === 'Minum Obat Teratur' || value === 'Tenang / Kooperatif') {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (value === 'Putus Obat' || value === 'Pasung / Terlantar') {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }

  function renderTable() {
    const tbody = document.getElementById('history-table-body');
    const emptyEl = document.getElementById('history-empty');

    if (filteredVisits.length === 0) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    tbody.innerHTML = filteredVisits
      .map((v) => {
        const waktuStr = WatermarkManager.formatDateTimeWIB(v.waktuKunjungan);
        const obatCls = getBadgeClass(v.kepatuhanObat);
        const kondisiCls = getBadgeClass(v.kondisiPasien);

        return `
          <tr class="hover:bg-teal-50/30 transition">
            <td class="py-3 px-3 whitespace-nowrap text-slate-600 font-medium">${escapeHtml(waktuStr)}</td>
            <td class="py-3 px-3">
              <div class="font-bold text-slate-800">${escapeHtml(v.namaPasien)}</div>
              <div class="text-[11px] text-slate-500">Desa ${escapeHtml(v.desa)}${v.nik ? ` &bull; NIK: ${escapeHtml(v.nik)}` : ''}</div>
            </td>
            <td class="py-3 px-3 space-y-1">
              <span class="inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${obatCls}">${escapeHtml(v.kepatuhanObat)}</span>
              <br />
              <span class="inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${kondisiCls}">${escapeHtml(v.kondisiPasien)}</span>
            </td>
            <td class="py-3 px-3 text-slate-700">${escapeHtml(v.petugas)}</td>
            <td class="py-3 px-3 text-center whitespace-nowrap">
              <div class="inline-flex items-center gap-1.5">
                <button type="button" onclick="DashboardManager.showDetail('${escapeHtml(v.id)}')"
                  class="px-2.5 py-1 rounded-lg bg-medblue-50 text-medblue-700 border border-medblue-200 font-semibold hover:bg-medblue-100">
                  Detail
                </button>
                <button type="button" onclick="DashboardManager.removeVisit('${escapeHtml(v.id)}')"
                  class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100">
                  Hapus
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function showDetail(id) {
    const v = allVisits.find((item) => item.id === id);
    if (!v) return;

    const modal = document.getElementById('detail-modal');
    const title = document.getElementById('detail-title');
    const body = document.getElementById('detail-body');

    title.textContent = `Detail Kunjungan: ${v.namaPasien}`;
    body.innerHTML = `
      ${v.photoDataUrl ? `<img src="${v.photoDataUrl}" alt="Foto Dokumentasi" class="w-full rounded-xl border border-slate-200 shadow-sm" />` : '<div class="p-4 bg-slate-100 rounded-xl text-center text-slate-400">Tidak ada foto dokumentasi</div>'}
      <div class="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
        <div><span class="text-slate-400 block">Instansi</span><strong>${escapeHtml(v.instansi)}</strong></div>
        <div><span class="text-slate-400 block">Judul Kegiatan</span><strong>${escapeHtml(v.judulKegiatan || '-')}</strong></div>
        <div><span class="text-slate-400 block">Petugas</span><strong>${escapeHtml(v.petugas)}</strong></div>
        <div><span class="text-slate-400 block">Waktu Kunjungan</span><strong>${escapeHtml(WatermarkManager.formatDateTimeWIB(v.waktuKunjungan))}</strong></div>
        <div><span class="text-slate-400 block">Desa</span><strong>${escapeHtml(v.desa)}</strong></div>
        <div><span class="text-slate-400 block">NIK</span><strong>${escapeHtml(v.nik || '-')}</strong></div>
        <div><span class="text-slate-400 block">Koordinat</span><strong>${escapeHtml(v.latitude && v.longitude ? `${v.latitude}, ${v.longitude}` : '-')}</strong></div>
        <div><span class="text-slate-400 block">Alamat Peta/GPS</span><strong>${escapeHtml(v.alamatGps || '-')}</strong></div>
        <div><span class="text-slate-400 block">Kode Validitas</span><strong class="font-mono text-tosca-700">${escapeHtml(v.kodeValiditas || '-')}</strong></div>
        <div><span class="text-slate-400 block">Kepatuhan Obat</span><strong>${escapeHtml(v.kepatuhanObat)}</strong></div>
        <div><span class="text-slate-400 block">Kondisi Pasien</span><strong>${escapeHtml(v.kondisiPasien)}</strong></div>
      </div>
      <div class="bg-teal-50/50 p-3 rounded-xl border border-teal-100">
        <span class="text-slate-500 font-bold block mb-1">Catatan Kunjungan &amp; Edukasi Keluarga:</span>
        <p class="whitespace-pre-wrap text-slate-700">${escapeHtml(v.catatan || '-')}</p>
      </div>
      ${v.signatureDataUrl ? `
      <div class="bg-white p-3 rounded-xl border border-slate-200">
        <span class="text-slate-500 font-bold block mb-1.5">Tanda Tangan (${escapeHtml(v.signatureRole || 'Petugas Kunjungan')}):</span>
        <img src="${v.signatureDataUrl}" alt="Tanda Tangan" class="h-24 object-contain bg-slate-50 rounded-lg border border-slate-100 p-1" />
      </div>` : ''}
    `;
    modal.classList.remove('hidden');
  }

  async function removeVisit(id) {
    if (!confirm('Hapus data kunjungan ini secara permanen?')) return;
    await DulurKeswaDB.deleteVisit(id);
    await refreshData();
  }

  function exportCSV() {
    if (filteredVisits.length === 0) {
      alert('Tidak ada data untuk diekspor.');
      return;
    }

    const headers = [
      'ID',
      'Kode Validitas',
      'Waktu Kunjungan (WIB)',
      'Instansi',
      'Judul Kegiatan',
      'Petugas',
      'Nama Pasien',
      'NIK',
      'Desa',
      'Kepatuhan Obat',
      'Kondisi Pasien',
      'Latitude',
      'Longitude',
      'Alamat Peta/GPS',
      'Catatan'
    ];

    const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const rows = filteredVisits.map((v) =>
      [
        v.id,
        v.kodeValiditas || '',
        WatermarkManager.formatDateTimeWIB(v.waktuKunjungan),
        v.instansi,
        v.judulKegiatan || '',
        v.petugas,
        v.namaPasien,
        v.nik || '',
        v.desa,
        v.kepatuhanObat,
        v.kondisiPasien,
        v.latitude || '',
        v.longitude || '',
        v.alamatGps || '',
        v.catatan || ''
      ]
        .map(csvCell)
        .join(',')
    );

    const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Laporan_DULUR_KESWA_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function printPDF() {
    if (filteredVisits.length === 0) {
      alert('Tidak ada data kunjungan untuk dicetak.');
      return;
    }

    const printArea = document.getElementById('print-report-area');
    const fBulan = document.getElementById('filter-bulan').value || 'Semua Periode';
    const fDesa = document.getElementById('filter-desa').value || 'Semua Desa';
    const fPetugas = document.getElementById('filter-petugas').value || 'Semua Petugas';

    const cardsHtml = filteredVisits
      .map(
        (v, idx) => `
        <div class="print-card">
          <div style="display:flex; gap:14px; align-items:flex-start;">
            <div style="flex:1; font-size:12px; line-height:1.5;">
              <div style="font-weight:700; font-size:14px; color:#0f766e; margin-bottom:4px;">
                #${idx + 1} &mdash; ${escapeHtml(v.namaPasien)} (Desa ${escapeHtml(v.desa)})
              </div>
              <div><strong>Waktu:</strong> ${escapeHtml(WatermarkManager.formatDateTimeWIB(v.waktuKunjungan))} ${v.kodeValiditas ? `| <strong>Validitas:</strong> ${escapeHtml(v.kodeValiditas)}` : ''}</div>
              <div><strong>Kegiatan:</strong> ${escapeHtml(v.judulKegiatan || '-')}</div>
              <div><strong>Instansi:</strong> ${escapeHtml(v.instansi)} | <strong>Petugas:</strong> ${escapeHtml(v.petugas)}</div>
              <div><strong>NIK:</strong> ${escapeHtml(v.nik || '-')} | <strong>Koordinat:</strong> ${escapeHtml(v.latitude && v.longitude ? `${v.latitude}, ${v.longitude}` : '-')}</div>
              ${v.alamatGps ? `<div><strong>Alamat GPS:</strong> ${escapeHtml(v.alamatGps)}</div>` : ''}
              <div><strong>Kepatuhan Obat:</strong> ${escapeHtml(v.kepatuhanObat)} | <strong>Kondisi:</strong> ${escapeHtml(v.kondisiPasien)}</div>
              <div style="margin-top:4px;"><strong>Catatan:</strong> ${escapeHtml(v.catatan || '-')}</div>
              ${v.signatureDataUrl ? `<div style="margin-top:6px;"><strong>TTD (${escapeHtml(v.signatureRole || 'Petugas')}):</strong><br/><img src="${v.signatureDataUrl}" style="height:48px; margin-top:2px; border:1px solid #e2e8f0; border-radius:4px; background:#fff; padding:2px;" alt="TTD" /></div>` : ''}
            </div>
            ${v.photoDataUrl ? `<img src="${v.photoDataUrl}" class="print-photo" alt="Foto" />` : '<div style="width:160px; font-size:11px; color:#94a3b8; text-align:center; padding:20px; border:1px dashed #cbd5e1; border-radius:6px;">Tanpa Foto</div>'}
          </div>
        </div>
      `
      )
      .join('');

    printArea.innerHTML = `
      <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; padding: 16px;">
        <div style="border-bottom: 2px solid #0d9488; padding-bottom: 10px; margin-bottom: 14px;">
          <h1 style="margin:0; font-size:18px; color:#0f766e;">LAPORAN KUNJUNGAN LAPANGAN KESEHATAN JIWA (DULUR KESWA)</h1>
          <p style="margin:4px 0 0; font-size:12px; color:#475569;">
            Periode: ${escapeHtml(fBulan)} | Desa: ${escapeHtml(fDesa)} | Petugas: ${escapeHtml(fPetugas)} | Total: ${filteredVisits.length} Kunjungan
          </p>
        </div>
        ${cardsHtml}
        <div style="margin-top:16px; font-size:11px; color:#64748b; text-align:right;">
          Dicetak dari Aplikasi DULUR KESWA &bull; Dikembangkan oleh Nurdin, A.Md.Kep., SKM. | Program Kesehatan Jiwa
        </div>
      </div>
    `;

    setTimeout(() => window.print(), 250);
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(allVisits, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Backup_DULUR_KESWA_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    document.getElementById('json-feedback').textContent = `Berhasil mengekspor ${allVisits.length} data kunjungan.`;
  }

  function importJSON(file) {
    if (!file) return;
    const feedback = document.getElementById('json-feedback');
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const count = await DulurKeswaDB.bulkImportVisits(parsed);
        feedback.textContent = `Berhasil mengimpor ${count} data kunjungan.`;
        await refreshData();
      } catch (err) {
        feedback.textContent = `Gagal impor JSON: ${err.message}`;
      }
    };
    reader.readAsText(file);
  }

  async function syncAllToGas() {
    const feedback = document.getElementById('gas-feedback');
    const url = DulurKeswaDB.getGasUrl();
    if (!url) {
      feedback.textContent = 'Masukkan dan simpan URL Google Apps Script terlebih dahulu.';
      return;
    }
    if (allVisits.length === 0) {
      feedback.textContent = 'Belum ada data kunjungan untuk disinkronkan.';
      return;
    }
    feedback.textContent = `Menyinkronkan ${allVisits.length} data...`;
    let successCount = 0;
    for (const v of allVisits) {
      const res = await DulurKeswaDB.syncVisitToGas(v);
      if (res.ok) successCount++;
    }
    feedback.textContent = `Sinkronisasi selesai: ${successCount}/${allVisits.length} data terkirim.`;
  }

  function init() {
    // Login Form
    const loginForm = document.getElementById('admin-login-form');
    const loginError = document.getElementById('login-error');
    const togglePwdBtn = document.getElementById('toggle-password');
    const pwdInput = document.getElementById('admin-password');
    const eyeOpen = document.getElementById('eye-icon-open');
    const eyeClosed = document.getElementById('eye-icon-closed');

    togglePwdBtn.addEventListener('click', () => {
      const isHidden = pwdInput.type === 'password';
      pwdInput.type = isHidden ? 'text' : 'password';
      eyeOpen.classList.toggle('hidden', isHidden);
      eyeClosed.classList.toggle('hidden', !isHidden);
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = document.getElementById('admin-username').value.trim();
      const pass = pwdInput.value;
      const inputHash = await sha256(pass);
      const expectedHash = localStorage.getItem(PASS_HASH_KEY) || DEFAULT_PASS_HASH;

      if (user === ADMIN_USER && inputHash === expectedHash) {
        sessionStorage.setItem(AUTH_KEY, '1');
        loginError.classList.add('hidden');
        pwdInput.value = '';
        updateAuthUI();
      } else {
        loginError.textContent = 'Username atau password salah.';
        loginError.classList.remove('hidden');
      }
    });

    document.getElementById('btn-logout').addEventListener('click', () => {
      sessionStorage.removeItem(AUTH_KEY);
      updateAuthUI();
    });

    // Filters
    ['filter-bulan', 'filter-desa', 'filter-petugas'].forEach((id) => {
      document.getElementById(id).addEventListener('change', applyFilters);
    });

    document.getElementById('btn-reset-filters').addEventListener('click', () => {
      document.getElementById('filter-bulan').value = '';
      document.getElementById('filter-desa').value = '';
      document.getElementById('filter-petugas').value = '';
      applyFilters();
    });

    // Exports & Print
    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);
    document.getElementById('btn-print-pdf').addEventListener('click', printPDF);

    // Settings Modal
    const settingsModal = document.getElementById('settings-modal');
    const gasInput = document.getElementById('gas-url-input');
    document.getElementById('btn-open-settings').addEventListener('click', () => {
      gasInput.value = DulurKeswaDB.getGasUrl();
      document.getElementById('gas-feedback').textContent = '';
      document.getElementById('json-feedback').textContent = '';
      document.getElementById('pwd-feedback').textContent = '';
      document.getElementById('new-admin-password').value = '';
      settingsModal.classList.remove('hidden');
    });

    document.getElementById('btn-change-password').addEventListener('click', async () => {
      const newPwd = document.getElementById('new-admin-password').value;
      const pwdFeedback = document.getElementById('pwd-feedback');
      if (!newPwd || newPwd.length < 6) {
        pwdFeedback.textContent = 'Password minimal 6 karakter.';
        return;
      }
      const newHash = await sha256(newPwd);
      localStorage.setItem(PASS_HASH_KEY, newHash);
      document.getElementById('new-admin-password').value = '';
      pwdFeedback.textContent = 'Password baru berhasil disimpan (terenkripsi SHA-256) di perangkat ini.';
    });
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      settingsModal.classList.add('hidden');
    });
    document.getElementById('btn-save-gas-url').addEventListener('click', () => {
      DulurKeswaDB.setGasUrl(gasInput.value);
      document.getElementById('gas-feedback').textContent = 'URL Google Apps Script disimpan.';
    });
    document.getElementById('btn-sync-all-gas').addEventListener('click', syncAllToGas);
    document.getElementById('btn-export-json').addEventListener('click', exportJSON);
    document.getElementById('input-import-json').addEventListener('change', (e) => {
      importJSON(e.target.files[0]);
      e.target.value = '';
    });

    // Detail Modal
    document.getElementById('btn-close-detail').addEventListener('click', () => {
      document.getElementById('detail-modal').classList.add('hidden');
    });

    updateAuthUI();
  }

  return {
    init,
    refreshData,
    updateAuthUI,
    showDetail,
    removeVisit
  };
})();
