import { useState, useEffect } from 'react';
import {
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Compass,
  DollarSign,
  Leaf,
  Loader2,
  LogOut,
  MapPin,
  PlusCircle,
  ShoppingBag,
  Truck,
  User,
  Users,
} from 'lucide-react';
import { apiClient, setAuthToken } from './data/apiClient.ts';
import { ROLE_LABELS, type PlantationBlock, type PublicUser } from './domain/models.ts';
import { AuthView } from './presentation/views/AuthView.tsx';
import { MandorDashboard, type MandorTab } from './presentation/views/MandorDashboard.tsx';
import { SuperAdminDashboard, type SuperAdminTab } from './presentation/views/SuperAdminDashboard.tsx';
import { UmkmDashboard, type UmkmTab } from './presentation/views/UmkmDashboard.tsx';
import { WarehouseDashboard, type WarehouseTab } from './presentation/views/WarehouseDashboard.tsx';

export default function App() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [blocks, setBlocks] = useState<PlantationBlock[]>([]);
  const [checkingSession, setCheckingSession] = useState(true);

  const [mandorTab, setMandorTab] = useState<MandorTab>('record');
  const [warehouseTab, setWarehouseTab] = useState<WarehouseTab>('intake');
  const [umkmTab, setUmkmTab] = useState<UmkmTab>('catalog');
  const [superAdminTab, setSuperAdminTab] = useState<SuperAdminTab>('blocks');

  useEffect(() => {
    let active = true;
    apiClient
      .getSessionUser()
      .then(async (res) => {
        if (!active) return;
        setUser(res.user);
        try {
          const bRes = await apiClient.getBlocks();
          if (active) setBlocks(bRes.blocks);
        } catch {
          // Ignore
        }
      })
      .catch(() => {
        // Not signed in
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = async (loggedUser: PublicUser, initialBlocks: PlantationBlock[]) => {
    setUser(loggedUser);
    if (initialBlocks.length > 0) {
      setBlocks(initialBlocks);
    } else {
      try {
        const res = await apiClient.getBlocks();
        setBlocks(res.blocks);
      } catch {
        // Fallback
      }
    }
    setMandorTab('record');
    setWarehouseTab('intake');
    setUmkmTab('catalog');
    setSuperAdminTab('blocks');
  };

  const handleLogout = async () => {
    try {
      await apiClient.logout();
    } catch {
      // Ignore
    } finally {
      setAuthToken(null);
      setUser(null);
    }
  };

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F4] text-sm text-[#526056]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4D3E]" />
        <span>Memeriksa sesi TeaStock AI...</span>
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={(u, b) => void handleAuthenticated(u, b)} />;
  }

  const navItems =
    user.role === 'mandor'
      ? [
          { id: 'record' as const, label: 'Catat Panen', icon: PlusCircle },
          { id: 'history' as const, label: 'Riwayat', icon: ClipboardList },
          { id: 'guide' as const, label: 'Blok & Mutu', icon: Compass },
        ]
      : user.role === 'warehouse_admin'
        ? [
            { id: 'intake' as const, label: 'Penerimaan', icon: ClipboardCheck },
            { id: 'inventory' as const, label: 'Stok & Olah', icon: Boxes },
            { id: 'blocks' as const, label: 'Kelola Blok', icon: MapPin },
            { id: 'orders' as const, label: 'Pesanan', icon: Truck },
          ]
        : user.role === 'super_admin'
          ? [
              { id: 'blocks' as const, label: 'Kelola Blok', icon: MapPin },
              { id: 'pricing' as const, label: 'Atur Harga', icon: DollarSign },
              { id: 'users' as const, label: 'Akun Pengguna', icon: Users },
            ]
          : [
              { id: 'catalog' as const, label: 'Katalog Stok', icon: ShoppingBag },
              { id: 'orders' as const, label: 'Pesanan Saya', icon: ClipboardList },
              { id: 'profile' as const, label: 'Profil Mitra', icon: User },
            ];

  const activeNavId =
    user.role === 'mandor'
      ? mandorTab
      : user.role === 'warehouse_admin'
        ? warehouseTab
        : user.role === 'super_admin'
          ? superAdminTab
          : umkmTab;

  const setActiveNavId = (id: string) => {
    if (user.role === 'mandor') setMandorTab(id as MandorTab);
    else if (user.role === 'warehouse_admin') setWarehouseTab(id as WarehouseTab);
    else if (user.role === 'super_admin') setSuperAdminTab(id as SuperAdminTab);
    else setUmkmTab(id as UmkmTab);
  };

  return (
    <div className="min-h-screen bg-[#F6F7F4] pb-24 text-[#17211B] md:pb-10">
      <header className="sticky top-0 z-30 border-b border-[#E2E6DC] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveNavId(navItems[0].id);
            }}
            className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-[#17211B] whitespace-nowrap shrink-0"
          >
            <Leaf className="h-5 w-5 text-[#1B4D3E]" />
            <span>TeaStock AI</span>
          </a>

          <nav className="hidden items-center gap-6 md:flex" aria-label="Menu peran utama">
            {navItems.map((item) => {
              const active = activeNavId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNavId(item.id)}
                  className={`min-h-[40px] border-b-2 px-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#1B4D3E] text-[#1B4D3E]'
                      : 'border-transparent text-[#526056] hover:text-[#17211B]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden text-xs text-[#526056] lg:inline whitespace-nowrap">
              {ROLE_LABELS[user.role].short}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE2D7] bg-white px-3.5 text-xs font-medium text-[#17211B] transition-colors hover:bg-[#F3F5F0] whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
        {user.role === 'mandor' && (
          <MandorDashboard
            user={user}
            blocks={blocks}
            activeTab={mandorTab}
            onChangeTab={setMandorTab}
          />
        )}
        {user.role === 'warehouse_admin' && (
          <WarehouseDashboard
            user={user}
            activeTab={warehouseTab}
            onChangeTab={setWarehouseTab}
            onBlocksUpdated={setBlocks}
          />
        )}
        {user.role === 'super_admin' && (
          <SuperAdminDashboard
            user={user}
            blocks={blocks}
            activeTab={superAdminTab}
            onChangeTab={setSuperAdminTab}
            onBlocksUpdated={setBlocks}
          />
        )}
        {user.role === 'umkm_partner' && (
          <UmkmDashboard
            user={user}
            activeTab={umkmTab}
            onChangeTab={setUmkmTab}
          />
        )}
      </main>

      <nav
        aria-label="Navigasi bawah seluler"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E2E6DC] bg-white/95 backdrop-blur-md md:hidden"
      >
        <div
          className={`grid h-[60px] items-center ${
            user.role === 'warehouse_admin' ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNavId(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  active ? 'text-[#1B4D3E]' : 'text-[#526056]'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[10px] font-medium leading-tight whitespace-nowrap truncate max-w-[75px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
