import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Factory,
  Loader2,
  Package,
  PlusCircle,
  QrCode,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { apiClient } from '../../data/apiClient.ts';
import {
  BATCH_STATUS_LABELS,
  GRADE_LABELS,
  ORDER_STATUS_LABELS,
  STAGE_LABELS,
  STOCK_REASON_LABELS,
  formatDateTimeId,
  formatIdr,
  type BatchSplitAllocation,
  type HarvestBatch,
  type InventoryItem,
  type InventoryLot,
  type PlantationBlock,
  type ProcessingBatch,
  type ProductStage,
  type PublicUser,
  type StockMovement,
  type StockRecommendation,
  type StockStatusReason,
  type TeaGrade,
  type UmkmOrder,
} from '../../domain/models.ts';

export type WarehouseTab = 'intake' | 'inventory' | 'orders' | 'blocks';

interface WarehouseDashboardProps {
  user: PublicUser;
  activeTab: WarehouseTab;
  onChangeTab: (tab: WarehouseTab) => void;
  onBlocksUpdated: (blocks: PlantationBlock[]) => void;
}

export function WarehouseDashboard({ user, activeTab, onBlocksUpdated }: WarehouseDashboardProps) {
  // Step-by-step wizard state for receiving batches
  const [receiveStep, setReceiveStep] = useState<1 | 2 | 3>(1);

  const [batches, setBatches] = useState<HarvestBatch[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [lots, setLots] = useState<InventoryLot[]>([]);
  const [procBatches, setProcBatches] = useState<ProcessingBatch[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [orders, setOrders] = useState<UmkmOrder[]>([]);
  const [recommendations, setRecommendations] = useState<StockRecommendation[]>([]);
  const [blocks, setBlocks] = useState<PlantationBlock[]>([]);
  const [stageFilter, setStageFilter] = useState<'all' | ProductStage>('all');

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Batch verification modal
  const [inspectingBatch, setInspectingBatch] = useState<HarvestBatch | null>(null);
  const [verifyMode, setVerifyMode] = useState<'single' | 'split'>('single');
  const [verifyGrade, setVerifyGrade] = useState<TeaGrade>('grade_a_peko');
  const [verifyWeight, setVerifyWeight] = useState('');
  const [splitGradeA, setSplitGradeA] = useState('0');
  const [splitGradeB, setSplitGradeB] = useState('0');
  const [splitGradeC, setSplitGradeC] = useState('0');
  const [intakeTarget, setIntakeTarget] = useState<'wip_withering' | 'ready_raw'>('ready_raw');
  const [warehouseNotes, setWarehouseNotes] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  // Yield Processing Modal
  const [showProcessModal, setShowProcessModal] = useState(false);
  const [procInputId, setProcInputId] = useState('');
  const [procOutputId, setProcOutputId] = useState('');
  const [procInputQty, setProcInputQty] = useState('40');
  const [procOutputQty, setProcOutputQty] = useState('10');
  const [confirmYieldAnomaly, setConfirmYieldAnomaly] = useState(false);
  const [procNote, setProcNote] = useState('');

  // Add Block Form state & Step Wizard
  const [blockAddStep, setBlockAddStep] = useState<1 | 2>(1);
  const [newBlockCode, setNewBlockCode] = useState('');
  const [newBlockName, setNewBlockName] = useState('');
  const [newElevation, setNewElevation] = useState('1350');
  const [newDailyTarget, setNewDailyTarget] = useState('200');
  const [addingBlock, setAddingBlock] = useState(false);

  // Inventory adjustment drawer
  const [editingInv, setEditingInv] = useState<InventoryItem | null>(null);
  const [invAction, setInvAction] = useState<'convert_wip' | 'adjust_stock' | 'update_reason'>('convert_wip');
  const [convertWipQty, setConvertWipQty] = useState('');
  const [adjustAvailQty, setAdjustAvailQty] = useState('');
  const [statusReason, setStatusReason] = useState<StockStatusReason>('available');
  const [statusExplanation, setStatusExplanation] = useState('');
  const [nextEta, setNextEta] = useState('');
  const [invNote, setInvNote] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [bRes, bListRes, iRes, mRes, oRes, rRes] = await Promise.all([
        apiClient.getHarvestBatches(),
        apiClient.getBlocks(),
        apiClient.getInventory(),
        apiClient.getStockMovements(),
        apiClient.getOrders(),
        apiClient.getRecommendations(),
      ]);
      setBatches(bRes.batches);
      setBlocks(bListRes.blocks);
      onBlocksUpdated(bListRes.blocks);
      setItems(iRes.inventory_items);
      setLots(iRes.inventory_lots);
      setProcBatches(iRes.processing_batches);
      setMovements(mRes.movements);
      setOrders(oRes.orders);
      setRecommendations(rRes.recommendations);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data gudang.',
      });
    } finally {
      setLoading(false);
    }
  }, [onBlocksUpdated]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openVerifyDrawer = (batch: HarvestBatch) => {
    setInspectingBatch(batch);
    setReceiveStep(1);
    setVerifyMode('single');
    setVerifyGrade(batch.final_grade);
    setVerifyWeight(String(batch.weight_kg));
    setSplitGradeA(batch.final_grade === 'grade_a_peko' ? String(batch.weight_kg) : '0');
    setSplitGradeB(batch.final_grade === 'grade_b_young' ? String(batch.weight_kg) : '0');
    setSplitGradeC(batch.final_grade === 'grade_c_mature' ? String(batch.weight_kg) : '0');
    setIntakeTarget('ready_raw');
    setWarehouseNotes('');
  };

  const handleVerifyDecision = async (decision: 'verified' | 'rejected') => {
    if (!inspectingBatch) return;
    setSavingAction(true);
    setFeedback(null);

    try {
      if (decision === 'rejected') {
        const res = await apiClient.verifyHarvestBatch(inspectingBatch.id, {
          decision: 'rejected',
          warehouse_notes: warehouseNotes,
        });
        setInspectingBatch(null);
        await loadAll();
        setFeedback({ type: 'success', text: `Batch ${res.batch.batch_code} ditandai perlu pengecekan ulang.` });
        return;
      }

      if (verifyMode === 'split') {
        const rawSplits: BatchSplitAllocation[] = [
          { grade: 'grade_a_peko', weight_kg: Number(splitGradeA) || 0 },
          { grade: 'grade_b_young', weight_kg: Number(splitGradeB) || 0 },
          { grade: 'grade_c_mature', weight_kg: Number(splitGradeC) || 0 },
        ];
        const splits = rawSplits.filter((s) => s.weight_kg > 0);

        const res = await apiClient.verifyHarvestBatch(inspectingBatch.id, {
          decision: 'split_verified',
          verified_weight_kg: Number(verifyWeight),
          split_allocations: splits,
          intake_target: intakeTarget,
          warehouse_notes: warehouseNotes,
        });
        setInspectingBatch(null);
        await loadAll();
        setFeedback({
          type: 'success',
          text: `Batch ${res.batch.batch_code} selesai pecah mutu (${res.batch.weight_kg} kg).`,
        });
      } else {
        const res = await apiClient.verifyHarvestBatch(inspectingBatch.id, {
          decision: 'verified',
          accepted_grade: verifyGrade,
          verified_weight_kg: Number(verifyWeight),
          intake_target: intakeTarget,
          warehouse_notes: warehouseNotes,
        });
        setInspectingBatch(null);
        await loadAll();
        setFeedback({
          type: 'success',
          text: `Batch ${res.batch.batch_code} diterima ke gudang (${res.batch.weight_kg} kg).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses verifikasi batch.',
      });
    } finally {
      setSavingAction(false);
    }
  };

  const openProcessModal = () => {
    const firstRaw = items.find((i) => i.stage === 'raw_leaf' && i.available_qty > 0) || items[0];
    const firstProc = items.find((i) => i.stage === 'processed_tea') || items[1];
    if (firstRaw) setProcInputId(firstRaw.id);
    if (firstProc) setProcOutputId(firstProc.id);
    setProcInputQty('40');
    setProcOutputQty('10');
    setConfirmYieldAnomaly(false);
    setProcNote('');
    setShowProcessModal(true);
  };

  const handleSaveProcessBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAction(true);
    setFeedback(null);
    try {
      const res = await apiClient.createProcessingBatch({
        input_item_id: procInputId,
        output_item_id: procOutputId,
        input_qty: Number(procInputQty),
        output_qty: Number(procOutputQty),
        confirm_yield_anomaly: confirmYieldAnomaly,
        note: procNote,
      });
      setShowProcessModal(false);
      await loadAll();
      setFeedback({
        type: 'success',
        text: `Pengolahan ${res.processing_batch.process_code} tercatat (rendemen ${(res.processing_batch.yield_ratio * 100).toFixed(1)}%).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat pengolahan.',
      });
    } finally {
      setSavingAction(false);
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingBlock(true);
    setFeedback(null);
    try {
      const res = await apiClient.registerBlock({
        block_code: newBlockCode,
        block_name: newBlockName,
        elevation_m: Number(newElevation) || 1350,
        region_name: 'Pangalengan',
        daily_target_kg: Number(newDailyTarget) || 200,
      });
      setBlocks(res.blocks);
      onBlocksUpdated(res.blocks);
      setNewBlockCode('');
      setNewBlockName('');
      setFeedback({ type: 'success', text: `Blok baru ${res.block.block_code} (${res.block.block_name}) berhasil ditambahkan.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menambah blok baru.' });
    } finally {
      setAddingBlock(false);
    }
  };

  const openInventoryDrawer = (item: InventoryItem, defaultMode: 'convert_wip' | 'adjust_stock' | 'update_reason') => {
    setEditingInv(item);
    setInvAction(defaultMode);
    setConvertWipQty(item.wip_qty > 0 ? String(item.wip_qty) : '');
    setAdjustAvailQty(String(item.available_qty));
    setStatusReason(item.stock_status_reason);
    setStatusExplanation(item.status_explanation);
    setNextEta(item.next_estimated_arrival ? item.next_estimated_arrival.slice(0, 16) : '');
    setInvNote('');
  };

  const handleSaveInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInv) return;
    setSavingAction(true);
    setFeedback(null);
    try {
      await apiClient.updateInventory(editingInv.id, {
        action: invAction,
        convert_wip_qty: invAction === 'convert_wip' ? Number(convertWipQty) : undefined,
        adjust_available_qty: invAction === 'adjust_stock' ? Number(adjustAvailQty) : undefined,
        stock_status_reason: statusReason,
        status_explanation: statusExplanation,
        next_estimated_arrival: nextEta ? new Date(nextEta).toISOString() : null,
        note: invNote,
      });
      setEditingInv(null);
      await loadAll();
      setFeedback({ type: 'success', text: `Stok ${editingInv.name} berhasil diperbarui.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui stok.' });
    } finally {
      setSavingAction(false);
    }
  };

  const handleOrderTransition = async (orderId: string, nextStatus: UmkmOrder['status']) => {
    setFeedback(null);
    try {
      const res = await apiClient.updateOrderStatus(orderId, nextStatus);
      await loadAll();
      setFeedback({
        type: 'success',
        text: `Pesanan ${res.order.order_code} diperbarui menjadi ${ORDER_STATUS_LABELS[res.order.status]}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah status pesanan.' });
    }
  };

  const pendingBatches = batches.filter((b) => b.status === 'submitted');
  const processedHistory = batches.filter((b) => b.status !== 'submitted');
  const filteredItems = stageFilter === 'all' ? items : items.filter((i) => i.stage === stageFilter);
  const fefoAlerts = recommendations.filter((r) => r.fifo_fefo_alert || r.priority_level === 'urgent');
  const computedYieldPct =
    Number(procInputQty) > 0 && Number(procOutputQty) > 0
      ? ((Number(procOutputQty) / Number(procInputQty)) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#DCE2D7] bg-white p-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#17211B] sm:text-2xl">
            {activeTab === 'intake'
              ? 'Penerimaan Kebun (Bertahap)'
              : activeTab === 'inventory'
                ? 'Stok Bertahap, FEFO & Rendemen'
                : activeTab === 'blocks'
                  ? 'Manajemen Blok Kebun'
                  : 'Pesanan UMKM & Buku Mutasi'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526056]">
            <span>{user.full_name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{pendingBatches.length} antrean kebun</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{blocks.length} blok terdaftar</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openProcessModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-3.5 text-xs font-semibold text-white hover:bg-[#153D31] whitespace-nowrap shrink-0"
          >
            <Factory className="h-4 w-4" />
            <span>Catat Olah / Kemas</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE2D7] bg-[#F8FAF7] px-3.5 text-xs font-medium text-[#1B4D3E] hover:bg-[#EDF2EE] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start justify-between gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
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
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#DCE2D7] bg-white py-16 text-sm text-[#526056]">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Memuat data operasional gudang...</span>
        </div>
      ) : null}

      {!loading && activeTab === 'intake' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#DCE2D7] bg-white">
            <div className="border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[#17211B]">
                Menunggu Verifikasi Gudang ({pendingBatches.length})
              </h2>
            </div>

            {pendingBatches.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#526056]">
                Semua kiriman kebun sudah diverifikasi.
              </div>
            ) : (
              <div className="divide-y divide-[#ECEFE8]">
                {pendingBatches.map((batch) => (
                  <div
                    key={batch.id}
                    className="flex flex-col justify-between gap-4 px-4 py-4 sm:flex-row sm:items-center sm:px-6"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
                        <span className="font-mono-num font-semibold text-[#17211B]">{batch.batch_code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{batch.block_code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{batch.mandor_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTimeId(batch.server_received_at)}</span>
                      </div>
                      <div className="text-sm font-semibold text-[#17211B]">
                        {GRADE_LABELS[batch.final_grade].name}
                      </div>
                      {batch.ai_notes && <p className="text-xs text-[#526056]">{batch.ai_notes}</p>}
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:justify-end">
                      <span className="font-mono-num text-lg font-semibold text-[#17211B]">
                        {batch.weight_kg.toFixed(1)} kg
                      </span>
                      <button
                        type="button"
                        onClick={() => openVerifyDrawer(batch)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1B4D3E] px-4 text-xs font-semibold text-white hover:bg-[#153D31] whitespace-nowrap shrink-0"
                      >
                        <span>Periksa / Pecah Mutu</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#DCE2D7] bg-white">
            <div className="border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[#17211B]">Riwayat Penerimaan & Pecah Mutu</h2>
            </div>
            <div className="divide-y divide-[#ECEFE8]">
              {processedHistory.slice(0, 8).map((batch) => (
                <div key={batch.id} className="flex flex-col justify-between gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:px-6">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
                      <span className="font-mono-num font-semibold text-[#17211B]">{batch.batch_code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{batch.block_code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{BATCH_STATUS_LABELS[batch.status]}</span>
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-[#17211B]">
                      {batch.status === 'split_verified' && batch.split_allocations
                        ? batch.split_allocations
                            .map((s) => `${GRADE_LABELS[s.grade].short}: ${s.weight_kg} kg`)
                            .join(' · ')
                        : GRADE_LABELS[batch.final_grade].name}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-semibold text-[#17211B]">
                    {batch.weight_kg.toFixed(1)} kg
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {!loading && activeTab === 'inventory' && (
        <div className="space-y-6">
          {fefoAlerts.length > 0 && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <span>Asisten Kebutuhan Stok & Prioritas FEFO</span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {fefoAlerts.slice(0, 4).map((rec) => (
                  <div key={rec.inventory_item_id} className="rounded-xl border border-amber-200/80 bg-white p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#17211B]">{rec.item_name}</span>
                    </div>
                    {rec.fifo_fefo_alert && <p className="mt-1.5 font-medium text-amber-900">{rec.fifo_fefo_alert}</p>}
                    <p className="mt-1 text-[#526056]">{rec.guidance_text}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-[#EDF1EB] p-1">
            {([
              { id: 'all', label: 'Semua Tahap' },
              { id: 'raw_leaf', label: 'Daun Basah' },
              { id: 'processed_tea', label: 'Teh Kering Curah' },
              { id: 'packaged_product', label: 'Kemasan Siap Jual' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStageFilter(tab.id)}
                className={`min-h-[40px] flex-1 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  stageFilter === tab.id ? 'bg-white text-[#17211B] shadow-sm' : 'text-[#526056] hover:text-[#17211B]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {filteredItems.map((item) => {
              const reasonMeta = STOCK_REASON_LABELS[item.stock_status_reason];
              const isZero = item.available_qty <= 0;
              const itemLots = lots
                .filter((l) => l.inventory_item_id === item.id)
                .sort((a, b) => new Date(a.best_before_at).getTime() - new Date(b.best_before_at).getTime());

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#DCE2D7] bg-white p-5"
                >
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-[#526056]">
                      {STAGE_LABELS[item.stage]} · {reasonMeta.label}
                    </div>
                    <h2 className="font-display text-lg font-semibold text-[#17211B]">{item.name}</h2>
                    <p className="text-xs leading-relaxed text-[#526056]">{item.description}</p>

                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E7EBE2] bg-[#F8FAF7] p-3 text-center">
                      <div>
                        <div className="text-[11px] text-[#526056]">Tersedia</div>
                        <div
                          className={`mt-0.5 font-mono-num text-base font-semibold ${
                            isZero ? 'text-amber-800' : 'text-[#1B4D3E]'
                          }`}
                        >
                          {item.available_qty} {item.unit}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#526056]">Proses (WIP)</div>
                        <div className="mt-0.5 font-mono-num text-base font-semibold text-[#17211B]">
                          {item.wip_qty} {item.unit}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#526056]">Safety</div>
                        <div className="mt-0.5 font-mono-num text-base font-semibold text-[#17211B]">
                          {item.safety_stock_qty} {item.unit}
                        </div>
                      </div>
                    </div>

                    {itemLots.length > 0 && (
                      <div className="space-y-1 rounded-xl border border-[#E7EBE2] bg-white px-3 py-2.5 text-[11px]">
                        <div className="font-semibold text-[#17211B]">Lot FEFO Aktif:</div>
                        {itemLots.slice(0, 2).map((lot) => (
                          <div key={lot.id} className="flex justify-between text-[#526056]">
                            <span className="font-mono-num">{lot.lot_code}</span>
                            <span className="font-mono-num">
                              {lot.remaining_qty} {item.unit} · exp {formatDateTimeId(lot.best_before_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        isZero
                          ? 'border-amber-200 bg-amber-50 text-amber-950'
                          : 'border-[#E7EBE2] bg-[#FAFBF9] text-[#435247]'
                      }`}
                    >
                      <div className="font-semibold">{isZero ? 'Makna Stok 0:' : 'Keterangan Stok:'}</div>
                      <p className="mt-1 leading-relaxed">{item.status_explanation}</p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-col gap-2 border-t border-[#ECEFE8] pt-4">
                    {item.wip_qty > 0 && (
                      <button
                        type="button"
                        onClick={() => openInventoryDrawer(item, 'convert_wip')}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-xs font-semibold text-white hover:bg-[#153D31]"
                      >
                        <Package className="h-4 w-4" />
                        <span>Selesaikan Antrean WIP</span>
                      </button>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openInventoryDrawer(item, 'adjust_stock')}
                        className="min-h-[44px] rounded-xl border border-[#DCE2D7] bg-white px-3 text-xs font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                      >
                        Opname Stok
                      </button>
                      <button
                        type="button"
                        onClick={() => openInventoryDrawer(item, 'update_reason')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-3 text-xs font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Arti Kosong</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* BLOCKS MANAGEMENT TAB */}
      {!loading && activeTab === 'blocks' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5 lg:col-span-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#526056]">
                <span>LANGKAH PENAMBAHAN BLOK</span>
                <span>Langkah {blockAddStep} dari 2</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[1, 2].map((s) => (
                  <div
                    key={s}
                    className={`h-2 rounded-full transition-colors ${
                      blockAddStep >= s ? 'bg-[#1B4D3E]' : 'bg-[#E2E6DC]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <h2 className="font-display text-lg font-semibold text-[#17211B]">
              {blockAddStep === 1 ? 'Langkah 1: Identitas Kode & Nama Blok' : 'Langkah 2: Ketinggian & Target Harian'}
            </h2>
            <p className="text-xs text-[#526056]">
              {blockAddStep === 1
                ? 'Masukkan kode unik dan nama wilayah blok kebun teh.'
                : 'Tentukan ketinggian mdpl dan target setoran harian kg.'}
            </p>

            <form onSubmit={handleAddBlock} className="space-y-4 pt-1">
              {blockAddStep === 1 ? (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#17211B]">Kode Blok (Unik)</label>
                    <input
                      type="text"
                      required
                      value={newBlockCode}
                      onChange={(e) => setNewBlockCode(e.target.value)}
                      placeholder="Contoh: BLK-D4"
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm uppercase"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#17211B]">Nama Blok Kebun</label>
                    <input
                      type="text"
                      required
                      value={newBlockName}
                      onChange={(e) => setNewBlockName(e.target.value)}
                      placeholder="Contoh: Blok Lembah Selatan D4"
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!newBlockCode.trim() || !newBlockName.trim()) {
                          setFeedback({ type: 'error', text: 'Mohon isi kode dan nama blok terlebih dahulu.' });
                          return;
                        }
                        setFeedback(null);
                        setBlockAddStep(2);
                      }}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                    >
                      <span>Lanjut ke Ketinggian & Target</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#17211B]">Ketinggian (mdpl)</label>
                      <input
                        type="number"
                        value={newElevation}
                        onChange={(e) => setNewElevation(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 font-mono-num text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#17211B]">Target Harian (kg)</label>
                      <input
                        type="number"
                        value={newDailyTarget}
                        onChange={(e) => setNewDailyTarget(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 font-mono-num text-sm"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DCE2D7] bg-[#F8FAF7] p-3 text-xs text-[#526056]">
                    <div className="font-semibold text-[#17211B]">Pratinjau Kode QR Otomatis:</div>
                    <div className="mt-1 font-mono-num font-semibold text-[#1B4D3E]">
                      TEASTOCK:{(newBlockCode || 'BLK-X').toUpperCase()}
                    </div>
                  </div>

                  <div className="flex justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setBlockAddStep(1)}
                      className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-5 text-sm font-medium text-[#17211B] hover:bg-[#F3F5F0]"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Kembali</span>
                    </button>
                    <button
                      type="submit"
                      disabled={addingBlock}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                    >
                      {addingBlock && <Loader2 className="h-4 w-4 animate-spin" />}
                      <PlusCircle className="h-4 w-4" />
                      <span>Daftarkan Blok Kebun</span>
                    </button>
                  </div>
                </div>
              )}
            </form>
          </section>

          <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5 lg:col-span-6">
            <h2 className="font-display text-lg font-semibold text-[#17211B]">Daftar Blok Aktif ({blocks.length})</h2>
            <div className="divide-y divide-[#ECEFE8]">
              {blocks.map((b) => (
                <div key={b.block_code} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-[#17211B]">{b.block_name}</div>
                    <div className="text-xs text-[#526056]">
                      {b.block_code} · {b.elevation_m} mdpl · Target {b.daily_target_kg} kg/hari
                    </div>
                  </div>
                  <span className="rounded-lg bg-[#EDF2EE] px-2.5 py-1 font-mono-num text-xs font-medium text-[#1B4D3E]">
                    {b.qr_payload}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {!loading && activeTab === 'orders' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-[#DCE2D7] bg-white lg:col-span-7">
            <div className="border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[#17211B]">
                Pesanan & Pre-Order UMKM ({orders.length})
              </h2>
            </div>

            {orders.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#526056]">Belum ada pesanan mitra UMKM.</div>
            ) : (
              <div className="divide-y divide-[#ECEFE8]">
                {orders.map((order) => (
                  <div key={order.id} className="space-y-3 px-4 py-4 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
                          <span className="font-mono-num font-semibold text-[#17211B]">{order.order_code}</span>
                          <span aria-hidden="true">·</span>
                          <span>{order.organization_name}</span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-[#17211B]">
                          {GRADE_LABELS[order.grade].short} ({STAGE_LABELS[order.stage]}) —{' '}
                          <span className="font-mono-num">
                            {order.requested_qty} {order.unit}
                          </span>
                        </div>
                        <div className="text-xs text-[#526056]">
                          {ORDER_STATUS_LABELS[order.status]} · {formatIdr(order.total_price_idr)}
                        </div>
                      </div>
                    </div>

                    {order.status !== 'completed' && order.status !== 'cancelled' && (
                      <div className="flex flex-wrap gap-2">
                        {order.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleOrderTransition(order.id, 'approved')}
                            className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-3 text-xs font-semibold text-white hover:bg-[#153D31]"
                          >
                            Setujui Pesanan
                          </button>
                        )}
                        {order.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => void handleOrderTransition(order.id, 'dispatched')}
                            className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-3 text-xs font-semibold text-white hover:bg-[#153D31]"
                          >
                            Tandai Dikirim
                          </button>
                        )}
                        {order.status === 'dispatched' && (
                          <button
                            type="button"
                            onClick={() => void handleOrderTransition(order.id, 'completed')}
                            className="min-h-[40px] rounded-lg bg-[#1B4D3E] px-3 text-xs font-semibold text-white hover:bg-[#153D31]"
                          >
                            Selesaikan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#DCE2D7] bg-white lg:col-span-5">
            <div className="border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[#17211B]">Mutasi Stok & Lot FEFO</h2>
            </div>
            <div className="divide-y divide-[#ECEFE8]">
              {movements.slice(0, 10).map((mov) => (
                <div key={mov.id} className="px-4 py-3 sm:px-5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono-num font-semibold text-[#17211B]">{mov.reference_code}</span>
                    <span className={`font-mono-num font-semibold ${mov.delta_qty >= 0 ? 'text-[#1B4D3E]' : 'text-amber-800'}`}>
                      {mov.delta_qty >= 0 ? `+${mov.delta_qty}` : mov.delta_qty}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[#17211B]">{mov.note}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Batch Verification & Split-Grade Wizard Modal */}
      {inspectingBatch && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">
                  Verifikasi Penerimaan {inspectingBatch.batch_code}
                </h3>
                <p className="text-xs text-[#526056]">
                  {inspectingBatch.block_code} · {inspectingBatch.mandor_name} ({inspectingBatch.weight_kg} kg)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingBatch(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Step Wizard inside verification */}
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#526056]">
                <span>TAHAPAN VERIFIKASI</span>
                <span>Langkah {receiveStep} dari 2</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[1, 2].map((s) => (
                  <div
                    key={s}
                    className={`h-2 rounded-full transition-colors ${receiveStep >= s ? 'bg-[#1B4D3E]' : 'bg-[#E2E6DC]'}`}
                  />
                ))}
              </div>

              {receiveStep === 1 && (
                <div className="space-y-4 py-2">
                  <h4 className="text-sm font-semibold text-[#17211B]">Langkah 1: Periksa Berat & Mutu Fisik</h4>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">
                      Berat Timbang Ulang Gudang (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      max="500"
                      value={verifyWeight}
                      onChange={(e) => setVerifyWeight(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3 font-mono-num text-base font-semibold"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#DCE2D7] bg-[#EDF1EB] p-1">
                    <button
                      type="button"
                      onClick={() => setVerifyMode('single')}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                        verifyMode === 'single' ? 'bg-white text-[#17211B] shadow-sm' : 'text-[#526056]'
                      }`}
                    >
                      Terima 1 Mutu
                    </button>
                    <button
                      type="button"
                      onClick={() => setVerifyMode('split')}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                        verifyMode === 'split' ? 'bg-white text-[#17211B] shadow-sm' : 'text-[#526056]'
                      }`}
                    >
                      Pecah Mutu (Split)
                    </button>
                  </div>

                  {verifyMode === 'single' ? (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Grade Diterima</label>
                      <select
                        value={verifyGrade}
                        onChange={(e) => setVerifyGrade(e.target.value as TeaGrade)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] bg-white px-3 text-sm"
                      >
                        {(['grade_a_peko', 'grade_b_young', 'grade_c_mature'] as TeaGrade[]).map((g) => (
                          <option key={g} value={g}>
                            {GRADE_LABELS[g].name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-[#E7EBE2] bg-[#F8FAF7] p-3">
                      <div className="text-xs font-semibold text-[#17211B]">
                        Rincian Pecah Mutu (Total harus {verifyWeight || 0} kg)
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#526056]">Grade A</label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={splitGradeA}
                            onChange={(e) => setSplitGradeA(e.target.value)}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DCE2D7] bg-white px-2 font-mono-num text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#526056]">Grade B</label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={splitGradeB}
                            onChange={(e) => setSplitGradeB(e.target.value)}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DCE2D7] bg-white px-2 font-mono-num text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#526056]">Grade C</label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={splitGradeC}
                            onChange={(e) => setSplitGradeC(e.target.value)}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DCE2D7] bg-white px-2 font-mono-num text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-3">
                    <button
                      type="button"
                      onClick={() => setReceiveStep(2)}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                    >
                      <span>Lanjut ke Penempatan</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {receiveStep === 2 && (
                <div className="space-y-4 py-2">
                  <h4 className="text-sm font-semibold text-[#17211B]">Langkah 2: Tempatkan ke Rak Gudang</h4>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Tujuan Penempatan Awal</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setIntakeTarget('ready_raw')}
                        className={`min-h-[50px] rounded-xl border px-3 py-2 text-left text-xs ${
                          intakeTarget === 'ready_raw'
                            ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                            : 'border-[#DCE2D7] bg-white text-[#17211B]'
                        }`}
                      >
                        <div className="font-semibold">Daun Basah Siap Olah</div>
                        <div className="opacity-80">Buat lot FEFO baru</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIntakeTarget('wip_withering')}
                        className={`min-h-[50px] rounded-xl border px-3 py-2 text-left text-xs ${
                          intakeTarget === 'wip_withering'
                            ? 'border-[#1B4D3E] bg-[#1B4D3E] text-white'
                            : 'border-[#DCE2D7] bg-white text-[#17211B]'
                        }`}
                      >
                        <div className="font-semibold">Antrean Pelayuan (WIP)</div>
                        <div className="opacity-80">Menunggu proses</div>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Catatan Gudang (Opsional)</label>
                    <input
                      type="text"
                      value={warehouseNotes}
                      onChange={(e) => setWarehouseNotes(e.target.value)}
                      placeholder="Contoh: Mutu baik, siap masuk mesin"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] px-3 text-sm"
                    />
                  </div>

                  <div className="flex justify-between pt-3">
                    <button
                      type="button"
                      onClick={() => setReceiveStep(1)}
                      className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-5 text-sm font-medium text-[#17211B]"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Kembali</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingAction}
                      onClick={() => void handleVerifyDecision('verified')}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-6 text-sm font-semibold text-white hover:bg-[#153D31]"
                    >
                      {savingAction && <Loader2 className="h-4 w-4 animate-spin" />}
                      <Check className="h-4 w-4" />
                      <span>Selesaikan & Simpan ke Gudang</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Processing Modal */}
      {showProcessModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveProcessBatch}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">
                  Catat Olah Rendemen / Kemas Produk
                </h3>
                <p className="text-xs text-[#526056]">Mengubah bahan baku menjadi teh curah atau kemasan siap jual.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowProcessModal(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Bahan Input (FEFO)</label>
                <select
                  value={procInputId}
                  onChange={(e) => setProcInputId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] bg-white px-3 text-sm"
                >
                  {items
                    .filter((i) => i.stage !== 'packaged_product')
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} (tersedia {i.available_qty} {i.unit})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Produk Output</label>
                <select
                  value={procOutputId}
                  onChange={(e) => setProcOutputId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] bg-white px-3 text-sm"
                >
                  {items
                    .filter((i) => i.stage !== 'raw_leaf')
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({STAGE_LABELS[i.stage]})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Jumlah Input</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={procInputQty}
                    onChange={(e) => setProcInputQty(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] px-3 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Hasil Output</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={procOutputQty}
                    onChange={(e) => setProcOutputQty(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] px-3 font-mono-num text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#E7EBE2] bg-[#F8FAF7] px-3.5 py-2.5 text-xs">
                <span className="text-[#526056]">Rasio Rendemen Terhitung</span>
                <span className="font-mono-num text-sm font-semibold text-[#1B4D3E]">{computedYieldPct}%</span>
              </div>

              <button
                type="submit"
                disabled={savingAction}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-sm font-semibold text-white hover:bg-[#153D31]"
              >
                {savingAction && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan Konversi Rendemen</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inventory Adjustment Sheet */}
      {editingInv && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveInventory}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">{editingInv.name}</h3>
                <p className="text-xs text-[#526056]">
                  Tersedia: {editingInv.available_qty} {editingInv.unit} · WIP: {editingInv.wip_qty} {editingInv.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInv(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {invAction === 'convert_wip' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">
                    Jumlah Selesai Proses (Maks {editingInv.wip_qty} {editingInv.unit})
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max={editingInv.wip_qty}
                    required
                    value={convertWipQty}
                    onChange={(e) => setConvertWipQty(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3 font-mono-num text-sm"
                  />
                </div>
              )}

              {invAction === 'adjust_stock' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">
                    Stok Tersedia Baru ({editingInv.unit})
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    required
                    value={adjustAvailQty}
                    onChange={(e) => setAdjustAvailQty(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3 font-mono-num text-sm"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Makna Status Stok</label>
                <select
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value as StockStatusReason)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] bg-white px-3 text-sm"
                >
                  {(Object.keys(STOCK_REASON_LABELS) as StockStatusReason[]).map((key) => (
                    <option key={key} value={key}>
                      {STOCK_REASON_LABELS[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#17211B]">Penjelasan Bahasa Sederhana</label>
                <textarea
                  rows={2}
                  value={statusExplanation}
                  onChange={(e) => setStatusExplanation(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE2D7] p-3 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingAction}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-sm font-semibold text-white hover:bg-[#153D31]"
              >
                {savingAction && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan Perubahan</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
