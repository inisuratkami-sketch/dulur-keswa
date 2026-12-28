/**
 * WatermarkManager - Camera/Gallery, Geolocation, Mini-Map Geotag, Font Scaling, Logo & Validity Code
 */
const WatermarkManager = (() => {
  const MAP_ZOOM = 16;

  const RESOLUTION_PROFILES = {
    hd: { label: 'HD', width: 1280, height: 720, width43: 1280, height43: 960, quality: 0.85 },
    fhd: { label: 'FHD', width: 1920, height: 1080, width43: 1600, height43: 1200, quality: 0.90 },
    qhd: { label: '2K', width: 2560, height: 1440, width43: 2560, height43: 1920, quality: 0.93 },
    uhd: { label: '4K', width: 3840, height: 2160, width43: 3840, height43: 2880, quality: 0.95 }
  };

  let rawImage = null; // Original loaded HTMLImageElement kept in memory for live re-renders
  let customLogoImage = null; // Optional custom logo uploaded by user
  let galleryImageObjectUrl = null;
  let galleryVideoObjectUrl = null;
  let galleryVideoCancelFn = null;
  let renderWatermarkRafId = null;
  let savePrefTimer = null;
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

  // Live WebRTC camera & Pro SLR state
  let liveStream = null;
  let facingMode = 'environment';
  let liveCameraActive = false;
  let captureMode = 'photo'; // 'photo' | 'video'
  let proZoom = 1;
  let proEV = 0;
  let proTimer = 0;
  let torchOn = false;
  let gridOn = false;
  let eisMode = 'off'; // 'off' | 'stabil' | 'ultra'
  let eisOffsetX = 0; // normalized [-1..1]
  let eisOffsetY = 0; // normalized [-1..1]
  let hwZoomSupported = false;
  let hwEVSupported = false;
  let timerCountdownId = null;
  let detectedPhoneOrientation = 'portrait';
  let compassHeading = null;
  let gpsAltitude = null;
  const PREFS_KEY = 'dulur_keswa_stamp_prefs_v1';
  const LOGO_PREFS_KEY = 'dulur_keswa_custom_logo_v1';
  let isRestoringPrefs = false;

  // Audio & Video Recording state
  let audioStream = null;
  let audioCtx = null;
  let audioAnalyser = null;
  let audioAnimId = null;
  let isRecording = false;
  let mediaRecorder = null;
  let recordedChunks = [];
  let recAnimId = null;
  let recTimerId = null;
  let recSeconds = 0;
  let recordedBlobUrl = null;
  let recordedExt = 'webm';

  function getResolutionProfile() {
    const sel = document.getElementById('cam-resolution');
    const key = sel ? sel.value : 'fhd';
    return RESOLUTION_PROFILES[key] || RESOLUTION_PROFILES.fhd;
  }

  function getElements() {
    return {
      canvas: document.getElementById('watermark-canvas'),
      liveOverlay: document.getElementById('live-stamp-overlay'),
      liveVideo: document.getElementById('live-camera-video'),
      cameraStage: document.getElementById('camera-stage'),
      cameraFrame: document.getElementById('camera-frame'),
      liveFallback: document.getElementById('live-camera-fallback'),
      liveFallbackMsg: document.getElementById('live-camera-fallback-msg'),
      previewWrap: document.getElementById('photo-preview-wrap'),
      videoPreviewWrap: document.getElementById('video-preview-wrap'),
      cameraError: document.getElementById('camera-error'),
      camOrientation: document.getElementById('cam-orientation'),
      camResolution: document.getElementById('cam-resolution'),
      audioSource: document.getElementById('cam-audio-source'),
      audioCanvas: document.getElementById('audio-visualizer-canvas'),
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
      showBrand: document.getElementById('wm-show-brand'),
      showInstansi: document.getElementById('wm-show-instansi'),
      showTitle: document.getElementById('wm-show-title'),
      showPetugas: document.getElementById('wm-show-petugas'),
      showPatient: document.getElementById('wm-show-patient'),
      showTime: document.getElementById('wm-show-time'),
      showCoords: document.getElementById('wm-show-coords'),
      showMap: document.getElementById('wm-show-map'),
      showAddress: document.getElementById('wm-show-address'),
      showStatus: document.getElementById('wm-show-status'),
      showValidity: document.getElementById('wm-show-validity'),
      showQR: document.getElementById('wm-show-qr'),
      showCompass: document.getElementById('wm-show-compass'),
      showLogo: document.getElementById('wm-show-logo'),
      logoPosition: document.getElementById('wm-logo-position'),
      logoScale: document.getElementById('wm-logo-scale'),
      logoScaleLabel: document.getElementById('wm-logo-scale-label'),
      mapStyle: document.getElementById('wm-map-style'),
      mapScale: document.getElementById('wm-map-scale'),
      mapScaleLabel: document.getElementById('wm-map-scale-label'),
      qrScale: document.getElementById('wm-qr-scale'),
      qrScaleLabel: document.getElementById('wm-qr-scale-label'),
      wmTemplate: document.getElementById('wm-template'),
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

  function formatDatePartsWIB(isoLocalValue) {
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    if (!isoLocalValue || !isoLocalValue.includes('T')) {
      return { time: '--:--', dateLong: '-', dayName: '-', full: '-' };
    }
    const [datePart, timePart] = isoLocalValue.split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    const time = timePart.slice(0, 5);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    const dayName = days[dt.getDay()] || '';
    const monthName = months[(m || 1) - 1] || '';
    return {
      time,
      dateLong: `${d} ${monthName} ${y}`,
      dayName,
      full: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y} ${time} WIB`
    };
  }

  function drawQRInsideBox(ctx, qrX, qrY, qrSize, qrPayload) {
    if (typeof window.qrcode !== 'function' || qrSize <= 0) return;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(qrPayload);
      qr.make();
      const count = qr.getModuleCount();

      ctx.save();
      ctx.fillStyle = '#ffffff';
      drawRoundedRect(ctx, qrX, qrY, qrSize, qrSize, 6);
      ctx.fill();

      const innerPad = Math.max(3, Math.round(qrSize * 0.08));
      const cellSize = (qrSize - innerPad * 2) / count;
      ctx.fillStyle = '#0f172a';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              qrX + innerPad + c * cellSize,
              qrY + innerPad + r * cellSize,
              Math.ceil(cellSize),
              Math.ceil(cellSize)
            );
          }
        }
      }
      ctx.restore();
    } catch (_) {}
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
    const { mapStyle: mapStyleEl } = getElements();
    const mapStyle = mapStyleEl ? mapStyleEl.value : 'osm';
    const { tileX, tileY } = latLngToTileInfo(latNum, lngNum, MAP_ZOOM);
    const key = `${mapStyle}/${MAP_ZOOM}/${tileX}/${tileY}`;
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
    if (mapStyle === 'satelit') {
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${MAP_ZOOM}/${tileY}/${tileX}`;
    } else if (mapStyle === 'medan') {
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${MAP_ZOOM}/${tileY}/${tileX}`;
    } else {
      img.src = `https://tile.openstreetmap.org/${MAP_ZOOM}/${tileX}/${tileY}.png`;
    }
  }

  async function reverseGeocode(latNum, lngNum) {
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) return '';

    // 1. Try ArcGIS World Geocoding (often more accurate for Indonesian village boundaries, free & no API key)
    try {
      const arcUrl = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=json&location=${encodeURIComponent(lngNum)},${encodeURIComponent(latNum)}&langCode=id`;
      const arcRes = await fetch(arcUrl, { headers: { Accept: 'application/json' } });
      if (arcRes.ok) {
        const arcData = await arcRes.json();
        const a = arcData.address || {};
        const kel = a.Neighborhood || a.District || '';
        const kec = a.City || '';
        const kab = a.Subregion || a.Region || '';
        const parts = [];
        if (kel) parts.push(kel);
        if (kec && !parts.includes(kec)) parts.push(`Kec. ${kec.replace(/^Kecamatan\s+/i, '')}`);
        if (kab && !parts.includes(kab)) parts.push(kab);
        if (parts.length > 0) return parts.join(', ');
      }
    } catch (_) {}

    // 2. Fallback to OpenStreetMap Nominatim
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
      pickerMap = L.map('picker-map').setView([startLat, startLng], 17);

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
        attribution: '&copy; OpenStreetMap'
      });

      esriSat.addTo(pickerMap);
      L.control.layers({
        'Satelit (Esri)': esriSat,
        'Medan (Topografi)': esriTopo,
        'Peta Jalan (OSM)': osmLayer
      }, null, { position: 'topright' }).addTo(pickerMap);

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
      pickerMap.setView([startLat, startLng], 17);
      pickerMarker.setLatLng([startLat, startLng]);
    }

    setTimeout(() => pickerMap.invalidateSize(), 180);
    updatePickerSelection(startLat, startLng);
  }

  let gpsWatchId = null;
  let gpsWatchTimeout = null;

  function fetchGPS() {
    const { lat, lng, alamatGps, gpsBadge, gpsMsg } = getElements();
    if (!navigator.geolocation) {
      if (gpsBadge) {
        gpsBadge.textContent = 'GPS Tidak Didukung';
        gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/80 text-white';
      }
      if (gpsMsg) {
        gpsMsg.textContent = 'Browser tidak mendukung Geolocation. Silakan isi koordinat manual atau pilih di peta.';
        gpsMsg.classList.remove('hidden');
      }
      return;
    }

    if (gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
    if (gpsWatchTimeout) {
      clearTimeout(gpsWatchTimeout);
      gpsWatchTimeout = null;
    }

    if (gpsBadge) {
      gpsBadge.textContent = 'Mengunci GPS...';
      gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-200 border border-white/15';
    }
    if (gpsMsg) gpsMsg.classList.add('hidden');

    let bestAccuracy = Infinity;
    let bestPos = null;

    const finalizeGps = async (pos) => {
      if (!pos) return;
      const latNum = pos.coords.latitude;
      const lngNum = pos.coords.longitude;
      const acc = Math.round(pos.coords.accuracy || 0);
      gpsAltitude = typeof pos.coords.altitude === 'number' ? Math.round(pos.coords.altitude) : null;
      lat.value = latNum.toFixed(6);
      lng.value = lngNum.toFixed(6);

      if (gpsBadge) {
        if (acc > 0 && acc <= 35) {
          gpsBadge.textContent = `GPS ±${acc}m`;
          gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-600/85 text-white border border-emerald-400/40';
        } else if (acc > 35) {
          gpsBadge.textContent = `GPS ±${acc}m (Kasar)`;
          gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-600/85 text-white border border-amber-400/40';
        } else {
          gpsBadge.textContent = 'GPS Aktif';
          gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-600/85 text-white border border-emerald-400/40';
        }
      }
      if (gpsMsg) gpsMsg.classList.add('hidden');
      renderWatermark();

      const addr = await reverseGeocode(latNum, lngNum);
      if (addr && alamatGps) {
        alamatGps.value = addr;
        renderWatermark();
      }
    };

    const stopWatch = () => {
      if (gpsWatchId !== null) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
      }
      if (gpsWatchTimeout) {
        clearTimeout(gpsWatchTimeout);
        gpsWatchTimeout = null;
      }
    };

    gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = pos.coords.accuracy || 9999;
        if (acc < bestAccuracy) {
          bestAccuracy = acc;
          bestPos = pos;
          finalizeGps(pos);
        }
        // Stop early once we have a solid satellite lock (<= 25m)
        if (acc <= 25) {
          stopWatch();
        }
      },
      (err) => {
        stopWatch();
        if (bestPos) return;
        let friendly = 'Izin lokasi belum aktif. Anda tetap bisa mengisi koordinat manual atau pilih di peta.';
        if (err.code === 1) {
          friendly = 'Akses lokasi ditolak. Aktifkan izin lokasi di browser/HP, isi manual, atau pilih di peta.';
        } else if (err.code === 2) {
          friendly = 'Sinyal GPS tidak tersedia. Pastikan GPS HP aktif, isi manual, atau pilih di peta.';
        } else if (err.code === 3) {
          friendly = 'Waktu pencarian GPS habis. Coba tekan "Ambil GPS" lagi atau pilih di peta.';
        }
        if (gpsBadge) {
          gpsBadge.textContent = 'GPS Manual';
          gpsBadge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-600/85 text-white border border-amber-400/40';
        }
        if (gpsMsg) {
          gpsMsg.textContent = friendly;
          gpsMsg.classList.remove('hidden');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    // Stop watching after 6 seconds and keep the most accurate reading obtained
    gpsWatchTimeout = setTimeout(() => {
      stopWatch();
    }, 6000);
  }

  function handleFileSelect(file) {
    const { cameraError, previewWrap } = getElements();
    if (cameraError) cameraError.classList.add('hidden');

    if (!file) return;
    if (file.type.startsWith('video/')) {
      openGalleryVideoEditor(file);
      return;
    }
    if (!file.type.startsWith('image/')) {
      if (cameraError) {
        cameraError.textContent = 'File yang dipilih bukan foto atau video. Mohon pilih file JPG/PNG/MP4/WebM.';
        cameraError.classList.remove('hidden');
      }
      return;
    }

    // Fast zero-copy image load via ObjectURL (instant even for 20MB+ photos)
    if (galleryImageObjectUrl) {
      URL.revokeObjectURL(galleryImageObjectUrl);
      galleryImageObjectUrl = null;
    }
    const objUrl = URL.createObjectURL(file);
    galleryImageObjectUrl = objUrl;

    const img = new Image();
    img.onload = () => {
      rawImage = img;
      if (previewWrap) previewWrap.classList.remove('hidden');
      renderWatermark();
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      if (galleryImageObjectUrl === objUrl) galleryImageObjectUrl = null;
      if (cameraError) {
        cameraError.textContent = 'Gagal membaca gambar. Silakan coba pilih foto lain.';
        cameraError.classList.remove('hidden');
      }
    };
    img.src = objUrl;
  }

  function renderGalleryVideoOverlay() {
    const editorWrap = document.getElementById('gallery-video-editor-wrap');
    const vid = document.getElementById('gallery-editor-video');
    const overlay = document.getElementById('gallery-editor-overlay');
    if (!editorWrap || editorWrap.classList.contains('hidden') || !vid || !overlay) return;

    const vw = vid.videoWidth || 720;
    const vh = vid.videoHeight || 1280;
    const aspect = vw / Math.max(1, vh);
    const maxEdge = 720;
    let targetW;
    let targetH;
    if (aspect >= 1) {
      targetW = maxEdge;
      targetH = Math.max(240, Math.round(maxEdge / aspect));
    } else {
      targetH = maxEdge;
      targetW = Math.max(240, Math.round(maxEdge * aspect));
    }
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, targetW, targetH);
    drawWatermarkLayer(ctx, targetW, targetH);
  }

  function openGalleryVideoEditor(file) {
    const editorWrap = document.getElementById('gallery-video-editor-wrap');
    const vid = document.getElementById('gallery-editor-video');
    const progressWrap = document.getElementById('gallery-video-progress-wrap');
    const btnProcess = document.getElementById('btn-process-gallery-video');
    const btnCancel = document.getElementById('btn-cancel-gallery-video');
    const { cameraError } = getElements();
    if (!editorWrap || !vid) return;

    if (galleryVideoCancelFn) {
      galleryVideoCancelFn();
      galleryVideoCancelFn = null;
    }
    if (galleryVideoObjectUrl) {
      URL.revokeObjectURL(galleryVideoObjectUrl);
      galleryVideoObjectUrl = null;
    }

    galleryVideoObjectUrl = URL.createObjectURL(file);
    if (progressWrap) progressWrap.classList.add('hidden');
    if (btnProcess) {
      btnProcess.disabled = false;
      btnProcess.classList.remove('opacity-60', 'hidden');
    }
    if (btnCancel) btnCancel.classList.add('hidden');

    vid.onloadedmetadata = () => {
      renderGalleryVideoOverlay();
    };
    vid.onerror = () => {
      if (cameraError) {
        cameraError.textContent = 'Format video tidak didukung oleh browser perangkat ini.';
        cameraError.classList.remove('hidden');
      }
      closeGalleryVideoEditor();
    };
    vid.src = galleryVideoObjectUrl;
    editorWrap.classList.remove('hidden');
  }

  function closeGalleryVideoEditor() {
    if (galleryVideoCancelFn) {
      galleryVideoCancelFn();
      galleryVideoCancelFn = null;
    }
    const editorWrap = document.getElementById('gallery-video-editor-wrap');
    const vid = document.getElementById('gallery-editor-video');
    if (vid) {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    }
    if (galleryVideoObjectUrl) {
      URL.revokeObjectURL(galleryVideoObjectUrl);
      galleryVideoObjectUrl = null;
    }
    if (editorWrap) editorWrap.classList.add('hidden');
    const inputGal = document.getElementById('input-gallery');
    if (inputGal) inputGal.value = '';
  }

  function processGalleryVideoStamp() {
    const vid = document.getElementById('gallery-editor-video');
    const progressWrap = document.getElementById('gallery-video-progress-wrap');
    const progressBar = document.getElementById('gallery-video-progress-bar');
    const progressText = document.getElementById('gallery-video-progress-text');
    const btnProcess = document.getElementById('btn-process-gallery-video');
    const btnCancel = document.getElementById('btn-cancel-gallery-video');
    const videoPreviewWrap = document.getElementById('video-preview-wrap');
    const { cameraError } = getElements();
    if (!vid || !vid.videoWidth || !vid.videoHeight) return;

    const vw = vid.videoWidth;
    const vh = vid.videoHeight;
    const profile = getResolutionProfile();
    const maxEdge = Math.min(profile.width, 1280);
    let outW = vw;
    let outH = vh;
    if (Math.max(outW, outH) > maxEdge) {
      const ratio = maxEdge / Math.max(outW, outH);
      outW = Math.round(outW * ratio);
      outH = Math.round(outH * ratio);
    }
    outW = outW % 2 === 0 ? outW : outW - 1;
    outH = outH % 2 === 0 ? outH : outH - 1;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d', { alpha: false });

    // Pre-render stamp once into offscreen cache for ultra-fast GPU blit per frame
    const stampCache = document.createElement('canvas');
    stampCache.width = outW;
    stampCache.height = outH;
    const stampCacheCtx = stampCache.getContext('2d');
    drawWatermarkLayer(stampCacheCtx, outW, outH);

    const canvasStream = outCanvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];

    // Preserve original video audio track if supported
    let audioCtx = null;
    try {
      const vStream = vid.captureStream ? vid.captureStream() : (vid.mozCaptureStream ? vid.mozCaptureStream() : null);
      if (vStream) {
        vStream.getAudioTracks().forEach((t) => tracks.push(t));
      }
    } catch (_) {
      // Fallback: silent video if browser blocks media captureStream audio
    }

    const mimeCandidates = [
      'video/webm;codecs=h264,opus',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    let selectedMime = '';
    for (const mime of mimeCandidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }
    recordedExt = selectedMime.includes('mp4') ? 'mp4' : 'webm';

    let recorder;
    try {
      const combined = new MediaStream(tracks);
      recorder = selectedMime
        ? new MediaRecorder(combined, { mimeType: selectedMime, videoBitsPerSecond: 3500000 })
        : new MediaRecorder(combined);
    } catch (err) {
      if (cameraError) {
        cameraError.textContent = `Gagal memproses video: ${err.message}`;
        cameraError.classList.remove('hidden');
      }
      return;
    }

    let cancelled = false;
    let rafId = null;
    let vfcId = null;
    const chunks = [];

    if (progressWrap) progressWrap.classList.remove('hidden');
    if (progressBar) progressBar.style.width = '0%';
    if (progressText) progressText.textContent = '0%';
    if (btnProcess) {
      btnProcess.disabled = true;
      btnProcess.classList.add('opacity-60');
    }
    if (btnCancel) btnCancel.classList.remove('hidden');

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (vfcId && vid.cancelVideoFrameCallback) {
        try { vid.cancelVideoFrameCallback(vfcId); } catch (_) {}
      }
      vid.onended = null;
      vid.ontimeupdate = null;
      if (audioCtx) {
        try { audioCtx.close(); } catch (_) {}
      }
      if (progressWrap) progressWrap.classList.add('hidden');
      if (btnProcess) {
        btnProcess.disabled = false;
        btnProcess.classList.remove('opacity-60');
      }
      if (btnCancel) btnCancel.classList.add('hidden');
    };

    galleryVideoCancelFn = () => {
      cancelled = true;
      vid.pause();
      if (recorder && recorder.state !== 'inactive') {
        try { recorder.stop(); } catch (_) {}
      }
      cleanup();
    };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      cleanup();
      galleryVideoCancelFn = null;
      if (cancelled) return;
      const blob = new Blob(chunks, { type: selectedMime || 'video/webm' });
      if (recordedBlobUrl) URL.revokeObjectURL(recordedBlobUrl);
      recordedBlobUrl = URL.createObjectURL(blob);
      const player = document.getElementById('recorded-video-player');
      if (player) player.src = recordedBlobUrl;
      closeGalleryVideoEditor();
      if (videoPreviewWrap) videoPreviewWrap.classList.remove('hidden');
    };

    const drawFrame = () => {
      if (cancelled || vid.paused || vid.ended) return;
      outCtx.drawImage(vid, 0, 0, outW, outH);
      outCtx.drawImage(stampCache, 0, 0);
      if (vid.requestVideoFrameCallback) {
        vfcId = vid.requestVideoFrameCallback(drawFrame);
      } else {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    vid.ontimeupdate = () => {
      if (!vid.duration || cancelled) return;
      const pct = Math.min(100, Math.round((vid.currentTime / vid.duration) * 100));
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (progressText) progressText.textContent = `${pct}%`;
    };

    vid.onended = () => {
      if (progressBar) progressBar.style.width = '100%';
      if (progressText) progressText.textContent = '100%';
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      }
    };

    vid.pause();
    vid.currentTime = 0;
    vid.muted = false;
    recorder.start(400);
    vid.play().then(() => {
      drawFrame();
    }).catch((err) => {
      if (galleryVideoCancelFn) galleryVideoCancelFn();
      if (cameraError) {
        cameraError.textContent = `Tidak dapat memutar video untuk diproses: ${err.message}`;
        cameraError.classList.remove('hidden');
      }
    });
  }

  function handleCustomLogoSelect(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const { logoStatus, btnResetLogo } = getElements();
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        // Resize logo to max 256px for lightweight localStorage persistence
        const maxLogo = 256;
        let lw = img.naturalWidth || img.width;
        let lh = img.naturalHeight || img.height;
        if (Math.max(lw, lh) > maxLogo) {
          const r = maxLogo / Math.max(lw, lh);
          lw = Math.round(lw * r);
          lh = Math.round(lh * r);
        }
        const c = document.createElement('canvas');
        c.width = lw;
        c.height = lh;
        c.getContext('2d').drawImage(img, 0, 0, lw, lh);
        const compressedUrl = c.toDataURL('image/png');
        try {
          localStorage.setItem(LOGO_PREFS_KEY, JSON.stringify({ name: file.name, dataUrl: compressedUrl }));
        } catch (_) {}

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
    try {
      localStorage.removeItem(LOGO_PREFS_KEY);
    } catch (_) {}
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

  function drawLogoBadge(ctx, targetW, targetH, baseScaleW, margin, position, opacity, showBrandText) {
    const el = getElements();
    const logoScale = el.logoScale ? parseFloat(el.logoScale.value) || 1 : 1;
    if (el.logoScaleLabel) {
      el.logoScaleLabel.textContent = `${Math.round(logoScale * 100)}%`;
    }

    const badgeSize = Math.max(24, Math.round(baseScaleW * 0.068 * logoScale));
    const pad = Math.max(4, Math.round(badgeSize * 0.16));
    const labelFontSize = Math.max(9, Math.round(baseScaleW * 0.016 * logoScale));

    ctx.font = `800 ${labelFontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    const brandText = showBrandText ? 'DULUR KESWA' : '';
    const textW = brandText ? ctx.measureText(brandText).width : 0;
    const pillW = badgeSize + pad * 2 + (brandText ? textW + 8 : 0);
    const pillH = badgeSize + pad;

    let logoPos = el.logoPosition ? el.logoPosition.value : 'auto';
    if (logoPos === 'auto') {
      logoPos = (position === 'top-right' || position === 'top-center') ? 'top-left' : 'top-right';
    }

    let x = targetW - margin - pillW;
    let y = margin;
    if (logoPos === 'top-left') {
      x = margin;
      y = margin;
    } else if (logoPos === 'top-center') {
      x = Math.max(margin, Math.round((targetW - pillW) / 2));
      y = margin;
    } else if (logoPos === 'top-right') {
      x = targetW - margin - pillW;
      y = margin;
    } else if (logoPos === 'bottom-left') {
      x = margin;
      y = targetH - margin - pillH;
    } else if (logoPos === 'bottom-center') {
      x = Math.max(margin, Math.round((targetW - pillW) / 2));
      y = targetH - margin - pillH;
    } else if (logoPos === 'bottom-right') {
      x = targetW - margin - pillW;
      y = targetH - margin - pillH;
    }

    ctx.save();
    if (opacity > 0) {
      ctx.fillStyle = `rgba(15, 23, 42, ${Math.min(0.85, opacity + 0.05)})`;
      drawRoundedRect(ctx, x, y, pillW, pillH, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 1.5;
      ctx.shadowOffsetY = 1.5;
    }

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

    if (brandText) {
      ctx.save();
      ctx.font = `800 ${labelFontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.fillStyle = '#5eead4';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(brandText, iconX + badgeSize + 8, y + pillH / 2);
      ctx.restore();
    }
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
    const { liveOverlay, cameraFrame } = getElements();
    if (!liveOverlay) return;

    const frameW = cameraFrame && cameraFrame.clientWidth ? cameraFrame.clientWidth : 720;
    const frameH = cameraFrame && cameraFrame.clientHeight ? cameraFrame.clientHeight : 960;
    const aspect = frameW / Math.max(1, frameH);

    // Keep live overlay crisp at viewfinder size (capped at 720px) for fast mobile rendering; final capture uses full resolution
    const maxLiveEdge = Math.min(720, Math.max(480, Math.round(Math.max(frameW, frameH) * Math.min(window.devicePixelRatio || 1, 1.5))));
    let targetW;
    let targetH;
    if (aspect >= 1) {
      targetW = maxLiveEdge;
      targetH = Math.max(240, Math.round(maxLiveEdge / aspect));
    } else {
      targetH = maxLiveEdge;
      targetW = Math.max(240, Math.round(maxLiveEdge * aspect));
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
    renderGalleryVideoOverlay();
    if (!rawImage) return;
    const el = getElements();
    const { canvas } = el;
    const ctx = canvas.getContext('2d');
    const profile = getResolutionProfile();
    const maxEdge = profile.width;

    let targetW = rawImage.naturalWidth || rawImage.width;
    let targetH = rawImage.naturalHeight || rawImage.height;
    const longest = Math.max(targetW, targetH);
    if (longest > maxEdge) {
      const ratio = maxEdge / longest;
      targetW = Math.round(targetW * ratio);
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

    const showBrand = el.showBrand ? el.showBrand.checked : true;
    const showInstansi = el.showInstansi ? el.showInstansi.checked : true;
    const showTitle = el.showTitle ? el.showTitle.checked : true;
    const showPetugas = el.showPetugas ? el.showPetugas.checked : true;
    const showPatient = el.showPatient ? el.showPatient.checked : true;
    const showTime = el.showTime ? el.showTime.checked : true;
    const showCoords = el.showCoords ? el.showCoords.checked : true;
    const showMap = el.showMap ? el.showMap.checked : true;
    const showAddress = el.showAddress ? el.showAddress.checked : true;
    const showStatus = el.showStatus ? el.showStatus.checked : false;
    const showValidity = el.showValidity ? el.showValidity.checked : true;
    const showQR = el.showQR ? el.showQR.checked : true;
    const showCompass = el.showCompass ? el.showCompass.checked : false;
    const showLogo = el.showLogo ? el.showLogo.checked : true;
    const position = el.wmPosition ? el.wmPosition.value : 'bottom-left';
    const parsedOp = el.wmOpacity ? parseFloat(el.wmOpacity.value) : 0.74;
    const opacity = Number.isNaN(parsedOp) ? 0.74 : parsedOp;
    const isTransparentBox = opacity <= 0;
    const template = el.wmTemplate ? el.wmTemplate.value : 'classic';
    const validityCode = computeValidityCode();
    const valAlamatGps = (el.alamatGps?.value || '').trim();

    if (showMap && hasCoords) {
      ensureMiniMapTile(latNum, lngNum);
    }

    // 3. Build dynamic watermark lines based on user toggles & template deduplication
    const headerHasBrand = ['badge-checkin', 'official-card', 'neon-hud', 'minimal-bar', 'news-lower', 'medical-pro'].includes(template)
      || ((template === 'clean-title' || template === 'report-table') && !showTitle);
    const headerHasInstansi = (template === 'medical-pro')
      || ((template === 'clean-title' || template === 'report-table' || template === 'minimal-bar' || template === 'news-lower') && !showTitle && !showBrand);
    const headerHasTitle = (['clean-title', 'report-table', 'minimal-bar', 'news-lower'].includes(template) && showTitle)
      || (template === 'official-card' && !showBrand && showTitle)
      || (template === 'medical-pro' && !showBrand && !showInstansi && showTitle);
    const headerHasTime = ['big-clock', 'badge-checkin', 'official-card', 'neon-hud', 'minimal-bar'].includes(template);

    const lines = [];
    const effShowBrand = showBrand && !headerHasBrand;
    const effShowInstansi = showInstansi && !headerHasInstansi;
    if (effShowBrand && effShowInstansi) {
      lines.push({ text: `DULUR KESWA | ${valInstansi}`, style: 'header' });
    } else if (effShowBrand) {
      lines.push({ text: 'DULUR KESWA', style: 'header' });
    } else if (effShowInstansi) {
      lines.push({ text: valInstansi, style: 'header' });
    }

    if (showTitle && !headerHasTitle) {
      lines.push({ text: `Kegiatan: ${valJudul}`, style: 'title' });
    }

    if (showPetugas && showPatient) {
      lines.push({ text: `Petugas: ${valPetugas} | Pasien: ${valPasien}`, style: 'normal' });
    } else if (showPetugas) {
      lines.push({ text: `Petugas: ${valPetugas}`, style: 'normal' });
    } else if (showPatient) {
      lines.push({ text: `Pasien: ${valPasien}`, style: 'normal' });
    }

    if (showTime && !headerHasTime) {
      lines.push({ text: `Waktu: ${valWaktu}`, style: 'normal' });
    }

    if (showCoords) {
      lines.push({ text: `Koordinat: ${valKoordinat}`, style: 'normal' });
    }

    if (showCompass) {
      let compassStr = '-';
      if (compassHeading !== null && !Number.isNaN(compassHeading)) {
        const dirs = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
        const deg = Math.round(((compassHeading % 360) + 360) % 360);
        const dir = dirs[Math.round(deg / 45) % 8];
        compassStr = `${deg}° (${dir})`;
      }
      const elevStr = gpsAltitude !== null ? `${gpsAltitude} mdpl` : '-';
      lines.push({ text: `Kompas: ${compassStr} | Elevasi: ${elevStr}`, style: 'normal' });
    }

    if (showAddress) {
      if (valDesa) {
        lines.push({ text: `Lokasi: Desa ${valDesa}, Kec. Telagasari`, style: 'normal' });
      } else if (valAlamatGps) {
        lines.push({ text: `Alamat: ${valAlamatGps}`, style: 'normal' });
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

    const baseScaleW = Math.min(targetW, targetH * 1.15);
    const margin = Math.max(12, Math.round(baseScaleW * 0.024));
    const sideReserve = showValidity ? Math.round(targetW * 0.025) : 0;
    const qrAvailable = showQR && typeof window.qrcode === 'function';

    if (lines.length > 0 || showMap || qrAvailable) {
      // 4. Scale typography & box dimensions dynamically based on fontScale & orientation
      const fontSize = Math.max(10, Math.round(baseScaleW * 0.021 * fontScale));
      const lineHeight = Math.round(fontSize * 1.4);
      const padX = Math.max(10, Math.round(fontSize * 0.95));
      const padY = Math.max(8, Math.round(fontSize * 0.75));
      const maxBoxWidth = targetW - margin * 2 - sideReserve;

      const mapScale = el.mapScale ? parseFloat(el.mapScale.value) || 1 : 1;
      if (el.mapScaleLabel) {
        el.mapScaleLabel.textContent = `${Math.round(mapScale * 100)}%`;
      }
      const mapSize = showMap ? Math.max(44, Math.min(Math.round(baseScaleW * 0.34), Math.round(baseScaleW * 0.14 * mapScale))) : 0;
      const mapGap = showMap && lines.length > 0 ? Math.max(8, Math.round(fontSize * 0.8)) : 0;

      const qrScale = el.qrScale ? parseFloat(el.qrScale.value) || 1.25 : 1.25;
      if (el.qrScaleLabel) {
        el.qrScaleLabel.textContent = `${Math.round(qrScale * 100)}%`;
      }
      const qrSize = qrAvailable ? Math.max(56, Math.min(Math.round(baseScaleW * 0.32), Math.round(baseScaleW * 0.115 * qrScale))) : 0;
      const qrGap = qrAvailable && (lines.length > 0 || showMap) ? Math.max(8, Math.round(fontSize * 0.75)) : 0;

      const textAreaMaxWidth = Math.max(110, maxBoxWidth - padX * 2 - mapSize - mapGap - qrSize - qrGap - 8);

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

      const dateParts = formatDatePartsWIB(el.waktu.value);
      const qrPayload = hasCoords
        ? `https://maps.google.com/?q=${latNum.toFixed(6)},${lngNum.toFixed(6)}`
        : `DULUR-KESWA:${validityCode}`;

      // Header height for Timemark-style & Pro templates
      let tmHeaderH = 0;
      let tmHeaderMinW = 0;
      if (template === 'big-clock') {
        tmHeaderH = Math.round(fontSize * 3.1);
        tmHeaderMinW = Math.round(fontSize * 15);
      } else if (template === 'clean-title') {
        tmHeaderH = Math.round(fontSize * 2.2);
        tmHeaderMinW = Math.round(fontSize * 13);
      } else if (template === 'badge-checkin') {
        tmHeaderH = Math.round(fontSize * 2.4);
        tmHeaderMinW = Math.round(fontSize * 14);
      } else if (template === 'official-card') {
        tmHeaderH = Math.round(fontSize * 5.2);
        tmHeaderMinW = Math.round(fontSize * 16);
      } else if (template === 'report-table') {
        tmHeaderH = Math.round(fontSize * 2.4);
        tmHeaderMinW = Math.round(fontSize * 15);
      } else if (template === 'medical-pro') {
        tmHeaderH = Math.round(fontSize * 2.5);
        tmHeaderMinW = Math.round(fontSize * 15.5);
      } else if (template === 'neon-hud') {
        tmHeaderH = Math.round(fontSize * 2.1);
        tmHeaderMinW = Math.round(fontSize * 14.5);
      } else if (template === 'minimal-bar') {
        tmHeaderH = Math.round(fontSize * 1.9);
        tmHeaderMinW = Math.round(fontSize * 13.5);
      } else if (template === 'news-lower') {
        tmHeaderH = Math.round(fontSize * 2.5);
        tmHeaderMinW = Math.round(fontSize * 16);
      }

      const textBlockH = wrappedLines.length > 0 ? wrappedLines.length * lineHeight - Math.round(fontSize * 0.25) : 0;
      const bodyH = Math.max(mapSize, qrSize, textBlockH);
      const contentH = tmHeaderH > 0 ? (tmHeaderH + Math.round(fontSize * 0.5) + bodyH) : bodyH;
      const boxW = Math.min(maxBoxWidth, Math.max(tmHeaderMinW, maxTextWidth) + padX * 2 + mapSize + mapGap + qrSize + qrGap + 12);
      const boxH = contentH + padY * 2;

      let boxX = margin;
      let boxY = targetH - margin - boxH;
      if (position === 'bottom-right') {
        boxX = targetW - margin - sideReserve - boxW;
        boxY = targetH - margin - boxH;
      } else if (position === 'bottom-center') {
        boxX = Math.max(margin, Math.round((targetW - sideReserve - boxW) / 2));
        boxY = targetH - margin - boxH;
      } else if (position === 'top-left') {
        boxX = margin;
        boxY = margin;
      } else if (position === 'top-center') {
        boxX = Math.max(margin, Math.round((targetW - sideReserve - boxW) / 2));
        boxY = margin;
      } else if (position === 'top-right') {
        boxX = targetW - margin - sideReserve - boxW;
        boxY = margin;
      }

      ctx.save();

      if (isTransparentBox) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 1.5;
        ctx.shadowOffsetY = 1.5;
      }

      // 5. Draw Box Background & Header per Template
      let accentColor = '#14b8a6';
      let isLightBody = false;

      if (template === 'official-card') {
        if (!isTransparentBox) {
          ctx.fillStyle = `rgba(23, 37, 84, ${Math.max(0.84, opacity)})`;
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 12);
          ctx.fill();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        accentColor = '#f59e0b';

        // Shield icon + Gold title
        const sSize = Math.round(fontSize * 1.6);
        const sX = boxX + padX;
        const sY = boxY + padY;
        ctx.fillStyle = '#fbbf24';
        drawRoundedRect(ctx, sX, sY, sSize, sSize, 5);
        ctx.fill();
        ctx.fillStyle = '#172554';
        ctx.font = `800 ${Math.round(fontSize * 1.05)}px "Plus Jakarta Sans", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', sX + sSize / 2, sY + sSize / 2 + 1);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#fde047';
        ctx.font = `800 ${Math.round(fontSize * 1.3)}px "Plus Jakarta Sans", Arial, sans-serif`;
        const cardTitle = showBrand ? `DULUR KESWA` : valJudul;
        ctx.fillText(cardTitle, sX + sSize + 8, sY + sSize / 2, boxW - padX * 2 - sSize - 10);

        // Divider bar
        const divY = sY + sSize + Math.round(fontSize * 0.45);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.fillRect(boxX + padX, divY, boxW - padX * 2, 2);

        // Big yellow time + date
        const timeY = divY + Math.round(fontSize * 0.4);
        ctx.fillStyle = '#fde047';
        ctx.font = `800 ${Math.round(fontSize * 2.1)}px "Plus Jakarta Sans", Arial, sans-serif`;
        ctx.textBaseline = 'top';
        ctx.fillText(dateParts.time, boxX + padX, timeY);
        const tW = ctx.measureText(dateParts.time).width;

        ctx.fillStyle = '#e0f2fe';
        ctx.font = `600 ${Math.round(fontSize * 0.92)}px "Plus Jakarta Sans", Arial, sans-serif`;
        ctx.fillText(`WIB  ${dateParts.dayName}`, boxX + padX + tW + 8, timeY + Math.round(fontSize * 0.2));
        ctx.fillText(dateParts.dateLong, boxX + padX + tW + 8, timeY + Math.round(fontSize * 1.25));
      } else if (template === 'report-table') {
        isLightBody = !isTransparentBox;
        if (!isTransparentBox) {
          ctx.fillStyle = `rgba(248, 250, 252, ${Math.max(0.88, opacity)})`;
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 10);
          ctx.fill();
          ctx.strokeStyle = 'rgba(30, 64, 175, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Blue Header Bar
          const hdrH = padY + tmHeaderH;
          ctx.save();
          drawRoundedRect(ctx, boxX, boxY, boxW, hdrH, 10);
          ctx.clip();
          ctx.fillStyle = '#1d4ed8';
          ctx.fillRect(boxX, boxY, boxW, hdrH);
          ctx.restore();
        }

        const hdrH = padY + tmHeaderH;
        ctx.fillStyle = isTransparentBox ? '#60a5fa' : '#ffffff';
        ctx.font = `800 ${Math.round(fontSize * 1.25)}px "Plus Jakarta Sans", Arial, sans-serif`;
        ctx.textAlign = isTransparentBox ? 'left' : 'center';
        ctx.textBaseline = 'middle';
        const tblTitle = showTitle ? valJudul : (showBrand ? 'LAPORAN DULUR KESWA' : valInstansi);
        const tblX = isTransparentBox ? (boxX + padX) : (boxX + boxW / 2);
        ctx.fillText(tblTitle, tblX, boxY + hdrH / 2, boxW - padX * 2);
        ctx.textAlign = 'left';
        accentColor = '#1d4ed8';
      } else if (template === 'medical-pro') {
        isLightBody = !isTransparentBox;
        if (!isTransparentBox) {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0.9, opacity)})`;
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 10);
          ctx.fill();
          ctx.strokeStyle = 'rgba(13, 148, 136, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          const hdrH = padY + tmHeaderH;
          ctx.save();
          drawRoundedRect(ctx, boxX, boxY, boxW, hdrH, 10);
          ctx.clip();
          ctx.fillStyle = '#0f766e';
          ctx.fillRect(boxX, boxY, boxW, hdrH);
          ctx.restore();
        }

        const hdrH = padY + tmHeaderH;
        const cSize = Math.round(fontSize * 1.45);
        const cX = boxX + padX;
        const cY = boxY + Math.round((hdrH - cSize) / 2);
        ctx.fillStyle = '#14b8a6';
        drawRoundedRect(ctx, cX, cY, cSize, cSize, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${Math.round(fontSize * 1.15)}px "Plus Jakarta Sans", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', cX + cSize / 2, cY + cSize / 2 + 1);

        ctx.textAlign = 'left';
        ctx.fillStyle = isTransparentBox ? '#5eead4' : '#ffffff';
        ctx.font = `800 ${Math.round(fontSize * 1.15)}px "Plus Jakarta Sans", Arial, sans-serif`;
        const medHdr = (showBrand && showInstansi)
          ? `DULUR KESWA | ${valInstansi}`
          : (showBrand ? 'DULUR KESWA' : (showInstansi ? valInstansi : valJudul));
        ctx.fillText(medHdr, cX + cSize + 8, boxY + hdrH / 2, boxW - padX * 2 - cSize - 10);
        accentColor = '#0d9488';
      } else {
        // Dark-backed templates: 'classic', 'big-clock', 'clean-title', 'badge-checkin', 'neon-hud', 'minimal-bar', 'news-lower'
        if (!isTransparentBox) {
          let bgAlpha = opacity;
          if (template === 'big-clock' || template === 'clean-title' || template === 'badge-checkin') {
            bgAlpha = Math.max(0.35, opacity * 0.72);
          } else if (template === 'minimal-bar') {
            bgAlpha = Math.max(0.3, opacity * 0.75);
          } else if (template === 'neon-hud') {
            bgAlpha = Math.max(0.55, opacity * 0.88);
          }
          ctx.fillStyle = template === 'neon-hud'
            ? `rgba(2, 6, 23, ${bgAlpha})`
            : `rgba(15, 23, 42, ${bgAlpha})`;
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 10);
          ctx.fill();

          if (template === 'neon-hud') {
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }

        if (template === 'classic') {
          ctx.fillStyle = '#14b8a6';
          ctx.fillRect(boxX, boxY + 6, 4, boxH - 12);
        } else {
          accentColor = '#f59e0b';
          const hdrX = boxX + padX;
          const hdrY = boxY + padY;

          if (template === 'big-clock') {
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${Math.round(fontSize * 2.4)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            ctx.fillText(dateParts.time, hdrX, hdrY);
            const tW = ctx.measureText(dateParts.time).width;

            ctx.font = `700 ${Math.round(fontSize * 0.85)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.fillStyle = '#fde047';
            ctx.fillText('WIB', hdrX + tW + 4, hdrY + Math.round(fontSize * 1.35));
            const wibW = ctx.measureText('WIB').width;

            const barX = hdrX + tW + wibW + 12;
            ctx.fillStyle = '#f59e0b';
            ctx.fillRect(barX, hdrY + 4, 3, tmHeaderH - 8);

            ctx.fillStyle = '#f8fafc';
            ctx.font = `600 ${Math.round(fontSize * 0.95)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.fillText(dateParts.dateLong, barX + 10, hdrY + 4);
            ctx.fillText(dateParts.dayName, barX + 10, hdrY + Math.round(fontSize * 1.45));
          } else if (template === 'clean-title') {
            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${Math.round(fontSize * 1.55)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            const cleanHdr = showTitle ? valJudul : (showBrand ? 'DULUR KESWA' : valInstansi);
            ctx.fillText(cleanHdr, hdrX, hdrY, boxW - padX * 2);
          } else if (template === 'badge-checkin') {
            const pillTxt = showBrand ? 'KUNJUNGAN' : 'HADIR';
            ctx.font = `800 ${Math.round(fontSize * 1.05)}px "Plus Jakarta Sans", Arial, sans-serif`;
            const pTxtW = ctx.measureText(pillTxt).width;
            const badgeW = pTxtW + 16;
            const pillH = Math.round(fontSize * 1.9);

            ctx.font = `800 ${Math.round(fontSize * 1.25)}px "Plus Jakarta Sans", Arial, sans-serif`;
            const tmW = ctx.measureText(dateParts.time).width;
            const totalPillW = badgeW + tmW + 20;

            ctx.fillStyle = '#ffffff';
            drawRoundedRect(ctx, hdrX, hdrY, totalPillW, pillH, 7);
            ctx.fill();

            ctx.fillStyle = '#f59e0b';
            drawRoundedRect(ctx, hdrX + 2, hdrY + 2, badgeW, pillH - 4, 5);
            ctx.fill();

            ctx.fillStyle = '#0f172a';
            ctx.font = `800 ${Math.round(fontSize * 1.0)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            ctx.fillText(pillTxt, hdrX + 2 + badgeW / 2, hdrY + pillH / 2);

            ctx.font = `800 ${Math.round(fontSize * 1.25)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textAlign = 'left';
            ctx.fillText(dateParts.time, hdrX + badgeW + 10, hdrY + pillH / 2);
          } else if (template === 'neon-hud') {
            accentColor = '#22d3ee';
            ctx.font = `800 ${Math.round(fontSize * 1.15)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            const hudMidY = hdrY + tmHeaderH / 2;
            const hudTime = `[ ${dateParts.time} WIB ]`;
            ctx.fillStyle = '#22d3ee';
            ctx.fillText(hudTime, hdrX, hudMidY);
            const htW = ctx.measureText(hudTime).width;
            if (showBrand) {
              ctx.fillStyle = '#5eead4';
              ctx.font = `700 ${Math.round(fontSize * 1.05)}px "Plus Jakarta Sans", Arial, sans-serif`;
              ctx.fillText('• DULUR KESWA', hdrX + htW + 8, hudMidY);
            }
          } else if (template === 'minimal-bar') {
            accentColor = '#10b981';
            ctx.fillStyle = '#10b981';
            ctx.fillRect(boxX + padX, boxY + 2, boxW - padX * 2, 2);
            const minMidY = hdrY + tmHeaderH / 2;
            ctx.font = `800 ${Math.round(fontSize * 1.05)}px "Plus Jakarta Sans", Arial, sans-serif`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            const timeTag = `${dateParts.time} WIB`;
            const ttW = ctx.measureText(timeTag).width + 12;
            const tagH = Math.round(fontSize * 1.5);
            ctx.fillStyle = '#10b981';
            drawRoundedRect(ctx, hdrX, minMidY - tagH / 2, ttW, tagH, 4);
            ctx.fill();
            ctx.fillStyle = '#022c22';
            ctx.fillText(timeTag, hdrX + 6, minMidY);
            ctx.fillStyle = '#ffffff';
            ctx.font = `700 ${Math.round(fontSize * 1.15)}px "Plus Jakarta Sans", Arial, sans-serif`;
            const minTitle = showTitle ? valJudul : (showInstansi ? valInstansi : 'DULUR KESWA');
            ctx.fillText(minTitle, hdrX + ttW + 8, minMidY, boxW - padX * 2 - ttW - 10);
          } else if (template === 'news-lower') {
            accentColor = '#ef4444';
            const tagTxt = showBrand ? 'DULUR KESWA' : 'DOKUMENTASI';
            ctx.font = `800 ${Math.round(fontSize * 1.0)}px "Plus Jakarta Sans", Arial, sans-serif`;
            const tTxtW = ctx.measureText(tagTxt).width + 16;
            const tagH = Math.round(fontSize * 1.85);
            const newsMidY = hdrY + tmHeaderH / 2;
            ctx.fillStyle = '#dc2626';
            drawRoundedRect(ctx, hdrX, newsMidY - tagH / 2, tTxtW, tagH, 4);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            ctx.fillText(tagTxt, hdrX + tTxtW / 2, newsMidY);

            ctx.textAlign = 'left';
            ctx.fillStyle = '#fde047';
            ctx.font = `800 ${Math.round(fontSize * 1.25)}px "Plus Jakarta Sans", Arial, sans-serif`;
            const newsHeadline = showTitle ? valJudul : (showInstansi ? valInstansi : dateParts.dateLong);
            ctx.fillText(newsHeadline, hdrX + tTxtW + 10, newsMidY, boxW - padX * 2 - tTxtW - 12);
          }
        }
      }

      const bodyTopY = boxY + padY + (tmHeaderH > 0 ? tmHeaderH + Math.round(fontSize * 0.5) : 0);

      // Left accent bar for body (non-classic, non-report-table, non-medical-pro)
      if (template !== 'classic' && template !== 'report-table' && template !== 'medical-pro' && wrappedLines.length > 0) {
        ctx.fillStyle = accentColor;
        ctx.fillRect(boxX + padX, bodyTopY + 2, 3, bodyH - 4);
      }

      const bodyLeftOffset = template === 'classic'
        ? (padX + 4)
        : (padX + (template !== 'report-table' && template !== 'medical-pro' ? 10 : 0));

      // 6. Draw Mini-Map if enabled
      if (showMap) {
        const mapX = boxX + bodyLeftOffset;
        const mapY = bodyTopY + Math.round((bodyH - mapSize) / 2);
        drawMiniMap(ctx, mapX, mapY, mapSize, latNum, lngNum);
      }

      // 7. Draw text lines
      if (wrappedLines.length > 0) {
        const textX = boxX + bodyLeftOffset + mapSize + mapGap;
        const textStartY = bodyTopY + Math.round((bodyH - textBlockH) / 2);
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        wrappedLines.forEach((item, i) => {
          const weight = item.style === 'header' || item.style === 'title' ? '700' : '500';
          ctx.font = `${weight} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
          if (isLightBody) {
            ctx.fillStyle = item.style === 'header' || item.style === 'title' ? '#1e3a8a' : '#1e293b';
          } else if (item.style === 'header') {
            ctx.fillStyle = template === 'classic' ? '#5eead4' : '#fde047';
          } else if (item.style === 'title') {
            ctx.fillStyle = '#bae6fd';
          } else if (item.style === 'muted') {
            ctx.fillStyle = '#99f6e4';
          } else {
            ctx.fillStyle = '#f8fafc';
          }
          ctx.fillText(item.text, textX, textStartY + i * lineHeight);
        });
      }

      // 7b. Draw QR Verification Code on right side of stamp box
      if (qrAvailable) {
        const qrX = boxX + boxW - padX - qrSize;
        const qrY = bodyTopY + Math.round((bodyH - qrSize) / 2);
        drawQRInsideBox(ctx, qrX, qrY, qrSize, qrPayload);
      }

      ctx.restore();
    }

    // 8. Draw Logo Badge
    if (showLogo) {
      drawLogoBadge(ctx, targetW, targetH, baseScaleW, margin, position, opacity, showBrand);
    }

    // 9. Draw Validity Code Side Strip (right edge of photo)
    if (showValidity) {
      drawValiditySideStrip(ctx, targetW, targetH, margin, validityCode);
    }
  }

  function getWatermarkedDataURL() {
    if (!rawImage) return null;
    const { canvas } = getElements();
    const { quality } = getResolutionProfile();
    try {
      return canvas.toDataURL('image/jpeg', quality);
    } catch (err) {
      cachedTileImg = null;
      tileFailed = true;
      renderWatermark();
      return canvas.toDataURL('image/jpeg', quality);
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

  function getOrientationMode() {
    const sel = document.getElementById('cam-orientation');
    return sel ? sel.value : 'auto';
  }

  function isViewportLandscape() {
    return window.innerWidth > window.innerHeight;
  }

  function updateCameraBadges() {
    const profile = getResolutionProfile();
    const orient = getOrientationMode();
    const autoLabel = (isViewportLandscape() || detectedPhoneOrientation === 'landscape') ? 'Auto (L)' : 'Auto (P)';
    const orientLabels = {
      auto: autoLabel,
      portrait: '3:4',
      landscape: '4:3',
      'portrait-full': '9:16',
      'landscape-full': '16:9'
    };
    const orientText = orientLabels[orient] || autoLabel;

    const resBadge = document.getElementById('cam-res-badge');
    const proResLabel = document.getElementById('pro-res-label');
    const orientBtnLabel = document.getElementById('btn-orientation-label');
    if (resBadge) resBadge.textContent = `${profile.label} • ${orientText}`;
    if (proResLabel) proResLabel.textContent = profile.label;
    if (orientBtnLabel) orientBtnLabel.textContent = orient === 'auto' ? 'Auto' : orientText;
  }

  function applyCameraFrameLayout() {
    const { cameraStage, cameraFrame, liveVideo } = getElements();
    if (!cameraStage || !cameraFrame) return;

    const orient = getOrientationMode();
    const stageW = cameraStage.clientWidth || window.innerWidth;
    const stageH = cameraStage.clientHeight || window.innerHeight;

    const aspectMap = {
      portrait: 3 / 4,
      landscape: 4 / 3,
      'portrait-full': 9 / 16,
      'landscape-full': 16 / 9
    };

    let targetAspect = null;
    if (orient === 'auto') {
      const wantLandscape = isViewportLandscape() || detectedPhoneOrientation === 'landscape';
      if (liveVideo && liveVideo.videoWidth && liveVideo.videoHeight) {
        const streamAspect = liveVideo.videoWidth / liveVideo.videoHeight;
        // If phone tilted to landscape while OS locked portrait, or vice-versa, orient the frame accordingly
        if (wantLandscape && streamAspect < 1) {
          targetAspect = 1 / streamAspect;
        } else if (!wantLandscape && streamAspect > 1) {
          targetAspect = 1 / streamAspect;
        } else {
          targetAspect = streamAspect;
        }
      } else {
        targetAspect = wantLandscape ? (4 / 3) : (3 / 4);
      }
    } else if (aspectMap[orient]) {
      targetAspect = aspectMap[orient];
    }

    if (targetAspect) {
      let w = stageW;
      let h = Math.round(w / targetAspect);
      if (h > stageH) {
        h = stageH;
        w = Math.round(h * targetAspect);
      }
      cameraFrame.style.width = `${w}px`;
      cameraFrame.style.height = `${h}px`;
    } else {
      cameraFrame.style.width = '100%';
      cameraFrame.style.height = '100%';
    }

    updateCameraBadges();
    renderLiveOverlay();
  }

  function getEISMargin() {
    if (eisMode === 'ultra') return 0.14;
    if (eisMode === 'stabil') return 0.08;
    return 0;
  }

  function applyVideoTransformAndFilter() {
    const { liveVideo } = getElements();
    if (!liveVideo) return;

    const scaleX = facingMode === 'user' ? -1 : 1;
    const cssZoom = hwZoomSupported ? 1 : proZoom;
    const eisMargin = getEISMargin();
    const eisScale = 1 + eisMargin * 1.25;
    const maxShiftPx = eisMode === 'ultra' ? 22 : (eisMode === 'stabil' ? 12 : 0);
    const tx = Math.round(eisOffsetX * maxShiftPx);
    const ty = Math.round(eisOffsetY * maxShiftPx);

    liveVideo.style.transform = `translate(${tx}px, ${ty}px) scaleX(${scaleX}) scale(${(cssZoom * eisScale).toFixed(3)})`;

    if (!hwEVSupported && proEV !== 0) {
      const brightness = Math.max(0.4, Math.min(1.9, 1 + proEV * 0.25));
      liveVideo.style.filter = `brightness(${brightness.toFixed(2)})`;
    } else {
      liveVideo.style.filter = '';
    }
  }

  async function applyProConstraints() {
    applyVideoTransformAndFilter();
    if (!liveStream) return;
    const track = liveStream.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;

    const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
    const advanced = {};

    if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
      hwZoomSupported = true;
      const zoomSlider = document.getElementById('pro-zoom-slider');
      if (zoomSlider) {
        zoomSlider.min = String(caps.zoom.min);
        zoomSlider.max = String(Math.min(8, caps.zoom.max));
      }
      const clamped = Math.max(caps.zoom.min, Math.min(caps.zoom.max, proZoom));
      advanced.zoom = clamped;
    } else {
      hwZoomSupported = false;
    }

    if (caps.exposureCompensation && typeof caps.exposureCompensation.min === 'number' && typeof caps.exposureCompensation.max === 'number') {
      hwEVSupported = true;
      const clampedEV = Math.max(caps.exposureCompensation.min, Math.min(caps.exposureCompensation.max, proEV));
      advanced.exposureCompensation = clampedEV;
    } else {
      hwEVSupported = false;
    }

    if (caps.torch) {
      advanced.torch = torchOn;
    }

    if (Object.keys(advanced).length > 0) {
      try {
        await track.applyConstraints({ advanced: [advanced] });
      } catch (_) {
        hwZoomSupported = false;
        hwEVSupported = false;
      }
      applyVideoTransformAndFilter();
    }
  }

  // ==================== AUDIO MONITOR & VISUALIZER (INTERNAL / EXTERNAL MIC) ====================
  async function populateAudioDevices() {
    const { audioSource } = getElements();
    if (!audioSource || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const prev = audioSource.value;
      audioSource.innerHTML = '';
      if (mics.length === 0) {
        audioSource.innerHTML = '<option value="default">Mic Default</option>';
        return;
      }
      mics.forEach((mic, idx) => {
        const opt = document.createElement('option');
        opt.value = mic.deviceId || 'default';
        const rawLabel = mic.label || `Mikrofon ${idx + 1}`;
        const isExt = /usb|headset|bluetooth|external|earphone|airpods|wired/i.test(rawLabel);
        opt.textContent = isExt ? `Ext: ${rawLabel}` : rawLabel;
        audioSource.appendChild(opt);
      });
      if (Array.from(audioSource.options).some((o) => o.value === prev)) {
        audioSource.value = prev;
      }
    } catch (_) {}
  }

  function stopAudioMonitor() {
    if (audioAnimId) {
      cancelAnimationFrame(audioAnimId);
      audioAnimId = null;
    }
    if (audioStream) {
      audioStream.getTracks().forEach((t) => t.stop());
      audioStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
      audioAnalyser = null;
    }
  }

  function drawAudioVisualizer() {
    const { audioCanvas } = getElements();
    if (!audioCanvas || !audioAnalyser) return;
    const ctx = audioCanvas.getContext('2d');
    const w = audioCanvas.width;
    const h = audioCanvas.height;
    const bufLen = audioAnalyser.frequencyBinCount;
    const data = new Uint8Array(bufLen);

    const renderLoop = () => {
      if (!audioAnalyser) return;
      audioAnalyser.getByteFrequencyData(data);
      ctx.clearRect(0, 0, w, h);

      const barCount = 24;
      const gap = 2;
      const barW = Math.max(2, Math.floor((w - gap * (barCount - 1)) / barCount));

      for (let i = 0; i < barCount; i++) {
        const val = data[Math.min(bufLen - 1, i)] || 0;
        const norm = val / 255;
        const barH = Math.max(2, Math.round(norm * (h - 4)));
        const x = i * (barW + gap);
        const y = h - barH - 2;

        if (norm > 0.8) {
          ctx.fillStyle = '#f43f5e';
        } else if (norm > 0.55) {
          ctx.fillStyle = '#f59e0b';
        } else {
          ctx.fillStyle = '#14b8a6';
        }
        ctx.fillRect(x, y, barW, barH);
      }

      audioAnimId = requestAnimationFrame(renderLoop);
    };
    renderLoop();
  }

  async function startAudioMonitor() {
    const { audioSource } = getElements();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;

    stopAudioMonitor();
    const deviceId = audioSource ? audioSource.value : '';
    const audioConstraint = deviceId && deviceId !== 'default'
      ? { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: true, autoGainControl: true }
      : { echoCancellation: false, noiseSuppression: true, autoGainControl: true };

    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      await populateAudioDevices();
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
        const sourceNode = audioCtx.createMediaStreamSource(audioStream);
        audioAnalyser = audioCtx.createAnalyser();
        audioAnalyser.fftSize = 64;
        audioAnalyser.smoothingTimeConstant = 0.75;
        sourceNode.connect(audioAnalyser);
        drawAudioVisualizer();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function stopLiveCamera() {
    if (isRecording) {
      stopVideoRecording();
    }
    if (timerCountdownId) {
      clearInterval(timerCountdownId);
      timerCountdownId = null;
    }
    const timerOverlay = document.getElementById('slr-timer-overlay');
    if (timerOverlay) timerOverlay.classList.add('hidden');

    stopAudioMonitor();

    if (liveStream) {
      liveStream.getTracks().forEach((t) => t.stop());
      liveStream = null;
    }
    liveCameraActive = false;
    torchOn = false;
    const btnTorch = document.getElementById('btn-toggle-torch');
    if (btnTorch) btnTorch.classList.remove('text-amber-300', 'border-amber-400');

    const { liveVideo } = getElements();
    if (liveVideo) {
      liveVideo.srcObject = null;
    }
  }

  async function startLiveCamera() {
    const { liveVideo, liveFallback, liveFallbackMsg } = getElements();
    if (!liveVideo) return;

    applyCameraFrameLayout();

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

    const profile = getResolutionProfile();
    const orient = getOrientationMode();
    const isWide169 = orient === 'portrait-full' || orient === 'landscape-full';
    const isPortraitLayout = orient === 'portrait' || orient === 'portrait-full' || (orient === 'auto' && !isViewportLandscape() && detectedPhoneOrientation !== 'landscape');
    const reqW = isWide169 ? profile.width : profile.width43;
    const reqH = isWide169 ? profile.height : profile.height43;
    const idealW = isPortraitLayout ? reqH : reqW;
    const idealH = isPortraitLayout ? reqW : reqH;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: idealW },
          height: { ideal: idealH }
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
        applyProConstraints();
        applyCameraFrameLayout();
      };
      applyCameraFrameLayout();

      if (captureMode === 'video') {
        startAudioMonitor();
      }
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

  function computeVideoCropRect(vw, vh, frameW, frameH) {
    const targetAspect = frameW / Math.max(1, frameH);
    const videoAspect = vw / Math.max(1, vh);

    let cropW = vw;
    let cropH = vh;
    if (videoAspect > targetAspect) {
      cropH = vh;
      cropW = Math.round(vh * targetAspect);
    } else {
      cropW = vw;
      cropH = Math.round(vw / targetAspect);
    }

    const effectiveDigitalZoom = hwZoomSupported ? 1 : proZoom;
    if (effectiveDigitalZoom > 1) {
      cropW = Math.round(cropW / effectiveDigitalZoom);
      cropH = Math.round(cropH / effectiveDigitalZoom);
    }

    const eisMargin = getEISMargin();
    if (eisMargin > 0) {
      const marginW = Math.round(cropW * eisMargin);
      const marginH = Math.round(cropH * eisMargin);
      cropW = Math.max(64, cropW - marginW * 2);
      cropH = Math.max(64, cropH - marginH * 2);
      const maxDx = marginW;
      const maxDy = marginH;
      const sx = Math.max(0, Math.min(vw - cropW, Math.round((vw - cropW) / 2 + eisOffsetX * maxDx)));
      const sy = Math.max(0, Math.min(vh - cropH, Math.round((vh - cropH) / 2 + eisOffsetY * maxDy)));
      return { sx, sy, cropW, cropH };
    }

    const sx = Math.max(0, Math.round((vw - cropW) / 2));
    const sy = Math.max(0, Math.round((vh - cropH) / 2));
    return { sx, sy, cropW, cropH };
  }

  function executeCaptureFrame() {
    const { liveVideo, cameraFrame, previewWrap, cameraError } = getElements();
    const inputCam = document.getElementById('input-camera');

    if (!liveCameraActive || !liveVideo || !liveVideo.videoWidth) {
      if (inputCam) inputCam.click();
      return;
    }

    if (cameraError) cameraError.classList.add('hidden');

    const vw = liveVideo.videoWidth;
    const vh = liveVideo.videoHeight;
    const frameW = cameraFrame && cameraFrame.clientWidth ? cameraFrame.clientWidth : vw;
    const frameH = cameraFrame && cameraFrame.clientHeight ? cameraFrame.clientHeight : vh;
    const { sx, sy, cropW, cropH } = computeVideoCropRect(vw, vh, frameW, frameH);

    // Scale output to selected resolution profile
    const profile = getResolutionProfile();
    const maxEdge = profile.width;
    let outW = cropW;
    let outH = cropH;
    const longest = Math.max(outW, outH);
    if (longest !== maxEdge) {
      const ratio = maxEdge / longest;
      outW = Math.round(outW * ratio);
      outH = Math.round(outH * ratio);
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const offCtx = offscreen.getContext('2d');

    if (!hwEVSupported && proEV !== 0) {
      const brightness = Math.max(0.4, Math.min(1.9, 1 + proEV * 0.25));
      offCtx.filter = `brightness(${brightness.toFixed(2)})`;
    }

    if (facingMode === 'user') {
      offCtx.translate(outW, 0);
      offCtx.scale(-1, 1);
    }
    offCtx.drawImage(liveVideo, sx, sy, cropW, cropH, 0, 0, outW, outH);

    const img = new Image();
    img.onload = () => {
      rawImage = img;
      if (previewWrap) previewWrap.classList.remove('hidden');
      renderWatermark();
    };
    img.src = offscreen.toDataURL('image/jpeg', profile.quality);
  }

  // ==================== VIDEO RECORDING WITH LIVE STAMP ====================
  function updateRecordingUI(recording) {
    const recBadge = document.getElementById('rec-timer-badge');
    const shutterInner = document.getElementById('shutter-inner');
    if (recBadge) {
      recBadge.classList.toggle('hidden', !recording);
      recBadge.classList.toggle('inline-flex', recording);
    }
    if (shutterInner) {
      if (recording) {
        shutterInner.className = 'w-7 h-7 rounded-md bg-rose-600 shadow-lg transition-all duration-150 block';
      } else if (captureMode === 'video') {
        shutterInner.className = 'w-full h-full rounded-full bg-rose-600 shadow-lg transition-all duration-150 block';
      } else {
        shutterInner.className = 'shutter-btn-inner block transition-all duration-150';
      }
    }
  }

  async function startVideoRecording() {
    const { liveVideo, cameraFrame, videoPreviewWrap, cameraError } = getElements();
    if (!liveCameraActive || !liveVideo || !liveVideo.videoWidth) {
      if (cameraError) {
        cameraError.textContent = 'Kamera live belum aktif untuk merekam video.';
        cameraError.classList.remove('hidden');
      }
      return;
    }

    if (!audioStream) {
      await startAudioMonitor();
    }

    const vw = liveVideo.videoWidth;
    const vh = liveVideo.videoHeight;
    const frameW = cameraFrame && cameraFrame.clientWidth ? cameraFrame.clientWidth : vw;
    const frameH = cameraFrame && cameraFrame.clientHeight ? cameraFrame.clientHeight : vh;
    const targetAspect = frameW / Math.max(1, frameH);

    // Optimize video compositor resolution for smooth 30fps mobile hardware encoding
    const profile = getResolutionProfile();
    const maxRecEdge = profile.width >= 2560 ? 1440 : 1280;
    let recW;
    let recH;
    if (targetAspect >= 1) {
      recW = maxRecEdge;
      recH = Math.round(maxRecEdge / targetAspect);
    } else {
      recH = maxRecEdge;
      recW = Math.round(maxRecEdge * targetAspect);
    }
    // Ensure even dimensions for video codecs
    recW = recW % 2 === 0 ? recW : recW - 1;
    recH = recH % 2 === 0 ? recH : recH - 1;

    const recCanvas = document.createElement('canvas');
    recCanvas.width = recW;
    recCanvas.height = recH;
    const recCtx = recCanvas.getContext('2d', { alpha: false });

    // Pre-render stamp overlay to offscreen cache (refreshed 1x/sec instead of 30x/sec!)
    const stampCacheCanvas = document.createElement('canvas');
    stampCacheCanvas.width = recW;
    stampCacheCanvas.height = recH;
    const stampCacheCtx = stampCacheCanvas.getContext('2d');
    const refreshStampCache = () => {
      stampCacheCtx.clearRect(0, 0, recW, recH);
      drawWatermarkLayer(stampCacheCtx, recW, recH);
    };
    refreshStampCache();

    isRecording = true;
    recordedChunks = [];
    recSeconds = 0;
    const recText = document.getElementById('rec-timer-text');
    if (recText) recText.textContent = '00:00';
    updateRecordingUI(true);

    const drawLoop = () => {
      if (!isRecording) return;
      const curVw = liveVideo.videoWidth || vw;
      const curVh = liveVideo.videoHeight || vh;
      const { sx, sy, cropW, cropH } = computeVideoCropRect(curVw, curVh, recW, recH);

      recCtx.save();
      if (!hwEVSupported && proEV !== 0) {
        const brightness = Math.max(0.4, Math.min(1.9, 1 + proEV * 0.25));
        recCtx.filter = `brightness(${brightness.toFixed(2)})`;
      }
      if (facingMode === 'user') {
        recCtx.translate(recW, 0);
        recCtx.scale(-1, 1);
      }
      recCtx.drawImage(liveVideo, sx, sy, cropW, cropH, 0, 0, recW, recH);
      recCtx.restore();

      // Fast GPU-to-GPU blit of cached stamp
      recCtx.drawImage(stampCacheCanvas, 0, 0);
      recAnimId = requestAnimationFrame(drawLoop);
    };
    drawLoop();

    const canvasStream = recCanvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (audioStream) {
      audioStream.getAudioTracks().forEach((t) => tracks.push(t));
    }
    const combinedStream = new MediaStream(tracks);

    // Prefer hardware-accelerated H.264 / VP8 over CPU-heavy VP9 on mobile
    const mimeCandidates = [
      'video/webm;codecs=h264,opus',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/webm;codecs=vp9,opus'
    ];
    let selectedMime = '';
    for (const mime of mimeCandidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }
    recordedExt = selectedMime.includes('mp4') ? 'mp4' : 'webm';

    try {
      mediaRecorder = selectedMime
        ? new MediaRecorder(combinedStream, { mimeType: selectedMime, videoBitsPerSecond: 3500000 })
        : new MediaRecorder(combinedStream);
    } catch (err) {
      isRecording = false;
      updateRecordingUI(false);
      if (recAnimId) cancelAnimationFrame(recAnimId);
      if (cameraError) {
        cameraError.textContent = `Gagal memulai perekaman video: ${err.message}`;
        cameraError.classList.remove('hidden');
      }
      return;
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recordedChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      const blob = new Blob(recordedChunks, { type: selectedMime || 'video/webm' });
      if (recordedBlobUrl) URL.revokeObjectURL(recordedBlobUrl);
      recordedBlobUrl = URL.createObjectURL(blob);
      const player = document.getElementById('recorded-video-player');
      if (player) {
        player.src = recordedBlobUrl;
      }
      if (videoPreviewWrap) videoPreviewWrap.classList.remove('hidden');
    };

    mediaRecorder.start(500);
    recTimerId = setInterval(() => {
      recSeconds++;
      const mm = String(Math.floor(recSeconds / 60)).padStart(2, '0');
      const ss = String(recSeconds % 60).padStart(2, '0');
      if (recText) recText.textContent = `${mm}:${ss}`;
      refreshStampCache();
    }, 1000);
  }

  function stopVideoRecording() {
    isRecording = false;
    if (recAnimId) {
      cancelAnimationFrame(recAnimId);
      recAnimId = null;
    }
    if (recTimerId) {
      clearInterval(recTimerId);
      recTimerId = null;
    }
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    updateRecordingUI(false);
  }

  function downloadVideo() {
    if (!recordedBlobUrl) return;
    const { pasien } = getElements();
    const cleanName = ((pasien.value || 'Pasien').trim()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const a = document.createElement('a');
    a.href = recordedBlobUrl;
    a.download = `DULUR-KESWA_VIDEO_${cleanName}_${ts}.${recordedExt}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function discardVideo() {
    const { videoPreviewWrap } = getElements();
    const player = document.getElementById('recorded-video-player');
    if (player) {
      player.pause();
      player.removeAttribute('src');
    }
    if (recordedBlobUrl) {
      URL.revokeObjectURL(recordedBlobUrl);
      recordedBlobUrl = null;
    }
    if (videoPreviewWrap) videoPreviewWrap.classList.add('hidden');
  }

  function setCaptureMode(mode) {
    if (isRecording) stopVideoRecording();
    captureMode = mode;
    const btnPhoto = document.getElementById('btn-mode-photo');
    const btnVideo = document.getElementById('btn-mode-video');
    const audioWrap = document.getElementById('audio-visualizer-wrap');

    if (mode === 'video') {
      if (btnPhoto) btnPhoto.className = 'px-4 py-1 rounded-full text-[11px] font-extrabold text-white/80 hover:text-white transition';
      if (btnVideo) btnVideo.className = 'px-4 py-1 rounded-full text-[11px] font-extrabold bg-rose-600 text-white transition';
      if (audioWrap) audioWrap.classList.remove('hidden');
      startAudioMonitor();
    } else {
      if (btnPhoto) btnPhoto.className = 'px-4 py-1 rounded-full text-[11px] font-extrabold bg-white text-slate-900 transition';
      if (btnVideo) btnVideo.className = 'px-4 py-1 rounded-full text-[11px] font-extrabold text-white/80 hover:text-white transition';
      if (audioWrap) audioWrap.classList.add('hidden');
      stopAudioMonitor();
    }
    updateRecordingUI(false);
  }

  function snapLivePhoto() {
    if (captureMode === 'video') {
      if (isRecording) {
        stopVideoRecording();
      } else {
        startVideoRecording();
      }
      return;
    }

    if (timerCountdownId) return; // Prevent double trigger during countdown

    if (proTimer <= 0 || !liveCameraActive) {
      executeCaptureFrame();
      return;
    }

    const overlay = document.getElementById('slr-timer-overlay');
    const countEl = document.getElementById('slr-timer-count');
    let remaining = proTimer;
    if (countEl) countEl.textContent = remaining;
    if (overlay) overlay.classList.remove('hidden');

    timerCountdownId = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(timerCountdownId);
        timerCountdownId = null;
        if (overlay) overlay.classList.add('hidden');
        executeCaptureFrame();
      } else if (countEl) {
        countEl.textContent = remaining;
      }
    }, 1000);
  }

  function scheduleRenderWatermark() {
    if (renderWatermarkRafId) return;
    renderWatermarkRafId = requestAnimationFrame(() => {
      renderWatermarkRafId = null;
      renderWatermark();
    });
  }

  function scheduleSavePreferences() {
    if (savePrefTimer) clearTimeout(savePrefTimer);
    savePrefTimer = setTimeout(() => {
      savePrefTimer = null;
      savePreferences();
    }, 250);
  }

  function clearPhoto() {
    rawImage = null;
    if (galleryImageObjectUrl) {
      URL.revokeObjectURL(galleryImageObjectUrl);
      galleryImageObjectUrl = null;
    }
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

    // Mode Foto / Video & Video Preview listeners
    const btnModePhoto = document.getElementById('btn-mode-photo');
    const btnModeVideo = document.getElementById('btn-mode-video');
    const btnDiscardVideo = document.getElementById('btn-discard-video');
    const btnDownloadVideo = document.getElementById('btn-download-video');
    const audioSourceSelect = document.getElementById('cam-audio-source');

    if (btnModePhoto) btnModePhoto.addEventListener('click', () => setCaptureMode('photo'));
    if (btnModeVideo) btnModeVideo.addEventListener('click', () => setCaptureMode('video'));
    if (btnDiscardVideo) btnDiscardVideo.addEventListener('click', discardVideo);
    if (btnDownloadVideo) btnDownloadVideo.addEventListener('click', downloadVideo);
    if (audioSourceSelect) {
      audioSourceSelect.addEventListener('change', () => {
        if (captureMode === 'video') startAudioMonitor();
      });
    }
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', populateAudioDevices);
    }

    // EIS Anti-Shake toggle (Off -> Stabil -> Ultra Stabil)
    const btnToggleEis = document.getElementById('btn-toggle-eis');
    const eisLabel = document.getElementById('btn-eis-label');
    if (btnToggleEis) {
      const eisModes = ['off', 'stabil', 'ultra'];
      const eisTexts = { off: 'EIS', stabil: 'Stabil', ultra: 'Ultra' };
      btnToggleEis.addEventListener('click', () => {
        const idx = eisModes.indexOf(eisMode);
        eisMode = eisModes[(idx + 1) % eisModes.length];
        if (eisLabel) eisLabel.textContent = eisTexts[eisMode];
        btnToggleEis.classList.toggle('text-emerald-300', eisMode === 'stabil');
        btnToggleEis.classList.toggle('border-emerald-400', eisMode === 'stabil');
        btnToggleEis.classList.toggle('text-cyan-300', eisMode === 'ultra');
        btnToggleEis.classList.toggle('border-cyan-400', eisMode === 'ultra');
        if (eisMode === 'off') {
          eisOffsetX = 0;
          eisOffsetY = 0;
        }
        applyVideoTransformAndFilter();
      });
    }

    // Gyro/Accelerometer listeners for Ultra-Steady EIS & Auto-Rotation
    window.addEventListener('devicemotion', (e) => {
      // Gravity-based auto-rotation fallback (when OS auto-rotate is locked)
      if (getOrientationMode() === 'auto' && !isViewportLandscape() && e.accelerationIncludingGravity) {
        const ax = Math.abs(e.accelerationIncludingGravity.x || 0);
        const ay = Math.abs(e.accelerationIncludingGravity.y || 0);
        if (ax > 6.5 && ay < 4.5 && detectedPhoneOrientation !== 'landscape') {
          detectedPhoneOrientation = 'landscape';
          applyCameraFrameLayout();
        } else if (ay > 6.5 && ax < 4.5 && detectedPhoneOrientation !== 'portrait') {
          detectedPhoneOrientation = 'portrait';
          applyCameraFrameLayout();
        }
      }

      if (eisMode === 'off') return;
      const rot = e.rotationRate;
      const acc = e.acceleration;
      let gx = 0;
      let gy = 0;
      if (rot && (typeof rot.alpha === 'number' || typeof rot.beta === 'number')) {
        gx = (rot.gamma || 0) * 0.015;
        gy = (rot.beta || 0) * 0.015;
      } else if (acc && typeof acc.x === 'number') {
        gx = (acc.x || 0) * 0.08;
        gy = (acc.y || 0) * 0.08;
      }
      const gain = eisMode === 'ultra' ? 0.85 : 0.55;
      eisOffsetX = Math.max(-1, Math.min(1, eisOffsetX * 0.72 - gx * gain));
      eisOffsetY = Math.max(-1, Math.min(1, eisOffsetY * 0.72 - gy * gain));
      applyVideoTransformAndFilter();
    });

    window.addEventListener('deviceorientation', (e) => {
      if (getOrientationMode() !== 'auto') return;
      if (typeof e.gamma !== 'number' || typeof e.beta !== 'number') return;
      const absG = Math.abs(e.gamma);
      const absB = Math.abs(e.beta);
      let next = detectedPhoneOrientation;
      if (absG > 45 && absB < 45) {
        next = 'landscape';
      } else if (absG < 32 && absB > 45) {
        next = 'portrait';
      }
      if (next !== detectedPhoneOrientation) {
        detectedPhoneOrientation = next;
        applyCameraFrameLayout();
      }
    });

    // Pro SLR Controls listeners
    const btnTogglePro = document.getElementById('btn-toggle-pro');
    const proBar = document.getElementById('slr-pro-bar');
    if (btnTogglePro && proBar) {
      btnTogglePro.addEventListener('click', () => {
        proBar.classList.toggle('hidden');
        btnTogglePro.classList.toggle('bg-amber-400', !proBar.classList.contains('hidden'));
        btnTogglePro.classList.toggle('text-slate-950', !proBar.classList.contains('hidden'));
        btnTogglePro.classList.toggle('text-amber-300', proBar.classList.contains('hidden'));
      });
    }

    const btnToggleGrid = document.getElementById('btn-toggle-grid');
    const gridOverlay = document.getElementById('slr-grid-overlay');
    if (btnToggleGrid && gridOverlay) {
      btnToggleGrid.addEventListener('click', () => {
        gridOn = !gridOn;
        gridOverlay.classList.toggle('hidden', !gridOn);
        btnToggleGrid.classList.toggle('text-teal-300', gridOn);
        btnToggleGrid.classList.toggle('border-teal-400', gridOn);
      });
    }

    const btnToggleTorch = document.getElementById('btn-toggle-torch');
    if (btnToggleTorch) {
      btnToggleTorch.addEventListener('click', async () => {
        torchOn = !torchOn;
        btnToggleTorch.classList.toggle('text-amber-300', torchOn);
        btnToggleTorch.classList.toggle('border-amber-400', torchOn);
        await applyProConstraints();
      });
    }

    const zoomSlider = document.getElementById('pro-zoom-slider');
    const zoomLabel = document.getElementById('pro-zoom-label');
    if (zoomSlider) {
      zoomSlider.addEventListener('input', () => {
        proZoom = parseFloat(zoomSlider.value) || 1;
        if (zoomLabel) zoomLabel.textContent = `${proZoom.toFixed(1)}x`;
        applyProConstraints();
      });
    }

    const evSlider = document.getElementById('pro-ev-slider');
    const evLabel = document.getElementById('pro-ev-label');
    if (evSlider) {
      evSlider.addEventListener('input', () => {
        proEV = parseFloat(evSlider.value) || 0;
        if (evLabel) evLabel.textContent = `${proEV > 0 ? '+' : ''}${proEV.toFixed(1)}`;
        applyProConstraints();
      });
    }

    const btnProTimer = document.getElementById('btn-pro-timer');
    const timerLabel = document.getElementById('pro-timer-label');
    if (btnProTimer) {
      const timerSteps = [0, 3, 5, 10];
      btnProTimer.addEventListener('click', () => {
        const idx = timerSteps.indexOf(proTimer);
        proTimer = timerSteps[(idx + 1) % timerSteps.length];
        if (timerLabel) timerLabel.textContent = proTimer === 0 ? 'Off' : `${proTimer}s`;
      });
    }

    const camResSelect = document.getElementById('cam-resolution');
    const btnProRes = document.getElementById('btn-pro-res');
    if (btnProRes && camResSelect) {
      const resKeys = ['hd', 'fhd', 'qhd', 'uhd'];
      btnProRes.addEventListener('click', () => {
        const idx = resKeys.indexOf(camResSelect.value);
        camResSelect.value = resKeys[(idx + 1) % resKeys.length];
        updateCameraBadges();
        if (liveCameraActive) startLiveCamera();
        renderWatermark();
      });
    }
    if (camResSelect) {
      camResSelect.addEventListener('change', () => {
        updateCameraBadges();
        if (liveCameraActive) startLiveCamera();
        renderWatermark();
      });
    }

    const camOrientSelect = document.getElementById('cam-orientation');
    const btnCycleOrient = document.getElementById('btn-cycle-orientation');
    if (btnCycleOrient && camOrientSelect) {
      const orientKeys = ['auto', 'portrait', 'landscape', 'portrait-full', 'landscape-full'];
      btnCycleOrient.addEventListener('click', () => {
        const idx = orientKeys.indexOf(camOrientSelect.value);
        camOrientSelect.value = orientKeys[(idx + 1) % orientKeys.length];
        applyCameraFrameLayout();
        if (liveCameraActive) startLiveCamera();
      });
    }
    if (camOrientSelect) {
      camOrientSelect.addEventListener('change', () => {
        applyCameraFrameLayout();
        if (liveCameraActive) startLiveCamera();
      });
    }

    const onViewportRotate = () => {
      detectedPhoneOrientation = isViewportLandscape() ? 'landscape' : 'portrait';
      applyCameraFrameLayout();
      if (getOrientationMode() === 'auto' && liveCameraActive) {
        startLiveCamera();
      }
    };
    window.addEventListener('resize', applyCameraFrameLayout);
    window.addEventListener('orientationchange', () => setTimeout(onViewportRotate, 180));
    if (screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', () => setTimeout(onViewportRotate, 150));
    }

    // Stamp Settings Modal listeners
    const stampModal = document.getElementById('stamp-settings-modal');
    const openStamp = () => stampModal && stampModal.classList.remove('hidden');
    const closeStamp = () => stampModal && stampModal.classList.add('hidden');
    ['btn-open-stamp-settings', 'btn-preview-stamp-settings', 'btn-form-stamp-settings', 'btn-gallery-video-stamp-settings'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openStamp);
    });

    const btnCloseGalVid = document.getElementById('btn-close-gallery-video');
    const btnProcessGalVid = document.getElementById('btn-process-gallery-video');
    const btnCancelGalVid = document.getElementById('btn-cancel-gallery-video');
    if (btnCloseGalVid) btnCloseGalVid.addEventListener('click', closeGalleryVideoEditor);
    if (btnProcessGalVid) btnProcessGalVid.addEventListener('click', processGalleryVideoStamp);
    if (btnCancelGalVid) {
      btnCancelGalVid.addEventListener('click', () => {
        if (galleryVideoCancelFn) galleryVideoCancelFn();
      });
    }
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

    const prefControlIds = [
      'instansi',
      'judul-kegiatan',
      'petugas',
      'cam-orientation',
      'cam-resolution',
      'wm-template',
      'wm-font-scale',
      'wm-show-brand',
      'wm-show-instansi',
      'wm-show-title',
      'wm-show-petugas',
      'wm-show-patient',
      'wm-show-time',
      'wm-show-coords',
      'wm-show-map',
      'wm-show-address',
      'wm-show-status',
      'wm-show-validity',
      'wm-show-qr',
      'wm-show-compass',
      'wm-show-logo',
      'wm-logo-position',
      'wm-logo-scale',
      'wm-map-style',
      'wm-map-scale',
      'wm-qr-scale',
      'wm-position',
      'wm-opacity'
    ];

    function savePreferences() {
      if (isRestoringPrefs) return;
      try {
        const data = {};
        prefControlIds.forEach((id) => {
          const el = document.getElementById(id);
          if (!el) return;
          data[id] = el.type === 'checkbox' ? el.checked : el.value;
        });
        localStorage.setItem(PREFS_KEY, JSON.stringify(data));
      } catch (_) {}
    }

    function loadPreferences() {
      isRestoringPrefs = true;
      try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          prefControlIds.forEach((id) => {
            const el = document.getElementById(id);
            if (!el || typeof data[id] === 'undefined') return;
            if (el.type === 'checkbox') {
              el.checked = Boolean(data[id]);
            } else {
              el.value = String(data[id]);
            }
          });
        }
        const savedLogo = localStorage.getItem(LOGO_PREFS_KEY);
        if (savedLogo) {
          const parsed = JSON.parse(savedLogo);
          if (parsed && parsed.dataUrl) {
            const img = new Image();
            img.onload = () => {
              customLogoImage = img;
              const { logoStatus, btnResetLogo } = getElements();
              if (logoStatus) logoStatus.textContent = `Custom: ${parsed.name || 'Tersimpan'}`;
              if (btnResetLogo) btnResetLogo.classList.remove('hidden');
              renderWatermark();
            };
            img.src = parsed.dataUrl;
          }
        }
      } catch (_) {}
      isRestoringPrefs = false;
    }

    function applyPreset(presetName) {
      const presets = {
        standard: {
          'wm-font-scale': '1',
          'wm-opacity': '0.74',
          'wm-show-brand': true,
          'wm-show-instansi': true,
          'wm-show-title': true,
          'wm-show-petugas': true,
          'wm-show-patient': true,
          'wm-show-time': true,
          'wm-show-coords': true,
          'wm-show-address': true,
          'wm-show-status': false,
          'wm-show-map': true,
          'wm-show-logo': true,
          'wm-show-validity': true,
          'wm-show-qr': true,
          'wm-show-compass': false
        },
        minimal: {
          'wm-font-scale': '0.9',
          'wm-opacity': '0.50',
          'wm-show-brand': false,
          'wm-show-instansi': true,
          'wm-show-title': false,
          'wm-show-petugas': false,
          'wm-show-patient': true,
          'wm-show-time': true,
          'wm-show-coords': true,
          'wm-show-address': true,
          'wm-show-status': false,
          'wm-show-map': false,
          'wm-show-logo': true,
          'wm-show-validity': false,
          'wm-show-qr': false,
          'wm-show-compass': false
        },
        audit: {
          'wm-font-scale': '1',
          'wm-opacity': '0.90',
          'wm-show-brand': true,
          'wm-show-instansi': true,
          'wm-show-title': true,
          'wm-show-petugas': true,
          'wm-show-patient': true,
          'wm-show-time': true,
          'wm-show-coords': true,
          'wm-show-address': true,
          'wm-show-status': true,
          'wm-show-map': true,
          'wm-show-logo': true,
          'wm-show-validity': true,
          'wm-show-qr': true,
          'wm-show-compass': true
        }
      };
      const cfg = presets[presetName];
      if (!cfg) return;
      Object.entries(cfg).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === 'checkbox') el.checked = val;
        else el.value = val;
      });
      savePreferences();
      renderWatermark();
    }

    const btnPresetStd = document.getElementById('btn-preset-standard');
    const btnPresetMin = document.getElementById('btn-preset-minimal');
    const btnPresetAudit = document.getElementById('btn-preset-audit');
    if (btnPresetStd) btnPresetStd.addEventListener('click', () => applyPreset('standard'));
    if (btnPresetMin) btnPresetMin.addEventListener('click', () => applyPreset('minimal'));
    if (btnPresetAudit) btnPresetAudit.addEventListener('click', () => applyPreset('audit'));

    function syncTemplateCardsUI() {
      const tplInput = document.getElementById('wm-template');
      const activeVal = tplInput ? tplInput.value : 'classic';
      document.querySelectorAll('.wm-template-card').forEach((card) => {
        const isActive = card.dataset.template === activeVal;
        card.classList.toggle('border-2', isActive);
        card.classList.toggle('border-tosca-600', isActive);
        card.classList.toggle('ring-2', isActive);
        card.classList.toggle('ring-teal-400/50', isActive);
        card.classList.toggle('border', !isActive);
        card.classList.toggle('border-slate-200', !isActive);
      });
    }

    document.querySelectorAll('.wm-template-card').forEach((card) => {
      card.addEventListener('click', () => {
        const tplInput = document.getElementById('wm-template');
        if (tplInput) {
          tplInput.value = card.dataset.template || 'classic';
        }
        syncTemplateCardsUI();
        savePreferences();
        renderWatermark();
      });
    });

    // Compass heading tracking (iOS webkitCompassHeading & Android deviceorientationabsolute)
    let lastCompassRenderAt = 0;
    const onCompassEvent = (e) => {
      let heading = null;
      if (typeof e.webkitCompassHeading === 'number') {
        heading = e.webkitCompassHeading;
      } else if (e.absolute === true && typeof e.alpha === 'number') {
        heading = (360 - e.alpha) % 360;
      }
      if (heading !== null && !Number.isNaN(heading)) {
        const prev = compassHeading;
        compassHeading = heading;
        const now = Date.now();
        if ((prev === null || Math.abs(prev - heading) >= 5) && now - lastCompassRenderAt >= 300) {
          const { showCompass } = getElements();
          if (showCompass && showCompass.checked) {
            lastCompassRenderAt = now;
            renderLiveOverlay();
          }
        }
      }
    };
    window.addEventListener('deviceorientationabsolute', onCompassEvent);
    window.addEventListener('deviceorientation', onCompassEvent);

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
      'wm-show-brand',
      'wm-show-instansi',
      'wm-show-title',
      'wm-show-petugas',
      'wm-show-patient',
      'wm-show-time',
      'wm-show-coords',
      'wm-show-map',
      'wm-show-address',
      'wm-show-status',
      'wm-show-validity',
      'wm-show-qr',
      'wm-show-compass',
      'wm-show-logo',
      'wm-logo-position',
      'wm-logo-scale',
      'wm-map-style',
      'wm-map-scale',
      'wm-qr-scale',
      'wm-position',
      'wm-opacity'
    ];
    liveIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          scheduleRenderWatermark();
          scheduleSavePreferences();
        });
        el.addEventListener('change', () => {
          scheduleRenderWatermark();
          savePreferences();
        });
      }
    });

    ['cam-orientation', 'cam-resolution'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', savePreferences);
    });
    const btnCycleOrientSave = document.getElementById('btn-cycle-orientation');
    const btnProResSave = document.getElementById('btn-pro-res');
    if (btnCycleOrientSave) btnCycleOrientSave.addEventListener('click', savePreferences);
    if (btnProResSave) btnProResSave.addEventListener('click', savePreferences);

    document.querySelectorAll('input[name="kepatuhanObat"], input[name="kondisiPasien"]').forEach((radio) => {
      radio.addEventListener('change', renderWatermark);
    });

    loadPreferences();
    syncTemplateCardsUI();
    detectedPhoneOrientation = isViewportLandscape() ? 'landscape' : 'portrait';
    populateAudioDevices();
    applyCameraFrameLayout();
    updateCameraBadges();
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
