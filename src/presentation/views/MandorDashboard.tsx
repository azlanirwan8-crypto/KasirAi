import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  HelpCircle,
  Loader2,
  QrCode,
  RefreshCw,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiClient } from '../../data/apiClient.ts';
import { enqueueOfflineHarvest, readOfflineQueue, removeOfflineHarvest } from '../../data/offlineQueue.ts';
import {
  BATCH_STATUS_LABELS,
  GRADE_LABELS,
  formatDateTimeId,
  type HarvestBatch,
  type LeafInspectionResult,
  type OfflineHarvestDraft,
  type PlantationBlock,
  type PublicUser,
  type TeaGrade,
} from '../../domain/models.ts';
import { LeafPhotoAssistant } from '../components/LeafPhotoAssistant.tsx';
import { NumericWeightPad } from '../components/NumericWeightPad.tsx';

export type MandorTab = 'record' | 'history' | 'guide';

interface MandorDashboardProps {
  user: PublicUser;
  blocks: PlantationBlock[];
  activeTab: MandorTab;
  onChangeTab: (tab: MandorTab) => void;
}

export function MandorDashboard({ user, blocks, activeTab }: MandorDashboardProps) {
  // Step-by-step wizard state for recording harvest (Step 1 -> Step 2 -> Step 3 -> Step 4)
  const [recordStep, setRecordStep] = useState<1 | 2 | 3 | 4>(1);

  const [selectedBlock, setSelectedBlock] = useState(
    user.default_block_code || blocks[0]?.block_code || 'BLK-A1'
  );
  const [weightInput, setWeightInput] = useState('25');
  const [confirmHighWeight, setConfirmHighWeight] = useState(false);
  const [selectedGrade, setSelectedGrade] = useState<TeaGrade>('grade_a_peko');
  const [overrideReason, setOverrideReason] = useState('');
  const [analysis, setAnalysis] = useState<LeafInspectionResult | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [qrInput, setQrInput] = useState('');

  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const isOfflineMode = !browserOnline || simulateOffline;

  const [offlineQueue, setOfflineQueue] = useState<OfflineHarvestDraft[]>(() => readOfflineQueue());
  const [batches, setBatches] = useState<HarvestBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      const res = await apiClient.getHarvestBatches();
      setBatches(res.batches);
    } catch {
      // Keep current list if offline
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (isOfflineMode) return;
    const queue = readOfflineQueue();
    if (queue.length === 0) return;

    setSyncing(true);
    let syncedCount = 0;
    for (const draft of queue) {
      try {
        await apiClient.createHarvestBatch(draft);
        removeOfflineHarvest(draft.client_offline_id);
        syncedCount += 1;
      } catch {
        break;
      }
    }
    setOfflineQueue(readOfflineQueue());
    if (syncedCount > 0) {
      await loadBatches();
      setFeedback({
        type: 'success',
        text: `${syncedCount} catatan panen dari antrean offline berhasil tersinkron otomatis.`,
      });
    }
    setSyncing(false);
  }, [isOfflineMode, loadBatches]);

  useEffect(() => {
    if (!isOfflineMode && offlineQueue.length > 0) {
      void syncOfflineQueue();
    }
  }, [isOfflineMode, offlineQueue.length, syncOfflineQueue]);

  const numericWeight = Number(weightInput);
  const requiresHighWeightConfirm = Number.isFinite(numericWeight) && numericWeight > 150 && numericWeight <= 500;

  const handleApplyQrCode = (rawPayload: string) => {
    const normalized = rawPayload.trim().toUpperCase().replace('TEASTOCK:', '');
    const matched = blocks.find((b) => b.block_code.toUpperCase() === normalized);
    if (!matched) {
      setFeedback({ type: 'error', text: `Kode QR "${rawPayload}" tidak cocok dengan blok kebun terdaftar.` });
      return;
    }
    setSelectedBlock(matched.block_code);
    setShowQrModal(false);
    setQrInput('');
    setFeedback({ type: 'success', text: `Blok aktif terpindah ke ${matched.block_code} (${matched.block_name}).` });
  };

  const handleSubmitHarvest = async () => {
    setFeedback(null);

    if (!Number.isFinite(numericWeight) || numericWeight < 0.5 || numericWeight > 500) {
      setFeedback({ type: 'error', text: 'Masukkan berat timbangan antara 0.5 kg hingga 500 kg.' });
      return;
    }

    if (requiresHighWeightConfirm && !confirmHighWeight) {
      setFeedback({ type: 'error', text: 'Centang konfirmasi berat di atas 150 kg.' });
      return;
    }

    const isManualOverride = analysis !== null && analysis.suggested_grade !== selectedGrade;
    const draft: OfflineHarvestDraft = {
      client_offline_id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      block_code: selectedBlock,
      weight_kg: Number(numericWeight.toFixed(1)),
      confirm_high_weight: confirmHighWeight,
      suggested_grade: analysis?.suggested_grade ?? null,
      final_grade: selectedGrade,
      manual_override: isManualOverride,
      override_reason: isManualOverride && overrideReason.trim() ? overrideReason.trim() : null,
      moisture_estimate_pct: analysis?.estimated_moisture_pct ?? null,
      ai_confidence: analysis?.confidence_score ?? null,
      ai_notes: analysis?.assistant_summary ?? null,
      photo_storage_path:
        photoPreview && photoPreview.startsWith('data:') ? photoPreview.slice(0, 420_000) : photoPreview,
      device_recorded_at: new Date().toISOString(),
    };

    if (isOfflineMode) {
      const updated = enqueueOfflineHarvest(draft);
      setOfflineQueue(updated);
      setWeightInput('25');
      setConfirmHighWeight(false);
      setPhotoPreview(null);
      setAnalysis(null);
      setOverrideReason('');
      setRecordStep(1);
      setFeedback({
        type: 'info',
        text: `Catatan ${draft.weight_kg} kg disimpan aman di HP (mode offline). Otomatis terkirim saat ada sinyal.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.createHarvestBatch(draft);
      setBatches((prev) => [res.batch, ...prev]);
      setWeightInput('25');
      setConfirmHighWeight(false);
      setPhotoPreview(null);
      setAnalysis(null);
      setOverrideReason('');
      setRecordStep(1);
      setFeedback({
        type: 'success',
        text: `Berhasil! Panen ${res.batch.batch_code} (${res.batch.weight_kg} kg · ${GRADE_LABELS[res.batch.final_grade].short}) tercatat.`,
      });
    } catch (err) {
      const updated = enqueueOfflineHarvest(draft);
      setOfflineQueue(updated);
      setFeedback({
        type: 'info',
        text:
          err instanceof Error
            ? `Koneksi terganggu (${err.message}). Data disimpan ke antrean offline HP.`
            : 'Koneksi terganggu. Data disimpan ke antrean offline HP.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const currentBlockObj = blocks.find((b) => b.block_code === selectedBlock);
  const myTotalKg = batches
    .filter((b) => b.mandor_id === user.id || b.block_code === selectedBlock)
    .reduce((sum, b) => sum + b.weight_kg, 0);

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DCE2D7] bg-white p-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#17211B] sm:text-2xl">
            {activeTab === 'record'
              ? 'Catat Timbangan Panen (Bertahap)'
              : activeTab === 'history'
                ? 'Riwayat & Antrean Offline'
                : 'Target Blok & Panduan Mutu'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526056]">
            <span>{user.full_name}</span>
            <span aria-hidden="true">·</span>
            <span>Blok Aktif: {selectedBlock}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">Total Blok: {myTotalKg.toFixed(1)} kg</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulateOffline((prev) => !prev)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isOfflineMode
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-[#DCE2D7] bg-[#F8FAF7] text-[#1B4D3E] hover:bg-[#EDF2EE]'
            }`}
          >
            {isOfflineMode ? <WifiOff className="h-4 w-4" /> : <Wifi className="h-4 w-4" />}
            <span>{isOfflineMode ? 'Mode Offline Kebun' : 'Sinyal Terhubung'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg hover:bg-black/5 text-[#526056]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeTab === 'record' && (
        <div className="mx-auto max-w-2xl space-y-5 rounded-3xl border border-[#DCE2D7] bg-white p-5 sm:p-8 shadow-sm">
          {/* Progress Indicator */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#526056]">
              <span>TAHAPAN PENCATATAN</span>
              <span>Langkah {recordStep} dari 4</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((stepNum) => (
                <div
                  key={stepNum}
                  className={`h-2 rounded-full transition-colors ${
                    recordStep >= stepNum ? 'bg-[#1B4D3E]' : 'bg-[#E2E6DC]'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* STEP 1: Pilih / Scan Blok */}
          {recordStep === 1 && (
            <div className="space-y-4 py-2">
              <div>
                <span className="text-xs font-semibold text-[#1B4D3E]">LANGKAH 1 DARI 4</span>
                <h2 className="font-display text-xl font-semibold text-[#17211B]">Di blok kebun mana Anda memetik?</h2>
                <p className="text-xs text-[#526056]">Pilih blok tempat setoran keranjang teh dikumpulkan.</p>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {blocks.map((block) => {
                  const active = selectedBlock === block.block_code;
                  return (
                    <button
                      key={block.block_code}
                      type="button"
                      onClick={() => setSelectedBlock(block.block_code)}
                      className={`flex min-h-[56px] items-center justify-between rounded-2xl border p-4 text-left transition-colors ${
                        active
                          ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white shadow-sm'
                          : 'border-[#DCE2D7] bg-[#F9FAF7] text-[#17211B] hover:bg-[#EDF2EE]'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-semibold">{block.block_name}</div>
                        <div className={`text-xs ${active ? 'text-white/85' : 'text-[#526056]'}`}>
                          {block.block_code} · {block.region_name} ({block.elevation_m} mdpl)
                        </div>
                      </div>
                      {active && <Check className="h-5 w-5" />}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#1B4D3E] bg-white px-4 text-xs font-semibold text-[#1B4D3E] hover:bg-[#EDF2EE]"
              >
                <QrCode className="h-4 w-4" />
                <span>Atau Scan QR Papan Blok</span>
              </button>

              <div className="flex justify-end pt-3">
                <button
                  type="button"
                  onClick={() => setRecordStep(2)}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                >
                  <span>Lanjut ke Timbangan</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Timbangan Berat */}
          {recordStep === 2 && (
            <div className="space-y-4 py-2">
              <div>
                <span className="text-xs font-semibold text-[#1B4D3E]">LANGKAH 2 DARI 4</span>
                <h2 className="font-display text-xl font-semibold text-[#17211B]">Berapa berat timbangan keranjang ini?</h2>
                <p className="text-xs text-[#526056]">
                  Blok aktif: <span className="font-semibold">{currentBlockObj?.block_name || selectedBlock}</span>
                </p>
              </div>

              <NumericWeightPad value={weightInput} onChange={setWeightInput} />

              {requiresHighWeightConfirm && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={confirmHighWeight}
                    onChange={(e) => setConfirmHighWeight(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#1B4D3E]"
                  />
                  <span>Saya yakin berat di atas 150 kg sudah benar (bukan salah ketik angka nol).</span>
                </label>
              )}

              <div className="flex justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setRecordStep(1)}
                  className="inline-flex min-h-[50px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-5 text-sm font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Kembali</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (requiresHighWeightConfirm && !confirmHighWeight) {
                      setFeedback({ type: 'error', text: 'Centang konfirmasi berat di atas 150 kg terlebih dahulu.' });
                      return;
                    }
                    setFeedback(null);
                    setRecordStep(3);
                  }}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                >
                  <span>Lanjut ke Foto Daun</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Asisten Foto AI & Mutu */}
          {recordStep === 3 && (
            <div className="space-y-4 py-2">
              <div>
                <span className="text-xs font-semibold text-[#1B4D3E]">LANGKAH 3 DARI 4</span>
                <h2 className="font-display text-xl font-semibold text-[#17211B]">Periksa mutu & foto daun (opsional)</h2>
                <p className="text-xs text-[#526056]">
                  Foto membantu memberi saran awal. Keputusan akhir mutlak di tangan Anda.
                </p>
              </div>

              <LeafPhotoAssistant
                blockCode={selectedBlock}
                isOfflineMode={isOfflineMode}
                selectedGrade={selectedGrade}
                onSelectGrade={setSelectedGrade}
                overrideReason={overrideReason}
                onChangeOverrideReason={setOverrideReason}
                analysis={analysis}
                onAnalysisChange={setAnalysis}
                photoPreview={photoPreview}
                onPhotoPreviewChange={setPhotoPreview}
              />

              <div className="flex justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setRecordStep(2)}
                  className="inline-flex min-h-[50px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-5 text-sm font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Kembali</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecordStep(4)}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                >
                  <span>Lanjut ke Ringkasan</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Konfirmasi & Kirim */}
          {recordStep === 4 && (
            <div className="space-y-4 py-2">
              <div>
                <span className="text-xs font-semibold text-[#1B4D3E]">LANGKAH 4 DARI 4</span>
                <h2 className="font-display text-xl font-semibold text-[#17211B]">Periksa ringkasan sebelum dikirim</h2>
                <p className="text-xs text-[#526056]">Pastikan data setoran sudah sesuai.</p>
              </div>

              <div className="space-y-3 rounded-2xl border border-[#DCE2D7] bg-[#F9FAF7] p-4 text-sm">
                <div className="flex justify-between py-1 border-b border-[#E7EBE2]">
                  <span className="text-[#526056]">Blok Kebun</span>
                  <span className="font-semibold text-[#17211B]">{currentBlockObj?.block_name || selectedBlock}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E7EBE2]">
                  <span className="text-[#526056]">Berat Timbangan</span>
                  <span className="font-mono-num font-semibold text-[#17211B]">{weightInput} kg</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E7EBE2]">
                  <span className="text-[#526056]">Mutu Daun Akhir</span>
                  <span className="font-semibold text-[#1B4D3E]">{GRADE_LABELS[selectedGrade].name}</span>
                </div>
                {overrideReason && (
                  <div className="flex justify-between py-1">
                    <span className="text-[#526056]">Catatan Mandor</span>
                    <span className="text-[#17211B]">{overrideReason}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setRecordStep(3)}
                  className="inline-flex min-h-[50px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-5 text-sm font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Kembali</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitHarvest()}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-7 text-sm font-semibold text-white hover:bg-[#153D31] disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Mengirim...</span>
                    </>
                  ) : isOfflineMode ? (
                    <>
                      <CloudOff className="h-4 w-4" />
                      <span>Simpan ke Antrean Offline</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Kirim Catatan Panen Sekarang</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-6">
          {offlineQueue.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-amber-950">
                    Antrean Offline HP ({offlineQueue.length})
                  </h2>
                  <p className="text-xs text-amber-900">Akan dikirim otomatis saat sinyal internet kembali.</p>
                </div>
                <button
                  type="button"
                  disabled={isOfflineMode || syncing}
                  onClick={() => void syncOfflineQueue()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  <span>Kirim Sekarang</span>
                </button>
              </div>
              <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
                {offlineQueue.map((draft) => (
                  <div key={draft.client_offline_id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <div>
                      <div className="font-medium text-[#17211B]">
                        {draft.block_code} · {GRADE_LABELS[draft.final_grade].short}
                      </div>
                      <div className="text-xs text-[#526056]">Dicatat {formatDateTimeId(draft.device_recorded_at)}</div>
                    </div>
                    <div className="font-mono-num text-base font-semibold text-[#17211B]">
                      {draft.weight_kg.toFixed(1)} kg
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[#DCE2D7] bg-white">
            <div className="flex items-center justify-between border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[#17211B]">Riwayat Panen Terkirim</h2>
              <button
                type="button"
                onClick={() => void loadBatches()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#1B4D3E] hover:bg-[#EDF2EE]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Muat Ulang</span>
              </button>
            </div>

            {loadingBatches ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#526056]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Memuat riwayat...</span>
              </div>
            ) : batches.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[#526056]">Belum ada catatan panen.</div>
            ) : (
              <div className="divide-y divide-[#ECEFE8]">
                {batches.map((batch) => {
                  const isExpanded = expandedBatchId === batch.id;
                  const isVerified = batch.status === 'verified' || batch.status === 'split_verified';
                  return (
                    <div key={batch.id} className="transition-colors hover:bg-[#FAFBF9]">
                      <div
                        onClick={() => setExpandedBatchId(isExpanded ? null : batch.id)}
                        className="flex cursor-pointer flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
                            <span className="font-mono-num font-semibold text-[#17211B]">{batch.batch_code}</span>
                            <span aria-hidden="true">·</span>
                            <span>{batch.block_code}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDateTimeId(batch.server_received_at)}</span>
                          </div>
                          <div className="text-sm font-semibold text-[#17211B]">
                            {batch.status === 'split_verified' && batch.split_allocations
                              ? batch.split_allocations
                                  .map((s) => `${GRADE_LABELS[s.grade].short} ${s.weight_kg} kg`)
                                  .join(' + ')
                              : GRADE_LABELS[batch.final_grade].name}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`inline-flex items-center rounded-lg px-2.5 py-0.5 font-medium ${
                                batch.status === 'submitted'
                                  ? 'bg-amber-100 text-amber-900'
                                  : batch.status === 'rejected'
                                    ? 'bg-red-100 text-red-900'
                                    : 'bg-emerald-100 text-emerald-900'
                              }`}
                            >
                              {BATCH_STATUS_LABELS[batch.status]}
                            </span>
                            <span className="text-[#526056]">Ketuk untuk lihat progres &rarr;</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:block sm:text-right">
                          <div className="text-xs text-[#6B796E]">Berat Kebun</div>
                          <div className="font-mono-num text-lg font-semibold text-[#17211B]">
                            {batch.weight_kg.toFixed(1)} kg
                          </div>
                        </div>
                      </div>

                      {/* Expandable Lifecycle Progress Detail - Mobile Vertical Timeline */}
                      {isExpanded && (
                        <div className="border-t border-[#ECEFE8] bg-[#F8FAF7] px-4 py-4 sm:px-6">
                          <div className="space-y-4">
                            <div className="text-xs font-bold text-[#1B4D3E]">Jejak Progres Rantai Pasok Teh</div>

                            {/* Spacious Vertical Stepper Timeline */}
                            <div className="space-y-3">
                              {/* Step 1: Setoran Kebun */}
                              <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                                  1
                                </div>
                                <div className="flex-1 space-y-0.5">
                                  <div className="flex items-center justify-between text-xs font-bold text-emerald-950">
                                    <span>Setoran Mandor Kebun</span>
                                    <span className="font-mono-num">{batch.weight_kg.toFixed(1)} kg</span>
                                  </div>
                                  <p className="text-xs text-emerald-900">
                                    Dicatat di {batch.block_code} · {formatDateTimeId(batch.server_received_at)}
                                  </p>
                                </div>
                              </div>

                              {/* Step 2: Timbang Pabrik */}
                              <div
                                className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
                                  isVerified
                                    ? 'border-emerald-200 bg-emerald-50/70'
                                    : batch.status === 'rejected'
                                      ? 'border-red-200 bg-red-50'
                                      : 'border-amber-200 bg-amber-50'
                                }`}
                              >
                                <div
                                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${
                                    isVerified ? 'bg-emerald-700' : batch.status === 'rejected' ? 'bg-red-700' : 'bg-amber-600'
                                  }`}
                                >
                                  2
                                </div>
                                <div className="flex-1 space-y-1">
                                  <div className="flex items-center justify-between text-xs font-bold text-[#17211B]">
                                    <span>Timbangan Gudang Pabrik</span>
                                    {isVerified && (
                                      <span className="font-mono-num">
                                        {(batch.verified_weight_kg || batch.weight_kg).toFixed(1)} kg
                                      </span>
                                    )}
                                  </div>

                                  {!isVerified ? (
                                    <p className="text-xs text-amber-900">
                                      {batch.status === 'rejected'
                                        ? 'Perlu pengecekan fisik ulang oleh petugas gudang.'
                                        : 'Menunggu antrean timbang ulang dan verifikasi fisik di pabrik.'}
                                    </p>
                                  ) : (
                                    <div className="space-y-1 text-xs text-[#526056]">
                                      {batch.verified_weight_kg && Math.abs(batch.verified_weight_kg - batch.weight_kg) >= 0.1 && (
                                        <div className="flex items-center gap-1.5 font-medium text-amber-950">
                                          <span>Selisih/susut timbangan:</span>
                                          <span className="font-mono-num font-bold">
                                            {(batch.verified_weight_kg - batch.weight_kg > 0 ? '+' : '')}
                                            {(batch.verified_weight_kg - batch.weight_kg).toFixed(1)} kg
                                          </span>
                                        </div>
                                      )}
                                      {batch.warehouse_notes && (
                                        <div className="text-xs text-[#17211B]">
                                          <span className="font-medium text-[#526056]">Catatan Pabrik: </span>
                                          <span>{batch.warehouse_notes}</span>
                                        </div>
                                      )}
                                      {batch.verified_at && (
                                        <div className="text-[11px] text-[#526056]">
                                          Diverifikasi: {formatDateTimeId(batch.verified_at)}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Step 3: Proses & Masuk Stok */}
                              <div
                                className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
                                  isVerified ? 'border-[#1B4D3E] bg-[#F4F7F4]' : 'border-[#DCE2D7] bg-white'
                                }`}
                              >
                                <div
                                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${
                                    isVerified ? 'bg-[#1B4D3E]' : 'bg-[#A6B2A8]'
                                  }`}
                                >
                                  3
                                </div>
                                <div className="flex-1 space-y-0.5">
                                  <div className="text-xs font-bold text-[#17211B]">Status Proses & Stok Pabrik</div>
                                  <p className="text-xs text-[#526056]">
                                    {isVerified
                                      ? batch.intake_target === 'wip_withering'
                                        ? 'Sedang dalam antrean proses pelayuan pabrik (WIP)'
                                        : 'Sudah masuk stok daun basah siap olah (Lot FEFO Pabrik)'
                                      : 'Menunggu proses penimbangan tahap 2 selesai'}
                                  </p>
                                </div>
                              </div>
                            </div>

                            {/* Device recording footnote (clean & human-friendly) */}
                            <div className="rounded-xl border border-[#DCE2D7] bg-white px-3.5 py-2 text-[11px] text-[#526056] flex items-center justify-between">
                              <span>Status Pengiriman HP:</span>
                              <span className="font-medium text-[#17211B]">
                                {batch.client_offline_id ? 'Tercatat offline di HP & tersinkron' : 'Terkirim langsung (online)'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'guide' && (
        <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5">
          <h2 className="font-display text-lg font-semibold text-[#17211B]">Status Setoran Blok & Gilir Petik</h2>
          <div className="divide-y divide-[#ECEFE8]">
            {blocks.map((block) => {
              const blockTotal = batches
                .filter((b) => b.block_code === block.block_code)
                .reduce((sum, b) => sum + b.weight_kg, 0);
              const pct = Math.min(100, Math.round((blockTotal / block.daily_target_kg) * 100));
              return (
                <div key={block.block_code} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-sm">
                    <div>
                      <span className="font-semibold text-[#17211B]">{block.block_name}</span>
                      <div className="text-xs text-[#526056]">
                        {block.block_code} · {block.region_name} · {block.elevation_m} mdpl
                      </div>
                    </div>
                    <div className="text-right font-mono-num text-sm font-semibold text-[#17211B]">
                      {blockTotal === 0 ? 'Belum ada setoran' : `${blockTotal.toFixed(1)} / ${block.daily_target_kg} kg`}
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#EDF1EB]">
                    <div
                      className="h-full rounded-full bg-[#1B4D3E] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* QR Scanner Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">Pindai QR Papan Blok</h3>
                <p className="text-xs text-[#526056]">Pilih stiker blok di bawah ini:</p>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {blocks.map((block) => (
                <button
                  key={block.block_code}
                  type="button"
                  onClick={() => handleApplyQrCode(block.qr_payload)}
                  className="flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#DCE2D7] bg-[#F9FAF7] px-3.5 text-left hover:border-[#1B4D3E]"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#17211B]">{block.block_name}</div>
                    <div className="font-mono-num text-[11px] text-[#526056]">{block.qr_payload}</div>
                  </div>
                  <QrCode className="h-5 w-5 text-[#1B4D3E]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
