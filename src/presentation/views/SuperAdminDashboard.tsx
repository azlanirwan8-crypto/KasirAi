import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  DollarSign,
  Loader2,
  MapPin,
  PlusCircle,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiClient } from '../../data/apiClient.ts';
import {
  ROLE_LABELS,
  STAGE_LABELS,
  formatIdr,
  type InventoryItem,
  type PlantationBlock,
  type PublicUser,
  type UserRole,
} from '../../domain/models.ts';

export type SuperAdminTab = 'blocks' | 'pricing' | 'users';

interface SuperAdminDashboardProps {
  user: PublicUser;
  blocks: PlantationBlock[];
  activeTab: SuperAdminTab;
  onChangeTab: (tab: SuperAdminTab) => void;
  onBlocksUpdated: (blocks: PlantationBlock[]) => void;
}

export function SuperAdminDashboard({
  user,
  blocks,
  activeTab,
  onChangeTab,
  onBlocksUpdated,
}: SuperAdminDashboardProps) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add block state (2-step wizard)
  const [blockStep, setBlockStep] = useState<1 | 2>(1);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newElevation, setNewElevation] = useState('1350');
  const [newTarget, setNewTarget] = useState('200');
  const [addingBlock, setAddingBlock] = useState(false);
  const [blockToDelete, setBlockToDelete] = useState<string | null>(null);
  const [deletingBlock, setDeletingBlock] = useState(false);

  // Price edit modal
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [newPriceInput, setNewPriceInput] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);

  // New User Modal State
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('mandor');
  const [newUserBlock, setNewUserBlock] = useState('BLK-A1');
  const [newUserOrg, setNewUserOrg] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Delete user state
  const [userToDelete, setUserToDelete] = useState<PublicUser | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const loadAdminData = useCallback(async () => {
    try {
      const [uRes, iRes, bRes] = await Promise.all([
        apiClient.getUsers(),
        apiClient.getInventory(),
        apiClient.getBlocks(),
      ]);
      setUsers(uRes.users);
      setInventoryItems(iRes.inventory_items);
      onBlocksUpdated(bRes.blocks);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data administrasi pusat.',
      });
    } finally {
      setLoading(false);
    }
  }, [onBlocksUpdated]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingBlock(true);
    setFeedback(null);
    try {
      const res = await apiClient.registerBlock({
        block_code: newCode,
        block_name: newName,
        elevation_m: Number(newElevation) || 1350,
        region_name: 'Pangalengan',
        daily_target_kg: Number(newTarget) || 200,
      });
      onBlocksUpdated(res.blocks);
      setNewCode('');
      setNewName('');
      setBlockStep(1);
      setFeedback({ type: 'success', text: `Blok ${res.block.block_code} (${res.block.block_name}) berhasil didaftarkan.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menambah blok.' });
    } finally {
      setAddingBlock(false);
    }
  };

  const confirmDeleteBlockAction = async () => {
    if (!blockToDelete) return;
    setDeletingBlock(true);
    setFeedback(null);
    try {
      const res = await apiClient.deleteBlock(blockToDelete);
      onBlocksUpdated(res.blocks);
      setFeedback({ type: 'success', text: `Blok ${blockToDelete} berhasil dihapus.` });
      setBlockToDelete(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus blok.' });
    } finally {
      setDeletingBlock(false);
    }
  };

  const handleSavePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setSavingPrice(true);
    setFeedback(null);
    try {
      const res = await apiClient.updateItemPrice(editingItem.id, Number(newPriceInput));
      setInventoryItems((prev) => prev.map((i) => (i.id === res.inventory_item.id ? res.inventory_item : i)));
      setEditingItem(null);
      setFeedback({ type: 'success', text: `Harga ${res.inventory_item.name} berhasil diperbarui menjadi ${formatIdr(res.inventory_item.unit_price_idr)}/${res.inventory_item.unit}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah harga.' });
    } finally {
      setSavingPrice(false);
    }
  };

  const handleRoleChange = async (targetUserId: string, newRole: UserRole) => {
    setFeedback(null);
    try {
      const res = await apiClient.updateUserRole(targetUserId, newRole);
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setFeedback({ type: 'success', text: `Peran ${res.user.full_name} diubah menjadi ${ROLE_LABELS[newRole].short}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah peran pengguna.' });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setFeedback(null);
    try {
      const res = await apiClient.createUser({
        username: newUsername,
        password: newPassword,
        full_name: newFullName,
        role: newUserRole,
        default_block_code: newUserRole === 'mandor' ? newUserBlock : undefined,
        organization_name: newUserRole === 'umkm_partner' ? newUserOrg : undefined,
      });
      setUsers((prev) => [res.user, ...prev]);
      setShowAddUserModal(false);
      setNewUsername('');
      setNewPassword('');
      setNewFullName('');
      setNewUserOrg('');
      setFeedback({ type: 'success', text: `Pengguna baru "${res.user.full_name}" (${res.user.username}) berhasil ditambahkan.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menambahkan pengguna baru.' });
    } finally {
      setSavingUser(false);
    }
  };

  const confirmDeleteUserAction = async () => {
    if (!userToDelete) return;
    setDeletingUser(true);
    setFeedback(null);
    try {
      await apiClient.deleteUser(userToDelete.id);
      setUsers((prev) => prev.filter((u) => u.id !== userToDelete.id));
      setFeedback({ type: 'success', text: `Akun "${userToDelete.full_name}" berhasil dihapus.` });
      setUserToDelete(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menghapus pengguna.' });
    } finally {
      setDeletingUser(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DCE2D7] bg-white p-4 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#17211B] sm:text-2xl">
            {activeTab === 'blocks'
              ? 'Kelola Blok Kebun (Super Admin)'
              : activeTab === 'pricing'
                ? 'Atur Harga Produk & Grade'
                : 'Kelola Akun Pengguna'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#526056]">
            <span>{user.full_name} (Super Admin Pusat)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{blocks.length} blok terdaftar</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{users.length} akun pengguna</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAdminData()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE2D7] bg-[#F8FAF7] px-3.5 text-xs font-medium text-[#1B4D3E] hover:bg-[#EDF2EE] whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Segarkan Data</span>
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
          <span>Memuat data kontrol Super Admin...</span>
        </div>
      ) : null}

      {/* TAB 1: BLOCKS MANAGEMENT */}
      {!loading && activeTab === 'blocks' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5 lg:col-span-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#526056]">
                <span>TAHAPAN TAMBAH BLOK</span>
                <span>Langkah {blockStep} dari 2</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[1, 2].map((s) => (
                  <div
                    key={s}
                    className={`h-2 rounded-full transition-colors ${blockStep >= s ? 'bg-[#1B4D3E]' : 'bg-[#E2E6DC]'}`}
                  />
                ))}
              </div>
            </div>

            <h2 className="font-display text-lg font-semibold text-[#17211B]">
              {blockStep === 1 ? 'Langkah 1: Kode & Nama Blok' : 'Langkah 2: Ketinggian & Target Harian'}
            </h2>

            <form onSubmit={handleAddBlock} className="space-y-4 pt-1">
              {blockStep === 1 ? (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#17211B]">Kode Blok (Unik)</label>
                    <input
                      type="text"
                      required
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value)}
                      placeholder="Contoh: BLK-D5"
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm uppercase"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#17211B]">Nama Blok Kebun</label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Contoh: Blok Lembah Cipelah D5"
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!newCode.trim() || !newName.trim()) {
                          setFeedback({ type: 'error', text: 'Mohon isi kode dan nama blok terlebih dahulu.' });
                          return;
                        }
                        setFeedback(null);
                        setBlockStep(2);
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
                        value={newTarget}
                        onChange={(e) => setNewTarget(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 font-mono-num text-sm"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DCE2D7] bg-[#F8FAF7] p-3 text-xs text-[#526056]">
                    <div className="font-semibold text-[#17211B]">Kode QR Otomatis:</div>
                    <div className="mt-1 font-mono-num font-semibold text-[#1B4D3E]">
                      TEASTOCK:{(newCode || 'BLK-X').toUpperCase()}
                    </div>
                  </div>

                  <div className="flex justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setBlockStep(1)}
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
                      <span>Daftarkan Blok</span>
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
                  <button
                    type="button"
                    onClick={() => setBlockToDelete(b.block_code)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: PRICING MANAGEMENT */}
      {!loading && activeTab === 'pricing' && (
        <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5">
          <h2 className="font-display text-lg font-semibold text-[#17211B]">Atur Harga Produk / Grade Teh</h2>
          <p className="text-xs text-[#526056]">
            Perbarui harga jual satuan per kg atau per pack yang berlaku bagi mitra UMKM.
          </p>

          <div className="divide-y divide-[#ECEFE8]">
            {inventoryItems.map((item) => (
              <div key={item.id} className="py-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[#1B4D3E]">{STAGE_LABELS[item.stage]}</div>
                  <div className="text-sm font-bold text-[#17211B]">{item.name}</div>
                  <div className="text-xs text-[#526056]">Satuan kemasan: per {item.unit}</div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="font-mono-num text-lg font-semibold text-[#1B4D3E]">
                      {formatIdr(item.unit_price_idr)}/{item.unit}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(item);
                      setNewPriceInput(String(item.unit_price_idr));
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#1B4D3E] bg-white px-4 text-xs font-semibold text-[#1B4D3E] hover:bg-[#EDF2EE]"
                  >
                    <DollarSign className="h-4 w-4" />
                    <span>Ubah Harga</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 3: USER MANAGEMENT */}
      {!loading && activeTab === 'users' && (
        <section className="space-y-4 rounded-2xl border border-[#DCE2D7] bg-white p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#17211B]">Kelola Akun Pengguna & Peran ({users.length})</h2>
              <p className="text-xs text-[#526056]">Daftarkan user baru atau ubah wewenang peran akun.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUserModal(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-xs font-semibold text-white hover:bg-[#153D31] whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              <span>Tambah User Baru</span>
            </button>
          </div>

          <div className="divide-y divide-[#ECEFE8]">
            {users.map((u) => (
              <div key={u.id} className="py-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <div className="text-sm font-bold text-[#17211B]">{u.full_name}</div>
                  <div className="text-xs text-[#526056]">
                    Username: <span className="font-mono-num font-semibold">{u.username}</span> {u.organization_name ? `· ${u.organization_name}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={u.role}
                    onChange={(e) => void handleRoleChange(u.id, e.target.value as UserRole)}
                    className="min-h-[42px] rounded-xl border border-[#DCE2D7] bg-[#F9FAF7] px-3 text-xs font-semibold text-[#17211B]"
                  >
                    <option value="mandor">Mandor Kebun</option>
                    <option value="warehouse_admin">Admin Gudang</option>
                    <option value="umkm_partner">Mitra UMKM</option>
                    <option value="super_admin">Super Admin</option>
                  </select>

                  {u.id !== user.id && (
                    <button
                      type="button"
                      onClick={() => setUserToDelete(u)}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Delete Block Confirmation Modal */}
      {blockToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-700">
              <AlertTriangle className="h-6 w-6" />
              <h3 className="font-display text-base font-bold text-[#17211B]">Hapus Blok Kebun?</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#526056]">
              Apakah Anda yakin ingin menghapus blok <span className="font-semibold text-[#17211B]">{blockToDelete}</span>? Mandor tidak akan lagi melihat blok ini untuk pencatatan setoran.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBlockToDelete(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#DCE2D7] bg-white text-xs font-semibold text-[#17211B]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingBlock}
                onClick={() => void confirmDeleteBlockAction()}
                className="flex-1 min-h-[44px] rounded-xl bg-red-700 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deletingBlock ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-red-700">
              <AlertTriangle className="h-6 w-6" />
              <h3 className="font-display text-base font-bold text-[#17211B]">Hapus Pengguna?</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#526056]">
              Hapus akun pengguna <span className="font-semibold text-[#17211B]">{userToDelete.full_name}</span> ({userToDelete.username})? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#DCE2D7] bg-white text-xs font-semibold text-[#17211B]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => void confirmDeleteUserAction()}
                className="flex-1 min-h-[44px] rounded-xl bg-red-700 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deletingUser ? 'Menghapus...' : 'Ya, Hapus Akun'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add New User Modal */}
      {showAddUserModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleCreateUser}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#17211B]">Tambah Pengguna Baru</h3>
                <p className="text-xs text-[#526056]">Buat akun baru untuk mandor, admin gudang, atau mitra UMKM.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#526056] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#17211B]">Peran Akun</label>
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] bg-[#F9FAF7] px-3.5 text-sm"
              >
                <option value="mandor">Mandor Kebun</option>
                <option value="warehouse_admin">Admin Gudang Pabrik</option>
                <option value="umkm_partner">Mitra UMKM Teh</option>
                <option value="super_admin">Super Admin Sistem</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#17211B]">Nama Lengkap</label>
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Contoh: Pak Supriyadi"
                className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#17211B]">Username</label>
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Contoh: supriyadi.kebun (tanpa spasi)"
                className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#17211B]">Kata Sandi</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
              />
            </div>

            {newUserRole === 'mandor' && blocks.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#17211B]">Blok Kebun Bawaan</label>
                <select
                  value={newUserBlock}
                  onChange={(e) => setNewUserBlock(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] bg-[#F9FAF7] px-3.5 text-sm"
                >
                  {blocks.map((b) => (
                    <option key={b.block_code} value={b.block_code}>
                      {b.block_code} — {b.block_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {newUserRole === 'umkm_partner' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#17211B]">Nama Usaha / Kedai UMKM</label>
                <input
                  type="text"
                  required
                  value={newUserOrg}
                  onChange={(e) => setNewUserOrg(e.target.value)}
                  placeholder="Contoh: Kedai Teh Parahyangan"
                  className="min-h-[46px] w-full rounded-xl border border-[#DCE2D7] px-3.5 text-sm"
                />
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="flex-1 min-h-[46px] rounded-xl border border-[#DCE2D7] bg-white text-xs font-semibold text-[#17211B]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="flex-1 min-h-[46px] rounded-xl bg-[#1B4D3E] text-xs font-semibold text-white hover:bg-[#153D31] disabled:opacity-50"
              >
                {savingUser ? 'Menyimpan...' : 'Buat Pengguna'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Price Edit Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleSavePrice}
            className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl sm:p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-[#17211B]">Atur Harga {editingItem.name}</h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#17211B]">
                Harga Satuan Baru (IDR per {editingItem.unit})
              </label>
              <input
                type="number"
                step="500"
                min="0"
                required
                value={newPriceInput}
                onChange={(e) => setNewPriceInput(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#DCE2D7] px-3.5 font-mono-num text-base font-semibold"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-[#DCE2D7] bg-white px-4 text-sm font-medium text-[#17211B]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPrice}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] px-4 text-sm font-semibold text-white hover:bg-[#153D31]"
              >
                {savingPrice && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan Harga</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
