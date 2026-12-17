import { useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, Info, Loader2, RefreshCw, Upload } from 'lucide-react';
import { apiClient } from '../../data/apiClient.ts';
import { GRADE_LABELS, type LeafInspectionResult, type TeaGrade } from '../../domain/models.ts';

const SAMPLE_PHOTOS = [
  {
    id: 'sample-a',
    label: 'Contoh Pucuk Muda',
    path: '/src/assets/images/tea_sample_grade_a_1797474013912.jpg',
    caption: 'Pucuk kuncup & 2 daun muda',
  },
  {
    id: 'sample-b',
    label: 'Contoh Daun Campuran',
    path: '/src/assets/images/tea_sample_grade_b_1797474014320.jpg',
    caption: 'Daun lebih lebar & tangkai',
  },
];

interface LeafPhotoAssistantProps {
  blockCode: string;
  isOfflineMode: boolean;
  selectedGrade: TeaGrade;
  onSelectGrade: (grade: TeaGrade) => void;
  overrideReason: string;
  onChangeOverrideReason: (reason: string) => void;
  analysis: LeafInspectionResult | null;
  onAnalysisChange: (result: LeafInspectionResult | null) => void;
  photoPreview: string | null;
  onPhotoPreviewChange: (preview: string | null) => void;
}

export function LeafPhotoAssistant({
  blockCode,
  isOfflineMode,
  selectedGrade,
  onSelectGrade,
  overrideReason,
  onChangeOverrideReason,
  analysis,
  onAnalysisChange,
  photoPreview,
  onPhotoPreviewChange,
}: LeafPhotoAssistantProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const runSampleAnalysis = async (samplePath: string) => {
    onPhotoPreviewChange(samplePath);
    setAiNotice(null);

    if (isOfflineMode) {
      setAiNotice('Mode offline kebun aktif. Foto tersimpan sebagai bukti, silakan pilih grade secara manual di bawah.');
      return;
    }

    setAnalyzing(true);
    try {
      const res = await apiClient.inspectLeafPhoto({
        sample_asset_path: samplePath,
        block_code: blockCode,
      });
      onAnalysisChange(res.analysis);
      if (res.analysis.status === 'tea_detected' && res.analysis.suggested_grade) {
        onSelectGrade(res.analysis.suggested_grade);
      }
    } catch {
      setAiNotice('Analisis foto sedang lambat. Anda dapat langsung memilih grade secara manual di bawah.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onPhotoPreviewChange(dataUrl);
      setAiNotice(null);

      if (isOfflineMode) {
        setAiNotice('Mode offline aktif. Foto disimpan di HP, silakan pilih grade secara manual di bawah.');
        return;
      }

      setAnalyzing(true);
      try {
        const res = await apiClient.inspectLeafPhoto({
          image_base64: dataUrl,
          mime_type: file.type || 'image/jpeg',
          block_code: blockCode,
        });
        onAnalysisChange(res.analysis);
        if (res.analysis.status === 'tea_detected' && res.analysis.suggested_grade) {
          onSelectGrade(res.analysis.suggested_grade);
        }
      } catch {
        setAiNotice('Analisis foto belum berhasil terhubung. Anda tetap dapat memilih grade secara manual di bawah.');
      } finally {
        setAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const isManualOverride =
    analysis !== null &&
    analysis.status === 'tea_detected' &&
    analysis.suggested_grade !== null &&
    analysis.suggested_grade !== selectedGrade;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#17211B]">Asisten Foto Daun (Opsional)</h3>
          <p className="text-xs text-[#526056]">
            Foto hanya memberi saran mutu awal dan bukti fisik. Keputusan akhir mutlak di tangan Anda.
          </p>
        </div>
        {photoPreview && (
          <button
            type="button"
            onClick={() => {
              onPhotoPreviewChange(null);
              onAnalysisChange(null);
              setAiNotice(null);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-3 text-xs font-semibold text-[#526056] hover:bg-[#EDF2EE] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Ganti Foto</span>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {!photoPreview ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#8EA194] bg-[#F8FAF7] px-4 py-3 text-sm font-semibold text-[#1B4D3E] transition-colors hover:bg-[#EDF2EE]"
          >
            <Camera className="h-5 w-5 shrink-0" />
            <span>Ambil / Unggah Foto Keranjang Daun</span>
            <Upload className="h-4 w-4 shrink-0 opacity-70" />
          </button>

          <div>
            <p className="mb-2 text-xs font-medium text-[#526056]">Atau uji cepat dengan contoh foto lapangan:</p>
            <div className="grid grid-cols-2 gap-2.5">
              {SAMPLE_PHOTOS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => runSampleAnalysis(sample.path)}
                  className="group overflow-hidden rounded-2xl border border-[#DCE2D7] bg-white text-left transition-colors hover:border-[#1B4D3E]"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#E9EFEA]">
                    <img
                      src={sample.path}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-xs font-semibold text-[#17211B] truncate">{sample.label}</div>
                    <div className="text-[11px] text-[#526056] truncate">{sample.caption}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-[#DCE2D7] bg-[#F9FAF7] p-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#E9EFEA] sm:w-40 shrink-0">
              <img
                src={photoPreview}
                alt="Pratinjau foto daun teh"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="flex-1 space-y-2">
              {analyzing && (
                <div className="flex items-center gap-2 py-2 text-sm font-medium text-[#1B4D3E]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Memeriksa tampilan pucuk & kesegaran daun...</span>
                </div>
              )}

              {aiNotice && !analyzing && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {aiNotice}
                </div>
              )}

              {analysis && !analyzing && (
                <div className="space-y-2">
                  {/* Case 1: Bukan teh atau foto buram */}
                  {analysis.status !== 'tea_detected' ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5 text-xs text-amber-950">
                      <div className="flex items-center gap-1.5 font-bold">
                        <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
                        <span>
                          {analysis.status === 'not_tea'
                            ? 'Bukan Daun Teh Terdeteksi'
                            : analysis.status === 'unclear_image'
                              ? 'Foto Kurang Jelas / Gelap'
                              : 'Bantuan Visual'}
                        </span>
                      </div>
                      <p className="leading-relaxed">{analysis.assistant_summary}</p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-300 bg-white px-4 text-xs font-bold text-amber-900 hover:bg-amber-100"
                      >
                        <Camera className="h-4 w-4" />
                        <span>Ambil Ulang Foto</span>
                      </button>
                    </div>
                  ) : (
                    /* Case 2: Teh terdeteksi normal */
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526056]">
                        <span className="font-semibold text-[#1B4D3E]">Saran Awal AI</span>
                        {analysis.suggested_grade && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{GRADE_LABELS[analysis.suggested_grade].short}</span>
                          </>
                        )}
                        {analysis.estimated_moisture_pct && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">Kelembaban ~{analysis.estimated_moisture_pct}%</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-[#17211B]">{analysis.assistant_summary}</p>
                      <ul className="space-y-1 text-xs text-[#526056]">
                        {analysis.visual_indicators.map((point, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4D3E]" />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex items-start gap-1.5 pt-1 text-[11px] text-[#6B796E]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{analysis.disclaimer}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Grade Selection (Always in control) */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold text-[#17211B]">
            Keputusan Grade Daun Akhir {isManualOverride ? '(Diubah Manual)' : ''}
          </label>
          {analysis && analysis.suggested_grade && (
            <span className="text-xs text-[#526056]">
              Saran AI: {GRADE_LABELS[analysis.suggested_grade].short}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(['grade_a_peko', 'grade_b_young', 'grade_c_mature'] as TeaGrade[]).map((grade) => {
            const active = selectedGrade === grade;
            const isSuggested = analysis?.suggested_grade === grade;
            return (
              <button
                key={grade}
                type="button"
                onClick={() => onSelectGrade(grade)}
                className={`min-h-[56px] rounded-2xl border px-3.5 py-3 text-left transition-colors ${
                  active
                    ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                    : 'border-[#DCE2D7] bg-white text-[#17211B] hover:bg-[#F3F5F0]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{GRADE_LABELS[grade].short}</span>
                  {isSuggested && (
                    <span
                      className={`text-[10px] font-semibold ${active ? 'text-[#CBE5D6]' : 'text-[#1B4D3E]'}`}
                    >
                      Saran AI
                    </span>
                  )}
                </div>
                <div className={`mt-0.5 text-[11px] ${active ? 'text-white/85' : 'text-[#526056]'}`}>
                  {GRADE_LABELS[grade].hint}
                </div>
              </button>
            );
          })}
        </div>

        {isManualOverride && (
          <div className="pt-1">
            <label className="mb-1 block text-xs font-medium text-[#526056]">
              Catatan Penyesuaian Mandor (Opsional)
            </label>
            <input
              type="text"
              value={overrideReason}
              onChange={(e) => onChangeOverrideReason(e.target.value)}
              placeholder="Contoh: daun bagian bawah keranjang lebih tua dari foto permukaan"
              className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] bg-white px-3.5 text-xs text-[#17211B] focus:border-[#1B4D3E] focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}
