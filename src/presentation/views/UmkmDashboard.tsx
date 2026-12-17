import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Clock, Loader2, RefreshCw, ShoppingBag, X } from 'lucide-react';
import { apiClient } from '../../data/apiClient.ts';
import {
  GRADE_LABELS,
  ORDER_STATUS_LABELS,
  STAGE_LABELS,
  STOCK_REASON_LABELS,
  formatDateTimeId,
  formatIdr,
  type InventoryItem,
  type ProductStage,
  type PublicUser,
  type StockRecommendation,
  type UmkmOrder,
} from '../../domain/models.ts';

export type UmkmTab = 'catalog' | 'orders' | 'profile';

interface UmkmDashboardProps {
  user: PublicUser;
  activeTab: UmkmTab;
  onChangeTab: (tab: UmkmTab) => void;
}

export function UmkmDashboard({ user, activeTab, onChangeTab }: UmkmDashboardProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [orders, setOrders] = useState<UmkmOrder[]>([]);
  const [recommendations, setRecommendations] = useState<StockRecommendation[]>([]);
  const [stageFilter, setStageFilter] = useState<'all' | Extract<ProductStage, 'processed_tea' | 'packaged_product'>>('all');

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Order Sheet State
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [orderQty, setOrderQty] = useState('10');
  const [orderNote, setOrderNote] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [invRes, ordRes, recRes] = await Promise.all([
        apiClient.getInventory(),
        apiClient.getOrders(),
        apiClient.getRecommendations(),
      ]);
      setItems(invRes.inventory_items.filter((i) => i.stage !== 'raw_leaf'));
      setOrders(ordRes.orders);
      setRecommendations(recRes.recommendations.filter((r) => r.stage !== 'raw_leaf'));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat katalog stok teh.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openOrderModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setOrderQty(item.available_qty > 0 ? String(Math.min(10, Math.max(1, Math.floor(item.available_qty)))) : '10');
    setOrderNote('');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    const qty = Number(orderQty);
    if (!Number.isFinite(qty) || qty < 1) {
      setFeedback({ type: 'error', text: 'Jumlah pesanan minimal 1.' });
      return;
    }

    const isPreorder = selectedItem.available_qty < qty;
    setSubmittingOrder(true);
    setFeedback(null);

    try {
      const res = await apiClient.createOrder({
        inventory_item_id: selectedItem.id,
        requested_qty: qty,
        is_preorder: isPreorder,
        expected_version: selectedItem.version,
        note: orderNote,
      });
      setSelectedItem(null);
      await loadData();
      setFeedback({
        type: 'success',
        text: res.order.is_preorder
          ? `Titip Pre-Order ${res.order.order_code} (${res.order.requested_qty} ${res.order.unit}) tercatat. Gudang akan konfirmasi saat produk siap.`
          : `Pesanan ${res.order.order_code} (${res.order.requested_qty} ${res.order.unit}) berhasil dialokasikan dari lot FEFO.`,
      });
      onChangeTab('orders');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat pesanan.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const visibleItems = stageFilter === 'all' ? items : items.filter((i) => i.stage === stageFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DCE2D7] bg-white p-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#17211B] sm:text-2xl">
            {activeTab === 'catalog'
              ? 'Katalog Teh Curah & Kemasan'
              : activeTab === 'orders'
                ? 'Pesanan & Pre-Order Saya'
                : 'Profil Mitra UMKM'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
            <span>{user.organization_name || user.full_name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{orders.length} riwayat pesanan</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE2D7] bg-[#F8FAF7] px-3.5 text-xs font-medium text-[#1B4D3E] hover:bg-[#EDF2EE] whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Perbarui Stok</span>
        </button>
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
          <span>Memuat ketersediaan stok teh...</span>
        </div>
      ) : null}

      {!loading && activeTab === 'catalog' && (
        <div className="space-y-6">
          {/* Editorial Product Overview Banner */}
          <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-[#DCE2D7] bg-white lg:grid-cols-12 lg:items-stretch">
            <div className="p-5 sm:p-7 lg:col-span-7">
              <div className="text-xs font-semibold text-[#1B4D3E]">Pasokan Teh Curah & Kemasan Siap Jual</div>
              <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#17211B]">
                Alasan stok kosong yang jelas disertai opsi produk substitusi.
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#526056]">
                Saat kemasan foil sedang kosong atau batch masih dikeringkan di pabrik, Anda dapat langsung memilih
                teh curah pengganti yang tersedia atau menitip pre-order dengan jadwal estimasi siap.
              </p>
            </div>
            <div className="h-44 lg:col-span-5 lg:h-full">
              <img
                src="/src/assets/images/tea_dried_loose_leaf_1797474015782.jpg"
                alt="Ragam mutu daun teh kering siap kirim untuk mitra UMKM"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>

          {/* Stage Filter */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-[#EDF1EB] p-1">
            {([
              { id: 'all', label: 'Semua Produk' },
              { id: 'packaged_product', label: 'Kemasan Siap Jual' },
              { id: 'processed_tea', label: 'Teh Kering Curah' },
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

          {/* Inventory Product Cards */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {visibleItems.map((item) => {
              const reasonMeta = STOCK_REASON_LABELS[item.stock_status_reason];
              const isEmpty = item.available_qty <= 0;
              const substitute = item.substitute_item_id
                ? items.find((i) => i.id === item.substitute_item_id)
                : null;
              const rec = recommendations.find((r) => r.inventory_item_id === item.id);

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#DCE2D7] bg-white p-5"
                >
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-[#526056]">
                      {STAGE_LABELS[item.stage]} · {reasonMeta.label} · {formatIdr(item.unit_price_idr)}/{item.unit}
                    </div>
                    <h3 className="font-display text-lg font-semibold text-[#17211B]">{item.name}</h3>
                    <p className="text-xs leading-relaxed text-[#526056]">{item.description}</p>

                    <div className="flex items-baseline justify-between rounded-xl border border-[#E7EBE2] bg-[#F8FAF7] px-4 py-3">
                      <span className="text-xs font-medium text-[#526056]">Stok Siap Kirim</span>
                      <span
                        className={`font-mono-num text-2xl font-semibold ${
                          isEmpty ? 'text-amber-800' : 'text-[#1B4D3E]'
                        }`}
                      >
                        {item.available_qty} {item.unit}
                      </span>
                    </div>

                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        isEmpty
                          ? 'border-amber-200 bg-amber-50 text-amber-950'
                          : 'border-[#E7EBE2] bg-[#FAFBF9] text-[#435247]'
                      }`}
                    >
                      <div className="font-semibold">
                        {isEmpty ? 'Kenapa Stok 0?' : 'Info Gudang & Rekomendasi:'}
                      </div>
                      <p className="mt-1 leading-relaxed">{item.status_explanation}</p>
                      {rec?.fifo_fefo_alert && <p className="mt-1 text-[11px] text-[#526056]">{rec.fifo_fefo_alert}</p>}
                      {item.next_estimated_arrival && (
                        <div className="mt-1.5 flex items-center gap-1 font-mono-num text-[11px]">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>Perkiraan siap: {formatDateTimeId(item.next_estimated_arrival)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => openOrderModal(item)}
                      className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                        isEmpty
                          ? 'border border-[#1B4D3E] bg-white text-[#1B4D3E] hover:bg-[#EDF2EE]'
                          : 'bg-[#1B4D3E] text-white hover:bg-[#153D31]'
                      }`}
                    >
                      <ShoppingBag className="h-4 w-4" />
                      <span>{isEmpty ? 'Titip Pre-Order' : 'Pesan Sekarang'}</span>
                    </button>

                    {isEmpty && substitute && substitute.available_qty > 0 && (
                      <button
                        type="button"
                        onClick={() => openOrderModal(substitute)}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#EDF2EE] px-4 text-xs font-semibold text-[#1B4D3E] hover:bg-[#E1EAE3]"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        <span>
                          Pilih Pengganti: {substitute.name} ({substitute.available_qty} {substitute.unit})
                        </span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {!loading && activeTab === 'orders' && (
        <section className="rounded-2xl border border-[#DCE2D7] bg-white">
          <div className="border-b border-[#E6EAE1] px-4 py-3.5 sm:px-6">
            <h2 className="font-display text-base font-semibold text-[#17211B]">Riwayat Pesanan Mitra</h2>
          </div>

          {orders.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#526056]">
              Belum ada pesanan tercatat. Pilih produk teh di Katalog Stok untuk membuat pesanan pertama.
            </div>
          ) : (
            <div className="divide-y divide-[#ECEFE8]">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="flex flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
                      <span className="font-mono-num font-semibold text-[#17211B]">{order.order_code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTimeId(order.created_at)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{order.is_preorder ? 'Pre-Order' : 'Reguler (FEFO)'}</span>
                    </div>
                    <div className="text-sm font-semibold text-[#17211B]">
                      {GRADE_LABELS[order.grade].short} · {STAGE_LABELS[order.stage]}
                    </div>
                    <div className="text-xs text-[#526056]">
                      Status: <span className="font-semibold text-[#1B4D3E]">{ORDER_STATUS_LABELS[order.status]}</span>
                      {order.allocated_lots.length > 0
                        ? ` · Lot: ${order.allocated_lots.map((l) => l.lot_code).join(', ')}`
                        : ''}
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="font-mono-num text-base font-semibold text-[#17211B]">
                      {order.requested_qty} {order.unit}
                    </div>
                    <div className="font-mono-num text-xs text-[#526056]">{formatIdr(order.total_price_idr)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && activeTab === 'profile' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="space-y-3 rounded-2xl border border-[#DCE2D7] bg-white p-5">
            <h2 className="font-display text-lg font-semibold text-[#17211B]">Identitas Mitra UMKM</h2>
            <dl className="divide-y divide-[#ECEFE8] text-sm">
              <div className="flex justify-between py-2.5">
                <dt className="text-[#526056]">Nama Usaha</dt>
                <dd className="font-semibold text-[#17211B]">{user.organization_name || user.full_name}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#526056]">Penanggung Jawab</dt>
                <dd className="font-medium text-[#17211B]">{user.full_name}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#526056]">Username Akun</dt>
                <dd className="font-mono-num text-[#17211B]">{user.username}</dd>
              </div>
            </dl>
          </section>

          <section className="space-y-3 rounded-2xl border border-[#DCE2D7] bg-white p-5">
            <h2 className="font-display text-lg font-semibold text-[#17211B]">Memahami Status Stok & Substitusi</h2>
            <ul className="space-y-2.5 text-xs leading-relaxed text-[#526056]">
              <li>
                <span className="font-semibold text-[#17211B]">Kemasan Kosong (Curah Ada):</span> Kemasan siap jual 0
                pack karena kantong foil habis, namun teh kering curah tersedia untuk dipesan langsung.
              </li>
              <li>
                <span className="font-semibold text-[#17211B]">Sedang Proses Olah:</span> Daun segar sedang
                dilayukan/dikeringkan di pabrik dengan estimasi waktu siap.
              </li>
              <li>
                <span className="font-semibold text-[#17211B]">Alokasi FEFO:</span> Pesanan otomatis mengambil lot
                dengan masa kesegaran terdekat terlebih dahulu.
              </li>
            </ul>
          </section>
        </div>
      )}

      {/* Order / Pre-Order Modal Sheet */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">{selectedItem.name}</h3>
                <p className="text-xs text-[#526056]">
                  Tersedia:{' '}
                  <span className="font-mono-num font-semibold">
                    {selectedItem.available_qty} {selectedItem.unit}
                  </span>{' '}
                  · {formatIdr(selectedItem.unit_price_idr)}/{selectedItem.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="order_qty" className="mb-1.5 block text-xs font-semibold text-[#17211B]">
                  Jumlah Pesanan ({selectedItem.unit})
                </label>
                <input
                  id="order_qty"
                  type="number"
                  min="1"
                  max="1000"
                  step={selectedItem.unit === 'pack' ? '1' : '0.5'}
                  required
                  value={orderQty}
                  onChange={(e) => setOrderQty(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border border-[#DCE2D7] px-3.5 font-mono-num text-base font-semibold text-[#17211B]"
                />
              </div>

              {Number(orderQty) > selectedItem.available_qty && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  Permintaan melebihi stok siap kirim saat ini ({selectedItem.available_qty} {selectedItem.unit}).
                  Pesanan dicatat sebagai <span className="font-semibold">Pre-Order</span> untuk gelombang berikutnya.
                </div>
              )}

              <div>
                <label htmlFor="order_note" className="mb-1.5 block text-xs font-semibold text-[#17211B]">
                  Catatan Kemasan / Pengiriman (Opsional)
                </label>
                <input
                  id="order_note"
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="Misal: Kemas rapi untuk pengiriman besok pagi"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE2D7] px-3 text-sm"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#E7EBE2] bg-[#F8FAF7] px-4 py-3 text-sm">
                <span className="text-[#526056]">Estimasi Total</span>
                <span className="font-mono-num text-base font-semibold text-[#17211B]">
                  {formatIdr((Number(orderQty) || 0) * selectedItem.unit_price_idr)}
                </span>
              </div>

              <button
                type="submit"
                disabled={submittingOrder}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-sm font-semibold text-white hover:bg-[#153D31]"
              >
                {submittingOrder && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {Number(orderQty) > selectedItem.available_qty ? 'Kirim Titip Pre-Order' : 'Konfirmasi Pesanan'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
