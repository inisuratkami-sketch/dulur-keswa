/**
 * App Controller - Tabs, Visit Form Defaults, 10s Post-Save Reset Countdown & PWA Registration
 */
(() => {
  let countdownTimer = null;
  let deferredInstallPrompt = null;

  function getNowLocalWIBString() {
    // Format current local time (or Asia/Jakarta) to YYYY-MM-DDTHH:MM for datetime-local
    const now = new Date();
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);

    const map = {};
    parts.forEach((p) => {
      map[p.type] = p.value;
    });
    return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
  }

  let currentTab = 'camera';
  let manualTimeEdited = false;

  function setDefaultVisitTime() {
    const waktuInput = document.getElementById('waktu-kunjungan');
    if (waktuInput) {
      waktuInput.value = getNowLocalWIBString();
      WatermarkManager.renderWatermark();
    }
  }

  function updateQuickPatientPill() {
    const pillText = document.getElementById('cam-quick-info-text');
    if (!pillText) return;
    const nama = (document.getElementById('nama-pasien')?.value || '').trim();
    const desaSel = document.getElementById('desa')?.value || '';
    const desaLain = (document.getElementById('desa-lainnya')?.value || '').trim();
    const desa = desaSel === 'Lainnya' ? desaLain : desaSel;

    if (nama || desa) {
      const parts = [];
      parts.push(`Pasien: ${nama || 'Belum diisi'}`);
      if (desa) parts.push(`Desa ${desa}`);
      pillText.textContent = parts.join(' • ');
    } else {
      pillText.textContent = 'Pasien: Belum diisi • Ketuk untuk isi data';
    }
  }

  function switchTab(target) {
    currentTab = target;
    const header = document.getElementById('app-header');
    const subtitle = document.getElementById('header-subtitle');

    const btnCamera = document.getElementById('tab-btn-camera');
    const btnInput = document.getElementById('tab-btn-input');
    const btnDash = document.getElementById('tab-btn-dashboard');

    const panelCamera = document.getElementById('tab-panel-camera');
    const panelInput = document.getElementById('tab-panel-input');
    const panelDash = document.getElementById('tab-panel-dashboard');

    const activeClass = 'tab-btn py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 transition bg-teal-50 text-tosca-700';
    const inactiveClass = 'tab-btn py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 transition text-slate-500 hover:bg-slate-50';

    panelCamera.classList.add('hidden');
    panelInput.classList.add('hidden');
    panelDash.classList.add('hidden');

    btnCamera.className = inactiveClass;
    btnInput.className = inactiveClass;
    btnDash.className = inactiveClass;

    btnCamera.setAttribute('aria-selected', 'false');
    btnInput.setAttribute('aria-selected', 'false');
    btnDash.setAttribute('aria-selected', 'false');

    if (target === 'camera') {
      panelCamera.classList.remove('hidden');
      if (header) header.classList.add('hidden');
      btnCamera.className = activeClass;
      btnCamera.setAttribute('aria-selected', 'true');
      WatermarkManager.startLiveCamera();
    } else if (target === 'input') {
      panelInput.classList.remove('hidden');
      if (header) header.classList.remove('hidden');
      if (subtitle) subtitle.textContent = 'Form Input Data Kunjungan Pasien';
      btnInput.className = activeClass;
      btnInput.setAttribute('aria-selected', 'true');
      WatermarkManager.stopLiveCamera();
    } else {
      panelDash.classList.remove('hidden');
      if (header) header.classList.remove('hidden');
      if (subtitle) subtitle.textContent = 'Dashboard, Peta Sebaran & Ekspor Laporan';
      btnDash.className = activeClass;
      btnDash.setAttribute('aria-selected', 'true');
      WatermarkManager.stopLiveCamera();
      DashboardManager.updateAuthUI();
    }
  }

  function resetFormForNextPatient() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    document.getElementById('success-modal').classList.add('hidden');

    // Keep instansi & petugas editable defaults, reset patient-specific fields
    document.getElementById('nama-pasien').value = '';
    document.getElementById('nik-pasien').value = '';
    document.getElementById('desa').value = '';
    document.getElementById('desa-lainnya').value = '';
    document.getElementById('desa-lainnya-wrap').classList.add('hidden');
    document.getElementById('obat-teratur').checked = true;
    document.getElementById('kondisi-tenang').checked = true;
    document.getElementById('catatan').value = '';

    manualTimeEdited = false;
    setDefaultVisitTime();
    updateQuickPatientPill();
    clearSignature();
    WatermarkManager.clearPhoto();
    WatermarkManager.fetchGPS();
    switchTab('camera');
  }

  let hasSignature = false;
  let sigDrawing = false;

  function ensureSignatureCanvasSize() {
    const sigCanvas = document.getElementById('signature-canvas');
    if (!sigCanvas) return;
    const rect = sigCanvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (sigCanvas.width !== Math.round(rect.width) || sigCanvas.height !== Math.round(rect.height))) {
      sigCanvas.width = Math.round(rect.width);
      sigCanvas.height = Math.round(rect.height);
    }
  }

  function clearSignature() {
    const sigCanvas = document.getElementById('signature-canvas');
    const placeholder = document.getElementById('signature-placeholder');
    hasSignature = false;
    sigDrawing = false;
    if (sigCanvas) {
      sigCanvas.getContext('2d').clearRect(0, 0, sigCanvas.width, sigCanvas.height);
    }
    if (placeholder) placeholder.classList.remove('hidden');
  }

  function getSignatureDataURL() {
    const sigCanvas = document.getElementById('signature-canvas');
    if (!sigCanvas || !hasSignature) return null;
    return sigCanvas.toDataURL('image/png');
  }

  function initSignaturePad() {
    const sigCanvas = document.getElementById('signature-canvas');
    const btnClear = document.getElementById('btn-clear-signature');
    const placeholder = document.getElementById('signature-placeholder');
    if (!sigCanvas) return;

    const getCoords = (e) => {
      const rect = sigCanvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * sigCanvas.width,
        y: ((e.clientY - rect.top) / rect.height) * sigCanvas.height
      };
    };

    sigCanvas.addEventListener('pointerdown', (e) => {
      ensureSignatureCanvasSize();
      sigDrawing = true;
      hasSignature = true;
      if (placeholder) placeholder.classList.add('hidden');
      const ctx = sigCanvas.getContext('2d');
      const { x, y } = getCoords(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';
      sigCanvas.setPointerCapture(e.pointerId);
    });

    sigCanvas.addEventListener('pointermove', (e) => {
      if (!sigDrawing) return;
      const ctx = sigCanvas.getContext('2d');
      const { x, y } = getCoords(e);
      ctx.lineTo(x, y);
      ctx.stroke();
    });

    const stopDraw = () => {
      sigDrawing = false;
    };
    sigCanvas.addEventListener('pointerup', stopDraw);
    sigCanvas.addEventListener('pointercancel', stopDraw);

    if (btnClear) btnClear.addEventListener('click', clearSignature);
  }

  function showSuccessModalWithCountdown(syncResult) {
    const modal = document.getElementById('success-modal');
    const countdownEl = document.getElementById('countdown-seconds');
    const syncMsgEl = document.getElementById('sync-status-msg');

    if (syncResult && !syncResult.skipped) {
      syncMsgEl.textContent = syncResult.ok
        ? 'Data tersimpan lokal & berhasil disinkronkan ke Google Sheet.'
        : 'Data tersimpan lokal. Sinkronisasi ke server tertunda (periksa koneksi/URL).';
    } else {
      syncMsgEl.textContent = 'Data berhasil disimpan ke database lokal perangkat.';
    }

    let remaining = 10;
    countdownEl.textContent = remaining;
    modal.classList.remove('hidden');

    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      remaining--;
      countdownEl.textContent = remaining;
      if (remaining <= 0) {
        resetFormForNextPatient();
      }
    }, 1000);
  }

  function initFormLogic() {
    initSignaturePad();
    // Quick-select chips for Petugas
    const petugasInput = document.getElementById('petugas');
    document.querySelectorAll('.petugas-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        petugasInput.value = chip.dataset.value;
        WatermarkManager.renderWatermark();
      });
    });

    // Desa "Lainnya" toggle
    const desaSelect = document.getElementById('desa');
    const desaLainnyaWrap = document.getElementById('desa-lainnya-wrap');
    const desaLainnyaInput = document.getElementById('desa-lainnya');
    desaSelect.addEventListener('change', () => {
      if (desaSelect.value === 'Lainnya') {
        desaLainnyaWrap.classList.remove('hidden');
        desaLainnyaInput.focus();
      } else {
        desaLainnyaWrap.classList.add('hidden');
        desaLainnyaInput.value = '';
      }
      updateQuickPatientPill();
    });

    // Live update quick patient pill on camera HUD
    ['nama-pasien', 'desa-lainnya'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', updateQuickPatientPill);
    });

    // Reset time button & manual edit tracking
    const waktuInput = document.getElementById('waktu-kunjungan');
    if (waktuInput) {
      waktuInput.addEventListener('input', () => {
        manualTimeEdited = true;
      });
    }
    document.getElementById('btn-now-time').addEventListener('click', () => {
      manualTimeEdited = false;
      setDefaultVisitTime();
    });

    // Navigation shortcuts between Camera <-> Data Kunjungan
    const btnQuickInfo = document.getElementById('btn-quick-patient-info');
    const btnGoSaveVisit = document.getElementById('btn-go-save-visit');
    const btnOpenCameraFromForm = document.getElementById('btn-open-camera');
    if (btnQuickInfo) btnQuickInfo.addEventListener('click', () => switchTab('input'));
    if (btnGoSaveVisit) btnGoSaveVisit.addEventListener('click', () => switchTab('input'));
    if (btnOpenCameraFromForm) btnOpenCameraFromForm.addEventListener('click', () => switchTab('camera'));

    // Submit Visit Form
    const form = document.getElementById('visit-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const instansi = document.getElementById('instansi').value.trim();
      const judulKegiatan = (document.getElementById('judul-kegiatan')?.value || '').trim();
      const petugas = document.getElementById('petugas').value.trim();
      const waktuKunjungan = document.getElementById('waktu-kunjungan').value;
      const namaPasien = document.getElementById('nama-pasien').value.trim();
      const nik = document.getElementById('nik-pasien').value.trim();
      let desa = desaSelect.value;
      if (desa === 'Lainnya') {
        desa = desaLainnyaInput.value.trim();
      }

      if (!instansi || !judulKegiatan || !petugas || !waktuKunjungan || !namaPasien || !desa) {
        alert('Mohon lengkapi field wajib: Instansi, Judul Kegiatan, Petugas, Waktu, Nama Pasien, dan Desa.');
        return;
      }

      const kepatuhanObat = document.querySelector('input[name="kepatuhanObat"]:checked')?.value || 'Minum Obat Teratur';
      const kondisiPasien = document.querySelector('input[name="kondisiPasien"]:checked')?.value || 'Tenang / Kooperatif';
      const catatan = document.getElementById('catatan').value.trim();
      const latitude = document.getElementById('latitude').value.trim();
      const longitude = document.getElementById('longitude').value.trim();
      const alamatGps = (document.getElementById('alamat-gps')?.value || '').trim();
      const photoDataUrl = WatermarkManager.getWatermarkedDataURL();
      const kodeValiditas = WatermarkManager.computeValidityCode();

      const submitBtn = document.getElementById('btn-submit-visit');
      submitBtn.disabled = true;
      submitBtn.classList.add('opacity-70');

      try {
        const visit = {
          id: `DK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          instansi,
          judulKegiatan,
          petugas,
          waktuKunjungan,
          namaPasien,
          nik,
          desa,
          kepatuhanObat,
          kondisiPasien,
          catatan,
          latitude,
          longitude,
          alamatGps,
          kodeValiditas,
          photoDataUrl,
          signatureRole: document.getElementById('signature-role')?.value || 'Petugas Kunjungan',
          signatureDataUrl: getSignatureDataURL(),
          createdAt: new Date().toISOString()
        };

        await DulurKeswaDB.addVisit(visit);
        const syncResult = await DulurKeswaDB.syncVisitToGas(visit);
        showSuccessModalWithCountdown(syncResult);
      } catch (err) {
        alert(`Gagal menyimpan data: ${err.message}`);
      } finally {
        submitBtn.disabled = false;
        submitBtn.classList.remove('opacity-70');
      }
    });

    // Success modal buttons
    document.getElementById('btn-reset-now').addEventListener('click', resetFormForNextPatient);
    document.getElementById('btn-close-success').addEventListener('click', () => {
      if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      document.getElementById('success-modal').classList.add('hidden');
    });
  }

  function initPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const installBtn = document.getElementById('btn-install-pwa');
    const installBtnHeader = document.getElementById('btn-install-pwa-header');
    const triggerInstall = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (installBtn) installBtn.classList.add('hidden');
      if (installBtnHeader) installBtnHeader.classList.add('hidden');
    };

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn) installBtn.classList.remove('hidden');
      if (installBtnHeader) installBtnHeader.classList.remove('hidden');
    });

    if (installBtn) installBtn.addEventListener('click', triggerInstall);
    if (installBtnHeader) installBtnHeader.addEventListener('click', triggerInstall);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await DulurKeswaDB.init();
    setDefaultVisitTime();
    updateQuickPatientPill();
    WatermarkManager.init();
    WatermarkManager.fetchGPS();
    initFormLogic();
    DashboardManager.init();
    initPWA();

    document.getElementById('tab-btn-camera').addEventListener('click', () => switchTab('camera'));
    document.getElementById('tab-btn-input').addEventListener('click', () => switchTab('input'));
    document.getElementById('tab-btn-dashboard').addEventListener('click', () => switchTab('dashboard'));

    // Default to Camera Stamp view on launch
    switchTab('camera');

    // Keep live stamp clock fresh while in camera mode
    setInterval(() => {
      if (currentTab === 'camera' && !manualTimeEdited && !WatermarkManager.hasPhoto()) {
        setDefaultVisitTime();
      }
    }, 15000);
  });
})();
