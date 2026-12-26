/**
 * WatermarkManager - Camera/Gallery, Geolocation, Mini-Map Geotag, Font Scaling, Logo & Validity Code
 */
const WatermarkManager = (() => {
  const MAX_WIDTH = 1024;
  const MAP_ZOOM = 16;

  let rawImage = null; // Original loaded HTMLImageElement kept in memory for live re-renders
  let customLogoImage = null; // Optional custom logo uploaded by user
  let cachedTileKey = null;
  let cachedTileImg = null;
  let tileFailed = false;
  let geocodeTimer = null;

  // Map picker state
  let pickerMap = null;
  let pickerMarker = null;
  let pickerLat = -6.3333;
  let pickerLng = 107.4000;
  let pickerAddress = '';

  // Live WebRTC camera state
  let liveStream = null;
  let facingMode = 'environment';
  let liveCameraActive = false;

  function getElements() {
    return {
      canvas: document.getElementById('watermark-canvas'),
      liveOverlay: document.getElementById('live-stamp-overlay'),
      liveVideo: document.getElementById('live-camera-video'),
      liveFallback: document.getElementById('live-camera-fallback'),
      liveFallbackMsg: document.getElementById('live-camera-fallback-msg'),
      previewWrap: document.getElementById('photo-preview-wrap'),
      cameraError: document.getElementById('camera-error'),
      instansi: document.getElementById('instansi'),
      judulKegiatan: document.getElementById('judul-kegiatan'),
      petugas: document.getElementById('petugas'),
      pasien: document.getElementById('nama-pasien'),
      waktu: document.getElementById('waktu-kunjungan'),
      desa: document.getElementById('desa'),
      desaLainnya: document.getElementById('desa-lainnya'),
      lat: document.getElementById('latitude'),
      lng: document.getElementById('longitude'),
      alamatGps: document.getElementById('alamat-gps'),
      gpsBadge: document.getElementById('gps-badge'),
      gpsMsg: document.getElementById('gps-message'),
      fontScale: document.getElementById('wm-font-scale'),
      fontLabel: document.getElementById('wm-font-label'),
      showMap: document.getElementById('wm-show-map'),
      showAddress: document.getElementById('wm-show-address'),
      showStatus: document.getElementById('wm-show-status'),
      showValidity: document.getElementById('wm-show-validity'),
      showPatient: document.getElementById('wm-show-patient'),
      showLogo: document.getElementById('wm-show-logo'),
      wmPosition: document.getElementById('wm-position'),
      wmOpacity: document.getElementById('wm-opacity'),
      logoStatus: document.getElementById('wm-logo-status'),
      btnResetLogo: document.getElementById('btn-reset-logo')
    };
  }

  function formatDateTimeWIB(isoLocalValue) {
    if (!isoLocalValue) return '-';
    const parts = isoLocalValue.split('T');
    if (parts.length !== 2) return isoLocalValue;
    const [year, month, day] = parts[0].split('-');
    const time = parts[1].slice(0, 5);
    return `${day}/${month}/${year} ${time} WIB`;
  }

  function computeValidityCode() {
    const el = getElements();
    const seed = [
      (el.instansi?.value || '').trim(),
      (el.judulKegiatan?.value || '').trim(),
      (el.petugas?.value || '').trim(),
      (el.pasien?.value || '').trim(),
      (el.waktu?.value || '').trim(),
      (el.lat?.value || '').trim(),
      (el.lng?.value || '').trim()
    ].join('|');

    // FNV-1a 32-bit hash -> 8 hex chars
    let hash = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
    return `DK-${hex}`;
  }

  function latLngToTileInfo(lat, lng, zoom) {
    const n = Math.pow(2, zoom);
    const xFloat = ((lng + 180) / 360) * n;
    const latRad = (lat * Math.PI) / 180;
    const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    const tileX = Math.floor(xFloat);
    const tileY = Math.floor(yFloat);
    const fracX = xFloat - tileX;
    const fracY = yFloat - tileY;
    return { tileX, tileY, fracX, fracY };
  }

  function ensureMiniMapTile(latNum, lngNum) {
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) return;
    const { tileX, tileY } = latLngToTileInfo(latNum, lngNum, MAP_ZOOM);
    const key = `${MAP_ZOOM}/${tileX}/${tileY}`;
    if (key === cachedTileKey) return;

    cachedTileKey = key;
    cachedTileImg = null;
    tileFailed = false;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cachedTileKey === key) {
        cachedTileImg = img;
        tileFailed = false;
        renderWatermark();
      }
    };
    img.onerror = () => {
      if (cachedTileKey === key) {
        cachedTileImg = null;
        tileFailed = true;
        renderWatermark();
      }
    };
    img.src = `https://tile.openstreetmap.org/${MAP_ZOOM}/${tileX}/${tileY}.png`;
  }

  async function reverseGeocode(latNum, lngNum) {
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) return '';
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latNum)}&lon=${encodeURIComponent(lngNum)}&accept-language=id`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return '';
      const data = await res.json();
      const a = data.address || {};

      const kel = a.village || a.suburb || a.hamlet || a.neighbourhood || a.quarter || '';
      const kec = a.subdistrict || a.city_district || a.district || a.municipality || '';
      const kab = a.city || a.regency || a.county || a.town || a.state_district || '';

      const parts = [];
      if (kel) parts.push(kel);
      if (kec && !parts.includes(kec)) parts.push(`Kec. ${kec.replace(/^Kecamatan\s+/i, '')}`);
      if (kab && !parts.includes(kab)) parts.push(kab);

      return parts.join(', ') || (data.display_name ? data.display_name.split(',').slice(0, 3).join(', ') : '');
    } catch (_) {
      return '';
    }
  }

  function scheduleReverseGeocode(latStr, lngStr) {
    if (geocodeTimer) clearTimeout(geocodeTimer);
    const latNum = parseFloat(latStr);
    const lngNum = parseFloat(lngStr);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) return;

    geocodeTimer = setTimeout(async () => {
      const addr = await reverseGeocode(latNum, lngNum);
      const { alamatGps } = getElements();
      if (addr && alamatGps) {
        alamatGps.value = addr;
        renderWatermark();
      }
    }, 650);
  }

  async function updatePickerSelection(latNum, lngNum) {
    pickerLat = latNum;
    pickerLng = lngNum;
    document.getElementById('picker-coords-label').textContent = `${latNum.toFixed(6)}, ${lngNum.toFixed(6)}`;
    const addrLabel = document.getElementById('picker-address-label');
    addrLabel.textContent = 'Mencari alamat kelurahan/kecamatan...';

    const addr = await reverseGeocode(latNum, lngNum);
    pickerAddress = addr;
    addrLabel.textContent = addr || 'Alamat tidak ditemukan (koordinat tetap bisa digunakan)';
  }

  function openMapPicker() {
    const { lat, lng } = getElements();
    const curLat = parseFloat(lat.value);
    const curLng = parseFloat(lng.value);
    const startLat = !Number.isNaN(curLat) ? curLat : -6.3333;
    const startLng = !Number.isNaN(curLng) ? curLng : 107.4000;

    const modal = document.getElementById('map-picker-modal');
    modal.classList.remove('hidden');

    if (typeof L === 'undefined') {
      document.getElementById('picker-address-label').textContent = 'Peta Leaflet tidak tersedia (periksa koneksi internet).';
      return;
    }

    if (!pickerMap) {
      pickerMap = L.map('picker-map').setView([startLat, startLng], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(pickerMap);

      pickerMarker = L.marker([startLat, startLng], { draggable: true }).addTo(pickerMap);

      pickerMarker.on('dragend', () => {
        const pos = pickerMarker.getLatLng();
        updatePickerSelection(pos.lat, pos.lng);
      });

      pickerMap.on('click', (e) => {
        pickerMarker.setLatLng(e.latlng);
        updatePickerSelection(e.latlng.lat, e.latlng.lng);
      });
    } else {
      pickerMap.setView([startLat, startLng], 15);
      pickerMarker.setLatLng([startLat, startLng]);
    }

    setTimeout(() => pickerMap.invalidateSize(), 180);
    updatePickerSelection(startLat, startLng);
  }

  function fetchGPS() {
    const { lat, lng, alamatGps, gpsBadge, gpsMsg } = getElements();
    if (!navigator.geolocation) {
      gpsBadge.textContent = 'GPS Tidak Didukung';
      gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
      gpsMsg.textContent = 'Browser tidak mendukung Geolocation. Silakan isi koordinat manual atau pilih di peta.';
      gpsMsg.classList.remove('hidden');
      return;
    }

    gpsBadge.textContent = 'Mencari GPS...';
    gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600';
    gpsMsg.classList.add('hidden');

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const latNum = pos.coords.latitude;
        const lngNum = pos.coords.longitude;
        lat.value = latNum.toFixed(6);
        lng.value = lngNum.toFixed(6);
        gpsBadge.textContent = 'GPS Aktif';
        gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
        gpsMsg.classList.add('hidden');
        renderWatermark();

        const addr = await reverseGeocode(latNum, lngNum);
        if (addr && alamatGps) {
          alamatGps.value = addr;
          renderWatermark();
        }
      },
      (err) => {
        let friendly = 'Izin lokasi belum aktif. Anda tetap bisa mengisi koordinat manual atau pilih di peta.';
        if (err.code === 1) {
          friendly = 'Akses lokasi ditolak. Aktifkan izin lokasi di browser/HP, isi manual, atau pilih di peta.';
        } else if (err.code === 2) {
          friendly = 'Sinyal GPS tidak tersedia. Pastikan GPS HP aktif, isi manual, atau pilih di peta.';
        } else if (err.code === 3) {
          friendly = 'Waktu pencarian GPS habis. Coba tekan "Ambil GPS" lagi atau pilih di peta.';
        }
        gpsBadge.textContent = 'GPS Manual';
        gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
        gpsMsg.textContent = friendly;
        gpsMsg.classList.remove('hidden');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  function handleFileSelect(file) {
    const { cameraError, previewWrap } = getElements();
    cameraError.classList.add('hidden');

    if (!file) return;
    if (!file.type.startsWith('image/')) {
      cameraError.textContent = 'File yang dipilih bukan gambar. Mohon pilih foto berformat JPG/PNG.';
      cameraError.classList.remove('hidden');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        rawImage = img;
        previewWrap.classList.remove('hidden');
        renderWatermark();
      };
      img.onerror = () => {
        cameraError.textContent = 'Gagal membaca gambar. Silakan coba ambil foto ulang.';
        cameraError.classList.remove('hidden');
      };
      img.src = e.target.result;
    };
    reader.onerror = () => {
      cameraError.textContent = 'Tidak dapat mengakses file foto. Periksa izin penyimpanan/kamera perangkat.';
      cameraError.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  }

  function handleCustomLogoSelect(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const { logoStatus, btnResetLogo } = getElements();
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        customLogoImage = img;
        if (logoStatus) logoStatus.textContent = `Custom: ${file.name}`;
        if (btnResetLogo) btnResetLogo.classList.remove('hidden');
        renderWatermark();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function resetCustomLogo() {
    customLogoImage = null;
    const { logoStatus, btnResetLogo } = getElements();
    if (logoStatus) logoStatus.textContent = 'Logo Default DULUR KESWA';
    if (btnResetLogo) btnResetLogo.classList.add('hidden');
    const logoInput = document.getElementById('wm-custom-logo');
    if (logoInput) logoInput.value = '';
    renderWatermark();
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawMiniMap(ctx, x, y, size, latNum, lngNum) {
    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, 8);
    ctx.clip();

    if (cachedTileImg && !Number.isNaN(latNum) && !Number.isNaN(lngNum)) {
      const { fracX, fracY } = latLngToTileInfo(latNum, lngNum, MAP_ZOOM);
      ctx.drawImage(cachedTileImg, x, y, size, size);

      const pinX = x + fracX * size;
      const pinY = y + fracY * size;

      ctx.fillStyle = 'rgba(20, 184, 166, 0.28)';
      ctx.beginPath();
      ctx.arc(pinX, pinY, Math.max(8, size * 0.14), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pinX, pinY, Math.max(4.5, size * 0.065), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.2)';
      ctx.lineWidth = 1;
      for (let step = 1; step < 4; step++) {
        const pos = (size / 4) * step;
        ctx.beginPath();
        ctx.moveTo(x + pos, y);
        ctx.lineTo(x + pos, y + size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y + pos);
        ctx.lineTo(x + size, y + pos);
        ctx.stroke();
      }
      const cx = x + size / 2;
      const cy = y + size / 2;
      ctx.fillStyle = 'rgba(20, 184, 166, 0.25)';
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14b8a6';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, size * 0.07), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${Math.max(8, Math.round(size * 0.11))}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(tileFailed ? 'PETA OFFLINE' : 'GPS MAP', cx, y + size - 4);
    }

    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, 8);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawLogoBadge(ctx, targetW, margin, position, opacity) {
    const badgeSize = Math.max(40, Math.round(targetW * 0.075));
    const pad = Math.round(badgeSize * 0.16);
    const labelFontSize = Math.max(10, Math.round(targetW * 0.017));

    ctx.font = `800 ${labelFontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    const brandText = 'DULUR KESWA';
    const textW = ctx.measureText(brandText).width;
    const pillW = badgeSize + pad * 2 + textW + 8;
    const pillH = badgeSize + pad;

    // Place logo at top-right unless watermark is top-left -> still top-right!
    const x = targetW - margin - pillW;
    const y = margin;

    ctx.save();
    ctx.fillStyle = `rgba(15, 23, 42, ${Math.min(0.85, opacity + 0.05)})`;
    drawRoundedRect(ctx, x, y, pillW, pillH, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const iconX = x + pad;
    const iconY = y + Math.round(pad / 2);

    if (customLogoImage) {
      drawRoundedRect(ctx, iconX, iconY, badgeSize, badgeSize, 7);
      ctx.clip();
      ctx.drawImage(customLogoImage, iconX, iconY, badgeSize, badgeSize);
    } else {
      // Built-in Default DULUR KESWA Logo (teal-blue badge + white medical cross)
      const grad = ctx.createLinearGradient(iconX, iconY, iconX + badgeSize, iconY + badgeSize);
      grad.addColorStop(0, '#0d9488');
      grad.addColorStop(1, '#0284c7');
      ctx.fillStyle = grad;
      drawRoundedRect(ctx, iconX, iconY, badgeSize, badgeSize, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      const armLen = Math.round(badgeSize * 0.54);
      const armThick = Math.max(3, Math.round(badgeSize * 0.18));
      const cx = iconX + badgeSize / 2;
      const cy = iconY + badgeSize / 2;
      ctx.fillRect(cx - armLen / 2, cy - armThick / 2, armLen, armThick);
      ctx.fillRect(cx - armThick / 2, cy - armLen / 2, armThick, armLen);
    }

    ctx.restore();

    ctx.save();
    ctx.font = `800 ${labelFontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillStyle = '#5eead4';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(brandText, iconX + badgeSize + 8, y + pillH / 2);
    ctx.restore();
  }

  function drawValiditySideStrip(ctx, targetW, targetH, margin, validityCode) {
    // Minimalist vertical validity code along the right edge: no background, no icon, small font, adaptive color
    const fontSize = Math.max(8, Math.round(targetW * 0.012));
    const label = validityCode;

    ctx.save();
    ctx.font = `600 ${fontSize}px monospace`;
    const textLen = ctx.measureText(label).width;
    const x = targetW - Math.max(8, Math.round(margin * 0.65));
    const y = Math.max(margin + 50, Math.round((targetH - textLen) / 2));

    // Sample background brightness behind the code so font color adapts automatically
    let isBrightBg = false;
    try {
      const sampleX = Math.max(0, Math.floor(x - fontSize - 2));
      const sampleY = Math.max(0, Math.floor(y));
      const sampleW = Math.min(targetW - sampleX, Math.ceil(fontSize + 4));
      const sampleH = Math.min(targetH - sampleY, Math.ceil(textLen));
      if (sampleW > 0 && sampleH > 0) {
        const data = ctx.getImageData(sampleX, sampleY, sampleW, sampleH).data;
        let totalLum = 0;
        const count = data.length / 4;
        for (let i = 0; i < data.length; i += 4) {
          totalLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        isBrightBg = count > 0 && totalLum / count > 140;
      }
    } catch (_) {
      isBrightBg = false;
    }

    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    ctx.font = `600 ${fontSize}px monospace`;
    ctx.fillStyle = isBrightBg ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.88)';
    ctx.shadowColor = isBrightBg ? 'rgba(255, 255, 255, 0.55)' : 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 2;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  function updateFormPhotoUI() {
    const badge = document.getElementById('form-photo-badge');
    const thumbWrap = document.getElementById('form-photo-thumb-wrap');
    const thumb = document.getElementById('form-photo-thumb');
    const btnCamLabel = document.getElementById('btn-open-camera-label');
    if (!badge || !thumbWrap || !thumb) return;

    if (rawImage) {
      badge.textContent = 'Foto Stamp Siap';
      badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
      const dataUrl = getWatermarkedDataURL();
      if (dataUrl) {
        thumb.src = dataUrl;
        thumbWrap.classList.remove('hidden');
      }
      if (btnCamLabel) btnCamLabel.textContent = 'Foto Ulang / Kamera';
    } else {
      badge.textContent = 'Belum Ada Foto';
      badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600';
      thumb.src = '';
      thumbWrap.classList.add('hidden');
      if (btnCamLabel) btnCamLabel.textContent = 'Buka Kamera Stamp';
    }
  }

  function renderLiveOverlay() {
    const { liveOverlay, liveVideo } = getElements();
    if (!liveOverlay) return;

    const vw = liveVideo && liveVideo.videoWidth ? liveVideo.videoWidth : 1024;
    const vh = liveVideo && liveVideo.videoHeight ? liveVideo.videoHeight : 768;
    let targetW = vw;
    let targetH = vh;
    if (targetW > MAX_WIDTH) {
      const ratio = MAX_WIDTH / targetW;
      targetW = MAX_WIDTH;
      targetH = Math.round(targetH * ratio);
    }

    if (liveOverlay.width !== targetW || liveOverlay.height !== targetH) {
      liveOverlay.width = targetW;
      liveOverlay.height = targetH;
    }

    const ctx = liveOverlay.getContext('2d');
    ctx.clearRect(0, 0, targetW, targetH);
    drawWatermarkLayer(ctx, targetW, targetH);
  }

  function renderWatermark() {
    renderLiveOverlay();
    if (!rawImage) return;
    const el = getElements();
    const { canvas } = el;
    const ctx = canvas.getContext('2d');

    let targetW = rawImage.naturalWidth || rawImage.width;
    let targetH = rawImage.naturalHeight || rawImage.height;
    if (targetW > MAX_WIDTH) {
      const ratio = MAX_WIDTH / targetW;
      targetW = MAX_WIDTH;
      targetH = Math.round(targetH * ratio);
    }

    canvas.width = targetW;
    canvas.height = targetH;

    // 1. Base photo
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(rawImage, 0, 0, targetW, targetH);

    drawWatermarkLayer(ctx, targetW, targetH);
    updateFormPhotoUI();
  }

  function drawWatermarkLayer(ctx, targetW, targetH) {
    const el = getElements();

    // 2. Read dynamic inputs & options
    const valInstansi = (el.instansi.value || '').trim() || 'UPTD Puskesmas Telagasari';
    const valJudul = (el.judulKegiatan?.value || '').trim() || 'Kunjungan Rumah Pasien ODGJ';
    const valPetugas = (el.petugas.value || '').trim() || '-';
    const valPasien = (el.pasien.value || '').trim() || '-';
    const valWaktu = formatDateTimeWIB(el.waktu.value);

    const valLat = (el.lat.value || '').trim();
    const valLng = (el.lng.value || '').trim();
    const latNum = parseFloat(valLat);
    const lngNum = parseFloat(valLng);
    const hasCoords = !Number.isNaN(latNum) && !Number.isNaN(lngNum);
    const valKoordinat = hasCoords ? `${latNum.toFixed(6)}, ${lngNum.toFixed(6)}` : 'Belum tersedia';

    let valDesa = el.desa ? el.desa.value : '';
    if (valDesa === 'Lainnya' && el.desaLainnya) {
      valDesa = el.desaLainnya.value.trim();
    }

    const fontScale = el.fontScale ? parseFloat(el.fontScale.value) || 1 : 1;
    if (el.fontLabel) {
      el.fontLabel.textContent = `${Math.round(fontScale * 100)}%`;
    }

    const showMap = el.showMap ? el.showMap.checked : true;
    const showAddress = el.showAddress ? el.showAddress.checked : true;
    const showStatus = el.showStatus ? el.showStatus.checked : false;
    const showValidity = el.showValidity ? el.showValidity.checked : true;
    const showPatient = el.showPatient ? el.showPatient.checked : true;
    const showLogo = el.showLogo ? el.showLogo.checked : true;
    const position = el.wmPosition ? el.wmPosition.value : 'bottom-left';
    const opacity = el.wmOpacity ? parseFloat(el.wmOpacity.value) || 0.74 : 0.74;
    const validityCode = computeValidityCode();
    const valAlamatGps = (el.alamatGps?.value || '').trim();

    if (showMap && hasCoords) {
      ensureMiniMapTile(latNum, lngNum);
    }

    // 3. Build dynamic watermark lines
    const petugasLine = showPatient
      ? `Petugas: ${valPetugas} | Pasien: ${valPasien}`
      : `Petugas: ${valPetugas}`;

    const lines = [
      { text: `DULUR KESWA | ${valInstansi}`, style: 'header' },
      { text: `Kegiatan: ${valJudul}`, style: 'title' },
      { text: petugasLine, style: 'normal' },
      { text: `Waktu: ${valWaktu}`, style: 'normal' },
      { text: `Koordinat: ${valKoordinat}`, style: 'normal' }
    ];

    if (showAddress) {
      if (valAlamatGps) {
        lines.push({ text: `Alamat: ${valAlamatGps}`, style: 'normal' });
      } else if (valDesa) {
        lines.push({ text: `Lokasi: Desa ${valDesa}, Kec. Telagasari`, style: 'normal' });
      }
    }

    if (showStatus) {
      const obat = document.querySelector('input[name="kepatuhanObat"]:checked')?.value || '';
      const kondisi = document.querySelector('input[name="kondisiPasien"]:checked')?.value || '';
      if (obat || kondisi) {
        lines.push({ text: `Status: ${obat} | ${kondisi}`, style: 'normal' });
      }
    }

    if (showValidity) {
      lines.push({ text: `Kode Validitas: ${validityCode}`, style: 'muted' });
    }

    // 4. Scale typography & box dimensions dynamically based on fontScale
    const fontSize = Math.max(9, Math.round(targetW * 0.0195 * fontScale));
    const lineHeight = Math.round(fontSize * 1.4);
    const padX = Math.max(10, Math.round(fontSize * 0.95));
    const padY = Math.max(8, Math.round(fontSize * 0.75));
    const margin = Math.max(12, Math.round(targetW * 0.022));
    const sideReserve = showValidity ? Math.round(targetW * 0.025) : 0;
    const maxBoxWidth = targetW - margin * 2 - sideReserve;

    const mapSize = showMap ? Math.max(64, Math.min(130, Math.round(targetW * 0.13 * Math.min(1.25, Math.max(0.85, fontScale))))) : 0;
    const mapGap = showMap ? Math.max(8, Math.round(fontSize * 0.8)) : 0;
    const textAreaMaxWidth = Math.max(120, maxBoxWidth - padX * 2 - mapSize - mapGap - 8);

    // Wrap lines cleanly inside textAreaMaxWidth
    const wrappedLines = [];
    lines.forEach((lineObj) => {
      const weight = lineObj.style === 'header' || lineObj.style === 'title' ? '700' : '500';
      ctx.font = `${weight} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      if (ctx.measureText(lineObj.text).width <= textAreaMaxWidth) {
        wrappedLines.push(lineObj);
      } else {
        const words = lineObj.text.split(' ');
        let current = '';
        words.forEach((w) => {
          const test = current ? `${current} ${w}` : w;
          if (ctx.measureText(test).width <= textAreaMaxWidth) {
            current = test;
          } else {
            if (current) wrappedLines.push({ text: current, style: lineObj.style });
            current = w;
          }
        });
        if (current) wrappedLines.push({ text: current, style: lineObj.style });
      }
    });

    let maxTextWidth = 0;
    wrappedLines.forEach((item) => {
      const weight = item.style === 'header' || item.style === 'title' ? '700' : '500';
      ctx.font = `${weight} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const w = ctx.measureText(item.text).width;
      if (w > maxTextWidth) maxTextWidth = w;
    });

    const textBlockH = wrappedLines.length * lineHeight - Math.round(fontSize * 0.25);
    const contentH = Math.max(mapSize, textBlockH);
    const boxW = Math.min(maxBoxWidth, maxTextWidth + padX * 2 + mapSize + mapGap + 10);
    const boxH = contentH + padY * 2;

    let boxX = margin;
    let boxY = targetH - margin - boxH;
    if (position === 'bottom-right') {
      boxX = targetW - margin - sideReserve - boxW;
      boxY = targetH - margin - boxH;
    } else if (position === 'top-left') {
      boxX = margin;
      boxY = margin;
    }

    // 5. Draw semi-transparent rounded box
    ctx.save();
    ctx.fillStyle = `rgba(15, 23, 42, ${opacity})`;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 10);
    ctx.fill();

    // Left accent strip (teal)
    ctx.fillStyle = '#14b8a6';
    ctx.fillRect(boxX, boxY + 6, 4, boxH - 12);

    // 6. Draw Mini-Map if enabled
    if (showMap) {
      const mapX = boxX + padX + 4;
      const mapY = boxY + Math.round((boxH - mapSize) / 2);
      drawMiniMap(ctx, mapX, mapY, mapSize, latNum, lngNum);
    }

    // 7. Draw text lines
    const textX = boxX + padX + 4 + mapSize + mapGap;
    const textStartY = boxY + Math.round((boxH - textBlockH) / 2);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    wrappedLines.forEach((item, i) => {
      const weight = item.style === 'header' || item.style === 'title' ? '700' : '500';
      ctx.font = `${weight} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      if (item.style === 'header') {
        ctx.fillStyle = '#5eead4';
      } else if (item.style === 'title') {
        ctx.fillStyle = '#bae6fd';
      } else if (item.style === 'muted') {
        ctx.fillStyle = '#99f6e4';
      } else {
        ctx.fillStyle = '#f8fafc';
      }
      ctx.fillText(item.text, textX, textStartY + i * lineHeight);
    });
    ctx.restore();

    // 8. Draw Logo Badge (top-right)
    if (showLogo) {
      drawLogoBadge(ctx, targetW, margin, position, opacity);
    }

    // 9. Draw Validity Code Side Strip (right edge of photo)
    if (showValidity) {
      drawValiditySideStrip(ctx, targetW, targetH, margin, validityCode);
    }
  }

  function getWatermarkedDataURL() {
    if (!rawImage) return null;
    const { canvas } = getElements();
    try {
      return canvas.toDataURL('image/jpeg', 0.82);
    } catch (err) {
      cachedTileImg = null;
      tileFailed = true;
      renderWatermark();
      return canvas.toDataURL('image/jpeg', 0.82);
    }
  }

  function downloadPhoto() {
    const dataUrl = getWatermarkedDataURL();
    if (!dataUrl) return;
    const { pasien } = getElements();
    const cleanName = ((pasien.value || 'Pasien').trim()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `DULUR-KESWA_${cleanName}_${ts}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function stopLiveCamera() {
    if (liveStream) {
      liveStream.getTracks().forEach((t) => t.stop());
      liveStream = null;
    }
    liveCameraActive = false;
    const { liveVideo } = getElements();
    if (liveVideo) {
      liveVideo.srcObject = null;
    }
  }

  async function startLiveCamera() {
    const { liveVideo, liveFallback, liveFallbackMsg } = getElements();
    if (!liveVideo) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      liveCameraActive = false;
      if (liveFallback) liveFallback.classList.remove('hidden');
      if (liveFallbackMsg) {
        liveFallbackMsg.textContent = 'Browser tidak mendukung kamera live. Gunakan tombol "Buka Kamera HP" atau "Galeri".';
      }
      renderLiveOverlay();
      return;
    }

    stopLiveCamera();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      liveStream = stream;
      liveCameraActive = true;
      liveVideo.srcObject = stream;
      if (facingMode === 'user') {
        liveVideo.classList.add('mirror-front');
      } else {
        liveVideo.classList.remove('mirror-front');
      }

      if (liveFallback) liveFallback.classList.add('hidden');
      liveVideo.onloadedmetadata = () => {
        liveVideo.play().catch(() => {});
        renderLiveOverlay();
      };
      renderLiveOverlay();
    } catch (err) {
      liveCameraActive = false;
      if (liveFallback) liveFallback.classList.remove('hidden');
      if (liveFallbackMsg) {
        liveFallbackMsg.textContent = err && err.name === 'NotAllowedError'
          ? 'Izin kamera ditolak. Aktifkan izin kamera di browser atau ketuk "Buka Kamera HP".'
          : 'Kamera live tidak tersedia. Ketuk "Buka Kamera HP" untuk memotret.';
      }
      renderLiveOverlay();
    }
  }

  function switchCamera() {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startLiveCamera();
  }

  function snapLivePhoto() {
    const { liveVideo, previewWrap, cameraError } = getElements();
    const inputCam = document.getElementById('input-camera');

    if (!liveCameraActive || !liveVideo || !liveVideo.videoWidth) {
      if (inputCam) inputCam.click();
      return;
    }

    if (cameraError) cameraError.classList.add('hidden');

    const vw = liveVideo.videoWidth;
    const vh = liveVideo.videoHeight;
    const offscreen = document.createElement('canvas');
    offscreen.width = vw;
    offscreen.height = vh;
    const offCtx = offscreen.getContext('2d');

    if (facingMode === 'user') {
      offCtx.translate(vw, 0);
      offCtx.scale(-1, 1);
    }
    offCtx.drawImage(liveVideo, 0, 0, vw, vh);

    const img = new Image();
    img.onload = () => {
      rawImage = img;
      if (previewWrap) previewWrap.classList.remove('hidden');
      renderWatermark();
    };
    img.src = offscreen.toDataURL('image/jpeg', 0.92);
  }

  function clearPhoto() {
    rawImage = null;
    const { canvas, previewWrap, cameraError } = getElements();
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (previewWrap) previewWrap.classList.add('hidden');
    if (cameraError) cameraError.classList.add('hidden');
    const inputCam = document.getElementById('input-camera');
    const inputGal = document.getElementById('input-gallery');
    if (inputCam) inputCam.value = '';
    if (inputGal) inputGal.value = '';
    updateFormPhotoUI();
  }

  function hasPhoto() {
    return rawImage !== null;
  }

  function initListeners() {
    const btnGal = document.getElementById('btn-open-gallery');
    const btnFormGal = document.getElementById('btn-form-gallery');
    const inputCam = document.getElementById('input-camera');
    const inputGal = document.getElementById('input-gallery');
    const btnRefreshGps = document.getElementById('btn-refresh-gps');
    const btnCamRefreshGps = document.getElementById('btn-cam-refresh-gps');
    const btnDownload = document.getElementById('btn-download-photo');
    const btnRemove = document.getElementById('btn-remove-photo');

    const btnShutter = document.getElementById('btn-shutter');
    const btnSwitchCam = document.getElementById('btn-switch-camera');
    const btnRetryLive = document.getElementById('btn-retry-live-camera');
    const btnFallbackNative = document.getElementById('btn-fallback-native-camera');

    const btnUploadLogo = document.getElementById('btn-upload-logo');
    const inputCustomLogo = document.getElementById('wm-custom-logo');
    const btnResetLogo = document.getElementById('btn-reset-logo');

    if (btnGal) btnGal.addEventListener('click', () => inputGal.click());
    if (btnFormGal) btnFormGal.addEventListener('click', () => inputGal.click());
    if (btnShutter) btnShutter.addEventListener('click', snapLivePhoto);
    if (btnSwitchCam) btnSwitchCam.addEventListener('click', switchCamera);
    if (btnRetryLive) btnRetryLive.addEventListener('click', startLiveCamera);
    if (btnFallbackNative && inputCam) btnFallbackNative.addEventListener('click', () => inputCam.click());

    if (inputCam) inputCam.addEventListener('change', (e) => handleFileSelect(e.target.files[0]));
    if (inputGal) inputGal.addEventListener('change', (e) => handleFileSelect(e.target.files[0]));

    if (btnUploadLogo && inputCustomLogo) {
      btnUploadLogo.addEventListener('click', () => inputCustomLogo.click());
      inputCustomLogo.addEventListener('change', (e) => handleCustomLogoSelect(e.target.files[0]));
    }
    if (btnResetLogo) {
      btnResetLogo.addEventListener('click', resetCustomLogo);
    }

    if (btnRefreshGps) btnRefreshGps.addEventListener('click', fetchGPS);
    if (btnCamRefreshGps) btnCamRefreshGps.addEventListener('click', fetchGPS);
    if (btnDownload) btnDownload.addEventListener('click', downloadPhoto);
    if (btnRemove) btnRemove.addEventListener('click', clearPhoto);

    // Stamp Settings Modal listeners
    const stampModal = document.getElementById('stamp-settings-modal');
    const openStamp = () => stampModal && stampModal.classList.remove('hidden');
    const closeStamp = () => stampModal && stampModal.classList.add('hidden');
    ['btn-open-stamp-settings', 'btn-preview-stamp-settings', 'btn-form-stamp-settings'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openStamp);
    });
    ['btn-close-stamp-settings', 'btn-done-stamp-settings'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', closeStamp);
    });
    if (stampModal) {
      stampModal.addEventListener('click', (e) => {
        if (e.target === stampModal) closeStamp();
      });
    }

    // Map Picker Modal listeners
    const btnOpenPicker = document.getElementById('btn-open-map-picker');
    const btnCamMapPicker = document.getElementById('btn-cam-map-picker');
    const btnClosePicker = document.getElementById('btn-close-map-picker');
    const btnCancelPicker = document.getElementById('btn-cancel-map-picker');
    const btnApplyPicker = document.getElementById('btn-apply-map-picker');
    const pickerModal = document.getElementById('map-picker-modal');

    if (btnOpenPicker) btnOpenPicker.addEventListener('click', openMapPicker);
    if (btnCamMapPicker) btnCamMapPicker.addEventListener('click', openMapPicker);
    if (btnClosePicker) btnClosePicker.addEventListener('click', () => pickerModal.classList.add('hidden'));
    if (btnCancelPicker) btnCancelPicker.addEventListener('click', () => pickerModal.classList.add('hidden'));
    if (btnApplyPicker) {
      btnApplyPicker.addEventListener('click', () => {
        const { lat, lng, alamatGps, gpsBadge } = getElements();
        lat.value = pickerLat.toFixed(6);
        lng.value = pickerLng.toFixed(6);
        if (pickerAddress && alamatGps) {
          alamatGps.value = pickerAddress;
        }
        if (gpsBadge) {
          gpsBadge.textContent = 'Dipilih di Peta';
          gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-medblue-500/80 text-white border border-white/20';
        }
        pickerModal.classList.add('hidden');
        renderWatermark();
      });
    }

    // Debounced reverse geocode when lat/lng edited manually
    const latInput = document.getElementById('latitude');
    const lngInput = document.getElementById('longitude');
    const onManualCoords = () => scheduleReverseGeocode(latInput.value, lngInput.value);
    if (latInput) latInput.addEventListener('change', onManualCoords);
    if (lngInput) lngInput.addEventListener('change', onManualCoords);

    const liveIds = [
      'instansi',
      'judul-kegiatan',
      'petugas',
      'nama-pasien',
      'waktu-kunjungan',
      'desa',
      'desa-lainnya',
      'latitude',
      'longitude',
      'alamat-gps',
      'wm-font-scale',
      'wm-show-map',
      'wm-show-address',
      'wm-show-status',
      'wm-show-validity',
      'wm-show-patient',
      'wm-show-logo',
      'wm-position',
      'wm-opacity'
    ];
    liveIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', renderWatermark);
        el.addEventListener('change', renderWatermark);
      }
    });

    document.querySelectorAll('input[name="kepatuhanObat"], input[name="kondisiPasien"]').forEach((radio) => {
      radio.addEventListener('change', renderWatermark);
    });
  }

  return {
    init: initListeners,
    fetchGPS,
    renderWatermark,
    renderLiveOverlay,
    startLiveCamera,
    stopLiveCamera,
    getWatermarkedDataURL,
    computeValidityCode,
    clearPhoto,
    hasPhoto,
    formatDateTimeWIB
  };
})();
