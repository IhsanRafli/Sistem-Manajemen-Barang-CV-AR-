/**
 * Navigasi & Router Tab Aplikasi
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const Navigation = {
  currentTab: "dashboard",

  init() {
    const navLinks = document.querySelectorAll(".nav-item[data-tab]");
    navLinks.forEach(link => {
      link.addEventListener("click", e => {
        e.preventDefault();
        const tab = link.getAttribute("data-tab");
        this.switchTab(tab);

        const sidebar = document.getElementById("app-sidebar");
        const backdrop = document.getElementById("sidebar-backdrop");
        if (sidebar && sidebar.classList.contains("open")) {
          sidebar.classList.remove("open");
          if (backdrop) backdrop.classList.remove("active");
        }
      });
    });

    const toggleBtn = document.getElementById("mobile-menu-toggle");
    const sidebar = document.getElementById("app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");

    if (toggleBtn && sidebar) {
      toggleBtn.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        if (backdrop) backdrop.classList.toggle("active");
      });
    }

    if (backdrop && sidebar) {
      backdrop.addEventListener("click", () => {
        sidebar.classList.remove("open");
        backdrop.classList.remove("active");
      });
    }

    this.switchTab("dashboard");
  },

  switchTab(tabName) {
    if (tabName === "pengaturan" && typeof Auth !== "undefined" && !Auth.isAdmin()) {
      tabName = "dashboard";
    }
    this.currentTab = tabName;

    document.querySelectorAll(".nav-item").forEach(item => {
      item.classList.toggle("active", item.getAttribute("data-tab") === tabName);
    });

    document.querySelectorAll(".tab-page").forEach(page => {
      page.classList.toggle("active", page.id === `tab-${tabName}`);
    });

    this.renderCurrentTab(tabName);
  },

  renderCurrentTab(tabName) {
    if (tabName === "dashboard" && typeof Dashboard !== "undefined") {
      Dashboard.render();
    } else if (tabName === "barang" && typeof BarangModule !== "undefined") {
      BarangModule.render();
    } else if (tabName === "barang-masuk" && typeof BarangMasukModule !== "undefined") {
      BarangMasukModule.render();
    } else if (tabName === "barang-keluar" && typeof BarangKeluarModule !== "undefined") {
      BarangKeluarModule.render();
    } else if (tabName === "gudang-lanjutan" && typeof GudangLanjutanModule !== "undefined") {
      GudangLanjutanModule.render();
    } else if (tabName === "laporan" && typeof LaporanModule !== "undefined") {
      LaporanModule.render();
    } else if (tabName === "pengaturan" && typeof UserManagementModule !== "undefined") {
      UserManagementModule.render();
    }
  }
};
