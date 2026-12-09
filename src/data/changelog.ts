import type { ReleaseNote } from '../types/update';

export const APP_VERSION = '1.0.0';

export const APP_RELEASES: ReleaseNote[] = [
  {
    version: '1.0.0',
    dateLabel: '8 Desember 2026',
    title: 'Rilis Resmi v1.0.0 — Aplikasi Desktop MSI Fullscreen & PWA Lengkap',
    summary:
      'Rilis resmi SI-SERTIF UPNVJ v1.0.0 untuk aplikasi desktop Windows (.msi) mode layar penuh tanpa bilah judul bawaan OS serta versi web PWA dengan dukungan PDF & PNG multi-lampiran.',
    highlights: [
      'Paket Aplikasi Desktop Windows (.msi): berjalan langsung dalam mode Fullscreen tanpa bilah judul jendela OS di bagian atas serta penyimpanan lokal persisten.',
      'Dukungan unggah sertifikat format PDF (.pdf) dan gambar PNG (.png) hingga 1 GB per file, termasuk multi-lampiran dalam satu sertifikat.',
      'Mode Offline Penuh dengan notifikasi status otomatis serta pratinjau dokumen PDF dan PNG yang tetap aktif tanpa koneksi internet.',
      'Arsip Backup & Restore berformat resmi .upnvjdats v3 dengan verifikasi integritas CRC32 lintas perangkat.',
      'Pemantau Syarat Wajib Skripsi (target 5 sertifikat), monitor sisa penyimpanan perangkat, dan halaman Telusuri Cepat portal UPNVJ.',
    ],
  },
];
