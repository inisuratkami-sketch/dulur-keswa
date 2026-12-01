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

  function setDefaultVisitTime() {
    const waktuInput = document.getElementById('waktu-kunjungan');
    if (waktuInput) {
      waktuInput.value = getNowLocalWIBString();
      WatermarkManager.renderWatermark();
    }
  }

  function switchTab(target) {
    const btnInput = document.getElementById('tab-btn-input');
    const btnDash = document.getElementById('tab-btn-dashboard');
    const panelInput = document.getElementById('tab-panel-input');
    const panelDash = document.getElementById('tab-panel-dashboard');

    if (target === 'input') {
      panelInput.classList.remove('hidden');
      panelDash.classList.add('hidden');
      btnInput.className = 'tab-btn py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition bg-white text-tosca-700 shadow-sm';
      btnDash.className = 'tab-btn py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition text-white/90 hover:bg-white/10';
      btnInput.setAttribute('aria-selected', 'true');
      btnDash.setAttribute('aria-selected', 'false');
    } else {
      panelInput.classList.add('hidden');
      panelDash.classList.remove('hidden');
      btnDash.className = 'tab-btn py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition bg-white text-tosca-700 shadow-sm';
      btnInput.className = 'tab-btn py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition text-white/90 hover:bg-white/10';
      btnDash.setAttribute('aria-selected', 'true');
      btnInput.setAttribute('aria-selected', 'false');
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

    setDefaultVisitTime();
    WatermarkManager.clearPhoto();
    WatermarkManager.fetchGPS();
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    });

    // Reset time button
    document.getElementById('btn-now-time').addEventListener('click', setDefaultVisitTime);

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
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      installBtn.classList.remove('hidden');
    });

    installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installBtn.classList.add('hidden');
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await DulurKeswaDB.init();
    setDefaultVisitTime();
    WatermarkManager.init();
    WatermarkManager.fetchGPS();
    initFormLogic();
    DashboardManager.init();
    initPWA();

    document.getElementById('tab-btn-input').addEventListener('click', () => switchTab('input'));
    document.getElementById('tab-btn-dashboard').addEventListener('click', () => switchTab('dashboard'));
  });
})();
