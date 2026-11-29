/**
 * WatermarkManager - Camera/Gallery, Geolocation, Mini-Map Geotag & Live-Re-rendering Canvas Watermark
 */
const WatermarkManager = (() => {
  const MAX_WIDTH = 1024;
  const MAP_ZOOM = 16;

  let rawImage = null; // Original loaded HTMLImageElement kept in memory for live re-renders
  let cachedTileKey = null;
  let cachedTileImg = null;
  let tileFailed = false;

  function getElements() {
    return {
      canvas: document.getElementById('watermark-canvas'),
      previewWrap: document.getElementById('photo-preview-wrap'),
      cameraError: document.getElementById('camera-error'),
      instansi: document.getElementById('instansi'),
      petugas: document.getElementById('petugas'),
      pasien: document.getElementById('nama-pasien'),
      waktu: document.getElementById('waktu-kunjungan'),
      desa: document.getElementById('desa'),
      desaLainnya: document.getElementById('desa-lainnya'),
      lat: document.getElementById('latitude'),
      lng: document.getElementById('longitude'),
      gpsBadge: document.getElementById('gps-badge'),
      gpsMsg: document.getElementById('gps-message'),
      showMap: document.getElementById('wm-show-map'),
      showAddress: document.getElementById('wm-show-address'),
      showStatus: document.getElementById('wm-show-status'),
      showCompass: document.getElementById('wm-show-compass'),
      wmPosition: document.getElementById('wm-position'),
      wmOpacity: document.getElementById('wm-opacity')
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

  function fetchGPS() {
    const { lat, lng, gpsBadge, gpsMsg } = getElements();
    if (!navigator.geolocation) {
      gpsBadge.textContent = 'GPS Tidak Didukung';
      gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
      gpsMsg.textContent = 'Browser tidak mendukung Geolocation. Silakan isi koordinat manual jika diperlukan.';
      gpsMsg.classList.remove('hidden');
      return;
    }

    gpsBadge.textContent = 'Mencari GPS...';
    gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600';
    gpsMsg.classList.add('hidden');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lat.value = pos.coords.latitude.toFixed(6);
        lng.value = pos.coords.longitude.toFixed(6);
        gpsBadge.textContent = 'GPS Aktif';
        gpsBadge.className = 'text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
        gpsMsg.classList.add('hidden');
        renderWatermark();
      },
      (err) => {
        let friendly = 'Izin lokasi belum aktif. Anda tetap bisa mengisi koordinat secara manual.';
        if (err.code === 1) {
          friendly = 'Akses lokasi ditolak. Aktifkan izin lokasi di browser/HP atau isi koordinat secara manual.';
        } else if (err.code === 2) {
          friendly = 'Sinyal GPS tidak tersedia. Pastikan GPS HP aktif atau isi koordinat manual.';
        } else if (err.code === 3) {
          friendly = 'Waktu pencarian GPS habis. Coba tekan "Ambil GPS" lagi atau isi manual.';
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
      // Draw OSM tile centered on pin if possible, or draw full tile and place pin at (fracX, fracY)
      ctx.drawImage(cachedTileImg, x, y, size, size);

      // Pin coordinates inside mini-map
      const pinX = x + fracX * size;
      const pinY = y + fracY * size;

      // Accuracy halo
      ctx.fillStyle = 'rgba(20, 184, 166, 0.28)';
      ctx.beginPath();
      ctx.arc(pinX, pinY, Math.max(8, size * 0.14), 0, Math.PI * 2);
      ctx.fill();

      // Red GPS pin dot
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pinX, pinY, Math.max(4.5, size * 0.065), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Offline / No-GPS radar fallback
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

    // Mini-map border
    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, 8);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function renderWatermark() {
    if (!rawImage) return;
    const el = getElements();
    const { canvas } = el;
    const ctx = canvas.getContext('2d');

    // Scale to max width 1024px while keeping aspect ratio
    let targetW = rawImage.naturalWidth || rawImage.width;
    let targetH = rawImage.naturalHeight || rawImage.height;
    if (targetW > MAX_WIDTH) {
      const ratio = MAX_WIDTH / targetW;
      targetW = MAX_WIDTH;
      targetH = Math.round(targetH * ratio);
    }

    canvas.width = targetW;
    canvas.height = targetH;

    // 1. Draw clean base photo from rawImage
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(rawImage, 0, 0, targetW, targetH);

    // 2. Read dynamic form values & geotag options
    const valInstansi = (el.instansi.value || '').trim() || 'UPTD Puskesmas Telagasari';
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

    const showMap = el.showMap ? el.showMap.checked : true;
    const showAddress = el.showAddress ? el.showAddress.checked : true;
    const showStatus = el.showStatus ? el.showStatus.checked : false;
    const showBadge = el.showCompass ? el.showCompass.checked : true;
    const position = el.wmPosition ? el.wmPosition.value : 'bottom-left';
    const opacity = el.wmOpacity ? parseFloat(el.wmOpacity.value) || 0.74 : 0.74;

    if (showMap && hasCoords) {
      ensureMiniMapTile(latNum, lngNum);
    }

    // 3. Build dynamic watermark lines
    const headerPrefix = showBadge ? '📍 DULUR KESWA' : 'DULUR KESWA';
    const lines = [
      `${headerPrefix} | ${valInstansi}`,
      `Petugas: ${valPetugas} | Pasien: ${valPasien}`,
      `Waktu: ${valWaktu}`,
      `Koordinat: ${valKoordinat}`
    ];

    if (showAddress && valDesa) {
      lines.push(`Lokasi: Desa ${valDesa}, Kec. Telagasari`);
    }

    if (showStatus) {
      const obat = document.querySelector('input[name="kepatuhanObat"]:checked')?.value || '';
      const kondisi = document.querySelector('input[name="kondisiPasien"]:checked')?.value || '';
      if (obat || kondisi) {
        lines.push(`Status: ${obat} | ${kondisi}`);
      }
    }

    // 4. Calculate responsive box, mini-map & typography
    const fontSize = Math.max(12, Math.round(targetW * 0.021));
    const lineHeight = Math.round(fontSize * 1.42);
    const padX = Math.round(fontSize * 1.0);
    const padY = Math.round(fontSize * 0.8);
    const margin = Math.max(12, Math.round(targetW * 0.022));
    const maxBoxWidth = targetW - margin * 2;

    const mapSize = showMap ? Math.max(76, Math.min(116, Math.round(targetW * 0.14))) : 0;
    const mapGap = showMap ? Math.round(fontSize * 0.85) : 0;
    const textAreaMaxWidth = maxBoxWidth - padX * 2 - mapSize - mapGap - 8;

    // Wrap lines
    const wrappedLines = [];
    lines.forEach((line, idx) => {
      const isHeader = idx === 0;
      ctx.font = `${isHeader ? '700' : '500'} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      if (ctx.measureText(line).width <= textAreaMaxWidth) {
        wrappedLines.push({ text: line, isHeader });
      } else {
        const words = line.split(' ');
        let current = '';
        words.forEach((w) => {
          const test = current ? `${current} ${w}` : w;
          if (ctx.measureText(test).width <= textAreaMaxWidth) {
            current = test;
          } else {
            if (current) wrappedLines.push({ text: current, isHeader });
            current = w;
          }
        });
        if (current) wrappedLines.push({ text: current, isHeader });
      }
    });

    let maxTextWidth = 0;
    wrappedLines.forEach((item) => {
      ctx.font = `${item.isHeader ? '700' : '500'} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const w = ctx.measureText(item.text).width;
      if (w > maxTextWidth) maxTextWidth = w;
    });

    const textBlockH = wrappedLines.length * lineHeight - Math.round(fontSize * 0.25);
    const contentH = Math.max(mapSize, textBlockH);
    const boxW = Math.min(maxBoxWidth, maxTextWidth + padX * 2 + mapSize + mapGap + 8);
    const boxH = contentH + padY * 2;

    let boxX = margin;
    let boxY = targetH - margin - boxH;
    if (position === 'bottom-right') {
      boxX = targetW - margin - boxW;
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
      ctx.font = `${item.isHeader ? '700' : '500'} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.fillStyle = item.isHeader ? '#5eead4' : '#f8fafc';
      ctx.fillText(item.text, textX, textStartY + i * lineHeight);
    });
    ctx.restore();
  }

  function getWatermarkedDataURL() {
    if (!rawImage) return null;
    const { canvas } = getElements();
    try {
      return canvas.toDataURL('image/jpeg', 0.82);
    } catch (err) {
      // If external map tile ever taints canvas, fallback to re-rendering without external tile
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

  function clearPhoto() {
    rawImage = null;
    const { canvas, previewWrap, cameraError } = getElements();
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    previewWrap.classList.add('hidden');
    cameraError.classList.add('hidden');
    document.getElementById('input-camera').value = '';
    document.getElementById('input-gallery').value = '';
  }

  function hasPhoto() {
    return rawImage !== null;
  }

  function initListeners() {
    const btnCam = document.getElementById('btn-open-camera');
    const btnGal = document.getElementById('btn-open-gallery');
    const inputCam = document.getElementById('input-camera');
    const inputGal = document.getElementById('input-gallery');
    const btnRefreshGps = document.getElementById('btn-refresh-gps');
    const btnDownload = document.getElementById('btn-download-photo');
    const btnRemove = document.getElementById('btn-remove-photo');

    btnCam.addEventListener('click', () => inputCam.click());
    btnGal.addEventListener('click', () => inputGal.click());

    inputCam.addEventListener('change', (e) => handleFileSelect(e.target.files[0]));
    inputGal.addEventListener('change', (e) => handleFileSelect(e.target.files[0]));

    btnRefreshGps.addEventListener('click', fetchGPS);
    btnDownload.addEventListener('click', downloadPhoto);
    btnRemove.addEventListener('click', clearPhoto);

    // Live re-render watermark whenever any relevant field or geotag option changes
    const liveIds = [
      'instansi',
      'petugas',
      'nama-pasien',
      'waktu-kunjungan',
      'desa',
      'desa-lainnya',
      'latitude',
      'longitude',
      'wm-show-map',
      'wm-show-address',
      'wm-show-status',
      'wm-show-compass',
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
    getWatermarkedDataURL,
    clearPhoto,
    hasPhoto,
    formatDateTimeWIB
  };
})();
