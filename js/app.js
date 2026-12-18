/**
 * Inisialisasi Utama Aplikasi (App Coordinator)
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

document.addEventListener("DOMContentLoaded", async () => {
  UI.initModalShortcuts();
  UI.setBootLoading(true, "Menghubungkan ke Supabase...");

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async e => {
      e.preventDefault();
      const submitBtn = loginForm.querySelector("button[type='submit']");
      const identifier = document.getElementById("login-username").value;
      const pass = document.getElementById("login-password").value;

      UI.setButtonLoading(submitBtn, true, "Memverifikasi...");
      try {
        const user = await Auth.login(identifier, pass);
        UI.showToast("Selamat Datang", `Berhasil masuk sebagai ${user.nama}.`, "success");
        Navigation.switchTab("dashboard");
        loginForm.reset();
      } catch (err) {
        UI.showToast("Gagal Masuk", err.message, "danger");
      } finally {
        UI.setButtonLoading(submitBtn, false);
      }
    });
  }

  const switchAuthMode = mode => {
    const isRegister = mode === "register";
    const regForm = document.getElementById("register-form");
    const titleEl = document.getElementById("auth-modal-subtitle");
    const tabLoginBtn = document.getElementById("auth-tab-login");
    const tabRegBtn = document.getElementById("auth-tab-register");
    if (loginForm) loginForm.style.display = isRegister ? "none" : "";
    if (regForm) regForm.style.display = isRegister ? "" : "none";
    if (titleEl) {
      titleEl.textContent = isRegister
        ? "Pendaftaran Akun Baru Sistem Inventaris"
        : "Sistem Manajemen Stok & Pelacakan Barang";
    }
    if (tabLoginBtn) tabLoginBtn.className = `btn btn-sm ${isRegister ? "btn-outline-primary" : "btn-primary"}`;
    if (tabRegBtn) tabRegBtn.className = `btn btn-sm ${isRegister ? "btn-primary" : "btn-outline-primary"}`;
  };

  const tabLoginBtn = document.getElementById("auth-tab-login");
  const tabRegBtn = document.getElementById("auth-tab-register");
  if (tabLoginBtn) tabLoginBtn.addEventListener("click", () => switchAuthMode("login"));
  if (tabRegBtn) tabRegBtn.addEventListener("click", () => switchAuthMode("register"));

  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    registerForm.addEventListener("submit", async e => {
      e.preventDefault();
      const submitBtn = registerForm.querySelector("button[type='submit']");
      const nama = document.getElementById("register-nama").value;
      const username = document.getElementById("register-username").value;
      const email = document.getElementById("register-email").value;
      const jabatan = document.getElementById("register-jabatan").value;
      const password = document.getElementById("register-password").value;
      const passwordConfirm = document.getElementById("register-password-confirm").value;

      UI.setButtonLoading(submitBtn, true, "Mendaftarkan...");
      try {
        const result = await Auth.register({
          nama, username, email, jabatan, password, passwordConfirm
        });
        registerForm.reset();
        if (result.requiresEmailConfirmation) {
          UI.showToast(
            "Registrasi Berhasil",
            "Akun berhasil dibuat. Silakan cek email Anda untuk verifikasi lalu masuk.",
            "success",
            7000
          );
        } else {
          UI.showToast(
            "Registrasi Berhasil",
            "Akun berhasil dibuat. Silakan masuk menggunakan username dan kata sandi Anda.",
            "success"
          );
        }
        switchAuthMode("login");
      } catch (err) {
        UI.showToast("Gagal Mendaftar", err.message, "danger");
      } finally {
        UI.setButtonLoading(submitBtn, false);
      }
    });
  }

  const btnResetPass = document.getElementById("btn-forgot-password");
  if (btnResetPass) {
    btnResetPass.addEventListener("click", async () => {
      const identifier = document.getElementById("login-username").value.trim();
      if (!identifier) {
        UI.showToast("Info Reset Sandi", "Masukkan username akun Anda terlebih dahulu.", "info");
        return;
      }
      try {
        await Auth.requestPasswordReset(identifier);
        UI.showToast("Email Terkirim", "Tautan reset kata sandi telah dikirim ke email Anda.", "success", 6000);
      } catch (err) {
        UI.showToast("Gagal Reset Sandi", err.message, "danger");
      }
    });
  }

  const btnLogout = document.getElementById("btn-logout");
  if (btnLogout) {
    btnLogout.addEventListener("click", () => {
      UI.showConfirmModal({
        title: "Konfirmasi Keluar",
        message: "Apakah Anda yakin ingin keluar dari sistem manajemen stok?",
        confirmText: "Ya, Keluar",
        type: "danger",
        onConfirm: async () => {
          try {
            await Auth.logout();
          } catch (err) {
            UI.showToast("Gagal Keluar", err.message, "danger");
          }
        }
      });
    });
  }

  const refreshRoleStatus = () => {
    if (!Auth.isLoggedIn()) return;
    Auth.refreshCurrentProfile().catch(err => {
      console.error("Gagal memperbarui role pengguna:", err);
      UI.showToast("Gagal Memperbarui Status", err.message, "danger");
    });
  };

  window.addEventListener("focus", refreshRoleStatus);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshRoleStatus();
  });

  document.querySelectorAll(".modal-close-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const modal = btn.closest(".modal-backdrop");
      if (modal) UI.closeModal(modal.id);
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop && backdrop.id !== "login-modal-overlay") {
        UI.closeModal(backdrop.id);
      }
    });
  });

  window.addEventListener("resize", () => {
    if (Navigation.currentTab === "dashboard" && typeof Dashboard !== "undefined") {
      Dashboard.renderChart();
    }
  });

  try {
    await db.init();
    Auth.applyUserInterface();
    Navigation.init();
    BarangModule.init();
    BarangMasukModule.init();
    BarangKeluarModule.init();
    if (typeof GudangLanjutanModule !== "undefined") GudangLanjutanModule.init();
    LaporanModule.init();
    UserManagementModule.init();
    if (Auth.isLoggedIn()) {
      Navigation.renderCurrentTab(Navigation.currentTab);
    }
    console.log("Aplikasi inventaris siap digunakan.");
  } catch (err) {
    UI.showToast("Supabase Tidak Tersedia", err.message, "danger", 8000);
    console.error("Aplikasi tidak dapat dimulai tanpa Supabase:", err);
  } finally {
    UI.setBootLoading(false);
  }
});
