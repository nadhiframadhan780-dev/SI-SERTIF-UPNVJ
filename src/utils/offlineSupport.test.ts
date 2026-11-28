import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OFFLINE_NOTICE_TITLE,
  extractOfflineCertificateDraft,
} from './offlineSupport.ts';

test('OFFLINE_NOTICE_TITLE matches required Indonesian offline notification text', () => {
  assert.equal(OFFLINE_NOTICE_TITLE, 'Anda sedang menggunakan fitur offline');
});

test('extractOfflineCertificateDraft uses PDF text locally when available', () => {
  const result = extractOfflineCertificateDraft(
    'UNIVERSITAS PEMBANGUNAN NASIONAL VETERAN JAKARTA SERTIFIKAT PENGHARGAAN Seminar Nasional Akuntansi Digital 2026 diselenggarakan oleh BEM FEB UPNVJ.',
    'sertifikat_seminar_akuntansi.pdf'
  );

  assert.equal(result.usedPdfText, true);
  assert.equal(result.namaSertifikat, 'Sertifikat Seminar Akuntansi');
  assert.match(result.deskripsi, /mode offline/i);
  assert.match(result.deskripsi, /Seminar Nasional Akuntansi Digital 2026/);
});

test('extractOfflineCertificateDraft improves generic filenames from extracted PDF text', () => {
  const result = extractOfflineCertificateDraft(
    'SERTIFIKAT PESERTA Pelatihan Analisis Data Keuangan Mahasiswa UPNVJ Tahun 2026',
    'scan (1).pdf'
  );

  assert.equal(result.usedPdfText, true);
  assert.match(result.namaSertifikat, /SERTIFIKAT PESERTA/);
});

test('extractOfflineCertificateDraft falls back cleanly when PDF or PNG has no selectable text', () => {
  const result = extractOfflineCertificateDraft(
    '',
    'pelatihan_devops_UPNVJ.pdf'
  );

  assert.equal(result.usedPdfText, false);
  assert.equal(result.namaSertifikat, 'Pelatihan Devops UPNVJ');
  assert.equal(result.deskripsi, '');

  const pngResult = extractOfflineCertificateDraft('', 'seminar_akuntansi_UPNVJ.png');
  assert.equal(pngResult.usedPdfText, false);
  assert.equal(pngResult.namaSertifikat, 'Seminar Akuntansi UPNVJ');
});
