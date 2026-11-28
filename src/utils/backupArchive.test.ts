import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  BackupFilePayload,
  CertificateRecord,
} from '../types/certificate';
import {
  computeCrc32,
  createUpnvjdatsBlob,
  createUpnvjdatsBlobFromRecords,
  decodeUpnvjdatsBytes,
  encodeUpnvjdatsArchive,
  readBackupFile,
  UPNVJDATS_MAGIC,
} from './backupArchive.ts';

const SAMPLE_PAYLOAD: BackupFilePayload = {
  app: 'SI-SERTIF-UPNVJ',
  version: 1,
  exportedAt: '2026-11-19T14:00:00.000Z',
  certificates: [
    {
      id: 'cert-upnvj-1',
      namaSertifikat: 'Seminar Nasional Akuntansi UPNVJ',
      deskripsi: 'Diselenggarakan oleh FEB UPN Veteran Jakarta.',
      jenisSertifikat: 'Seminar',
      tanggalDiperoleh: '2026-10-12',
      isSyaratSkripsi: true,
      fileName: 'seminar-akuntansi.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      pdfBase64: 'JVBERi0xLjQK',
      createdAt: '2026-10-12T08:00:00.000Z',
      updatedAt: '2026-10-12T08:00:00.000Z',
    },
  ],
};

const SAMPLE_RECORDS: CertificateRecord[] = [
  {
    id: 'cert-v2-1',
    namaSertifikat: 'Sertifikat Konferensi Besar',
    deskripsi: 'Dokumen sertifikat ukuran besar.',
    jenisSertifikat: 'Seminar',
    tanggalDiperoleh: '2026-11-19',
    isSyaratSkripsi: true,
    fileName: 'konferensi-besar.pdf',
    fileSize: 128,
    mimeType: 'application/pdf',
    pdfBlob: new Blob(['%PDF-1.4\n%LargeBinarySampleContent\n%%EOF'], {
      type: 'application/pdf',
    }),
    createdAt: '2026-11-19T08:00:00.000Z',
    updatedAt: '2026-11-19T08:00:00.000Z',
  },
];

test('createUpnvjdatsBlobFromRecords creates streaming v2 .upnvjdats archive and restores exact Blob', async () => {
  const archiveBlob = await createUpnvjdatsBlobFromRecords(SAMPLE_RECORDS);
  assert.equal(archiveBlob.type, 'application/octet-stream');

  const head = new Uint8Array(await archiveBlob.slice(0, 9).arrayBuffer());
  assert.deepEqual(Array.from(head.subarray(0, 8)), Array.from(UPNVJDATS_MAGIC));
  assert.equal(head[8], 2);

  const decoded = await readBackupFile(archiveBlob);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.format, 'upnvjdats-v2');
  assert.equal(decoded.records?.length, 1);
  assert.equal(decoded.records?.[0].namaSertifikat, 'Sertifikat Konferensi Besar');
  assert.equal(
    await decoded.records?.[0].pdfBlob.text(),
    await SAMPLE_RECORDS[0].pdfBlob.text()
  );
});

test('v2 .upnvjdats archive detects bit-level corruption in PDF payload', async () => {
  const archiveBlob = await createUpnvjdatsBlobFromRecords(SAMPLE_RECORDS);
  const bytes = new Uint8Array(await archiveBlob.arrayBuffer());
  bytes[bytes.length - 1] ^= 0xff;

  const corrupted = await readBackupFile(new Blob([bytes]));
  assert.equal(corrupted.valid, false);
  assert.match(corrupted.error || '', /integritas|rusak/i);
});

test('createUpnvjdatsBlobFromRecords creates streaming v3 .upnvjdats archive for multi-file PDF + PNG certificates', async () => {
  const pdfBlob = new Blob(['%PDF-1.4\n%SeminarContent\n%%EOF'], {
    type: 'application/pdf',
  });
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
  ]);
  const pngBlob = new Blob([pngBytes], { type: 'image/png' });

  const multiRecord: CertificateRecord = {
    id: 'cert-v3-multi',
    namaSertifikat: 'Seminar Akuntansi Multi Lampiran',
    deskripsi: 'Memiliki 1 PDF dan 1 PNG.',
    jenisSertifikat: 'Seminar',
    tanggalDiperoleh: '2026-11-27',
    isSyaratSkripsi: true,
    fileName: 'seminar.pdf',
    fileSize: pdfBlob.size + pngBlob.size,
    mimeType: 'application/pdf',
    pdfBlob,
    attachments: [
      {
        id: 'att-pdf',
        fileName: 'seminar.pdf',
        fileSize: pdfBlob.size,
        mimeType: 'application/pdf',
        blob: pdfBlob,
      },
      {
        id: 'att-png',
        fileName: 'seminar-bukti.png',
        fileSize: pngBlob.size,
        mimeType: 'image/png',
        blob: pngBlob,
      },
    ],
    createdAt: '2026-11-27T08:00:00.000Z',
    updatedAt: '2026-11-27T08:00:00.000Z',
  };

  const archiveBlob = await createUpnvjdatsBlobFromRecords([multiRecord]);
  const head = new Uint8Array(await archiveBlob.slice(0, 9).arrayBuffer());
  assert.deepEqual(Array.from(head.subarray(0, 8)), Array.from(UPNVJDATS_MAGIC));
  assert.equal(head[8], 3);

  const decoded = await readBackupFile(archiveBlob);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.format, 'upnvjdats-v3');
  assert.equal(decoded.records?.length, 1);

  const restored = decoded.records![0];
  assert.equal(restored.attachments?.length, 2);
  assert.equal(restored.attachments?.[0].fileName, 'seminar.pdf');
  assert.equal(restored.attachments?.[0].mimeType, 'application/pdf');
  assert.equal(restored.attachments?.[1].fileName, 'seminar-bukti.png');
  assert.equal(restored.attachments?.[1].mimeType, 'image/png');
  assert.deepEqual(
    Array.from(new Uint8Array(await restored.attachments![1].blob.arrayBuffer())),
    Array.from(pngBytes)
  );

  // Corrupt last byte of PNG attachment
  const tampered = new Uint8Array(await archiveBlob.arrayBuffer());
  tampered[tampered.length - 1] ^= 0xff;
  const corrupted = await readBackupFile(new Blob([tampered]));
  assert.equal(corrupted.valid, false);
  assert.match(corrupted.error || '', /integritas|rusak/i);
});

test('encodeUpnvjdatsArchive creates UPNVJDTS v1 binary header and round-trips with compression', async () => {
  const archive = await encodeUpnvjdatsArchive(SAMPLE_PAYLOAD);
  assert.deepEqual(
    Array.from(archive.subarray(0, 8)),
    Array.from(UPNVJDATS_MAGIC)
  );

  const decoded = await decodeUpnvjdatsBytes(archive);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.format, 'upnvjdats');
  assert.deepEqual(decoded.payload, SAMPLE_PAYLOAD);
});

test('encodeUpnvjdatsArchive round-trips without CompressionStream (raw fallback)', async () => {
  const archive = await encodeUpnvjdatsArchive(SAMPLE_PAYLOAD, {
    disableCompression: true,
  });
  assert.equal(archive[9], 0);

  const decoded = await decodeUpnvjdatsBytes(archive);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.format, 'upnvjdats');
  assert.deepEqual(decoded.payload, SAMPLE_PAYLOAD);
});

test('createUpnvjdatsBlob and readBackupFile work via Blob with octet-stream MIME', async () => {
  const blob = await createUpnvjdatsBlob(SAMPLE_PAYLOAD);
  assert.equal(blob.type, 'application/octet-stream');

  const decoded = await readBackupFile(blob);
  assert.equal(decoded.valid, true);
  assert.deepEqual(decoded.payload, SAMPLE_PAYLOAD);
});

test('decodeUpnvjdatsBytes detects corrupted or truncated .upnvjdats v1 files via CRC32/length', async () => {
  const archive = await encodeUpnvjdatsArchive(SAMPLE_PAYLOAD);
  const tampered = new Uint8Array(archive);
  tampered[tampered.length - 1] ^= 0xff;

  const tamperedResult = await decodeUpnvjdatsBytes(tampered);
  assert.equal(tamperedResult.valid, false);
  assert.match(tamperedResult.error || '', /rusak|gagal/i);

  const truncated = archive.subarray(0, 12);
  const truncatedResult = await decodeUpnvjdatsBytes(truncated);
  assert.equal(truncatedResult.valid, false);
});

test('decodeUpnvjdatsBytes accepts legacy SI-SERTIF JSON backups and rejects foreign files', async () => {
  const legacyBytes = new TextEncoder().encode(JSON.stringify(SAMPLE_PAYLOAD));
  const legacyDecoded = await decodeUpnvjdatsBytes(legacyBytes);
  assert.equal(legacyDecoded.valid, true);
  assert.equal(legacyDecoded.format, 'json-legacy');

  const randomPdf = new TextEncoder().encode('%PDF-1.4 random file');
  const rejected = await decodeUpnvjdatsBytes(randomPdf);
  assert.equal(rejected.valid, false);

  assert.equal(computeCrc32(new Uint8Array([1, 2, 3])) > 0, true);
});
