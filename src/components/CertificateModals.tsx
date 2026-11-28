import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CertificateAttachment,
  CertificateFormValues,
  CertificateRecord,
} from '../types/certificate';
import {
  formatFileSize,
  formatIndonesianDate,
  getCertificateAttachments,
  getCertificateTotalSize,
  getFileFormatLabel,
  normalizeAttachmentMimeType,
  summarizeAttachmentFormats,
  validateCertificateFile,
  validateCertificateForm,
  type FormValidationErrors,
} from '../utils/certificateLogic';
import { PdfPreviewer } from './PdfPreviewer';
import { useFeedback } from './ToastProvider';

interface DetailModalProps {
  certificate: CertificateRecord | null;
  onClose: () => void;
  onEdit: (cert: CertificateRecord) => void;
  onDelete: (cert: CertificateRecord) => void;
  onDownload: (
    cert: CertificateRecord,
    attachment?: CertificateAttachment
  ) => void;
}

export const CertificateDetailModal: React.FC<DetailModalProps> = ({
  certificate,
  onClose,
  onEdit,
  onDelete,
  onDownload,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  const attachments = useMemo(
    () => (certificate ? getCertificateAttachments(certificate) : []),
    [certificate]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [certificate?.id]);

  if (!certificate) return null;

  const safeIndex = Math.min(activeIndex, Math.max(0, attachments.length - 1));
  const activeAttachment = attachments[safeIndex] || attachments[0];
  const totalSize = getCertificateTotalSize(certificate);
  const formatSummary = summarizeAttachmentFormats(attachments);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2
              id="detail-modal-title"
              className="text-lg font-bold text-slate-900 leading-snug"
            >
              {certificate.namaSertifikat}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-medium text-teal-700">
                {certificate.jenisSertifikat}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {formatIndonesianDate(certificate.tanggalDiperoleh)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {attachments.length} File ({formatSummary})
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatFileSize(totalSize)}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  certificate.isSyaratSkripsi
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {certificate.isSyaratSkripsi ? (
                  <>
                    <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                    Syarat Wajib Skripsi
                  </>
                ) : (
                  'Non-Skripsi'
                )}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail sertifikat"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Deskripsi Kegiatan
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {certificate.deskripsi}
            </p>
          </div>

          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Pratinjau Dokumen Sertifikat ({attachments.length} File)
              </h3>
              {attachments.length > 1 && activeAttachment && (
                <button
                  type="button"
                  onClick={() => onDownload(certificate, activeAttachment)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    Unduh File Ini ({getFileFormatLabel(activeAttachment)})
                  </span>
                </button>
              )}
            </div>

            {/* Interactive File Switcher */}
            {attachments.length > 1 && (
              <div
                className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5"
                role="tablist"
                aria-label="Pilih lampiran sertifikat"
              >
                {attachments.map((att, idx) => {
                  const isActive = idx === safeIndex;
                  const label = getFileFormatLabel(att);
                  const isPng = label === 'PNG';
                  return (
                    <button
                      key={att.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveIndex(idx)}
                      className={`inline-flex max-w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-white text-teal-800 shadow-xs ring-1 ring-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isPng ? (
                        <ImageIcon
                          className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          className="h-3.5 w-3.5 shrink-0 text-teal-600"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate max-w-[180px]">
                        {idx + 1}. {att.fileName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        ({label})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeAttachment && (
              <PdfPreviewer
                pdfBlob={activeAttachment.blob}
                fileName={activeAttachment.fileName}
                mimeType={activeAttachment.mimeType}
                maxHeightClass="max-h-[420px]"
              />
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
          <button
            type="button"
            onClick={() => onDelete(certificate)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4" />
            <span>Hapus</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onEdit(certificate)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Edit3 className="h-4 w-4 text-teal-700" />
              <span>Edit Data & File</span>
            </button>
            <button
              type="button"
              onClick={() => onDownload(certificate)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>
                {attachments.length > 1
                  ? `Unduh Semua (${attachments.length} File)`
                  : `Unduh ${formatSummary}`}
              </span>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

interface EditModalProps {
  certificate: CertificateRecord | null;
  jenisSuggestions: string[];
  onClose: () => void;
  onSave: (
    id: string,
    values: CertificateFormValues,
    updatedAttachments?: CertificateAttachment[]
  ) => Promise<void>;
}

function createEditAttachmentId(idx: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `att-edit-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
}

export const CertificateEditModal: React.FC<EditModalProps> = ({
  certificate,
  jenisSuggestions,
  onClose,
  onSave,
}) => {
  const { showToast } = useFeedback();
  const addFileInputRef = useRef<HTMLInputElement | null>(null);

  const [values, setValues] = useState<CertificateFormValues>({
    namaSertifikat: '',
    deskripsi: '',
    jenisSertifikat: '',
    tanggalDiperoleh: '',
    isSyaratSkripsi: false,
  });
  const [attachments, setAttachments] = useState<CertificateAttachment[]>([]);
  const [errors, setErrors] = useState<FormValidationErrors>({});
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (certificate) {
      setValues({
        namaSertifikat: certificate.namaSertifikat,
        deskripsi: certificate.deskripsi,
        jenisSertifikat: certificate.jenisSertifikat,
        tanggalDiperoleh: certificate.tanggalDiperoleh,
        isSyaratSkripsi: certificate.isSyaratSkripsi,
      });
      setAttachments(getCertificateAttachments(certificate));
      setErrors({});
    }
  }, [certificate]);

  if (!certificate) return null;

  const filteredSuggestions = jenisSuggestions.filter((item) =>
    item.toLowerCase().includes(values.jenisSertifikat.trim().toLowerCase())
  );

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const validNew: CertificateAttachment[] = [];
    const invalidMsgs: string[] = [];

    Array.from(fileList).forEach((file, idx) => {
      const check = validateCertificateFile(file);
      if (!check.valid) {
        invalidMsgs.push(`${file.name}: ${check.error}`);
        return;
      }
      validNew.push({
        id: createEditAttachmentId(idx),
        fileName: file.name,
        fileSize: file.size,
        mimeType: normalizeAttachmentMimeType(file),
        blob: file,
      });
    });

    if (invalidMsgs.length > 0) {
      showToast('error', 'File Ditolak', invalidMsgs[0]);
    }
    if (validNew.length > 0) {
      setAttachments((prev) => [...prev, ...validNew]);
      setErrors((err) => ({ ...err, pdf: undefined }));
    }
    if (addFileInputRef.current) {
      addFileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    if (attachments.length <= 1) {
      showToast(
        'warning',
        'Minimal 1 File Lampiran',
        'Setiap sertifikat harus memiliki minimal satu file PDF atau PNG.'
      );
      return;
    }
    setAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateCertificateForm(values, {
      requirePdf: true,
      hasPdf: attachments.length > 0,
    });
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }
    setSaving(true);
    try {
      await onSave(
        certificate.id,
        {
          ...values,
          namaSertifikat: values.namaSertifikat.trim(),
          deskripsi: values.deskripsi.trim(),
          jenisSertifikat: values.jenisSertifikat.trim(),
        },
        attachments
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-modal-title"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="edit-modal-title" className="text-base font-bold text-slate-900">
            Edit Informasi Sertifikat
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form edit"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] overflow-y-auto p-6 space-y-4">
          <div>
            <label
              htmlFor="edit-nama"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Nama Sertifikat <span className="text-red-500">*</span>
            </label>
            <input
              id="edit-nama"
              type="text"
              value={values.namaSertifikat}
              onChange={(e) => {
                setValues((v) => ({ ...v, namaSertifikat: e.target.value }));
                setErrors((err) => ({ ...err, namaSertifikat: undefined }));
              }}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                errors.namaSertifikat
                  ? 'border-red-300 focus:ring-red-200'
                  : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
              }`}
            />
            {errors.namaSertifikat && (
              <p className="mt-1 text-xs text-red-600">{errors.namaSertifikat}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="edit-deskripsi"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Deskripsi Singkat <span className="text-red-500">*</span>
            </label>
            <textarea
              id="edit-deskripsi"
              rows={3}
              value={values.deskripsi}
              onChange={(e) => {
                setValues((v) => ({ ...v, deskripsi: e.target.value }));
                setErrors((err) => ({ ...err, deskripsi: undefined }));
              }}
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative">
              <label
                htmlFor="edit-jenis"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Jenis Sertifikat <span className="text-red-500">*</span>
              </label>
              <input
                id="edit-jenis"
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
                placeholder="Misal: Seminar, Pelatihan..."
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 ${
                  errors.jenisSertifikat
                    ? 'border-red-300 focus:ring-red-200'
                    : 'border-slate-200 focus:border-teal-500 focus:ring-teal-100'
                }`}
              />
              {showSuggestions && filteredSuggestions.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                  {filteredSuggestions.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setValues((v) => ({ ...v, jenisSertifikat: s }));
                          setErrors((err) => ({
                            ...err,
                            jenisSertifikat: undefined,
                          }));
                          setShowSuggestions(false);
                        }}
                        className="w-full px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                      >
                        {s}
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
                htmlFor="edit-tanggal"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Tanggal Diperoleh <span className="text-red-500">*</span>
              </label>
              <input
                id="edit-tanggal"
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

          {/* Attachments Manager inside Edit Modal */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 tabular-nums">
                File Lampiran ({attachments.length} File ·{' '}
                {summarizeAttachmentFormats(attachments)})
              </span>
              <input
                ref={addFileInputRef}
                id="edit-add-files-input"
                type="file"
                accept=".pdf,.png,application/pdf,image/png"
                multiple
                onChange={(e) => handleAddFiles(e.target.files)}
                className="sr-only"
              />
              <label
                htmlFor="edit-add-files-input"
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah PDF / PNG</span>
              </label>
            </div>

            <ul className="divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white">
              {attachments.map((att, idx) => {
                const label = getFileFormatLabel(att);
                const isPng = label === 'PNG';
                return (
                  <li
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {isPng ? (
                        <ImageIcon
                          className="h-4 w-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          className="h-4 w-4 shrink-0 text-teal-600"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate text-xs font-medium text-slate-800">
                        {idx + 1}. {att.fileName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap tabular-nums">
                        · {label} · {formatFileSize(att.fileSize)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      disabled={attachments.length <= 1}
                      aria-label={`Hapus lampiran ${att.fileName}`}
                      title={
                        attachments.length <= 1
                          ? 'Minimal 1 file lampiran wajib dipertahankan'
                          : 'Hapus lampiran ini'
                      }
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition-colors hover:border-teal-300">
            <input
              type="checkbox"
              checked={values.isSyaratSkripsi}
              onChange={(e) =>
                setValues((v) => ({ ...v, isSyaratSkripsi: e.target.checked }))
              }
              className="mt-0.5 h-4.5 w-4.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <div>
              <span className="block text-sm font-semibold text-slate-800">
                Sertifikat ini dapat digunakan sebagai syarat skripsi
              </span>
              <span className="block text-xs text-slate-500 mt-0.5">
                Otomatis masuk ke daftar kelompok Syarat Wajib Skripsi (target
                minimal 5 sertifikat).
              </span>
            </div>
          </label>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
