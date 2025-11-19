// Tâm vùng Vĩnh Long
const MAP_CENTER = [10.25, 105.97];
const MAP_ZOOM = 10;

// Map chuẩn hóa tên huyện (từ dist_name gốc -> tiếng Việt)
const DISTRICT_NAME_MAP = {
  "Vung Liem": "Vũng Liêm",
  "Mang Thit": "Mang Thít",
  "Long Ho": "Long Hồ",
  "Binh Minh": "Bình Minh",
  "Tra On": "Trà Ôn",
  "Cai Nhum": "Cái Nhum",
  "Vinh Long Township": "TP. Vĩnh Long"
  // nếu sau này thấy tên lạ nữa thì bổ sung thêm ở đây
};

// Biến toàn cục
let map;
let provinceLayer;
let districtLayer;
let floodLayer;

let allFloodGeoJSON = null; // lưu toàn bộ dữ liệu ngập

let currentYear = "all";
let currentMonth = "0"; // 0 = cả năm
let currentNdwiThreshold = 0.3;

let chart; // biểu đồ Chart.js

document.addEventListener("DOMContentLoaded", () => {
  initMap();
  initChart();
  loadBaseLayers();
  loadFloodData();
  setupEvents();
});

// Hàm helper chuẩn hóa tên huyện
function formatDistrictName(rawName) {
  if (!rawName) return "Không rõ";
  return DISTRICT_NAME_MAP[rawName] || rawName;
}

// 1. Khởi tạo map Leaflet
function initMap() {
  map = L.map("map").setView(MAP_CENTER, MAP_ZOOM);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
}

// 2. Load tỉnh đồ + huyện đồ
function loadBaseLayers() {
  // Tỉnh  (đúng theo tên file bạn đang có)
  fetch("data/VL_province_geojson.geojson")
    .then((res) => res.json())
    .then((geojson) => {
      console.log("Loaded province:", geojson);
      provinceLayer = L.geoJSON(geojson, {
        style: {
          color: "#0000FF",   // xanh dương
          weight: 3,
          fillOpacity: 0,
        },
      }).addTo(map);
      map.fitBounds(provinceLayer.getBounds());
    })
    .catch((err) => console.error("Lỗi load VL_province_geojson.geojson:", err));

  // Huyện  (đúng theo tên file bạn đang có)
  fetch("data/VL_districts_geojson.geojson")
    .then((res) => res.json())
    .then((geojson) => {
      console.log("Loaded districts:", geojson);
      districtLayer = L.geoJSON(geojson, {
        style: {
          color: "#FF6600",   // cam
          weight: 1.5,
          fillOpacity: 0,
        },
      }).addTo(map);
    })
    .catch((err) => console.error("Lỗi load VL_districts_geojson.geojson:", err));
}

// 3. Load dữ liệu ngập (geojson)
function loadFloodData() {
  fetch("data/VL_flood_extent_2022_2024_geojson.geojson")
    .then((res) => res.json())
    .then((geojson) => {
      console.log("Loaded flood geojson, features:", geojson.features?.length);
      allFloodGeoJSON = geojson;
      renderFloodLayer();
      updateChart();
      updateTable();
    })
    .catch((err) =>
      console.error("Lỗi load VL_flood_extent_2022_2024_geojson.geojson:", err)
    );
}

// 4. Khởi tạo biểu đồ
function initChart() {
  const ctx = document.getElementById("floodChart").getContext("2d");
  chart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: ["2022", "2023", "2024"],
      datasets: [
        {
          label: "Diện tích ngập (ha)",
          data: [0, 0, 0],
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: true },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: "ha" },
        },
      },
    },
  });
}

// 5. Sự kiện UI
function setupEvents() {
  const yearSelect = document.getElementById("yearSelect");
  const monthSelect = document.getElementById("monthSelect");
  const ndwiSlider = document.getElementById("ndwiSlider");
  const ndwiValue = document.getElementById("ndwiValue");

  const showProvince = document.getElementById("showProvince");
  const showDistricts = document.getElementById("showDistricts");
  const showFlood = document.getElementById("showFlood");

  yearSelect.addEventListener("change", (e) => {
    currentYear = e.target.value;
    renderFloodLayer();
    updateChart();
    updateTable();
  });

  monthSelect.addEventListener("change", (e) => {
    currentMonth = e.target.value;
    renderFloodLayer();
    updateChart();
    updateTable();
  });

  ndwiSlider.addEventListener("input", (e) => {
    currentNdwiThreshold = parseFloat(e.target.value);
    ndwiValue.textContent = currentNdwiThreshold.toFixed(2);
  });

  ndwiSlider.addEventListener("change", () => {
    // Khi thả slider, áp filter lại
    renderFloodLayer();
    updateChart();
    updateTable();
  });

  showProvince.addEventListener("change", (e) => {
    if (provinceLayer) {
      if (e.target.checked) map.addLayer(provinceLayer);
      else map.removeLayer(provinceLayer);
    }
  });

  showDistricts.addEventListener("change", (e) => {
    if (districtLayer) {
      if (e.target.checked) map.addLayer(districtLayer);
      else map.removeLayer(districtLayer);
    }
  });

  showFlood.addEventListener("change", (e) => {
    if (!floodLayer) return;
    if (e.target.checked) map.addLayer(floodLayer);
    else map.removeLayer(floodLayer);
  });
}

// 6. Lấy danh sách feature sau khi áp filter năm/tháng/NDWI (chưa gộp)
function getFilteredFeatures() {
  if (!allFloodGeoJSON) return [];

  const features = allFloodGeoJSON.features || [];

  return features.filter((f) => {
    const p = f.properties || {};
    const year = String(p.year);
    const month = String(p.month);
    const ndwiMean = parseFloat(p.ndwi_mean);
    const areaHa = parseFloat(p.area_ha);

    // Bỏ polygon quá nhỏ để đỡ nhiễu (ví dụ < 0.1 ha)
    if (!isNaN(areaHa) && areaHa < 0.1) return false;

    // Lọc năm
    if (currentYear !== "all" && currentYear !== year) return false;
    // Lọc tháng
    if (currentMonth !== "0" && currentMonth !== month) return false;
    // Lọc theo NDWI trung bình
    if (!isNaN(ndwiMean) && ndwiMean < currentNdwiThreshold) return false;

    return true;
  });
}

// 6b. Gộp theo huyện–tháng–năm và tạo MultiPolygon cho mỗi huyện
function groupByDistrict(features) {
  const groups = {};

  features.forEach((f) => {
    const p = f.properties || {};
    const year = p.year;
    const month = p.month;
    const distName = formatDistrictName(p.dist_name);
    const key = `${year}_${month}_${distName}`;

    const area = parseFloat(p.area_ha || 0);
    const ndwi = parseFloat(p.ndwi_mean || 0);
    const level = parseInt(p.flood_level || 0, 10) || 0;
    const geom = f.geometry;

    if (!groups[key]) {
      groups[key] = {
        year,
        month,
        dist_name: distName,
        area_ha: 0,
        ndwi_sum: 0,
        count: 0,
        level_max: 0,
        polygons: []
      };
    }

    if (!isNaN(area)) groups[key].area_ha += area;
    if (!isNaN(ndwi)) {
      groups[key].ndwi_sum += ndwi;
      groups[key].count += 1;
    }
    groups[key].level_max = Math.max(groups[key].level_max, level);

    if (geom) {
      if (geom.type === "Polygon") {
        groups[key].polygons.push(geom.coordinates);
      } else if (geom.type === "MultiPolygon") {
        geom.coordinates.forEach((coords) => {
          groups[key].polygons.push(coords);
        });
      }
    }
  });

  return Object.values(groups).map((g) => {
    const ndwi_mean = g.count > 0 ? g.ndwi_sum / g.count : null;
    const geometry = {
      type: "MultiPolygon",
      coordinates: g.polygons,
    };

    return {
      type: "Feature",
      geometry,
      properties: {
        year: g.year,
        month: g.month,
        dist_name: g.dist_name,
        area_ha: g.area_ha,
        ndwi_mean,
        flood_level: g.level_max,
      },
    };
  });
}

// 7. Vẽ lại lớp vùng ngập (dùng dữ liệu đã gộp)
function renderFloodLayer() {
  const showFlood = document.getElementById("showFlood");

  if (floodLayer && map.hasLayer(floodLayer)) {
    map.removeLayer(floodLayer);
  }

  const filtered = getFilteredFeatures();
  const groupedFeatures = groupByDistrict(filtered);
  console.log("Grouped features count:", groupedFeatures.length);

  if (groupedFeatures.length === 0) {
    floodLayer = null;
    return;
  }

  const fc = {
    type: "FeatureCollection",
    features: groupedFeatures,
  };

  floodLayer = L.geoJSON(fc, {
    style: (feature) => styleFlood(feature),
    onEachFeature: onEachFloodFeature,
  });

  if (showFlood.checked) {
    floodLayer.addTo(map);
  }

  // Fit map theo vùng mới (nếu có)
  try {
    map.fitBounds(floodLayer.getBounds());
  } catch (e) {
    console.warn("Không fit được bounds floodLayer:", e);
  }
}

// 8. Style vùng ngập (theo năm / mức độ)
function styleFlood(feature) {
  const p = feature.properties || {};
  const year = String(p.year);
  const level = parseInt(p.flood_level || 0, 10);

  // màu theo năm
  let baseColor = "#1f77b4"; // 2022
  if (year === "2023") baseColor = "#2ca02c";
  if (year === "2024") baseColor = "#d62728";

  // độ đậm theo mức độ ngập
  let opacity = 0.3;
  if (level === 2) opacity = 0.5;
  if (level === 3) opacity = 0.7;

  return {
    color: baseColor,
    weight: 1,
    fillColor: baseColor,
    fillOpacity: opacity,
  };
}

// 9. Popup & panel info khi click
function onEachFloodFeature(feature, layer) {
  layer.on("click", () => {
    const p = feature.properties || {};
    const year = p.year;
    const month = p.month;
    const dist = formatDistrictName(p.dist_name);
    const area = parseFloat(p.area_ha || 0).toFixed(2);
    const ndwi =
      p.ndwi_mean != null ? parseFloat(p.ndwi_mean).toFixed(3) : "NA";
    const level = parseInt(p.flood_level || 0, 10);

    let levelText = "Không xác định";
    if (level === 1) levelText = "Ngập nhẹ";
    if (level === 2) levelText = "Ngập trung bình";
    if (level === 3) levelText = "Ngập nặng";

    const html = `
      <b>Năm:</b> ${year}<br/>
      <b>Tháng:</b> ${month}<br/>
      <b>Huyện:</b> ${dist}<br/>
      <b>Diện tích:</b> ${area} ha<br/>
      <b>NDWI TB:</b> ${ndwi}<br/>
      <b>Mức độ:</b> ${levelText}
    `;

    layer.bindPopup(html).openPopup();
    document.getElementById("infoContent").innerHTML = html;
  });
}

// 10. Cập nhật biểu đồ tổng diện tích theo năm (với dữ liệu đã gộp)
function updateChart() {
  if (!chart || !allFloodGeoJSON) return;

  const grouped = groupByDistrict(getFilteredFeatures());
  const totals = { "2022": 0, "2023": 0, "2024": 0 };

  grouped.forEach((f) => {
    const p = f.properties || {};
    const year = String(p.year);
    const area = parseFloat(p.area_ha || 0);
    if (!isNaN(area) && totals.hasOwnProperty(year)) {
      totals[year] += area;
    }
  });

  chart.data.datasets[0].data = [
    totals["2022"],
    totals["2023"],
    totals["2024"],
  ];
  chart.update();
}

// 11. Cập nhật bảng dữ liệu (top 100, đã gộp theo huyện)
function updateTable() {
  const tbody = document.getElementById("statsBody");
  tbody.innerHTML = "";

  const grouped = groupByDistrict(getFilteredFeatures());

  // Sắp xếp: Năm ↑, Tháng ↑, Diện tích ↓
  grouped.sort((a, b) => {
    const pa = a.properties || {};
    const pb = b.properties || {};

    if (pa.year !== pb.year) return pa.year - pb.year;
    if (pa.month !== pb.month) return pa.month - pb.month;

    const aa = parseFloat(pa.area_ha || 0);
    const ab = parseFloat(pb.area_ha || 0);
    return ab - aa;
  });

  const maxRows = Math.min(grouped.length, 100);
  for (let i = 0; i < maxRows; i++) {
    const p = grouped[i].properties || {};
    const year = p.year;
    const month = p.month;
    const dist = formatDistrictName(p.dist_name);
    const area = parseFloat(p.area_ha || 0).toFixed(2);
    const ndwi =
      p.ndwi_mean != null ? parseFloat(p.ndwi_mean).toFixed(3) : "NA";
    const level = parseInt(p.flood_level || 0, 10);

    let levelText = "Không xác định";
    if (level === 1) levelText = "Ngập nhẹ";
    if (level === 2) levelText = "Ngập trung bình";
    if (level === 3) levelText = "Ngập nặng";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${year}</td>
      <td>${month}</td>
      <td>${dist}</td>
      <td>${area}</td>
      <td>${ndwi}</td>
      <td>${levelText}</td>
    `;
    tbody.appendChild(tr);
  }
}
