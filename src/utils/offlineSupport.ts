import { formatTitleFromFilename } from './certificateLogic';

export const OFFLINE_NOTICE_TITLE = 'Anda sedang menggunakan fitur offline';
export const OFFLINE_NOTICE_DESCRIPTION =
  'Koneksi internet terputus atau kuota habis. Arsip PDF & PNG, pratinjau dokumen, tambah/sunting sertifikat, Syarat Skripsi, dan Backup .upnvjdats tetap aktif secara lokal.';

export interface OfflineDraftResult {
  namaSertifikat: string;
  deskripsi: string;
  usedPdfText: boolean;
}

const GENERIC_FILENAME_PATTERN =
  /^(sertifikat|certificate|dokumen|document|scan|img|image|file|pdf|untitled)(\s*\(\d+\)|\s+\d+)?$/i;

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function truncateAtWord(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const sliced = text.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

/**
 * Extracts a clean offline draft for certificate name & description from
 * locally parsed PDF text when the user has no internet / quota.
 */
export function extractOfflineCertificateDraft(
  extractedText: string,
  fileName: string
): OfflineDraftResult {
  const filenameTitle = formatTitleFromFilename(fileName);
  const cleanedText = normalizeWhitespace(extractedText);

  if (cleanedText.length < 20) {
    return {
      namaSertifikat: filenameTitle,
      deskripsi: '',
      usedPdfText: false,
    };
  }

  const baseNameNoExt = fileName
    .replace(/\.(pdf|png)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const isGenericName =
    !baseNameNoExt || GENERIC_FILENAME_PATTERN.test(baseNameNoExt);

  let derivedTitle = filenameTitle;
  if (isGenericName) {
    derivedTitle = truncateAtWord(cleanedText, 72).replace(/\.\.\.$/, '');
  }

  const snippet = truncateAtWord(cleanedText, 210);
  const deskripsi = `Ringkasan otomatis dari isi dokumen PDF (mode offline): ${snippet}`;

  return {
    namaSertifikat: derivedTitle || filenameTitle,
    deskripsi,
    usedPdfText: true,
  };
}
