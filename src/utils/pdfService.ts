import * as pdfjsLib from 'pdfjs-dist';
import { formatTitleFromFilename, isPngAttachment } from './certificateLogic';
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

async function encodeImageBlobForAi(
  blob: Blob
): Promise<{ imageBase64: string; mimeType: string }> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal membaca gambar PNG.'));
      image.src = objectUrl;
    });

    const maxDimension =
      Math.max(img.naturalWidth || 1, img.naturalHeight || 1) || 1;
    const scale = maxDimension > 1280 ? 1280 / maxDimension : 1;
    const width = Math.max(1, Math.floor((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.floor((img.naturalHeight || 600) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Konteks kanvas tidak tersedia.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngDataUrl = canvas.toDataURL('image/png');
    const pngBase64 = pngDataUrl.split(',')[1] || '';
    // Keep Vercel serverless payload comfortably below 4.5 MB limit
    if (pngBase64.length > 0 && pngBase64.length <= 1_800_000) {
      return { imageBase64: pngBase64, mimeType: 'image/png' };
    }

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.82);
    return {
      imageBase64: jpegDataUrl.split(',')[1] || '',
      mimeType: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function analyzeCertificateFile(
  blob: Blob,
  fileName: string,
  mimeType?: string,
  externalSignal?: AbortSignal
): Promise<AiCertificateAnalysis> {
  const fallbackTitle = formatTitleFromFilename(fileName);
  const isPng = isPngAttachment({ fileName, mimeType, type: blob.type });

  let lastExtractedText = '';

  try {
    let extractedText = '';
    let imageBase64: string | undefined;
    let payloadMimeType: string | undefined;

    if (isPng) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          namaSertifikat: fallbackTitle,
          deskripsi: '',
          isFallback: true,
          message:
            'Anda sedang menggunakan fitur offline. Nama sertifikat diisi dari nama file PNG — silakan lengkapi deskripsi secara manual.',
        };
      }
      const encoded = await encodeImageBlobForAi(blob);
      imageBase64 = encoded.imageBase64;
      payloadMimeType = encoded.mimeType;
    } else {
      const extracted = await extractPdfContentForAi(blob);
      extractedText = extracted.extractedText;
      imageBase64 = extracted.imageBase64;
      payloadMimeType = extracted.mimeType;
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
    }

    if (!extractedText && !imageBase64) {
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
          extractedText,
          imageBase64,
          mimeType: payloadMimeType,
          fileName,
        }),
      });
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }

    if (!response.ok) {
      const offlineDraft = extractOfflineCertificateDraft(
        lastExtractedText,
        fileName
      );
      if (offlineDraft.usedPdfText) {
        return {
          namaSertifikat: offlineDraft.namaSertifikat,
          deskripsi: offlineDraft.deskripsi,
          isFallback: true,
          message:
            'Nama dan ringkasan diisi otomatis secara lokal dari teks dokumen PDF.',
        };
      }

      const errData = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      let fallbackMessage = errData.error;
      if (!fallbackMessage) {
        if (response.status === 413) {
          fallbackMessage =
            'Ukuran gambar terlalu besar untuk diproses AI. Nama sertifikat diisi dari nama file.';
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

export async function analyzeCertificatePdf(
  blob: Blob,
  fileName: string,
  externalSignal?: AbortSignal
): Promise<AiCertificateAnalysis> {
  return analyzeCertificateFile(blob, fileName, blob.type, externalSignal);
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
