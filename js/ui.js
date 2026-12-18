/**
 * Utilitas Antarmuka Pengguna, Sanitasi XSS/CSV, & Zona Waktu WIB
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const UI = {
  TIMEZONE: "Asia/Jakarta",

  escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  sanitizeImageSrc(src) {
    if (!src || typeof src !== "string") return "";
    const trimmed = src.trim();
    if (/^https:\/\/[a-z0-9.-]+/i.test(trimmed)) return trimmed;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    return "";
  },

  sanitizeCsvCell(value) {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  },

  getLocalDateISO(date = new Date(), timeZone = "Asia/Jakarta") {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(d);
  },

  getLocalMonthYear(dateStr, timeZone = "Asia/Jakarta") {
    if (!dateStr) return null;
    // Hindari pergeseran tanggal UTC untuk format YYYY-MM-DD
    const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return { year: Number(match[1]), month: Number(match[2]) - 1 };
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit"
    }).formatToParts(d);
    const year = Number(parts.find(p => p.type === "year")?.value);
    const month = Number(parts.find(p => p.type === "month")?.value) - 1;
    return { year, month };
  },

  // Format Angka ke Rupiah Indonesia
  formatRupiah(number) {
    if (number === null || number === undefined || isNaN(number)) return "Rp 0";
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0
    }).format(number);
  },

  // Format Angka Ribuan
  formatAngka(number) {
    if (number === null || number === undefined || isNaN(number)) return "0";
    return new Intl.NumberFormat("id-ID").format(number);
  },

  // Format Tanggal Indonesia (DD/MM/YYYY)
  formatTanggal(dateStr, includeDay = false) {
    if (!dateStr) return "-";
    const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = match
      ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
      : new Date(dateStr);
    if (isNaN(date.getTime())) return this.escapeHtml(dateStr);

    const options = {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: match ? "UTC" : this.TIMEZONE
    };

    if (includeDay) {
      options.weekday = "long";
      options.month = "long";
    }

    return date.toLocaleDateString("id-ID", options);
  },

  // Format Tanggal Lengkap dalam zona waktu WIB (Asia/Jakarta)
  formatTanggalLengkap(dateStr) {
    if (!dateStr) return "-";
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return this.escapeHtml(dateStr);

    const formattedDate = date.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: this.TIMEZONE
    });

    const formattedTime = date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: this.TIMEZONE
    });

    return `${formattedDate}, ${formattedTime.replace(".", ":")} WIB`;
  },

  // Menampilkan Toast Notification (XSS-safe + mendukung durasi kustom)
  showToast(title, message, type = "success", duration = 4500) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast-item toast-${type}`;

    let iconSvg = "";
    if (type === "success") {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;
    } else if (type === "danger" || type === "error") {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
    } else if (type === "warning") {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`;
    } else {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    }

    toast.innerHTML = `
      <div class="toast-icon">${iconSvg}</div>
      <div class="toast-content">
        <div class="toast-title">${this.escapeHtml(title)}</div>
        <div class="toast-message">${this.escapeHtml(message)}</div>
      </div>
      <button type="button" class="toast-close" aria-label="Tutup">&times;</button>
    `;
    toast.querySelector(".toast-close").addEventListener("click", () => toast.remove());

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add("toast-show");
    }, 10);

    const ttl = Number.isFinite(duration) && duration > 0 ? duration : 4500;
    setTimeout(() => {
      toast.classList.remove("toast-show");
      setTimeout(() => toast.remove(), 300);
    }, ttl);
  },

  // Modal Konfirmasi Modern (XSS-safe)
  showConfirmModal({ title, message, messageHtml, confirmText = "Lanjutkan", cancelText = "Batal", type = "danger", onConfirm }) {
    const modal = document.getElementById("confirm-modal");
    if (!modal) return;

    document.getElementById("confirm-modal-title").innerText = title || "Konfirmasi";
    const msgEl = document.getElementById("confirm-modal-message");
    if (messageHtml) {
      msgEl.innerHTML = messageHtml;
    } else {
      msgEl.textContent = message || "";
    }

    const btnConfirm = document.getElementById("confirm-modal-btn");
    const btnCancel = document.getElementById("confirm-modal-cancel");

    btnConfirm.innerText = confirmText;
    btnConfirm.className = `btn ${type === "danger" ? "btn-danger" : "btn-primary"}`;
    btnCancel.innerText = cancelText;

    const newBtnConfirm = btnConfirm.cloneNode(true);
    btnConfirm.parentNode.replaceChild(newBtnConfirm, btnConfirm);

    newBtnConfirm.addEventListener("click", () => {
      UI.closeModal("confirm-modal");
      if (typeof onConfirm === "function") {
        onConfirm();
      }
    });

    UI.openModal("confirm-modal");
  },

  setButtonLoading(btn, isLoading, loadingText = "Memproses...") {
    if (!btn) return;
    if (isLoading) {
      if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      btn.textContent = loadingText;
    } else {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
        delete btn.dataset.originalHtml;
      }
    }
  },

  setBootLoading(isLoading, text = "Memuat sistem inventaris...") {
    const overlay = document.getElementById("app-loading-overlay");
    if (!overlay) return;
    const textEl = overlay.querySelector(".loading-text");
    if (textEl && text) textEl.textContent = text;
    overlay.style.display = isLoading ? "flex" : "none";
  },

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.add("active");
      document.body.style.overflow = "hidden";
    }
  },

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.remove("active");
      document.body.style.overflow = "";
    }
  },

  initModalShortcuts() {
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const openModals = Array.from(document.querySelectorAll(".modal-backdrop.active"))
        .filter(m => m.id !== "login-modal-overlay");
      const topModal = openModals[openModals.length - 1];
      if (topModal) this.closeModal(topModal.id);
    });
  },

  getStatusBadge(status) {
    if (status === "Aman") {
      return `<span class="badge badge-success"><span class="badge-dot"></span> Aman</span>`;
    }
    if (status === "Menipis") {
      return `<span class="badge badge-warning"><span class="badge-dot"></span> Menipis</span>`;
    }
    return `<span class="badge badge-danger"><span class="badge-dot"></span> Habis</span>`;
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = UI;
}
