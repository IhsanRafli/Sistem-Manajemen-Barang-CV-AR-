#!/usr/bin/env python3
"""
Script Import Data Barang dari Excel ke Sistem Inventaris Eventori (PT THN)
Fitur:
- Idempoten (Upsert berdasarkan Kode Barang)
- Mode --dry-run (simulasi tanpa menulis ke file/database)
- Normalisasi Kategori (Perbaikan typo, penanganan Mobrey, pemisahan Temperature vs Pressure Gauge)
- Normalisasi & Ekstraksi Merek Cerdas
- Menghasilkan import-errors.csv bila ada baris tidak valid
- Proteksi total terhadap harga modal (Harga Beli)
"""

import sys
import os
import re
import csv
import json
import argparse
from datetime import datetime
from collections import Counter

# Akronim industri yang dipertahankan kapitalisasinya
ACRONYMS = {
    'PLC', 'MCB', 'MCCB', 'HMI', 'UPS', 'CCTV', 'LED', 'USB', 'APD',
    'SSR', 'RTD', 'VFD', 'CT', 'PT', 'NPT', 'JIS', 'ANSI', 'DIN', 'PVC',
    'SS', '4G', 'LAN', 'POE', 'UTP', 'RJ45', 'AVR', 'BPL', 'IO', 'I/O',
    'DC', 'AC', 'VDC', 'VAC', 'NC', 'NO', 'SPDT', 'DPDT', 'IP65', 'IP67', 'IP68',
    'NYAF', 'NYMHY', 'NYY', 'YSLY', 'RG6', 'RG59', 'CAT6', 'CAT5E'
}

# Daftar Brand Industri Terkenal untuk ekstraksi jika kolom merek kosong
KNOWN_BRANDS = [
    'Schneider', 'Schneider Electric', 'Telemecanique', 'Omron', 'Haiwell',
    'Fatek', 'Siemens', 'Mitsubishi', 'Festo', 'SMC', 'Autonics', 'Airtac',
    'Belden', 'Supreme', 'Kabelmetal', 'Kabelindo', 'Panasonic', 'Chint',
    'Weintek', 'Weinview', 'Delta Mobrey', 'Mobrey', 'Vickers', 'Nachi',
    '3M', 'Eaton', 'Moeller', 'Honeywell', 'Rototherm', 'Wika', 'Nagano',
    'Phoenix Contact', 'Finder', 'Legrand', 'ABB', 'Yokogawa', 'Danfoss',
    'Mean Well', 'Minden', 'Arita', 'Kitz', 'Toyox', 'Parker', 'Rexroth',
    'Yuken', 'Hengstler', 'Sanwa', 'Fluke', 'Hiview', 'Zebra', 'Cisco',
    'Mikrotik', 'Ubiquiti', 'Dell', 'HPE', 'Samsung', 'Corsair', 'APC'
]

# Perbaikan typo kategori secara eksplisit
TYPO_FIXES = {
    r'(?i)\btemprature\b': 'Temperature',
    r'(?i)\bcomperter\b': 'Converter',
    r'(?i)\bamplifire\b': 'Amplifier',
    r'(?i)\bmanometer\b': 'Pressure Gauge'
}

# Pemetaan kategori khusus untuk brand yang tercampur di nama kategori
BRAND_CATEGORY_MAP = {
    'PLC FATEK': ('PLC', 'Fatek'),
    'PLC HAIWELL': ('PLC', 'Haiwell'),
    'PLC OMRON': ('PLC', 'Omron'),
    'PLC Siemens': ('PLC', 'Siemens'),
    'HMI Haiwell': ('HMI', 'Haiwell'),
    'HMI Omron': ('HMI', 'Omron'),
    'HMI Weintek': ('HMI', 'Weintek'),
    'Arita Ball Valve': ('Ball Valve', 'Arita'),
    'Nagano Gauge': ('Pressure Gauge', 'Nagano'),
    'CONNECTOR BELDEN': ('Fitting & Konektor', 'Belden'),
    'KABEL OMRON': ('Kabel Komunikasi', 'Omron'),
    'AIRTAC': ('Komponen Pneumatik', 'Airtac'),
    'AUTONICS': ('Sensor & Kontroler', 'Autonics'),
}

# Pemetaan konsolidasi kategori sejenis
CATEGORY_CONSOLIDATION = {
    'AIR CYLINDER': 'Air Cylinder',
    'CYLINDER': 'Air Cylinder',
    'pneumatic cylinder': 'Air Cylinder',
    'positioner cylinder': 'Air Cylinder',
    'AIR FILTER': 'Air Filter',
    'AIR FILTER REGULATOR': 'Air Filter & Regulator',
    'Filter Regulator': 'Air Filter & Regulator',
    'AIR REGULATOR': 'Air Filter & Regulator',
    'PRESSURE GAUGE': 'Pressure Gauge',
    'pressure sensor': 'Pressure Sensor',
    'PRESSURE TRANSMITTER': 'Pressure Transmitter',
    'PRESSURE SWITCH OF': 'Pressure Switch',
    'BALL VALVE': 'Ball Valve',
    'GATE VALVE': 'Gate Valve',
    'GLOBE VALVE': 'Globe Valve',
    'PILOT VALVE': 'Pilot Valve',
    'SAFETY VALVE': 'Safety Valve',
    'SOLENOID VALVE': 'Solenoid Valve',
    'Solenoid': 'Solenoid Valve',
    'butterfly valve': 'Butterfly Valve',
    'CHECK VALVE': 'Check Valve',
    'FOOT VALVE': 'Foot Valve',
    'HAND VALVE': 'Hand Valve',
    'SKUN': 'Skun Kabel',
    'cable skun': 'Skun Kabel',
    'Pelindung Skun Kabel': 'Pelindung Skun Kabel',
    'VINYL SKUN': 'Pelindung Skun Kabel',
    'Karet Skun': 'Pelindung Skun Kabel',
    'SELECTOR SWITCH': 'Selector Switch',
    'LIMIT SWITCH': 'Limit Switch',
    'MINI SWITCH': 'Mini Switch',
    'Magnetic Switch': 'Magnetic Switch',
    'REED SWITCH': 'Reed Switch',
    'Key Switch': 'Key Switch',
    'SWITCH': 'Switch',
    'RELAY': 'Relay',
    'SOCKET RELAY': 'Socket Relay',
    'Slim Relay': 'Relay',
    'Jumper Relay': 'Aksesori Relay',
    'FITTING PNEUMATIC': 'Fitting Pneumatik',
    'MALE CONNECTOR': 'Fitting & Konektor',
    'BAUT': 'Baut & Mur',
    'BAUT  L': 'Baut & Mur',
    'Baut L': 'Baut & Mur',
    'Baut Putih': 'Baut & Mur',
    'BAUT ROOFING': 'Baut Roofing',
    'MUR': 'Baut & Mur',
    'REL MCB': 'Aksesori DIN Rail & MCB',
    'BATU MATA GERINDA': 'Batu Gerinda',
    'BATU GERINDA': 'Batu Gerinda',
    'CABLE COMMUNICATION': 'Kabel Komunikasi',
    'HAIWELL CABLE EXPAND': 'Kabel Komunikasi',
    'Cable Ties': 'Kabel Ties',
    'CABLE TIES': 'Kabel Ties',
    'Integrated Temperature Transmitter': 'Temperature Transmitter',
    'integrated Temprature Transmitter': 'Temperature Transmitter',
    'TEMPRATURE CONTROLLER': 'Temperature Controller',
    'TEMPRATURE ROTOTHERM': 'Temperature Controller',
    'TEMPRATURE SENSOR': 'Temperature Sensor',
    'TEMPRATURE TRANSMITTER': 'Temperature Transmitter',
    'COMPERTER': 'Converter',
    'AMPLIFIRE': 'Amplifier',
}

def to_smart_title_case(text):
    if not text:
        return 'Lain-lain'
    words = text.strip().split()
    res = []
    for w in words:
        upper_w = w.upper()
        clean_w = re.sub(r'[^A-Z0-9/]', '', upper_w)
        if clean_w in ACRONYMS or upper_w in ACRONYMS:
            res.append(upper_w)
        elif '/' in w:
            parts = [p.capitalize() for p in w.split('/')]
            res.append('/'.join(parts))
        elif '-' in w:
            parts = [p.capitalize() for p in w.split('-')]
            res.append('-'.join(parts))
        else:
            res.append(w.capitalize())
    return ' '.join(res)

def slugify(text):
    text = text.lower()
    text = re.sub(r'[^a-z0-9]+', '-', text)
    return text.strip('-')

def guess_mobrey_category(nama):
    nl = nama.lower()
    if any(k in nl for k in ['ferrule', 'conduit', 'konektor flexible', 'male connector', 'sok drat', 'tee las', 'vlock ring', 'overshok']):
        return 'Pipa & Fitting'
    if 'air cylinder' in nl or 'cylinder' in nl:
        return 'Air Cylinder'
    if 'af 4000' in nl or 'filter' in nl:
        return 'Air Filter'
    if 'solenoid valve' in nl or 'stop kran' in nl or 'ball valve' in nl or 'valve' in nl:
        return 'Valve'
    if 'skun' in nl:
        return 'Skun & Aksesori Kabel'
    if 'kabel ties' in nl:
        return 'Kabel Ties'
    if 'cable' in nl or 'kabel' in nl:
        return 'Kabel'
    if 'mcb' in nl:
        return 'MCB'
    if 'mccb' in nl:
        return 'MCCB'
    if 'plc' in nl or 'fatek' in nl or 'haiwell' in nl:
        return 'PLC'
    if 'hmi' in nl:
        return 'HMI'
    if 'ups' in nl or 'power supply' in nl:
        return 'Power Supply & UPS'
    if 'sirene' in nl:
        return 'Alarm & Sirene'
    if 'my2n' in nl or 'rexl' in nl or 'timer' in nl or 'rxze' in nl:
        return 'Relay & Timer'
    if 'contact blok' in nl or 'laen11' in nl:
        return 'Aksesori Kontaktor'
    if 'energy meter' in nl or 'k3ma' in nl:
        return 'Panel Meter'
    if 'transducer' in nl:
        return 'Transducer'
    if 'switch sensor' in nl or 'saklar' in nl:
        return 'Switch'
    if 'delta mobrey' in nl or 'mobrey float' in nl or 'mobrey rod' in nl or 'mobrey switch' in nl or 'stick mobrey' in nl:
        return 'Level Switch / Sensor'
    if 'potong plat' in nl or 'upah potong' in nl:
        return 'Fabrikasi & Plat Logam'
    if 'seragam' in nl or 'ear plug' in nl or 'scotchlight' in nl:
        return 'APD & Keselamatan Kerja'
    if 'mata bor' in nl:
        return 'Perkakas & Tools'
    if 'tape' in nl:
        return 'Isolasi & Tape'
    if 'wing holt' in nl or 'bolt' in nl or 'baut' in nl:
        return 'Baut & Mur'
    if 'amplifire' in nl or 'amplifier' in nl:
        return 'Komponen Elektronik'
    if 'phoenix contact' in nl:
        return 'Terminal Block'
    return 'Belum Dikategorikan'

def clean_text(val):
    if val is None:
        return ''
    s = str(val).strip()
    return re.sub(r'\s+', ' ', s)

def clean_number(val, default=0):
    if val is None or val == '':
        return default
    try:
        if isinstance(val, (int, float)):
            return float(val)
        s = str(val).replace(',', '').strip()
        return float(s)
    except:
        return default

def detect_brand_from_name(nama):
    """Mendeteksi brand dari teks nama barang jika merek kosong"""
    for b in KNOWN_BRANDS:
        pattern = r'\b' + re.escape(b) + r'\b'
        if re.search(pattern, nama, re.IGNORECASE):
            return b
    return ''

def normalize_category(raw_cat, raw_nama, raw_merek):
    cat_clean = clean_text(raw_cat)
    nama_clean = clean_text(raw_nama)
    cat_lower = cat_clean.lower()
    nama_lower = nama_clean.lower()
    extracted_merek = clean_text(raw_merek)

    # 1. Kasus Mobrey
    if 'mobrey' in cat_lower:
        cat_result = guess_mobrey_category(nama_clean)
        if not extracted_merek and ('mobrey' in nama_lower or 'delta mobrey' in nama_lower):
            extracted_merek = 'Delta Mobrey'
        return cat_result, extracted_merek

    # 2. Kasus "Temperature Gauge" yang sebenarnya Pressure Gauge
    if cat_lower == 'temperature gauge':
        if any(kw in nama_lower for kw in ['pressure', 'bpg', 'epg', 'bar', 'psi', 'manometer', 'shockproof', 'diaphragm gauge', '0-1kg', '0-0.225']):
            return 'Pressure Gauge', extracted_merek
        else:
            return 'Temperature Gauge', extracted_merek

    # 3. Kategori dengan brand tertera di kategori
    if cat_clean in BRAND_CATEGORY_MAP:
        cat_mapped, br = BRAND_CATEGORY_MAP[cat_clean]
        if not extracted_merek:
            extracted_merek = br
        return cat_mapped, extracted_merek

    # 4. HMI dengan brand
    if cat_clean.startswith('HMI ') and len(cat_clean) > 4:
        sub = cat_clean[4:].strip()
        brand_guess = detect_brand_from_name(sub) or sub
        if not extracted_merek:
            extracted_merek = brand_guess
        return 'HMI', extracted_merek

    # 5. Konsolidasi Kategori
    if cat_clean in CATEGORY_CONSOLIDATION:
        return CATEGORY_CONSOLIDATION[cat_clean], extracted_merek

    # 6. Typo Fix
    res = cat_clean
    for pat, rep in TYPO_FIXES.items():
        res = re.sub(pat, rep, res)

    # 7. Smart Title Case
    res = to_smart_title_case(res)

    # Penyelarasan kabel khusus
    if res == 'Kabel Nyaf':
        res = 'Kabel NYAF'
    elif res == 'Kabel Nymhy':
        res = 'Kabel NYMHY'
    elif res == 'Kabel Nyy':
        res = 'Kabel NYY'
    elif res == 'Kabel Ysly':
        res = 'Kabel YSLY'

    return res, extracted_merek

def run_import(excel_path, dry_run=False):
    import openpyxl

    print("=" * 70)
    print(f" IMPORT DATA BARANG EVENTORI / PT THN")
    print(f" Mode: {'DRY-RUN (Simulasi - Tidak mengubah database)' if dry_run else 'REAL IMPORT (Menyimpan data)'}")
    print(f" File: {excel_path}")
    print("=" * 70)

    if not os.path.exists(excel_path):
        print(f"[ERROR] File '{excel_path}' tidak ditemukan!")
        sys.exit(1)

    wb = openpyxl.load_workbook(excel_path, data_only=True)
    if 'Barang & Jasa' not in wb.sheetnames:
        print(f"[ERROR] Sheet 'Barang & Jasa' tidak ditemukan di {excel_path}!")
        print(f"Sheet yang ada: {wb.sheetnames}")
        sys.exit(1)

    sheet = wb['Barang & Jasa']
    rows = list(sheet.iter_rows(values_only=True))
    if len(rows) < 2:
        print("[ERROR] Sheet kosong atau hanya memiliki header!")
        sys.exit(1)

    header = rows[0]
    header_map = {name: idx for idx, name in enumerate(header) if name}

    total_read = len(rows) - 1
    created_count = 0
    updated_count = 0
    skipped_count = 0
    errors = []

    processed_items = []
    seen_kodes = {}
    kategori_set = set()

    for row_idx, r in enumerate(rows[1:], start=2):
        # Kolom wajib
        raw_kode = r[header_map.get('Kode Barang')] if 'Kode Barang' in header_map else None
        raw_nama = r[header_map.get('Nama Barang')] if 'Nama Barang' in header_map else None
        
        kode = clean_text(raw_kode)
        nama = clean_text(raw_nama)

        if not kode or not nama:
            reason = "Kode Barang kosong" if not kode else "Nama Barang kosong"
            errors.append({
                'baris': row_idx,
                'kode': kode or '-',
                'nama': nama or '-',
                'alasan': reason
            })
            skipped_count += 1
            continue

        raw_kat = r[header_map.get('Kategori Barang')] if 'Kategori Barang' in header_map else ''
        raw_jenis = r[header_map.get('Jenis Barang')] if 'Jenis Barang' in header_map else 'INV'
        raw_satuan = r[header_map.get('Satuan')] if 'Satuan' in header_map else 'PCS'
        raw_satuan_2 = r[header_map.get('Satuan #2')] if 'Satuan #2' in header_map else ''
        raw_rasio_2 = r[header_map.get('Rasio Satuan #2')] if 'Rasio Satuan #2' in header_map else ''
        raw_merek = r[header_map.get('Merek Barang')] if 'Merek Barang' in header_map else ''
        raw_barcode = r[header_map.get('UPC/Barcode')] if 'UPC/Barcode' in header_map else ''
        raw_harga_beli = r[header_map.get('Harga Beli')] if 'Harga Beli' in header_map else 0
        raw_harga_jual = r[header_map.get('Def. Hrg. Jual Satuan #1')] if 'Def. Hrg. Jual Satuan #1' in header_map else 0
        raw_stok_awal = r[header_map.get('Kuantitas Saldo Awal')] if 'Kuantitas Saldo Awal' in header_map else 0
        raw_non_aktif = r[header_map.get('Non Aktif')] if 'Non Aktif' in header_map else 'TIDAK'

        # Normalisasi Kategori & Merek
        kategori_nama, merek = normalize_category(raw_kat, nama, raw_merek)
        
        # Jika merek masih kosong, coba deteksi dari Nama Barang
        if not merek:
            merek = detect_brand_from_name(nama)
        
        kategori_set.add(kategori_nama)

        jenis = clean_text(raw_jenis).upper() or 'INV'
        satuan = clean_text(raw_satuan).upper() or 'PCS'
        satuan_2 = clean_text(raw_satuan_2).upper()
        rasio_2 = clean_number(raw_rasio_2, 0)
        barcode = clean_text(raw_barcode)
        harga_beli = clean_number(raw_harga_beli, 0)
        harga_jual = clean_number(raw_harga_jual, 0)
        stok_awal = clean_number(raw_stok_awal, 0)
        if isinstance(stok_awal, float) and stok_awal.is_integer():
            stok_awal = int(stok_awal)
        is_active = (clean_text(raw_non_aktif).upper() == 'TIDAK')

        # Buat slug SEO
        slug = f"{slugify(nama)}-{slugify(kode)}"

        item_obj = {
            'kode': str(kode),
            'nama': str(nama),
            'slug': slug,
            'kategori_nama': kategori_nama,
            'jenis': jenis,
            'satuan': satuan,
            'satuan_2': satuan_2 if satuan_2 else None,
            'rasio_satuan_2': rasio_2 if rasio_2 > 0 else None,
            'merek': merek if merek else None,
            'barcode': barcode if barcode else None,
            'harga_beli': harga_beli,  # Data rahasia internal
            'harga_jual': harga_jual if harga_jual > 0 else 0, # Jika 0, tampil Minta Penawaran
            'stok': stok_awal,
            'stok_minimum': 5,
            'lokasi': 'Gudang Utama - Suku Cadang',
            'deskripsi': f"Suku cadang industri: {nama}. Kategori: {kategori_nama}.",
            'foto': '',
            'is_active': is_active
        }

        # Idempoten check
        if kode in seen_kodes:
            idx_prev = seen_kodes[kode]
            processed_items[idx_prev] = item_obj
            updated_count += 1
        else:
            seen_kodes[kode] = len(processed_items)
            processed_items.append(item_obj)
            created_count += 1

    # Tulis error log jika ada
    errors_file = 'import-errors.csv'
    if errors:
        with open(errors_file, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=['baris', 'kode', 'nama', 'alasan'])
            writer.writeheader()
            writer.writerows(errors)
        print(f"\n[PERINGATAN] {len(errors)} baris bermasalah dicatat di '{errors_file}'")
    else:
        if os.path.exists(errors_file):
            os.remove(errors_file)

    # Bangun daftar kategori
    kategori_list = []
    for kid, knama in enumerate(sorted(list(kategori_set)), start=1):
        kategori_list.append({
            'id': kid,
            'nama': knama,
            'deskripsi': f"Kategori suku cadang industri {knama}"
        })
    kategori_map = {k['nama']: k['id'] for k in kategori_list}

    # Assign kategori_id
    for it in processed_items:
        it['kategori_id'] = kategori_map.get(it['kategori_nama'], 1)

    print("\n--- STATISTIK PROSES IMPORT ---")
    print(f"Total baris dibaca dari Excel: {total_read}")
    print(f"Total barang berhasil diproses: {len(processed_items)}")
    print(f" - Baru (Created)             : {created_count}")
    print(f" - Diupdate (Updated)         : {updated_count}")
    print(f" - Dilewati / Error (Skipped) : {skipped_count}")
    print(f"Total kategori unik dihasilkan: {len(kategori_list)}")

    brand_filled = sum(1 for it in processed_items if it['merek'])
    print(f"Total item dengan merek terisi: {brand_filled} (dari sebelumnya hanya 139)")

    jenis_counts = Counter(it['jenis'] for it in processed_items)
    print("\nSebaran Jenis Barang:")
    for j, c in jenis_counts.items():
        print(f" - {j}: {c}")

    harga_jual_zero = sum(1 for it in processed_items if it['harga_jual'] == 0)
    harga_jual_pos = sum(1 for it in processed_items if it['harga_jual'] > 0)
    print(f"\nStatus Harga Jual:")
    print(f" - Minta Penawaran (Harga Jual = 0) : {harga_jual_zero}")
    print(f" - Harga Tertera (> 0)              : {harga_jual_pos}")

    if dry_run:
        print("\n[DRY-RUN SELESAI] Data TIDAK disimpan ke database/file karena mode --dry-run aktif.")
        return processed_items, kategori_list

    # Simpan ke file output JSON
    os.makedirs('data', exist_ok=True)
    
    with open('data/imported_barang.json', 'w', encoding='utf-8') as f:
        json.dump(processed_items, f, indent=2, ensure_ascii=False)
        
    with open('data/imported_kategori.json', 'w', encoding='utf-8') as f:
        json.dump(kategori_list, f, indent=2, ensure_ascii=False)

    public_items = []
    for it in processed_items:
        pub = {k: v for k, v in it.items() if k != 'harga_beli'}
        public_items.append(pub)

    with open('data/katalog_publik.json', 'w', encoding='utf-8') as f:
        json.dump(public_items, f, indent=2, ensure_ascii=False)

    print("\n[SUKSES] Data berhasil disimpan ke:")
    print(" - data/imported_barang.json (master lengkap)")
    print(" - data/imported_kategori.json (daftar kategori dinormalisasi)")
    print(" - data/katalog_publik.json (katalog publik aman tanpa harga modal)")
    print("   Jalankan 'npm run migrate:supabase' untuk mengunggah ke Supabase.")
    
    return processed_items, kategori_list

def update_config_seed(barang_list, kategori_list):
    """Dinonaktifkan: js/config.js hanya menyimpan metadata aplikasi, data dimigrasi via Supabase."""
    return

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description="Script Impor Excel Inventaris Eventori")
    parser.add_argument('--file', default=None, help="Path ke file Excel")
    parser.add_argument('--dry-run', action='store_true', help="Jalankan simulasi tanpa menulis data")
    args = parser.parse_args()

    target_excel = args.file
    if not target_excel:
        for fname in ['daftar-barang.xlsx', 'daftar-barang (1).xlsx']:
            if os.path.exists(fname):
                target_excel = fname
                break
    
    if not target_excel:
        print("[ERROR] File Excel daftar-barang tidak ditemukan di direktori saat ini!")
        sys.exit(1)

    run_import(target_excel, dry_run=args.dry_run)
