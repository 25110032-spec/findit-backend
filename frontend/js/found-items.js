const API_BASE_URL = "https://findit-api-kuar.onrender.com";

let searchMap = null;
let searchMarker = null;
let searchCircle = null;
let selectedLat = null;
let selectedLng = null;

function getCurrentUserId() {
  try {
    const auth = JSON.parse(localStorage.getItem("findit_auth_user") || "null");
    if (!auth) return null;
    if (auth.user) {
      const id = auth.user.userId ?? auth.user.user_id ?? auth.user.id;
      return id !== undefined && id !== null ? Number(id) : null;
    }
    const id = auth.userId ?? auth.user_id ?? auth.id;
    return id !== undefined && id !== null ? Number(id) : null;
  } catch (_) {
    return null;
  }
}

function calcDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function setMapAreaFilter(lat, lng) {
  selectedLat = lat;
  selectedLng = lng;
  const radius = Number(document.getElementById("radiusSelect")?.value || 500);

  if (searchMap) {
    if (searchMarker) searchMap.removeLayer(searchMarker);
    if (searchCircle) searchMap.removeLayer(searchCircle);

    searchMarker = L.marker([lat, lng]).addTo(searchMap);
    searchCircle = L.circle([lat, lng], {
      radius,
      color: "#0284c7",
      fillColor: "#38bdf8",
      fillOpacity: 0.2,
    }).addTo(searchMap);

    searchMap.setView([lat, lng], radius >= 2000 ? 13 : 15);
  }

  const clearBtn = document.getElementById("clearMapFilterBtn");
  const statusEl = document.getElementById("mapFilterStatus");
  if (clearBtn) clearBtn.style.display = "inline-block";
  if (statusEl) {
    statusEl.textContent = `選択地点から半径 ${radius}m 以内の拾得物を表示中です。`;
    statusEl.style.color = "#0284c7";
  }

  loadFoundItems();
}

function clearMapAreaFilter() {
  selectedLat = null;
  selectedLng = null;

  if (searchMap) {
    if (searchMarker) {
      searchMap.removeLayer(searchMarker);
      searchMarker = null;
    }
    if (searchCircle) {
      searchMap.removeLayer(searchCircle);
      searchCircle = null;
    }
  }

  const clearBtn = document.getElementById("clearMapFilterBtn");
  const statusEl = document.getElementById("mapFilterStatus");
  if (clearBtn) clearBtn.style.display = "none";
  if (statusEl) {
    statusEl.textContent = "地図上の探したい場所をクリックすると、その周辺（半径内）の拾得物に絞り込めます。";
    statusEl.style.color = "#64748b";
  }

  loadFoundItems();
}

function initSearchMap() {
  const mapEl = document.getElementById("searchAreaMap");
  if (!mapEl || typeof L === "undefined") return;

  searchMap = L.map("searchAreaMap").setView([34.6618, 133.9181], 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(searchMap);

  searchMap.on("click", (e) => {
    setMapAreaFilter(e.latlng.lat, e.latlng.lng);
  });

  const radiusSelect = document.getElementById("radiusSelect");
  if (radiusSelect) {
    radiusSelect.addEventListener("change", () => {
      if (selectedLat !== null && selectedLng !== null) {
        setMapAreaFilter(selectedLat, selectedLng);
      }
    });
  }

  const currentLocBtn = document.getElementById("useCurrentLocBtn");
  if (currentLocBtn) {
    currentLocBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        alert("お使いのブラウザは現在地取得に対応していません。");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => setMapAreaFilter(pos.coords.latitude, pos.coords.longitude),
        () => alert("現在地を取得できませんでした。位置情報の許可を確認してください。")
      );
    });
  }

  const clearBtn = document.getElementById("clearMapFilterBtn");
  if (clearBtn) {
    clearBtn.addEventListener("click", clearMapAreaFilter);
  }
}

async function loadFoundItems() {
  const gridEl = document.getElementById("itemsGrid");
  const countEl = document.getElementById("resultsCount");

  const keyword = document.getElementById("keywordInput").value.trim();
  const category = document.getElementById("categorySelect").value;
  const location = document.getElementById("locationInput").value.trim();
  const color = document.getElementById("colorInput").value.trim();
  const loginUserId = getCurrentUserId();

  const params = new URLSearchParams({
    item_type: "FOUND",
    status: "ACTIVE",
  });

  if (keyword) params.append("keyword", keyword);
  if (category && category !== "ALL") params.append("category", category);
  if (location) params.append("location", location);
  if (color) params.append("color", color);
  if (loginUserId !== null) params.append("exclude_user_id", String(loginUserId));

  gridEl.innerHTML = '<p class="status-message">拾得物を検索しています...</p>';

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/items?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`APIエラー (${res.status})`);
    }

    const data = await res.json();
    const rawItems = data.items || [];

    let items = loginUserId !== null
      ? rawItems.filter((item) => {
          const ownerId = item.user_id ?? item.userId;
          return ownerId === undefined || ownerId === null || Number(ownerId) !== loginUserId;
        })
      : rawItems;

    if (selectedLat !== null && selectedLng !== null) {
      const maxRadius = Number(document.getElementById("radiusSelect")?.value || 500);
      items = items.filter((item) => {
        if (item.latitude === null || item.latitude === undefined || item.longitude === null || item.longitude === undefined) {
          return false;
        }
        const dist = calcDistanceMeters(selectedLat, selectedLng, Number(item.latitude), Number(item.longitude));
        return dist <= maxRadius;
      });
    }

    countEl.textContent = `検索結果：${items.length} 件`;

    if (items.length === 0) {
      gridEl.innerHTML =
        '<p class="status-message">条件に一致する他のユーザーの拾得物は見つかりませんでした。</p>';
      return;
    }

    gridEl.innerHTML = items
      .map((item) => {
        const dt = new Date(item.event_datetime).toLocaleString("ja-JP", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });

        const imgHtml = item.image_url
          ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" />`
          : `<div class="no-image-box">画像なし</div>`;

        const colorTag = item.color
          ? `<span class="tag-color">色: ${escapeHtml(item.color)}</span>`
          : "";

        const descHtml = item.description
          ? `<p class="item-desc">${escapeHtml(item.description)}</p>`
          : `<p class="item-desc">詳細メモなし</p>`;

        const targetId = item.public_id || item.item_id;
        const finderName = item.finder_name || item.user_name || "登録ユーザー";

        return `
          <article class="item-card">
            <div class="item-thumb-wrap">
              ${imgHtml}
            </div>
            <div class="item-body">
              <div class="item-tags">
                <span class="tag-category">${escapeHtml(item.category)}</span>
                ${colorTag}
              </div>
              <h2 class="item-title">${escapeHtml(item.name)}</h2>
              <p class="item-meta">👤 拾得者: <strong>${escapeHtml(finderName)}</strong></p>
              <p class="item-meta">📍 拾得場所: ${escapeHtml(item.location)}</p>
              <p class="item-meta">🕒 拾得日時: ${dt}</p>
              ${descHtml}
              <div class="item-footer">
                <span class="item-id-label">${escapeHtml(String(targetId))}</span>
                <a href="detail.html?publicId=${encodeURIComponent(targetId)}" class="btn-detail">
                  詳細・返却手続きへ
                </a>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  } catch (err) {
    console.error(err);
    countEl.textContent = "検索結果：0 件";
    gridEl.innerHTML =
      '<p class="status-message">拾得物データの取得に失敗しました。サーバーが起動しているか確認してください。</p>';
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

document.addEventListener("DOMContentLoaded", () => {
  initSearchMap();
  loadFoundItems();

  const searchForm = document.getElementById("searchForm");
  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    loadFoundItems();
  });

  const resetBtn = document.getElementById("resetBtn");
  resetBtn.addEventListener("click", () => {
    document.getElementById("keywordInput").value = "";
    document.getElementById("categorySelect").value = "ALL";
    document.getElementById("locationInput").value = "";
    document.getElementById("colorInput").value = "";
    clearMapAreaFilter();
  });
});