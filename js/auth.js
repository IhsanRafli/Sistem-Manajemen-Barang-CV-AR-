/**
 * Modul Autentikasi Supabase Auth & Kontrol Hak Akses (RBAC)
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const Auth = {
  currentUser: null,
  authSubscription: null,
  profileRefreshPromise: null,

  getCurrentUser() {
    return this.currentUser;
  },

  isLoggedIn() {
    return this.currentUser !== null;
  },

  getRoleLabel() {
    if (!this.currentUser) return "";
    const role = String(this.currentUser.role || "").trim().toLowerCase();
    const roleLabels = {
      admin: "Admin",
      administrator: "Administrator",
      "staff gudang": "Staff Gudang",
      viewer: "Viewer"
    };
    return roleLabels[role] || "Viewer";
  },

  isAdmin() {
    const role = String(this.currentUser?.role || "").trim().toLowerCase();
    return role === "admin" || role === "administrator";
  },

  isOperator() {
    return this.isAdmin();
  },

  isViewer() {
    return Boolean(this.currentUser && !this.isAdmin());
  },

  toAuthEmail(identifier) {
    const clean = String(identifier || "").trim().toLowerCase();
    return clean.includes("@") ? clean : "";
  },

  async resolveEmailForLogin(identifier) {
    const clean = String(identifier || "").trim().toLowerCase();
    if (!clean) return "";
    if (clean.includes("@")) return clean;

    if (!db.client) {
      throw new Error("Koneksi Supabase belum tersedia.");
    }

    try {
      const { data, error } = await db.client.rpc("resolve_login_email", { p_identifier: clean });
      if (error) {
        if ((error.message || "").toLowerCase().includes("function") || (error.message || "").toLowerCase().includes("resolve_login_email")) {
          throw new Error("Fitur login username belum aktif. Jalankan migrasi SQL 004 atau gunakan alamat email.");
        }
        throw new Error(`Gagal menemukan akun: ${error.message}`);
      }

      const resolved = String(data || "").trim().toLowerCase();
      if (!resolved || !resolved.includes("@")) {
        throw new Error("Username tidak ditemukan atau akun belum aktif.");
      }
      return resolved;
    } catch (err) {
      if (err?.message) throw err;
      throw new Error("Gagal menghubungi layanan autentikasi.");
    }
  },

  async fetchOwnProfile(authUserId) {
    if (!db.client || !authUserId) return null;
    const { data, error } = await db.client
      .from("users")
      .select("id, auth_user_id, username, nama_lengkap, nama, role, email, jabatan, is_active")
      .eq("auth_user_id", authUserId)
      .maybeSingle();

    if (error) {
      if (error.message && error.message.includes("auth_user_id")) {
        throw new Error("Skema database Supabase belum dimigrasi. Jalankan migrasi SQL 001–004 di Supabase SQL Editor terlebih dahulu.");
      }
      throw new Error(`Gagal memuat profil pengguna: ${error.message}`);
    }
    if (!data || data.is_active === false) {
      return null;
    }

    return {
      id: data.id,
      auth_user_id: data.auth_user_id,
      username: data.username,
      nama: data.nama_lengkap || data.nama || data.username,
      role: data.role,
      email: data.email,
      jabatan: data.jabatan
    };
  },

  async restoreSession() {
    if (!db.client) {
      this.currentUser = null;
      return null;
    }

    const { data, error } = await db.client.auth.getSession();
    if (error || !data?.session?.user) {
      this.currentUser = null;
      return null;
    }

    const profile = await this.fetchOwnProfile(data.session.user.id);
    if (!profile) {
      await db.client.auth.signOut();
      this.currentUser = null;
      return null;
    }

    this.currentUser = profile;
    return profile;
  },

  async refreshCurrentProfile() {
    if (!db.client || this.profileRefreshPromise) {
      return this.profileRefreshPromise;
    }

    this.profileRefreshPromise = (async () => {
      const { data, error } = await db.client.auth.getSession();
      if (error) throw new Error(`Gagal memeriksa sesi login: ${error.message}`);

      const authUserId = data?.session?.user?.id;
      if (!authUserId) return null;

      const profile = await this.fetchOwnProfile(authUserId);
      if (!profile) {
        await db.client.auth.signOut();
        this.currentUser = null;
        this.applyUserInterface();
        return null;
      }

      const previousRole = this.currentUser?.role;
      this.currentUser = profile;
      this.applyUserInterface();

      if (previousRole !== profile.role) {
        await db.loadAuthorizedData();
        if (typeof Navigation !== "undefined" && Navigation.currentTab) {
          if (Navigation.currentTab === "pengaturan" && !this.isAdmin()) {
            Navigation.switchTab("dashboard");
          } else {
            Navigation.renderCurrentTab(Navigation.currentTab);
          }
        }
      }

      return profile;
    })();

    try {
      return await this.profileRefreshPromise;
    } finally {
      this.profileRefreshPromise = null;
    }
  },

  listenAuthChanges() {
    if (!db.client || this.authSubscription) return;
    const { data } = db.client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        this.currentUser = null;
        if (typeof db.resetLocalState === "function") db.resetLocalState();
        this.applyUserInterface();
      }
    });
    this.authSubscription = data?.subscription || null;
  },

  async login(identifier, password) {
    if (!db.client) {
      throw new Error("Koneksi Supabase belum siap. Periksa konfigurasi .env.");
    }

    const email = await this.resolveEmailForLogin(identifier);
    if (!email || !password) {
      throw new Error("Username dan kata sandi wajib diisi.");
    }

    const { data, error } = await db.client.auth.signInWithPassword({ email, password });
    if (error || !data?.user) {
      const msg = (error?.message || "").toLowerCase();
      if (msg.includes("email not confirmed")) {
        throw new Error("Email Anda belum dikonfirmasi. Cek inbox/spam email Anda atau matikan 'Confirm email' di Supabase Auth Settings.");
      }
      if (msg.includes("invalid login credentials") || msg.includes("invalid credentials")) {
        throw new Error("Username atau kata sandi tidak cocok.");
      }
      throw new Error(error?.message || "Username atau kata sandi tidak cocok.");
    }

    const profile = await this.fetchOwnProfile(data.user.id);
    if (!profile) {
      await db.client.auth.signOut();
      throw new Error("Akun Anda tidak aktif atau belum terhubung ke profil pengguna.");
    }

    this.currentUser = profile;
    await db.loadAuthorizedData();

    try {
      await db.logActivity(
        profile.id,
        profile.nama,
        "LOGIN",
        `Pengguna ${profile.username} (${profile.role}) masuk ke sistem.`
      );
    } catch (logErr) {
      console.warn("Log login gagal dicatat:", logErr.message);
    }

    this.applyUserInterface();
    return profile;
  },

  validateRegistrationInput({ nama, username, email, password, passwordConfirm }) {
    const cleanNama = String(nama || "").trim();
    const cleanUsername = String(username || "").trim().toLowerCase();
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!cleanNama || !cleanUsername || !cleanEmail) {
      throw new Error("Nama lengkap, username, dan email wajib diisi.");
    }
    if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
      throw new Error("Username harus 3-30 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("Format alamat email tidak valid.");
    }
    if (!password || password.length < 8) {
      throw new Error("Kata sandi minimal 8 karakter.");
    }
    if (password !== passwordConfirm) {
      throw new Error("Konfirmasi kata sandi tidak cocok.");
    }
    return { cleanNama, cleanUsername, cleanEmail };
  },

  async register({ nama, username, email, jabatan = "", password, passwordConfirm }) {
    if (!db.client) {
      throw new Error("Koneksi Supabase belum siap. Periksa konfigurasi .env.");
    }

    const { cleanNama, cleanUsername, cleanEmail } = this.validateRegistrationInput({
      nama, username, email, password, passwordConfirm
    });

    if (typeof db.client.rpc !== "function") {
      throw new Error("Pemeriksaan akun tidak tersedia. Jalankan migrasi SQL 004 terlebih dahulu.");
    }

    const { data: availability, error: availabilityError } = await db.client.rpc(
      "check_registration_availability",
      { p_username: cleanUsername, p_email: cleanEmail }
    );
    if (availabilityError) {
      const message = String(availabilityError.message || "");
      if (message.toLowerCase().includes("function")) {
        throw new Error("Pemeriksaan akun belum aktif. Jalankan migrasi SQL 004 terlebih dahulu.");
      }
      throw new Error(`Gagal memeriksa ketersediaan akun: ${message}`);
    }
    if (
      !availability ||
      typeof availability.username_available !== "boolean" ||
      typeof availability.email_available !== "boolean"
    ) {
      throw new Error("Respons pemeriksaan akun tidak valid. Periksa kembali migrasi SQL 004.");
    }
    if (availability.username_available === false) {
      throw new Error("Username tersebut sudah digunakan.");
    }
    if (availability.email_available === false) {
      throw new Error("Email tersebut sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.");
    }

    const { data, error } = await db.client.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          username: cleanUsername,
          nama_lengkap: cleanNama,
          jabatan: String(jabatan || "").trim()
        }
      }
    });

    if (error) {
      const message = String(error.message || "").toLowerCase();
      if (message.includes("email signups are disabled") || message.includes("signups not allowed")) {
        throw new Error("Pendaftaran email dinonaktifkan. Aktifkan 'Enable signup' pada Supabase Authentication > Providers > Email, lalu coba lagi.");
      }
      if (message.includes("email rate limit") || message.includes("rate limit exceeded")) {
        throw new Error("Batas pengiriman email Supabase telah tercapai. Tunggu beberapa menit, gunakan Custom SMTP, atau aktifkan pengaturan email Auth yang sesuai.");
      }
      if (message.includes("already registered") || message.includes("already exists") || message.includes("duplicate")) {
        throw new Error("Email tersebut sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.");
      }
      if (message.includes("password")) {
        throw new Error("Kata sandi tidak memenuhi aturan Supabase Auth.");
      }
      throw new Error(error.message);
    }

    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error("Email tersebut sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.");
    }

    // Supabase may sign up the user immediately; require a separate login anyway.
    if (data?.session && data?.user) {
      const { error: signOutError } = await db.client.auth.signOut({ scope: "local" });
      if (signOutError) {
        throw new Error(`Akun berhasil dibuat, tetapi sesi otomatis gagal ditutup: ${signOutError.message}`);
      }
      return { user: null, requiresEmailConfirmation: false, requiresLogin: true };
    }

    return { user: null, requiresEmailConfirmation: true };
  },

  async requestPasswordReset(identifier) {
    if (!db.client) throw new Error("Koneksi Supabase belum tersedia.");
    const email = await this.resolveEmailForLogin(identifier);
    if (!email || !email.includes("@")) {
      throw new Error("Masukkan alamat email atau username yang terdaftar untuk reset kata sandi.");
    }
    const { error } = await db.client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
    if (error) throw new Error(error.message);
    return true;
  },

  async logout() {
    const user = this.currentUser;
    if (user && db.client) {
      try {
        await db.logActivity(
          user.id,
          user.nama,
          "LOGOUT",
          `Pengguna ${user.username} keluar dari sistem.`
        );
      } catch (e) {
        console.warn("Log logout gagal dicatat:", e.message);
      }
    }

    if (db.client) {
      await db.client.auth.signOut();
    }
    this.currentUser = null;
    if (typeof db.resetLocalState === "function") db.resetLocalState();
    window.location.reload();
  },

  applyUserInterface() {
    const user = this.currentUser;
    const loginOverlay = document.getElementById("login-modal-overlay");
    const appShell = document.getElementById("app-shell");

    if (!user) {
      if (loginOverlay) loginOverlay.classList.add("active");
      if (appShell) appShell.style.filter = "blur(4px)";
      return;
    }

    if (loginOverlay) loginOverlay.classList.remove("active");
    if (appShell) appShell.style.filter = "none";

    const userNameEl = document.getElementById("header-user-name");
    const userRoleEl = document.getElementById("header-user-role");
    const userAvatarEl = document.getElementById("header-user-avatar");

    if (userNameEl) userNameEl.innerText = user.nama;
    if (userRoleEl) userRoleEl.innerText = this.getRoleLabel();
    if (userAvatarEl) {
      userAvatarEl.innerText = (user.nama || "US").substring(0, 2).toUpperCase();
    }

    document.querySelectorAll(".admin-only").forEach(el => {
      el.style.display = this.isAdmin() ? "" : "none";
    });

    document.querySelectorAll(".write-only").forEach(el => {
      el.style.display = this.isOperator() ? "" : "none";
    });
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = Auth;
}
