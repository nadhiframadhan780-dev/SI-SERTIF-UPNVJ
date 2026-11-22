import * as pdfjsLib from 'pdfjs-dist';
import { formatTitleFromFilename } from './certificateLogic';
import { extractOfflineCertificateDraft } from './offlineSupport';

const PDF_WORKER_URL = '/pdf.worker.min.mjs';
const PDF_WORKER_CACHE_NAME = 'si-sertif-pdf-worker-v1';

pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;

let cachedWorkerBlobUrl: string | null = null;
let workerWarmPromise: Promise<void> | null = null;

export async function warmOfflinePdfWorker(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  if (cachedWorkerBlobUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = cachedWorkerBlobUrl;
    return;
  }
  if (workerWarmPromise) return workerWarmPromise;

  workerWarmPromise = (async () => {
    try {
      const cache = await caches.open(PDF_WORKER_CACHE_NAME);
      let cachedResponse = await cache.match(PDF_WORKER_URL);

      if (
        !cachedResponse &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        const res = await fetch(PDF_WORKER_URL, { cache: 'force-cache' });
        if (res.ok) {
          await cache.put(PDF_WORKER_URL, res.clone());
          cachedResponse = res;
        }
      }

      if (cachedResponse) {
        const buf = await cachedResponse.arrayBuffer();
        cachedWorkerBlobUrl = URL.createObjectURL(
          new Blob([buf], { type: 'application/javascript' })
        );
        pdfjsLib.GlobalWorkerOptions.workerSrc = cachedWorkerBlobUrl;
      }
    } catch {
      // Keep default '/pdf.worker.min.mjs' fallback if CacheStorage is unavailable
    } finally {
      workerWarmPromise = null;
    }
  })();

  return workerWarmPromise;
}

export interface PdfExtractionResult {
  extractedText: string;
  imageBase64?: string;
  mimeType?: string;
  numPages: number;
}

export interface AiCertificateAnalysis {
  namaSertifikat: string;
  deskripsi: string;
  isFallback: boolean;
  message?: string;
}

export interface LoadedPdfHandle {
  pdf: pdfjsLib.PDFDocumentProxy;
  dispose: () => Promise<void>;
}

export async function loadPdfDocument(blob: Blob): Promise<LoadedPdfHandle> {
  await warmOfflinePdfWorker();

  if (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    blob.size > 16 * 1024 * 1024
  ) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const loadingTask = pdfjsLib.getDocument({
        url: objectUrl,
        disableAutoFetch: true,
        disableStream: false,
      });
      const pdf = await loadingTask.promise;
      return {
        pdf,
        dispose: async () => {
          try {
            await loadingTask.destroy();
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        },
      };
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      throw err;
    }
  }

  const arrayBuffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });
  const pdf = await loadingTask.promise;
  return {
    pdf,
    dispose: async () => {
      await loadingTask.destroy();
    },
  };
}

export async function extractPdfContentForAi(
  blob: Blob
): Promise<PdfExtractionResult> {
  const { pdf, dispose } = await loadPdfDocument(blob);
  try {
    const numPages = pdf.numPages;
    const maxPagesToRead = Math.min(numPages, 2);
    const textChunks: string[] = [];

    for (let pageNum = 1; pageNum <= maxPagesToRead; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        textChunks.push(pageText);
      }
    }

    const extractedText = textChunks.join('\n').trim();

    // If PDF is scanned (very little or no selectable text), render first page as compact JPEG image
    if (extractedText.length < 25) {
      const firstPage = await pdf.getPage(1);
      const baseViewport = firstPage.getViewport({ scale: 1 });
      const maxDimension =
        Math.max(baseViewport.width, baseViewport.height) || 1;
      const clampedScale = Math.min(1.35, Math.max(0.5, 1024 / maxDimension));
      const viewport = firstPage.getViewport({ scale: clampedScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await firstPage.render({
          canvasContext: ctx,
          canvas,
          viewport,
        }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
        const imageBase64 = dataUrl.split(',')[1] || '';
        return {
          extractedText,
          imageBase64,
          mimeType: 'image/jpeg',
          numPages,
        };
      }
    }

    return {
      extractedText,
      numPages,
    };
  } finally {
    await dispose().catch(() => {});
  }
}

export async function analyzeCertificatePdf(
  blob: Blob,
  fileName: string,
  externalSignal?: AbortSignal
): Promise<AiCertificateAnalysis> {
  const fallbackTitle = formatTitleFromFilename(fileName);

  let lastExtractedText = '';

  try {
    const extracted = await extractPdfContentForAi(blob);
    lastExtractedText = extracted.extractedText;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineDraft = extractOfflineCertificateDraft(
        extracted.extractedText,
        fileName
      );
      return {
        namaSertifikat: offlineDraft.namaSertifikat,
        deskripsi: offlineDraft.deskripsi,
        isFallback: true,
        message: offlineDraft.usedPdfText
          ? 'Anda sedang menggunakan fitur offline. Nama dan ringkasan diisi otomatis secara lokal dari teks PDF (silakan periksa sebelum menyimpan).'
          : 'Anda sedang menggunakan fitur offline. Nama sertifikat diisi dari nama file — silakan lengkapi deskripsi secara manual.',
      };
    }

    if (!extracted.extractedText && !extracted.imageBase64) {
      return {
        namaSertifikat: fallbackTitle,
        deskripsi: '',
        isFallback: true,
        message:
          'Isi dokumen tidak terbaca otomatis. Nama sertifikat diisi dari nama file.',
      };
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65000);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort);

    const rawApiBase = (
      (
        (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
          .env?.VITE_API_BASE_URL || ''
      ).trim()
    );
    const apiBase = /^https?:\/\//i.test(rawApiBase)
      ? rawApiBase.replace(/\/+$/, '')
      : '';

    let response: Response;
    try {
      response = await fetch(`${apiBase}/api/extract-certificate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          extractedText: extracted.extractedText,
          imageBase64: extracted.imageBase64,
          mimeType: extracted.mimeType,
          fileName,
        }),
      });
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      let fallbackMessage = errData.error;
      if (!fallbackMessage) {
        if (response.status === 413) {
          fallbackMessage =
            'Ukuran gambar pindaian terlalu besar untuk diproses AI. Nama sertifikat diisi dari nama file.';
        } else if (response.status === 504) {
          fallbackMessage =
            'Waktu tunggu layanan AI habis. Nama sertifikat diisi dari nama file.';
        } else if (response.status === 404 || response.status === 405) {
          fallbackMessage =
            'Server AI tidak tersedia di mode statis/offline ini. Nama sertifikat diisi dari nama file.';
        } else {
          fallbackMessage =
            'Pengisian otomatis AI gagal. Nama sertifikat diisi dari nama file.';
        }
      }
      return {
        namaSertifikat: fallbackTitle,
        deskripsi: '',
        isFallback: true,
        message: fallbackMessage,
      };
    }

    const data = (await response.json()) as {
      namaSertifikat?: string;
      deskripsi?: string;
    };

    const nama = (data.namaSertifikat || '').trim();
    const deskripsi = (data.deskripsi || '').trim();

    if (!nama) {
      return {
        namaSertifikat: fallbackTitle,
        deskripsi,
        isFallback: true,
        message:
          'AI tidak menemukan judul sertifikat. Nama sertifikat diisi dari nama file.',
      };
    }

    return {
      namaSertifikat: nama,
      deskripsi,
      isFallback: false,
    };
  } catch {
    const isOfflineNow =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const offlineDraft = extractOfflineCertificateDraft(
      lastExtractedText,
      fileName
    );
    return {
      namaSertifikat: offlineDraft.namaSertifikat,
      deskripsi: offlineDraft.deskripsi,
      isFallback: true,
      message: isOfflineNow
        ? offlineDraft.usedPdfText
          ? 'Anda sedang menggunakan fitur offline. Nama dan ringkasan diisi otomatis secara lokal dari teks PDF.'
          : 'Anda sedang menggunakan fitur offline. Nama sertifikat diisi dari nama file.'
        : 'Pengisian otomatis gagal (periksa koneksi). Nama sertifikat diisi dari nama file.',
    };
  }
}

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Creates a valid minimal PDF 1.4 document Blob in-memory for demo/sample certificates.
 */
export function createSamplePdfBlob(params: {
  title: string;
  organizer: string;
  recipient: string;
  dateLabel: string;
  category: string;
}): Blob {
  const lines = [
    'BT',
    '/F1 14 Tf',
    '72 740 Td',
    `(UNIVERSITAS PEMBANGUNAN NASIONAL "VETERAN" JAKARTA) Tj`,
    '0 -28 Td',
    '/F1 22 Tf',
    `(SERTIFIKAT PENGHARGAAN) Tj`,
    '0 -32 Td',
    '/F1 12 Tf',
    `(Diberikan kepada: ${escapePdfText(params.recipient)}) Tj`,
    '0 -26 Td',
    '/F1 14 Tf',
    `(${escapePdfText(params.title)}) Tj`,
    '0 -24 Td',
    '/F1 11 Tf',
    `(Kategori: ${escapePdfText(params.category)}) Tj`,
    '0 -20 Td',
    `(Penyelenggara: ${escapePdfText(params.organizer)}) Tj`,
    '0 -20 Td',
    `(Tanggal Diperoleh: ${escapePdfText(params.dateLabel)}) Tj`,
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${lines.length} >>\nstream\n${lines}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}
