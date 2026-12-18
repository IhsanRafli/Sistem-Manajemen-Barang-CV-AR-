/**
 * Modul Dashboard & Statistik Inventaris
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const Dashboard = {
  MONTH_LABELS: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"],

  computeMetrics(barangList, keluarList, referenceDate = new Date()) {
    const activeInv = barangList.filter(b => b.is_active !== false && (!b.jenis || b.jenis === "INV"));
    const totalJenis = activeInv.length;
    const totalStok = activeInv.reduce((acc, curr) => acc + (Number(curr.stok) || 0), 0);
    const lowStockCount = activeInv.filter(b => Number(b.stok) <= Number(b.stok_minimum ?? 5)).length;

    const nowMY = UI.getLocalMonthYear(referenceDate.toISOString());
    const keluarBulanIni = keluarList
      .filter(item => {
        const my = UI.getLocalMonthYear(item.tanggal);
        return my && nowMY && my.month === nowMY.month && my.year === nowMY.year;
      })
      .reduce((acc, curr) => acc + (Number(curr.jumlah) || 0), 0);

    return { totalJenis, totalStok, lowStockCount, keluarBulanIni };
  },

  computeMonthlySeries(masukList, keluarList, referenceDate = new Date()) {
    const nowMY = UI.getLocalMonthYear(referenceDate.toISOString());
    const buckets = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(Date.UTC(nowMY.year, nowMY.month - offset, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      buckets.push({
        key: `${y}-${m}`,
        label: this.MONTH_LABELS[m],
        masuk: 0,
        keluar: 0
      });
    }

    const bucketMap = new Map(buckets.map(b => [b.key, b]));
    masukList.forEach(item => {
      const my = UI.getLocalMonthYear(item.tanggal);
      if (!my) return;
      const b = bucketMap.get(`${my.year}-${my.month}`);
      if (b) b.masuk += Number(item.jumlah) || 0;
    });
    keluarList.forEach(item => {
      const my = UI.getLocalMonthYear(item.tanggal);
      if (!my) return;
      const b = bucketMap.get(`${my.year}-${my.month}`);
      if (b) b.keluar += Number(item.jumlah) || 0;
    });

    return {
      months: buckets.map(b => b.label),
      masukData: buckets.map(b => b.masuk),
      keluarData: buckets.map(b => b.keluar)
    };
  },

  render() {
    this.renderMetrics();
    this.renderLowStockAlerts();
    this.renderChart();
    this.renderRecentTransactions();
  },

  renderMetrics() {
    const barangList = db.getAll("barang");
    const keluarList = db.getAll("barang_keluar");
    const { totalJenis, totalStok, lowStockCount, keluarBulanIni } = this.computeMetrics(barangList, keluarList);

    const elJenis = document.getElementById("stat-total-jenis");
    const elStok = document.getElementById("stat-total-stok");
    const elMenipis = document.getElementById("stat-stok-menipis");
    const elKeluar = document.getElementById("stat-keluar-bulan-ini");

    if (elJenis) elJenis.innerText = UI.formatAngka(totalJenis);
    if (elStok) elStok.innerText = UI.formatAngka(totalStok);
    if (elMenipis) elMenipis.innerText = UI.formatAngka(lowStockCount);
    if (elKeluar) elKeluar.innerText = UI.formatAngka(keluarBulanIni);

    const badgeLow = document.getElementById("badge-alert-stok");
    if (badgeLow) {
      if (lowStockCount > 0) {
        badgeLow.style.display = "inline-flex";
        badgeLow.innerText = `${lowStockCount} Perlu Perhatian`;
      } else {
        badgeLow.style.display = "none";
      }
    }
  },

  renderLowStockAlerts() {
    const barangList = db.getBarangWithDetails().filter(b => !b.jenis || b.jenis === "INV");
    const lowStockItems = barangList.filter(b => b.stok <= b.stok_minimum);
    const container = document.getElementById("dashboard-low-stock-list");
    if (!container) return;

    if (lowStockItems.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <div class="empty-icon text-success">✓</div>
          <div class="empty-title">Semua Stok Barang Aman</div>
          <div class="empty-subtitle">Seluruh stok barang saat ini berada di atas batas minimum persediaan.</div>
        </div>
      `;
      return;
    }

    const sortedLowItems = [...lowStockItems].sort((a, b) => a.stok - b.stok);
    const displayItems = sortedLowItems.slice(0, 8);
    const isOperator = typeof Auth !== "undefined" && Auth.isOperator();

    let html = `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Kode</th>
              <th>Nama Barang</th>
              <th>Lokasi</th>
              <th>Stok Saat Ini</th>
              <th>Batas Min.</th>
              <th>Status</th>
              ${isOperator ? "<th>Aksi</th>" : ""}
            </tr>
          </thead>
          <tbody>
    `;

    displayItems.forEach(item => {
      const isZero = item.stok === 0;
      html += `
        <tr class="${isZero ? "row-critical" : "row-warning"}">
          <td><span class="badge-code font-bold font-mono">${UI.escapeHtml(item.kode)}</span></td>
          <td>
            <div class="fw-semibold">${UI.escapeHtml(item.nama)}</div>
            <small class="text-muted">${UI.escapeHtml(item.kategori_nama)}</small>
          </td>
          <td><span class="location-tag">${UI.escapeHtml(item.lokasi || "-")}</span></td>
          <td>
            <span class="stock-num ${isZero ? "text-danger" : "text-warning"} font-bold">
              ${Number(item.stok)} ${UI.escapeHtml(item.satuan)}
            </span>
          </td>
          <td>${Number(item.stok_minimum)} ${UI.escapeHtml(item.satuan)}</td>
          <td>${UI.getStatusBadge(item.status)}</td>
          ${isOperator ? `
            <td>
              <button type="button" class="btn btn-sm btn-primary" onclick="BarangMasukModule.quickRestock(${Number(item.id)})">
                + Restok
              </button>
            </td>
          ` : ""}
        </tr>
      `;
    });

    html += `</tbody></table></div>`;

    if (lowStockItems.length > 8) {
      html += `
        <div class="p-2 text-center" style="background: #f8fafc; border-top: 1px solid var(--border-color);">
          <small class="text-muted">Menampilkan 8 dari total <strong>${lowStockItems.length}</strong> barang stok menipis/habis.</small>
          <a href="javascript:void(0)" class="ml-2 font-bold text-primary small" onclick="Navigation.switchTab('barang'); document.getElementById('barang-filter-status').value='Menipis'; BarangModule.selectedStatus='Menipis'; BarangModule.renderTable();">
            Lihat Semua di Katalog &raquo;
          </a>
        </div>
      `;
    }

    container.innerHTML = html;
  },

  renderChart() {
    const canvas = document.getElementById("monthly-traffic-chart");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();

    canvas.width = rect.width * dpr;
    canvas.height = 240 * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = 240;
    ctx.clearRect(0, 0, width, height);

    const { months, masukData, keluarData } = this.computeMonthlySeries(
      db.getAll("barang_masuk"),
      db.getAll("barang_keluar")
    );

    const maxVal = Math.max(...masukData, ...keluarData, 10);
    const padding = { top: 30, right: 30, bottom: 40, left: 45 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const gridLines = 4;
    ctx.strokeStyle = "rgba(226, 232, 240, 0.8)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px 'Plus Jakarta Sans', sans-serif";
    ctx.textAlign = "right";

    for (let i = 0; i <= gridLines; i++) {
      const yVal = Math.round((maxVal / gridLines) * i);
      const yPos = padding.top + chartHeight - (i / gridLines) * chartHeight;

      ctx.beginPath();
      ctx.moveTo(padding.left, yPos);
      ctx.lineTo(width - padding.right, yPos);
      ctx.stroke();

      ctx.fillText(yVal, padding.left - 8, yPos + 4);
    }

    const groupWidth = chartWidth / months.length;
    const barWidth = Math.min(groupWidth * 0.32, 24);

    months.forEach((month, index) => {
      const groupCenterX = padding.left + index * groupWidth + groupWidth / 2;
      const xMasuk = groupCenterX - barWidth - 3;
      const xKeluar = groupCenterX + 3;

      const hMasuk = (masukData[index] / maxVal) * chartHeight;
      const hKeluar = (keluarData[index] / maxVal) * chartHeight;

      const yMasuk = padding.top + chartHeight - hMasuk;
      const yKeluar = padding.top + chartHeight - hKeluar;

      ctx.fillStyle = "#1e3a8a";
      ctx.beginPath();
      ctx.roundRect(xMasuk, yMasuk, barWidth, hMasuk, [4, 4, 0, 0]);
      ctx.fill();

      ctx.fillStyle = "#0284c7";
      ctx.beginPath();
      ctx.roundRect(xKeluar, yKeluar, barWidth, hKeluar, [4, 4, 0, 0]);
      ctx.fill();

      ctx.fillStyle = "#475569";
      ctx.textAlign = "center";
      ctx.fillText(month, groupCenterX, height - padding.bottom + 20);
    });
  },

  renderRecentTransactions() {
    const masuk = db.getAll("barang_masuk").map(m => ({ ...m, tipe: "MASUK" }));
    const keluar = db.getAll("barang_keluar").map(k => ({ ...k, tipe: "KELUAR" }));
    const barangList = db.getAll("barang");

    const barangMap = {};
    barangList.forEach(b => { barangMap[b.id] = b; });

    const combined = [...masuk, ...keluar]
      .sort((a, b) => new Date(b.created_at || b.tanggal).getTime() - new Date(a.created_at || a.tanggal).getTime())
      .slice(0, 5);

    const container = document.getElementById("dashboard-recent-transactions");
    if (!container) return;

    if (combined.length === 0) {
      container.innerHTML = `<div class="p-4 text-center text-muted">Belum ada transaksi tercatat.</div>`;
      return;
    }

    let html = `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Waktu / Tanggal</th>
              <th>Tipe</th>
              <th>Nama Barang</th>
              <th>Jumlah</th>
              <th>Keterangan / Tujuan</th>
              <th>Nomor Dokumen</th>
            </tr>
          </thead>
          <tbody>
    `;

    combined.forEach(trx => {
      const b = barangMap[trx.barang_id] || { nama: trx.nama_barang || "Barang Tidak Diketahui", satuan: "unit" };
      const isMasuk = trx.tipe === "MASUK";
      const timePart = trx.created_at ? UI.formatTanggalLengkap(trx.created_at).split(",")[1] || "" : "";

      html += `
        <tr>
          <td>
            <div class="fw-medium">${UI.formatTanggal(trx.tanggal)}</div>
            <small class="text-muted">${UI.escapeHtml(timePart)}</small>
          </td>
          <td>
            ${isMasuk
              ? `<span class="badge badge-inbound">↓ Masuk</span>`
              : `<span class="badge badge-outbound">↑ Keluar</span>`}
          </td>
          <td class="fw-semibold">${UI.escapeHtml(b.nama)}</td>
          <td>
            <span class="fw-bold ${isMasuk ? "text-success" : "text-primary"}">
              ${isMasuk ? "+" : "-"}${Number(trx.jumlah)} ${UI.escapeHtml(b.satuan)}
            </span>
          </td>
          <td>
            ${isMasuk
              ? `<span class="text-secondary"><small>Dari:</small> ${UI.escapeHtml(trx.supplier || "-")}</span>`
              : `<span class="text-dark font-medium"><small>Ke:</small> ${UI.escapeHtml(trx.tujuan || "-")}</span>`}
          </td>
          <td>
            <span class="badge-doc">${UI.escapeHtml(isMasuk ? trx.no_dokumen : trx.no_surat_jalan)}</span>
          </td>
        </tr>
      `;
    });

    html += `</tbody></table></div>`;
    container.innerHTML = html;
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = Dashboard;
}
