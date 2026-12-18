/**
 * Modul Manajemen Pengguna, Log Aktivitas & Pemeliharaan Sistem
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const UserManagementModule = {
  logFilterAction: "all",
  logSearchTerm: "",
  isSubmitting: false,

  init() {
    const logFilterSelect = document.getElementById("log-filter-action");
    if (logFilterSelect) {
      logFilterSelect.addEventListener("change", e => {
        this.logFilterAction = e.target.value;
        this.renderLogs();
      });
    }

    const logSearchInput = document.getElementById("log-search-input");
    if (logSearchInput) {
      logSearchInput.addEventListener("input", e => {
        this.logSearchTerm = e.target.value.toLowerCase();
        this.renderLogs();
      });
    }
  },

  render() {
    if (!Auth.isAdmin()) return;
    this.renderUsers();
    this.renderLogs();
  },

  renderUsers() {
    const users = db.getAll("users");
    const tbody = document.getElementById("users-table-body");
    if (!tbody) return;

    let html = "";
    users.forEach((u, idx) => {
      const isAdmin = ["admin", "administrator"].includes(String(u.role || "").trim().toLowerCase());
      const isActive = u.is_active !== false;
      html += `
        <tr style="${isActive ? "" : "opacity: 0.55;"}">
          <td class="text-center font-mono text-muted">${idx + 1}</td>
          <td>
            <div class="fw-semibold text-dark">${UI.escapeHtml(u.nama)}</div>
            <small class="text-muted">${UI.escapeHtml(u.email || "-")} ${isActive ? "" : "• (Nonaktif)"}</small>
          </td>
          <td><span class="badge-code font-bold">${UI.escapeHtml(u.username)}</span></td>
          <td>
            <span class="badge ${isAdmin ? "badge-primary" : "badge-secondary"}">
              ${UI.escapeHtml(u.role)}
            </span>
          </td>
          <td>${UI.escapeHtml(u.jabatan || "-")}</td>
          <td>
            <div class="action-btn-group">
              <button type="button" class="btn-icon btn-icon-warning" title="Edit Pengguna" onclick="UserManagementModule.openEditModal(${Number(u.id)})">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              </button>
              ${u.username !== "admin" && isActive ? `
                <button type="button" class="btn-icon btn-icon-danger" title="Nonaktifkan Pengguna" onclick="UserManagementModule.deactivateUser(${Number(u.id)})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              ` : ""}
            </div>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
  },

  openAddModal() {
    if (!Auth.isAdmin()) return;
    document.getElementById("user-modal-title").innerText = "Tambah Profil Pengguna Baru";
    document.getElementById("form-user-id").value = "";
    document.getElementById("form-user-nama").value = "";
    document.getElementById("form-user-username").value = "";
    document.getElementById("form-user-role").value = "Viewer";
    document.getElementById("form-user-email").value = "";
    document.getElementById("form-user-jabatan").value = "";
    UI.openModal("form-user-modal");
  },

  openEditModal(id) {
    if (!Auth.isAdmin()) return;
    const user = db.getById("users", id);
    if (!user) return;

    document.getElementById("user-modal-title").innerText = `Edit Data Pengguna: ${user.nama}`;
    document.getElementById("form-user-id").value = user.id;
    document.getElementById("form-user-nama").value = user.nama;
    document.getElementById("form-user-username").value = user.username;
    document.getElementById("form-user-role").value = user.role;
    document.getElementById("form-user-email").value = user.email || "";
    document.getElementById("form-user-jabatan").value = user.jabatan || "";
    UI.openModal("form-user-modal");
  },

  async saveUser(e) {
    if (e) e.preventDefault();
    if (this.isSubmitting || !Auth.isAdmin()) return;

    const id = document.getElementById("form-user-id").value;
    const nama = document.getElementById("form-user-nama").value.trim();
    const username = document.getElementById("form-user-username").value.trim().toLowerCase();
    const role = document.getElementById("form-user-role").value;
    const email = document.getElementById("form-user-email").value.trim().toLowerCase();
    const jabatan = document.getElementById("form-user-jabatan").value.trim();

    if (!nama || !username || !email) {
      UI.showToast("Peringatan", "Nama lengkap, Username, dan Email wajib diisi!", "warning");
      return;
    }

    const users = db.getAll("users");
    const duplicate = users.find(u => u.username === username && Number(u.id) !== Number(id));
    if (duplicate) {
      UI.showToast("Peringatan", `Username '${username}' sudah digunakan oleh pengguna lain!`, "warning");
      return;
    }

    const submitBtn = document.querySelector("#form-user button[type='submit']");
    const currentAdmin = Auth.getCurrentUser();
    this.isSubmitting = true;
    UI.setButtonLoading(submitBtn, true, "Menyimpan...");

    try {
      if (id) {
        await db.update("users", id, { nama, username, role, email, jabatan });
        try {
          await db.logActivity(currentAdmin.id, currentAdmin.nama, "UPDATE_USER", `Memperbarui profil pengguna ${nama} (${username}) [${role}]`);
        } catch (logErr) {
          console.warn("Log update user gagal:", logErr.message);
        }
        UI.showToast("Pengguna Diperbarui", `Data pengguna ${nama} berhasil disimpan.`, "success");
      } else {
        await db.insert("users", { nama, username, role, email, jabatan, is_active: true });
        try {
          await db.logActivity(currentAdmin.id, currentAdmin.nama, "TAMBAH_USER", `Menambahkan profil pengguna baru ${nama} (${username}) dengan role ${role}`);
        } catch (logErr) {
          console.warn("Log tambah user gagal:", logErr.message);
        }
        UI.showToast(
          "Profil Dibuat",
          `Profil ${nama} tersimpan. Jalankan provisioning Supabase Auth / undangan user agar akun dapat login.`,
          "info",
          6500
        );
      }

      UI.closeModal("form-user-modal");
      this.renderUsers();
    } catch (err) {
      UI.showToast("Gagal Menyimpan Pengguna", err.message, "danger");
    } finally {
      this.isSubmitting = false;
      UI.setButtonLoading(submitBtn, false);
    }
  },

  deactivateUser(id) {
    if (!Auth.isAdmin()) return;
    const user = db.getById("users", id);
    if (!user) return;

    if (user.username === "admin") {
      UI.showToast("Gagal", "Akun super administrator utama tidak dapat dinonaktifkan!", "danger");
      return;
    }

    UI.showConfirmModal({
      title: "Nonaktifkan Pengguna",
      messageHtml: `Nonaktifkan akun <strong>${UI.escapeHtml(user.nama)} (${UI.escapeHtml(user.username)})</strong>?`,
      confirmText: "Ya, Nonaktifkan",
      type: "danger",
      onConfirm: async () => {
        const currentAdmin = Auth.getCurrentUser();
        try {
          await db.update("users", id, { is_active: false });
          try {
            await db.logActivity(currentAdmin.id, currentAdmin.nama, "HAPUS_USER", `Menonaktifkan akun pengguna ${user.nama} (${user.username})`);
          } catch (logErr) {
            console.warn("Log nonaktif user gagal:", logErr.message);
          }
          UI.showToast("Akun Dinonaktifkan", `Pengguna ${user.nama} telah dinonaktifkan.`, "info");
          this.renderUsers();
        } catch (err) {
          UI.showToast("Gagal Menonaktifkan Pengguna", err.message, "danger");
        }
      }
    });
  },

  renderLogs() {
    let logs = db.getAll("log_aktivitas").slice();
    const tbody = document.getElementById("logs-table-body");
    const countEl = document.getElementById("logs-total-count");

    if (this.logFilterAction !== "all") {
      logs = logs.filter(l => l.aksi === this.logFilterAction);
    }

    if (this.logSearchTerm) {
      logs = logs.filter(l =>
        (l.rincian && l.rincian.toLowerCase().includes(this.logSearchTerm)) ||
        (l.nama_user && l.nama_user.toLowerCase().includes(this.logSearchTerm)) ||
        (l.aksi && l.aksi.toLowerCase().includes(this.logSearchTerm))
      );
    }

    logs.sort((a, b) => new Date(b.waktu) - new Date(a.waktu));

    if (countEl) countEl.innerText = `${logs.length} Log Aktivitas`;
    if (!tbody) return;

    if (logs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">Tidak ada log aktivitas yang cocok.</td></tr>`;
      return;
    }

    let html = "";
    logs.forEach((log, idx) => {
      let badgeClass = "badge-secondary";
      if (log.aksi.includes("MASUK") || log.aksi.includes("OPNAME")) badgeClass = "badge-success";
      else if (log.aksi.includes("KELUAR") || log.aksi.includes("RETUR")) badgeClass = "badge-warning";
      else if (log.aksi.includes("HAPUS")) badgeClass = "badge-danger";
      else if (log.aksi.includes("LOGIN") || log.aksi.includes("LOGOUT")) badgeClass = "badge-info";

      html += `
        <tr>
          <td class="text-muted font-mono">${idx + 1}</td>
          <td><span class="text-nowrap font-medium">${UI.formatTanggalLengkap(log.waktu)}</span></td>
          <td><span class="font-semibold text-dark">👤 ${UI.escapeHtml(log.nama_user)}</span></td>
          <td><span class="badge ${badgeClass}">${UI.escapeHtml(log.aksi)}</span></td>
          <td><span class="text-secondary">${UI.escapeHtml(log.rincian)}</span></td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
  },

  async backupDatabase() {
    try {
      const jsonStr = await db.exportDatabaseJSON();
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const filename = `Backup_DB_THN_${UI.getLocalDateISO()}.json`;

      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      UI.showToast("Cadangan Berhasil", `File backup ${filename} (tanpa kredensial user) berhasil diunduh.`, "success");
    } catch (err) {
      UI.showToast("Gagal Membuat Cadangan", err.message, "danger");
    }
  },

  resetDatabase() {
    UI.showConfirmModal({
      title: "Muat Ulang Data Supabase",
      message: "Muat ulang aplikasi untuk mengambil kembali data terkini dari Supabase?",
      confirmText: "Muat Ulang",
      type: "danger",
      onConfirm: async () => {
        try {
          await db.resetDatabase();
          UI.showToast("Database Dimuat Ulang", "Data terbaru berhasil dimuat dari Supabase.", "info");
          setTimeout(() => window.location.reload(), 1000);
        } catch (err) {
          UI.showToast("Gagal Memuat Ulang", err.message, "danger");
        }
      }
    });
  }
};
