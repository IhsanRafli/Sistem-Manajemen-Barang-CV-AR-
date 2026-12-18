import openpyxl
import json
import random

# Load Excel Asli
wb = openpyxl.load_workbook('daftar-barang (1).xlsx', data_only=True)
sheet = wb['Barang & Jasa']
rows = list(sheet.iter_rows(values_only=True))
header = rows[0]
header_map = {name: idx for idx, name in enumerate(header) if name}

excel_dict = {}
for r in rows[1:]:
    k = str(r[header_map.get('Kode Barang')]).strip()
    excel_dict[k] = {
        'kode': k,
        'nama': str(r[header_map.get('Nama Barang')]).strip(),
        'kat': str(r[header_map.get('Kategori Barang')]).strip() if r[header_map.get('Kategori Barang')] else '',
        'satuan': str(r[header_map.get('Satuan')]).strip() if r[header_map.get('Satuan')] else '',
        'merek': str(r[header_map.get('Merek Barang')]).strip() if r[header_map.get('Merek Barang')] else '',
        'harga_beli': float(r[header_map.get('Harga Beli')]) if r[header_map.get('Harga Beli')] else 0,
        'harga_jual': float(r[header_map.get('Def. Hrg. Jual Satuan #1')]) if r[header_map.get('Def. Hrg. Jual Satuan #1')] else 0,
        'stok': float(r[header_map.get('Kuantitas Saldo Awal')]) if r[header_map.get('Kuantitas Saldo Awal')] else 0
    }

# Load Imported Barang
with open('data/imported_barang.json', 'r', encoding='utf-8') as f:
    imported_list = json.load(f)

# Load Katalog Publik
with open('data/katalog_publik.json', 'r', encoding='utf-8') as f:
    public_list = json.load(f)

imported_dict = {it['kode']: it for it in imported_list}
public_dict = {it['kode']: it for it in public_list}

print(f"Total baris Excel: {len(excel_dict)}")
print(f"Total baris Imported: {len(imported_dict)}")
print(f"Total baris Publik: {len(public_dict)}")

# 1. Pengecekan Duplikasi Kode
kodes = [it['kode'] for it in imported_list]
assert len(kodes) == len(set(kodes)), "Ada duplikasi kode barang!"
print("\n[VERIFIKASI 1: KEUNIKAN KODE] SUKSES: 100% Kode Barang unik, 0 duplikat.")

# 2. Pengecekan Kebocoran Harga Beli di Katalog Publik
leaked = [it for it in public_list if 'harga_beli' in it]
assert len(leaked) == 0, "Harga beli bocor di katalog publik!"
print("[VERIFIKASI 2: KEAMANAN DATA] SUKSES: 0 field 'harga_beli' di katalog publik.")

# 3. Pengecekan 10 Sampel Acak
random.seed(42)
sample_keys = random.sample(list(excel_dict.keys()), 10)

print("\n[VERIFIKASI 3: PERBANDINGAN 10 SAMPEL ACAK EXCEL VS DATABASE]")
print("-" * 100)
for idx, k in enumerate(sample_keys, 1):
    ex = excel_dict[k]
    db_item = imported_dict[k]
    pub_item = public_dict[k]

    hrg_pub = "Minta Penawaran" if db_item['harga_jual'] == 0 else f"Rp {int(db_item['harga_jual']):,}"
    hrg_modal = f"Rp {int(db_item['harga_beli']):,}"
    is_leaked = 'YA' if 'harga_beli' in pub_item else 'TIDAK (AMAN)'

    print(f"Sampel #{idx} | SKU: {k}")
    print(f"  - Nama Excel   : {ex['nama']}")
    print(f"  - Nama DB      : {db_item['nama']}")
    print(f"  - Kat Excel    : {ex['kat']} -> Kat DB: {db_item['kategori_nama']}")
    print(f"  - Merek Excel  : {ex['merek'] or '-'} -> Merek DB: {db_item['merek'] or '-'}")
    print(f"  - Stok Excel   : {ex['stok']} -> Stok DB: {db_item['stok']}")
    print(f"  - Hrg Jual DB  : {db_item['harga_jual']} (Tampil Publik: {hrg_pub})")
    print(f"  - Hrg Modal DB : {hrg_modal} (Terekspos di Publik: {is_leaked})")
    print("-" * 100)
