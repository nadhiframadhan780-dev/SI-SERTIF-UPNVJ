import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  CertificateAttachment,
  CertificateFormValues,
  CertificateRecord,
} from '../types/certificate';
import {
  formatFileSize,
  getFileFormatLabel,
  normalizeAttachmentMimeType,
  summarizeAttachmentFormats,
  validateCertificateFile,
  validateCertificateForm,
  type FormValidationErrors,
} from '../utils/certificateLogic';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { analyzeCertificateFile } from '../utils/pdfService';
import { DeviceStorageCard } from './DeviceStorageCard';
import { PdfPreviewer } from './PdfPreviewer';
import { useFeedback } from './ToastProvider';

interface AddCertificateViewProps {
  jenisSuggestions: string[];
  certificatesTotalBytes?: number;
  onSaveCertificate: (record: CertificateRecord) => Promise<void>;
  onSuccessNavigate: () => void;
}

function createAttachmentId(index: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `att-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;
}

export const AddCertificateView: React.FC<AddCertificateViewProps> = ({
  jenisSuggestions,
  certificatesTotalBytes = 0,
  onSaveCertificate,
  onSuccessNavigate,
}) => {
  const { showToast } = useFeedback();
  const isOnline = useOnlineStatus();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const [attachments, setAttachments] = useState<CertificateAttachment[]>([]);
  const [activeAttachmentId, setActiveAttachmentId] = useState<string | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);

  const [values, setValues] = useState<CertificateFormValues>({
    namaSertifikat: '',
    deskripsi: '',
    jenisSertifikat: '',
    tanggalDiperoleh: new Date().toISOString().slice(0, 10),
    isSyaratSkripsi: false,
  });
  const [errors, setErrors] = useState<FormValidationErrors>({});
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [saving, setSaving] = useState(false);

  const filteredSuggestions = jenisSuggestions.filter((item) =>
    item.toLowerCase().includes(values.jenisSertifikat.trim().toLowerCase())
  );

  const activeAttachment =
    attachments.find((att) => att.id === activeAttachmentId) ||
    attachments[0] ||
    null;

  const totalPendingBytes = attachments.reduce(
    (sum, att) => sum + att.fileSize,
    0
  );

  const runAnalysisForAttachment = async (
    attachment: CertificateAttachment,
    options?: { forceOverwrite?: boolean }
  ) => {
    aiAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    aiAbortRef.current = abortCtrl;

    setAnalyzingAi(true);
    setAiStatusNote(
      `Membaca ${attachment.fileName} (${getFileFormatLabel(attachment)}) dan menganalisis metadata...`
    );

    const analysis = await analyzeCertificateFile(
      attachment.blob,
      attachment.fileName,
      attachment.mimeType,
      abortCtrl.signal
    );
    if (aiAbortRef.current !== abortCtrl || abortCtrl.signal.aborted) return;
    setAnalyzingAi(false);

    setValues((prev) => ({
      ...prev,
      namaSertifikat: options?.forceOverwrite
        ? analysis.namaSertifikat || prev.namaSertifikat
        : prev.namaSertifikat.trim()
        ? prev.namaSertifikat
        : analysis.namaSertifikat,
      deskripsi: options?.forceOverwrite
        ? analysis.deskripsi || prev.deskripsi
        : prev.deskripsi.trim()
        ? prev.deskripsi
        : analysis.deskripsi,
    }));

    setErrors((prev) => ({
      ...prev,
      namaSertifikat: undefined,
      deskripsi: analysis.deskripsi ? undefined : prev.deskripsi,
    }));

    if (analysis.isFallback) {
      setAiStatusNote(
        analysis.message ||
          'Pengisian otomatis AI gagal, nama sertifikat diisi dari nama file.'
      );
      showToast(
        'warning',
        'Pengisian Otomatis Terbatas',
        analysis.message ||
          'Nama sertifikat diisi dari nama file. Silakan lengkapi atau sunting secara manual.'
      );
    } else {
      setAiStatusNote(
        `Nama sertifikat dan deskripsi berhasil diisi otomatis dari ${attachment.fileName}. Anda dapat menyuntingnya bila perlu.`
      );
      showToast(
        'success',
        'Sertifikat Berhasil Dianalisis',
        `Nama dan deskripsi terisi otomatis dari file ${getFileFormatLabel(attachment)}.`
      );
    }
  };

  const handleFilesChosen = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);

    const validAttachments: CertificateAttachment[] = [];
    const rejectedMessages: string[] = [];

    incoming.forEach((file, idx) => {
      const validation = validateCertificateFile(file);
      if (!validation.valid) {
        rejectedMessages.push(`${file.name}: ${validation.error}`);
        return;
      }
      validAttachments.push({
        id: createAttachmentId(idx),
        fileName: file.name,
        fileSize: file.size,
        mimeType: normalizeAttachmentMimeType(file),
        blob: file,
      });
    });

    if (rejectedMessages.length > 0) {
      const firstError = rejectedMessages[0];
      setErrors((prev) => ({ ...prev, pdf: firstError }));
      showToast('error', 'Sebagian atau Semua File Ditolak', firstError);
    }

    if (validAttachments.length === 0) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const hadExistingFiles = attachments.length > 0;
    const mergedAttachments = [...attachments, ...validAttachments];
    setAttachments(mergedAttachments);
    setActiveAttachmentId(validAttachments[0].id);
    setErrors((prev) => ({ ...prev, pdf: undefined }));

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    if (!hadExistingFiles) {
      await runAnalysisForAttachment(validAttachments[0], {
        forceOverwrite: true,
      });
    } else {
      showToast(
        'success',
        `${validAttachments.length} File Ditambahkan`,
        `Total ${mergedAttachments.length} lampiran (${summarizeAttachmentFormats(mergedAttachments)}) siap disimpan dalam sertifikat ini.`
      );
    }
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    const remaining = attachments.filter((att) => att.id !== attachmentId);
    setAttachments(remaining);

    if (remaining.length === 0) {
      aiAbortRef.current?.abort();
      setAnalyzingAi(false);
      setActiveAttachmentId(null);
      setAiStatusNote(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    if (activeAttachmentId === attachmentId) {
      setActiveAttachmentId(remaining[0].id);
    }
  };

  const handleClearAllFiles = () => {
    aiAbortRef.current?.abort();
    setAnalyzingAi(false);
    setAttachments([]);
    setActiveAttachmentId(null);
    setAiStatusNote(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = validateCertificateForm(values, {
      requirePdf: true,
      hasPdf: attachments.length > 0,
    });

    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      showToast(
        'error',
        'Data Belum Lengkap',
        'Periksa kembali kolom yang ditandai merah sebelum menyimpan.'
      );
      return;
    }

    if (attachments.length === 0) return;

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cert-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const primary = attachments[0];
      const record: CertificateRecord = {
        id,
        namaSertifikat: values.namaSertifikat.trim(),
        deskripsi: values.deskripsi.trim(),
        jenisSertifikat: values.jenisSertifikat.trim(),
        tanggalDiperoleh: values.tanggalDiperoleh,
        isSyaratSkripsi: values.isSyaratSkripsi,
        fileName: primary.fileName,
        fileSize: totalPendingBytes,
        mimeType: primary.mimeType,
        pdfBlob: primary.blob,
        attachments,
        createdAt: now,
        updatedAt: now,
      };

      await onSaveCertificate(record);
      onSuccessNavigate();
    } catch (err) {
      const isQuotaError =
        err instanceof Error && err.name === 'QuotaExceededError';
      showToast(
        'error',
        isQuotaError
          ? 'Ruang Penyimpanan Penuh'
          : 'Gagal Menyimpan Sertifikat',
        isQuotaError
          ? 'Ruang penyimpanan browser/perangkat tidak mencukupi untuk file sertifikat ini. Kosongkan penyimpanan atau buat backup terlebih dahulu.'
          : 'Terjadi kendala saat menyimpan file ke IndexedDB browser.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          Tambah Sertifikat Baru
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Unggah dokumen sertifikat berformat PDF atau gambar PNG (bisa lebih
          dari satu file per sertifikat, maks. 1 GB/file).{' '}
          {isOnline
            ? 'Nama dan deskripsi akan dianalisis otomatis, lalu lengkapi jenis dan tanggalnya.'
            : 'Anda sedang menggunakan fitur offline — file PDF maupun PNG tetap bisa diunggah, dipratinjau, dan disimpan secara lokal.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left: Multi-file PDF & PNG Upload + Live Preview */}
        <div className="space-y-4 xl:col-span-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFilesChosen(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-teal-500 bg-teal-50/70'
                : errors.pdf
                ? 'border-red-300 bg-red-50/30'
                : 'border-slate-300 bg-white hover:border-teal-400'
            }`}
          >
            <input
              ref={fileInputRef}
              id="certificate-upload-input"
              type="file"
              accept=".pdf,.png,application/pdf,image/png"
              multiple
              onChange={(e) => void handleFilesChosen(e.target.files)}
              className="sr-only"
            />

            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
              <UploadCloud className="h-6 w-6" />
            </div>

            {attachments.length > 0 ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm font-semibold text-slate-900 tabular-nums">
                  {attachments.length} File Lampiran Terpilih
                </p>
                <p className="font-mono text-xs text-slate-500 tabular-nums">
                  Total {formatFileSize(totalPendingBytes)} · Format:{' '}
                  {summarizeAttachmentFormats(attachments)}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <label
                    htmlFor="certificate-upload-input"
                    className="cursor-pointer inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah File Lain (PDF / PNG)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleClearAllFiles}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus Semua</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  Seret dan lepas file PDF atau PNG sertifikat ke sini
                </p>
                <p className="text-xs text-slate-500">
                  Mendukung format PDF (.pdf) dan gambar PNG (.png), bisa
                  mengunggah lebih dari satu file untuk sertifikat yang sama
                  (maks. 1 GB/file)
                </p>
                <div className="pt-2">
                  <label
                    htmlFor="certificate-upload-input"
                    className="cursor-pointer inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-700"
                  >
                    <FileUp className="h-4 w-4" />
                    <span>Pilih File PDF / PNG</span>
                  </label>
                </div>
              </div>
            )}

            {errors.pdf && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-red-600">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errors.pdf}</span>
              </p>
            )}
          </div>

          {/* Attachment Queue List */}
          {attachments.length > 0 && (
            <section
              aria-label="Daftar lampiran sertifikat"
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="text-xs font-bold text-slate-900 tabular-nums">
                  Lampiran Sertifikat ({attachments.length} File)
                </h2>
                <span className="text-xs text-slate-500">
                  Klik file untuk pratinjau
                </span>
              </div>
              <ul className="divide-y divide-slate-100">
                {attachments.map((att, index) => {
                  const isActive = activeAttachment?.id === att.id;
                  const formatLabel = getFileFormatLabel(att);
                  const isPng = formatLabel === 'PNG';

                  return (
                    <li
                      key={att.id}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                        isActive ? 'bg-teal-50/70' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveAttachmentId(att.id)}
                        aria-label={`Pratinjau file ${att.fileName}`}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                            isPng
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-teal-50 text-teal-700'
                          }`}
                        >
                          {isPng ? (
                            <ImageIcon className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <FileText className="h-4 w-4" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {index + 1}. {att.fileName}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 tabular-nums">
                            <span className="font-semibold text-slate-700">
                              {formatLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">
                              {formatFileSize(att.fileSize)}
                            </span>
                            {isActive && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                                  <Eye className="h-3 w-3" />
                                  Ditampilkan
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void runAnalysisForAttachment(att, {
                              forceOverwrite: true,
                            })
                          }
                          disabled={analyzingAi}
                          aria-label={`Analisis AI dari ${att.fileName}`}
                          title="Isi otomatis nama & deskripsi dari file ini"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition-colors hover:border-teal-300 hover:text-teal-700 disabled:opacity-40 whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3 text-teal-600" />
                          <span className="hidden sm:inline">Ekstrak</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(att.id)}
                          aria-label={`Hapus file ${att.fileName}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {activeAttachment && (
            <PdfPreviewer
              pdfBlob={activeAttachment.blob}
              fileName={activeAttachment.fileName}
              mimeType={activeAttachment.mimeType}
              maxHeightClass="max-h-[480px]"
            />
          )}

          <DeviceStorageCard
            certificatesTotalBytes={certificatesTotalBytes + totalPendingBytes}
            variant="compact"
          />
        </div>

        {/* Right: Metadata Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 xl:col-span-6"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <h2 className="text-base font-bold text-slate-900">
              Detail Informasi Sertifikat
            </h2>
            {analyzingAi && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Menganalisis AI...</span>
              </span>
            )}
          </div>

          {analyzingAi && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-900">
              <div className="flex items-center gap-3">
                <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin text-teal-600" />
                <div>
                  <p className="font-semibold">
                    Sedang membaca isi sertifikat...
                  </p>
                  <p className="text-teal-700 mt-0.5">
                    Nama sertifikat dan deskripsi kegiatan sedang diekstrak
                    otomatis.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const ctrl = aiAbortRef.current;
                  aiAbortRef.current = null;
                  ctrl?.abort();
                  setAnalyzingAi(false);
                  setAiStatusNote(
                    'Pengisian manual diaktifkan. Silakan lengkapi nama dan deskripsi sertifikat.'
                  );
                }}
                className="rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap"
              >
                Isi Manual
              </button>
            </div>
          )}

          {!analyzingAi && aiStatusNote && (
            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <Sparkles
                className="mt-0.5 h-4 w-4 shrink-0 text-teal-600"
                aria-hidden="true"
              />
              <span>{aiStatusNote}</span>
            </div>
          )}

          {/* Nama Sertifikat */}
          <div>
            <label
              htmlFor="add-nama"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Nama Sertifikat <span className="text-red-500">*</span>
            </label>
            <input
              id="add-nama"
              type="text"
              value={values.namaSertifikat}
              onChange={(e) => {
                setValues((v) => ({ ...v, namaSertifikat: e.target.value }));
                setErrors((err) => ({ ...err, namaSertifikat: undefined }));
              }}
              placeholder="Contoh: Sertifikat Peserta Seminar Nasional Keamanan Siber"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                errors.namaSertifikat
                  ? 'border-red-300 focus:ring-red-200'
                  : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
              }`}
            />
            {errors.namaSertifikat && (
              <p className="mt-1 text-xs text-red-600">
                {errors.namaSertifikat}
              </p>
            )}
          </div>

          {/* Deskripsi */}
          <div>
            <label
              htmlFor="add-deskripsi"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Deskripsi Singkat <span className="text-red-500">*</span>
            </label>
            <textarea
              id="add-deskripsi"
              rows={3}
              value={values.deskripsi}
              onChange={(e) => {
                setValues((v) => ({ ...v, deskripsi: e.target.value }));
                setErrors((err) => ({ ...err, deskripsi: undefined }));
              }}
              placeholder="Ringkasan kegiatan, penyelenggara, dan keterangan penerima sertifikat (1–3 kalimat)"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                errors.deskripsi
                  ? 'border-red-300 focus:ring-red-200'
                  : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
              }`}
            />
            {errors.deskripsi && (
              <p className="mt-1 text-xs text-red-600">{errors.deskripsi}</p>
            )}
          </div>

          {/* Jenis & Tanggal */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative">
              <label
                htmlFor="add-jenis"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Jenis Sertifikat <span className="text-red-500">*</span>
              </label>
              <input
                id="add-jenis"
                type="text"
                autoComplete="off"
                value={values.jenisSertifikat}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
                onChange={(e) => {
                  setValues((v) => ({ ...v, jenisSertifikat: e.target.value }));
                  setErrors((err) => ({ ...err, jenisSertifikat: undefined }));
                  setShowSuggestions(true);
                }}
                placeholder="Ketik atau pilih jenis..."
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                  errors.jenisSertifikat
                    ? 'border-red-300 focus:ring-red-200'
                    : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
                }`}
              />
              {showSuggestions && filteredSuggestions.length > 0 && (
                <ul
                  aria-label="Saran jenis sertifikat"
                  className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                >
                  {filteredSuggestions.map((item) => (
                    <li key={item}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setValues((v) => ({ ...v, jenisSertifikat: item }));
                          setErrors((err) => ({
                            ...err,
                            jenisSertifikat: undefined,
                          }));
                          setShowSuggestions(false);
                        }}
                        className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                      >
                        {item}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {errors.jenisSertifikat && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.jenisSertifikat}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="add-tanggal"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Tanggal Diperoleh <span className="text-red-500">*</span>
              </label>
              <input
                id="add-tanggal"
                type="date"
                value={values.tanggalDiperoleh}
                onChange={(e) => {
                  setValues((v) => ({
                    ...v,
                    tanggalDiperoleh: e.target.value,
                  }));
                  setErrors((err) => ({
                    ...err,
                    tanggalDiperoleh: undefined,
                  }));
                }}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                  errors.tanggalDiperoleh
                    ? 'border-red-300 focus:ring-red-200'
                    : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
                }`}
              />
              {errors.tanggalDiperoleh && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.tanggalDiperoleh}
                </p>
              )}
            </div>
          </div>

          {/* Syarat Skripsi Checkbox */}
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-amber-50/40 p-4 transition-colors hover:border-teal-300">
            <input
              type="checkbox"
              checked={values.isSyaratSkripsi}
              onChange={(e) =>
                setValues((v) => ({ ...v, isSyaratSkripsi: e.target.checked }))
              }
              className="mt-0.5 h-4.5 w-4.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <div>
              <span className="block text-sm font-semibold text-slate-900">
                Sertifikat ini dapat digunakan sebagai syarat skripsi
              </span>
              <span className="block text-xs text-slate-600 mt-0.5">
                Jika dicentang, sertifikat otomatis masuk ke kelompok{' '}
                <strong>Syarat Wajib Skripsi</strong>.
              </span>
            </div>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={saving || analyzingAi}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <CheckCircle2 className="h-4.5 w-4.5" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : attachments.length > 1
                  ? `Simpan Sertifikat (${attachments.length} File)`
                  : 'Simpan Sertifikat'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
