import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../data/database.ts';
import type {
  BatchSplitAllocation,
  BatchStatus,
  OrderStatus,
  PlantationBlock,
  StockStatusReason,
  TeaGrade,
  UserRole,
} from '../domain/types.ts';
import { inspectTeaLeafPhoto } from '../services/aiInspectionService.ts';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  clearSessionCookie,
  createSession,
  getOrProvisionDemoUser,
  hashPassword,
  isDemoLoginEnabled,
  recordFailedLogin,
  requireAuth,
  requireRole,
  revokeSession,
  setSessionCookie,
  toPublicUser,
  verifyPassword,
  type AuthenticatedRequest,
} from '../services/authService.ts';
import {
  allocateLotsFEFO,
  buildStockRecommendations,
  computeDerivedStockReason,
  createLotForItem,
  defaultExplanationForReason,
  findRawInventoryForGrade,
} from '../services/stockService.ts';

export const apiRouter = Router();

const VALID_ROLES: UserRole[] = ['mandor', 'warehouse_admin', 'umkm_partner', 'super_admin'];
const VALID_GRADES: TeaGrade[] = ['grade_a_peko', 'grade_b_young', 'grade_c_mature'];
const VALID_STOCK_REASONS: StockStatusReason[] = [
  'available',
  'low_stock',
  'awaiting_harvest',
  'in_processing',
  'packaging_out',
  'sold_out',
];

const ORDER_ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['approved', 'cancelled'],
  approved: ['dispatched', 'cancelled'],
  dispatched: ['completed'],
  completed: [],
  cancelled: [],
};

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'teastock-api' });
});

// ==================== AUTHENTICATION ====================

apiRouter.get('/auth/bootstrap-status', (_req, res) => {
  const store = db.getSnapshot();
  res.json({
    has_registered_users: store.users.length > 0,
    demo_login_enabled: isDemoLoginEnabled(),
    blocks: store.plantation_blocks,
  });
});

apiRouter.post('/auth/demo-login', (req, res) => {
  if (!isDemoLoginEnabled()) {
    res.status(403).json({ error: 'Login demo hanya tersedia di lingkungan uji coba.' });
    return;
  }

  const { role } = req.body ?? {};
  if (!VALID_ROLES.includes(role as UserRole)) {
    res.status(400).json({ error: 'Pilihan peran demo tidak valid.' });
    return;
  }

  const demoUser = getOrProvisionDemoUser(role as UserRole);
  const token = createSession(demoUser.id);
  setSessionCookie(res, token);

  res.json({
    token,
    user: toPublicUser(demoUser),
  });
});

apiRouter.post('/auth/register', (req, res) => {
  const { username, password, full_name, role, default_block_code, organization_name } = req.body ?? {};

  if (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())) {
    res.status(400).json({
      error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).',
    });
    return;
  }

  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  if (typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 2 karakter.' });
    return;
  }

  if (!VALID_ROLES.includes(role as UserRole)) {
    res.status(400).json({ error: 'Peran pengguna tidak valid.' });
    return;
  }

  const normalizedUsername = username.trim().toLowerCase();
  const store = db.getSnapshot();

  if (store.users.some((u) => u.username === normalizedUsername)) {
    res.status(409).json({ error: 'Username sudah terdaftar. Silakan pilih username lain atau masuk.' });
    return;
  }

  const validBlock =
    role === 'mandor'
      ? store.plantation_blocks.find((b) => b.block_code === default_block_code)?.block_code ??
        store.plantation_blocks[0]?.block_code ??
        'BLK-A1'
      : null;

  const newUser = {
    id: `usr-${crypto.randomUUID()}`,
    username: normalizedUsername,
    full_name: full_name.trim(),
    role: role as UserRole,
    default_block_code: validBlock,
    organization_name:
      role === 'umkm_partner'
        ? (typeof organization_name === 'string' && organization_name.trim()) || full_name.trim()
        : role === 'warehouse_admin'
          ? 'Gudang Pabrik Mitra Utama'
          : null,
    password_hash: hashPassword(password),
    is_demo_account: false,
    created_at: new Date().toISOString(),
  };

  store.users.push(newUser);
  db.commit();

  const token = createSession(newUser.id);
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: toPublicUser(newUser),
  });
});

apiRouter.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  const normalized = username.trim().toLowerCase();
  const rateKey = `${req.ip}:${normalized}`;
  const rateCheck = checkLoginRateLimit(rateKey);
  if (!rateCheck.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
    });
    return;
  }

  const store = db.getSnapshot();
  const user = store.users.find((u) => u.username === normalized);

  if (!user || !verifyPassword(password, user.password_hash)) {
    recordFailedLogin(rateKey);
    res.status(401).json({ error: 'Username atau kata sandi tidak sesuai.' });
    return;
  }

  clearFailedLogin(rateKey);
  const token = createSession(user.id);
  setSessionCookie(res, token);

  res.json({
    token,
    user: toPublicUser(user),
  });
});

apiRouter.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.tokenHash) {
    revokeSession(req.tokenHash);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// ==================== MASTER DATA (BLOX & ADMIN MANAGEMENT) ====================

apiRouter.get('/blocks', requireAuth, (_req, res) => {
  const store = db.getSnapshot();
  res.json({ blocks: store.plantation_blocks });
});

apiRouter.post(
  '/blocks',
  requireAuth,
  requireRole('warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const { block_code, block_name, elevation_m, region_name, daily_target_kg } = req.body ?? {};

    if (typeof block_code !== 'string' || !block_code.trim()) {
      res.status(400).json({ error: 'Kode blok wajib diisi (misal: BLK-D4).' });
      return;
    }
    if (typeof block_name !== 'string' || !block_name.trim()) {
      res.status(400).json({ error: 'Nama blok wajib diisi.' });
      return;
    }

    const normCode = block_code.trim().toUpperCase();
    const store = db.getSnapshot();
    if (store.plantation_blocks.some((b) => b.block_code.toUpperCase() === normCode)) {
      res.status(409).json({ error: `Kode blok ${normCode} sudah terdaftar.` });
      return;
    }

    const newBlock: PlantationBlock = {
      block_code: normCode,
      block_name: block_name.trim(),
      elevation_m: Number.isFinite(Number(elevation_m)) ? Number(elevation_m) : 1300,
      region_name: typeof region_name === 'string' && region_name.trim() ? region_name.trim() : 'Pangalengan',
      daily_target_kg: Number.isFinite(Number(daily_target_kg)) ? Number(daily_target_kg) : 200,
      qr_payload: `TEASTOCK:${normCode}`,
    };

    store.plantation_blocks.push(newBlock);
    db.commit();

    res.status(201).json({ block: newBlock, blocks: store.plantation_blocks });
  }
);

// ==================== AI PHOTO INSPECTION ====================

apiRouter.post(
  '/ai/inspect-leaf',
  requireAuth,
  requireRole('mandor', 'warehouse_admin', 'super_admin'),
  async (req: AuthenticatedRequest, res) => {
    const { image_base64, mime_type, sample_asset_path, block_code } = req.body ?? {};

    if (!image_base64 && !sample_asset_path) {
      res.status(400).json({ error: 'Lampirkan foto daun teh atau pilih contoh foto lapangan.' });
      return;
    }

    try {
      const analysis = await inspectTeaLeafPhoto({
        imageBase64: typeof image_base64 === 'string' ? image_base64 : undefined,
        mimeType: typeof mime_type === 'string' ? mime_type : undefined,
        sampleAssetPath: typeof sample_asset_path === 'string' ? sample_asset_path : undefined,
        blockCode: typeof block_code === 'string' ? block_code : undefined,
      });
      res.json({ analysis });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'UNKNOWN_ERROR';
      if (msg === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error:
            'Layanan asisten foto AI belum aktif (GEMINI_API_KEY belum diatur). Anda tetap dapat memilih grade daun secara manual.',
          code: 'AI_UNCONFIGURED',
        });
        return;
      }
      if (msg === 'INVALID_SAMPLE_PATH' || msg === 'MISSING_IMAGE') {
        res.status(400).json({ error: 'Berkas foto tidak valid atau tidak ditemukan.' });
        return;
      }
      console.error('Gemini leaf inspection error:', err);
      res.status(502).json({
        error:
          'Analisa foto AI sedang mengalami gangguan sementara. Silakan pilih mutu daun secara manual agar pencatatan tetap berjalan.',
        code: 'AI_UPSTREAM_ERROR',
      });
    }
  }
);

// ==================== HARVEST BATCHES ====================

apiRouter.get(
  '/harvest-batches',
  requireAuth,
  requireRole('mandor', 'warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const store = db.getSnapshot();
    const batches = [...store.harvest_batches].sort(
      (a, b) => new Date(b.server_received_at).getTime() - new Date(a.server_received_at).getTime()
    );

    if (req.user?.role === 'mandor') {
      res.json({
        batches,
        my_total_kg_today: batches
          .filter((b) => b.mandor_id === req.user?.id)
          .reduce((sum, b) => sum + b.weight_kg, 0),
      });
      return;
    }

    res.json({ batches });
  }
);

apiRouter.post(
  '/harvest-batches',
  requireAuth,
  requireRole('mandor'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const {
      block_code,
      weight_kg,
      confirm_high_weight,
      suggested_grade,
      final_grade,
      manual_override,
      override_reason,
      moisture_estimate_pct,
      ai_confidence,
      ai_notes,
      photo_storage_path,
      device_recorded_at,
      client_offline_id,
    } = req.body ?? {};

    const store = db.getSnapshot();

    if (typeof client_offline_id === 'string' && client_offline_id.trim()) {
      const existing = store.harvest_batches.find(
        (b) => b.client_offline_id === client_offline_id.trim() && b.mandor_id === user.id
      );
      if (existing) {
        res.status(200).json({ batch: existing, deduplicated: true });
        return;
      }
    }

    const numericWeight = Number(weight_kg);
    if (!Number.isFinite(numericWeight) || numericWeight < 0.5 || numericWeight > 500) {
      res.status(400).json({
        error: 'Berat panen harus berada di antara 0.5 kg hingga 500 kg per keranjang/batch.',
      });
      return;
    }

    if (numericWeight > 150 && confirm_high_weight !== true) {
      res.status(400).json({
        error: 'Berat di atas 150 kg memerlukan konfirmasi khusus agar terhindar dari salah ketik.',
        code: 'CONFIRM_HIGH_WEIGHT_REQUIRED',
      });
      return;
    }

    const blockExists = store.plantation_blocks.some((b) => b.block_code === block_code);
    if (!blockExists) {
      res.status(400).json({ error: 'Kode blok kebun tidak dikenali.' });
      return;
    }

    if (!VALID_GRADES.includes(final_grade as TeaGrade)) {
      res.status(400).json({ error: 'Grade daun akhir wajib dipilih.' });
      return;
    }

    const validSuggested = VALID_GRADES.includes(suggested_grade as TeaGrade)
      ? (suggested_grade as TeaGrade)
      : null;

    const isOverride = Boolean(manual_override) || (validSuggested !== null && validSuggested !== final_grade);
    const nowIso = new Date().toISOString();
    const safeDeviceAt =
      typeof device_recorded_at === 'string' && !Number.isNaN(Date.parse(device_recorded_at))
        ? new Date(device_recorded_at).toISOString()
        : nowIso;

    const sequence = String(store.harvest_batches.length + 1).padStart(3, '0');
    const batch = {
      id: `hb-${crypto.randomUUID()}`,
      batch_code: `PAN-2612-${sequence}`,
      mandor_id: user.id,
      mandor_name: user.full_name,
      block_code: String(block_code),
      weight_kg: Number(numericWeight.toFixed(1)),
      suggested_grade: validSuggested,
      final_grade: final_grade as TeaGrade,
      split_allocations: null,
      manual_override: isOverride,
      override_reason:
        typeof override_reason === 'string' && override_reason.trim() ? override_reason.trim().slice(0, 240) : null,
      moisture_estimate_pct:
        typeof moisture_estimate_pct === 'number' && Number.isFinite(moisture_estimate_pct)
          ? Math.round(moisture_estimate_pct)
          : null,
      ai_confidence:
        typeof ai_confidence === 'number' && Number.isFinite(ai_confidence) ? Number(ai_confidence.toFixed(2)) : null,
      ai_notes: typeof ai_notes === 'string' && ai_notes.trim() ? ai_notes.trim().slice(0, 300) : null,
      photo_storage_path:
        typeof photo_storage_path === 'string' && photo_storage_path.length <= 450_000 ? photo_storage_path : null,
      status: 'submitted' as BatchStatus,
      warehouse_notes: null,
      verified_by: null,
      verified_at: null,
      device_recorded_at: safeDeviceAt,
      server_received_at: nowIso,
      client_offline_id:
        typeof client_offline_id === 'string' && client_offline_id.trim() ? client_offline_id.trim() : null,
    };

    store.harvest_batches.push(batch);
    db.commit();

    res.status(201).json({ batch });
  }
);

apiRouter.patch(
  '/harvest-batches/:id/verify',
  requireAuth,
  requireRole('warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { id } = req.params;
    const {
      decision,
      accepted_grade,
      verified_weight_kg,
      split_allocations,
      intake_target,
      warehouse_notes,
    } = req.body ?? {};

    const store = db.getSnapshot();
    const batch = store.harvest_batches.find((b) => b.id === id);

    if (!batch) {
      res.status(404).json({ error: 'Batch panen tidak ditemukan.' });
      return;
    }

    if (batch.status !== 'submitted') {
      res.status(409).json({ error: 'Batch panen ini sudah diproses sebelumnya (state terminal).' });
      return;
    }

    if (decision !== 'verified' && decision !== 'split_verified' && decision !== 'rejected') {
      res.status(400).json({ error: 'Keputusan harus berupa verified, split_verified, atau rejected.' });
      return;
    }

    const nowIso = new Date().toISOString();

    if (decision === 'rejected') {
      batch.status = 'rejected';
      batch.warehouse_notes =
        typeof warehouse_notes === 'string' && warehouse_notes.trim()
          ? warehouse_notes.trim()
          : 'Ditolak gudang saat pemeriksaan fisik.';
      batch.verified_by = user.full_name;
      batch.verified_at = nowIso;
      db.commit();
      res.json({ batch });
      return;
    }

    const finalWeight =
      verified_weight_kg !== undefined && Number.isFinite(Number(verified_weight_kg))
        ? Number(Number(verified_weight_kg).toFixed(1))
        : batch.weight_kg;

    if (finalWeight < 0.5 || finalWeight > 500) {
      res.status(400).json({ error: 'Berat verifikasi gudang harus antara 0.5 kg hingga 500 kg.' });
      return;
    }

    let allocations: BatchSplitAllocation[] = [];
    if (decision === 'split_verified') {
      if (!Array.isArray(split_allocations) || split_allocations.length === 0) {
        res.status(400).json({ error: 'Rincian pecah mutu wajib diisi.' });
        return;
      }
      for (const part of split_allocations) {
        const w = Number(part?.weight_kg);
        if (!VALID_GRADES.includes(part?.grade) || !Number.isFinite(w) || w <= 0) {
          res.status(400).json({ error: 'Setiap bagian pecah mutu harus memiliki grade valid dan berat > 0 kg.' });
          return;
        }
        allocations.push({ grade: part.grade, weight_kg: Number(w.toFixed(1)) });
      }
      const sumSplit = allocations.reduce((s, p) => s + p.weight_kg, 0);
      if (Math.abs(sumSplit - finalWeight) > 0.2) {
        res.status(400).json({
          error: `Total berat pecah mutu (${sumSplit.toFixed(1)} kg) harus sama dengan berat verifikasi (${finalWeight.toFixed(1)} kg).`,
        });
        return;
      }
      batch.split_allocations = allocations;
      batch.status = 'split_verified';
      batch.final_grade = [...allocations].sort((a, b) => b.weight_kg - a.weight_kg)[0].grade;
    } else {
      const targetGrade: TeaGrade = VALID_GRADES.includes(accepted_grade as TeaGrade)
        ? (accepted_grade as TeaGrade)
        : batch.final_grade;
      if (targetGrade !== batch.final_grade) {
        batch.manual_override = true;
        batch.final_grade = targetGrade;
      }
      allocations = [{ grade: targetGrade, weight_kg: finalWeight }];
      batch.status = 'verified';
    }

    batch.verified_weight_kg = finalWeight;
    batch.intake_target = intake_target;
    batch.verified_by = user.full_name;
    batch.verified_at = nowIso;
    batch.warehouse_notes =
      typeof warehouse_notes === 'string' && warehouse_notes.trim()
        ? warehouse_notes.trim()
        : intake_target === 'ready_raw'
          ? 'Diterima ke stok daun basah siap olah (dengan lot FEFO).'
          : 'Diterima gudang dan masuk antrean pelayuan awal.';

    for (const part of allocations) {
      const inv = findRawInventoryForGrade(part.grade);
      if (!inv) continue;

      if (intake_target === 'ready_raw') {
        inv.available_qty = Number((inv.available_qty + part.weight_kg).toFixed(2));
        inv.version += 1;
        inv.stock_status_reason = computeDerivedStockReason(inv);
        inv.status_explanation = defaultExplanationForReason(inv.stock_status_reason, inv);
        const lot = createLotForItem({
          item: inv,
          qty: part.weight_kg,
          sourceReference: batch.batch_code,
        });
        store.stock_movements.push({
          id: `mov-${crypto.randomUUID()}`,
          inventory_item_id: inv.id,
          lot_code: lot.lot_code,
          grade: inv.grade,
          stage: inv.stage,
          movement_type: 'intake_harvest',
          delta_qty: part.weight_kg,
          balance_after_qty: inv.available_qty,
          reference_code: batch.batch_code,
          actor_id: user.id,
          actor_name: user.full_name,
          note: `Penerimaan kebun ${batch.block_code} ke daun basah siap olah (${lot.lot_code}).`,
          created_at: nowIso,
        });
      } else {
        inv.wip_qty = Number((inv.wip_qty + part.weight_kg).toFixed(2));
        inv.version += 1;
        if (inv.available_qty <= 0) {
          inv.stock_status_reason = 'in_processing';
          inv.status_explanation = defaultExplanationForReason('in_processing', inv);
        }
        store.stock_movements.push({
          id: `mov-${crypto.randomUUID()}`,
          inventory_item_id: inv.id,
          lot_code: null,
          grade: inv.grade,
          stage: inv.stage,
          movement_type: 'intake_harvest',
          delta_qty: part.weight_kg,
          balance_after_qty: inv.available_qty,
          reference_code: batch.batch_code,
          actor_id: user.id,
          actor_name: user.full_name,
          note: `Penerimaan kebun ${batch.block_code} masuk antrean pelayuan (WIP).`,
          created_at: nowIso,
        });
      }
      inv.updated_at = nowIso;
    }

    db.commit();
    res.json({ batch });
  }
);

// ==================== INVENTORY, LOTS, PROCESSING & RECOMMENDATIONS ====================

apiRouter.get('/inventory', requireAuth, (_req, res) => {
  const store = db.getSnapshot();
  res.json({
    inventory_items: store.inventory_items,
    inventory_lots: store.inventory_lots.filter((l) => l.remaining_qty > 0),
    processing_batches: [...store.processing_batches]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 10),
  });
});

apiRouter.post(
  '/processing-batches',
  requireAuth,
  requireRole('warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { input_item_id, output_item_id, input_qty, output_qty, confirm_yield_anomaly, note } = req.body ?? {};

    const store = db.getSnapshot();
    const inputItem = store.inventory_items.find((i) => i.id === input_item_id);
    const outputItem = store.inventory_items.find((i) => i.id === output_item_id);

    if (!inputItem || !outputItem) {
      res.status(404).json({ error: 'Item input atau output pengolahan tidak ditemukan.' });
      return;
    }

    const inQty = Number(input_qty);
    const outQty = Number(output_qty);

    if (!Number.isFinite(inQty) || inQty <= 0 || !Number.isFinite(outQty) || outQty <= 0) {
      res.status(400).json({ error: 'Jumlah input dan output harus lebih dari 0.' });
      return;
    }

    if (inputItem.available_qty + 0.001 < inQty) {
      res.status(409).json({
        error: `Stok ${inputItem.name} tidak mencukupi (tersedia ${inputItem.available_qty} ${inputItem.unit}).`,
      });
      return;
    }

    const yieldRatio = Number((outQty / inQty).toFixed(4));
    if (inputItem.stage === 'raw_leaf' && outputItem.stage === 'processed_tea') {
      if ((yieldRatio < 0.15 || yieldRatio > 0.35) && confirm_yield_anomaly !== true) {
        res.status(400).json({
          error: `Rasio rendemen ${(yieldRatio * 100).toFixed(1)}% berada di luar kisaran wajar pengeringan teh (15%–35%). Centang konfirmasi jika hasil penimbangan fisik benar.`,
          code: 'CONFIRM_YIELD_ANOMALY',
        });
        return;
      }
    }

    const fefo = allocateLotsFEFO(inputItem.id, inQty);
    if (!fefo.ok) {
      res.status(409).json({ error: 'Lot aktif pada bahan input tidak mencukupi untuk alokasi FEFO.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const processCode = `PROC-2612-${String(store.processing_batches.length + 1).padStart(2, '0')}`;

    inputItem.available_qty = Number((inputItem.available_qty - inQty).toFixed(2));
    inputItem.version += 1;
    inputItem.stock_status_reason = computeDerivedStockReason(inputItem);
    inputItem.status_explanation = defaultExplanationForReason(inputItem.stock_status_reason, inputItem);
    inputItem.updated_at = nowIso;

    outputItem.available_qty = Number((outputItem.available_qty + outQty).toFixed(2));
    outputItem.wip_qty = Math.max(0, Number((outputItem.wip_qty - outQty).toFixed(2)));
    outputItem.version += 1;
    outputItem.stock_status_reason = computeDerivedStockReason(outputItem);
    outputItem.status_explanation = defaultExplanationForReason(outputItem.stock_status_reason, outputItem);
    outputItem.next_estimated_arrival = outputItem.available_qty > 0 ? null : outputItem.next_estimated_arrival;
    outputItem.updated_at = nowIso;

    const newLot = createLotForItem({
      item: outputItem,
      qty: outQty,
      sourceReference: processCode,
    });

    const procBatch = {
      id: `proc-${crypto.randomUUID()}`,
      process_code: processCode,
      input_item_id: inputItem.id,
      output_item_id: outputItem.id,
      input_qty: Number(inQty.toFixed(2)),
      output_qty: Number(outQty.toFixed(2)),
      yield_ratio: yieldRatio,
      actor_id: user.id,
      actor_name: user.full_name,
      note:
        typeof note === 'string' && note.trim()
          ? note.trim()
          : `Pengolahan ${inputItem.name} → ${outputItem.name} (rendemen ${(yieldRatio * 100).toFixed(1)}%).`,
      created_at: nowIso,
    };

    store.processing_batches.push(procBatch);

    store.stock_movements.push({
      id: `mov-${crypto.randomUUID()}`,
      inventory_item_id: inputItem.id,
      lot_code: fefo.allocations.map((a) => a.lot_code).join(', '),
      grade: inputItem.grade,
      stage: inputItem.stage,
      movement_type: 'processing_consume',
      delta_qty: -inQty,
      balance_after_qty: inputItem.available_qty,
      reference_code: processCode,
      actor_id: user.id,
      actor_name: user.full_name,
      note: `Pemakaian bahan olah (${fefo.allocations.map((a) => `${a.lot_code}: ${a.qty}`).join(', ')}).`,
      created_at: nowIso,
    });

    store.stock_movements.push({
      id: `mov-${crypto.randomUUID()}`,
      inventory_item_id: outputItem.id,
      lot_code: newLot.lot_code,
      grade: outputItem.grade,
      stage: outputItem.stage,
      movement_type: 'processing_output',
      delta_qty: outQty,
      balance_after_qty: outputItem.available_qty,
      reference_code: processCode,
      actor_id: user.id,
      actor_name: user.full_name,
      note: `Hasil olah masuk ke ${newLot.lot_code} (rendemen ${(yieldRatio * 100).toFixed(1)}%).`,
      created_at: nowIso,
    });

    db.commit();
    res.status(201).json({ processing_batch: procBatch, input_item: inputItem, output_item: outputItem });
  }
);

apiRouter.patch(
  '/inventory/:id',
  requireAuth,
  requireRole('warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { id } = req.params;
    const {
      action,
      convert_wip_qty,
      adjust_available_qty,
      stock_status_reason,
      status_explanation,
      next_estimated_arrival,
      note,
    } = req.body ?? {};

    const store = db.getSnapshot();
    const inv = store.inventory_items.find((item) => item.id === id);
    if (!inv) {
      res.status(404).json({ error: 'Item stok gudang tidak ditemukan.' });
      return;
    }

    const nowIso = new Date().toISOString();

    if (action === 'convert_wip') {
      const qty = Number(convert_wip_qty);
      if (!Number.isFinite(qty) || qty <= 0 || qty > inv.wip_qty) {
        res.status(400).json({ error: 'Jumlah WIP yang diselesaikan tidak valid atau melebihi antrean.' });
        return;
      }
      inv.wip_qty = Number((inv.wip_qty - qty).toFixed(2));
      inv.available_qty = Number((inv.available_qty + qty).toFixed(2));
      inv.version += 1;
      inv.stock_status_reason = computeDerivedStockReason(inv);
      inv.status_explanation =
        typeof status_explanation === 'string' && status_explanation.trim()
          ? status_explanation.trim()
          : defaultExplanationForReason(inv.stock_status_reason, inv);
      inv.next_estimated_arrival = inv.available_qty > 0 ? null : inv.next_estimated_arrival;
      inv.updated_at = nowIso;

      const lot = createLotForItem({
        item: inv,
        qty,
        sourceReference: `WIP-${new Date().toISOString().slice(5, 10).replace('-', '')}`,
      });

      store.stock_movements.push({
        id: `mov-${crypto.randomUUID()}`,
        inventory_item_id: inv.id,
        lot_code: lot.lot_code,
        grade: inv.grade,
        stage: inv.stage,
        movement_type: 'processing_output',
        delta_qty: qty,
        balance_after_qty: inv.available_qty,
        reference_code: lot.lot_code,
        actor_id: user.id,
        actor_name: user.full_name,
        note: typeof note === 'string' && note.trim() ? note.trim() : `Selesai proses ke lot ${lot.lot_code}.`,
        created_at: nowIso,
      });

      db.commit();
      res.json({ inventory_item: inv });
      return;
    }

    if (action === 'adjust_stock') {
      const newAvail = Number(adjust_available_qty);
      if (!Number.isFinite(newAvail) || newAvail < 0 || newAvail > 50_000) {
        res.status(400).json({ error: 'Nilai stok siap kirim harus 0 hingga 50.000.' });
        return;
      }
      const delta = Number((newAvail - inv.available_qty).toFixed(2));
      if (delta > 0) {
        createLotForItem({ item: inv, qty: delta, sourceReference: 'ADJ-PLUS' });
      } else if (delta < 0) {
        allocateLotsFEFO(inv.id, Math.abs(delta));
      }

      inv.available_qty = Number(newAvail.toFixed(2));
      inv.version += 1;
      inv.stock_status_reason = VALID_STOCK_REASONS.includes(stock_status_reason as StockStatusReason)
        ? (stock_status_reason as StockStatusReason)
        : computeDerivedStockReason(inv);
      inv.status_explanation =
        typeof status_explanation === 'string' && status_explanation.trim()
          ? status_explanation.trim()
          : defaultExplanationForReason(inv.stock_status_reason, inv);
      inv.next_estimated_arrival =
        typeof next_estimated_arrival === 'string' && next_estimated_arrival.trim()
          ? next_estimated_arrival.trim()
          : inv.available_qty > 0
            ? null
            : inv.next_estimated_arrival;
      inv.updated_at = nowIso;

      if (delta !== 0) {
        store.stock_movements.push({
          id: `mov-${crypto.randomUUID()}`,
          inventory_item_id: inv.id,
          lot_code: null,
          grade: inv.grade,
          stage: inv.stage,
          movement_type: 'manual_adjustment',
          delta_qty: delta,
          balance_after_qty: inv.available_qty,
          reference_code: 'ADJ-OPNAME',
          actor_id: user.id,
          actor_name: user.full_name,
          note: typeof note === 'string' && note.trim() ? note.trim() : 'Penyesuaian stok opname gudang.',
          created_at: nowIso,
        });
      }

      db.commit();
      res.json({ inventory_item: inv });
      return;
    }

    if (VALID_STOCK_REASONS.includes(stock_status_reason as StockStatusReason)) {
      inv.stock_status_reason = stock_status_reason as StockStatusReason;
    }
    if (typeof status_explanation === 'string' && status_explanation.trim()) {
      inv.status_explanation = status_explanation.trim().slice(0, 260);
    }
    if (next_estimated_arrival !== undefined) {
      inv.next_estimated_arrival =
        typeof next_estimated_arrival === 'string' && next_estimated_arrival.trim()
          ? next_estimated_arrival.trim()
          : null;
    }
    inv.version += 1;
    inv.updated_at = nowIso;
    db.commit();
    res.json({ inventory_item: inv });
  }
);

apiRouter.get(
  '/stock-movements',
  requireAuth,
  requireRole('warehouse_admin', 'mandor', 'super_admin'),
  (_req, res) => {
    const store = db.getSnapshot();
    const movements = [...store.stock_movements].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    res.json({ movements });
  }
);

apiRouter.get(
  '/recommendations',
  requireAuth,
  requireRole('warehouse_admin', 'umkm_partner', 'super_admin'),
  (_req, res) => {
    res.json({ recommendations: buildStockRecommendations() });
  }
);

// ==================== UMKM PARTNER ORDERS ====================

apiRouter.get(
  '/orders',
  requireAuth,
  requireRole('umkm_partner', 'warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const store = db.getSnapshot();
    const allOrders = [...store.umkm_orders].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    if (req.user?.role === 'umkm_partner') {
      res.json({
        orders: allOrders.filter((o) => o.umkm_user_id === req.user?.id),
      });
      return;
    }

    res.json({ orders: allOrders });
  }
);

apiRouter.post(
  '/orders',
  requireAuth,
  requireRole('umkm_partner'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { inventory_item_id, requested_qty, is_preorder, expected_version, note } = req.body ?? {};

    const qty = Number(requested_qty);
    if (!Number.isFinite(qty) || qty < 1 || qty > 1000) {
      res.status(400).json({ error: 'Jumlah pesanan harus antara 1 hingga 1.000.' });
      return;
    }

    const store = db.getSnapshot();
    const inv = store.inventory_items.find((item) => item.id === inventory_item_id);
    if (!inv || inv.stage === 'raw_leaf') {
      res.status(404).json({ error: 'Produk teh untuk mitra UMKM tidak ditemukan.' });
      return;
    }

    if (typeof expected_version === 'number' && expected_version !== inv.version && !is_preorder) {
      res.status(409).json({
        error: 'Stok baru saja berubah oleh transaksi lain. Muat ulang katalog dan cek ketersediaan terbaru.',
      });
      return;
    }

    const wantPreorder = Boolean(is_preorder) || inv.available_qty < qty;
    const nowIso = new Date().toISOString();
    const sequence = String(store.umkm_orders.length + 101);
    const orderCode = `ORD-2612-${sequence}`;
    let allocatedLots: Array<{ lot_code: string; qty: number }> = [];

    if (!wantPreorder) {
      const fefo = allocateLotsFEFO(inv.id, qty);
      if (!fefo.ok) {
        res.status(409).json({
          error: `Stok fisik lot tidak mencukupi. Alasan: ${inv.status_explanation}`,
        });
        return;
      }
      allocatedLots = fefo.allocations;

      inv.available_qty = Number((inv.available_qty - qty).toFixed(2));
      inv.reserved_qty = Number((inv.reserved_qty + qty).toFixed(2));
      inv.version += 1;
      inv.stock_status_reason = computeDerivedStockReason(inv);
      inv.status_explanation = defaultExplanationForReason(inv.stock_status_reason, inv);
      inv.updated_at = nowIso;

      store.stock_movements.push({
        id: `mov-${crypto.randomUUID()}`,
        inventory_item_id: inv.id,
        lot_code: allocatedLots.map((a) => a.lot_code).join(', '),
        grade: inv.grade,
        stage: inv.stage,
        movement_type: 'umkm_dispatch',
        delta_qty: -qty,
        balance_after_qty: inv.available_qty,
        reference_code: orderCode,
        actor_id: user.id,
        actor_name: user.organization_name || user.full_name,
        note: `Alokasi FEFO pesanan ${orderCode}: ${allocatedLots.map((a) => `${a.lot_code} (${a.qty})`).join(', ')}.`,
        created_at: nowIso,
      });
    }

    const order = {
      id: `ord-${crypto.randomUUID()}`,
      order_code: orderCode,
      umkm_user_id: user.id,
      umkm_name: user.full_name,
      organization_name: user.organization_name || user.full_name,
      inventory_item_id: inv.id,
      grade: inv.grade,
      stage: inv.stage,
      requested_qty: Number(qty.toFixed(2)),
      unit: inv.unit,
      total_price_idr: Math.round(qty * inv.unit_price_idr),
      is_preorder: wantPreorder,
      allocated_lots: allocatedLots,
      status: 'pending' as OrderStatus,
      note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 250) : null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    store.umkm_orders.push(order);
    db.commit();

    res.status(201).json({ order, inventory_item: inv });
  }
);

apiRouter.patch(
  '/orders/:id/status',
  requireAuth,
  requireRole('warehouse_admin', 'super_admin'),
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { id } = req.params;
    const { status } = req.body ?? {};

    const store = db.getSnapshot();
    const order = store.umkm_orders.find((o) => o.id === id);
    if (!order) {
      res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      return;
    }

    const allowedNext = ORDER_ALLOWED_TRANSITIONS[order.status] ?? [];
    if (!allowedNext.includes(status as OrderStatus)) {
      res.status(409).json({
        error: `Transisi status dari "${order.status}" ke "${status}" tidak diperbolehkan.`,
      });
      return;
    }

    const inv = store.inventory_items.find((item) => item.id === order.inventory_item_id);
    const nowIso = new Date().toISOString();

    if (status === 'cancelled' && !order.is_preorder && inv) {
      inv.reserved_qty = Math.max(0, Number((inv.reserved_qty - order.requested_qty).toFixed(2)));
      inv.available_qty = Number((inv.available_qty + order.requested_qty).toFixed(2));
      inv.version += 1;
      inv.stock_status_reason = computeDerivedStockReason(inv);
      inv.status_explanation = defaultExplanationForReason(inv.stock_status_reason, inv);
      inv.updated_at = nowIso;

      const returnLot = createLotForItem({
        item: inv,
        qty: order.requested_qty,
        sourceReference: `BATAL-${order.order_code}`,
      });

      store.stock_movements.push({
        id: `mov-${crypto.randomUUID()}`,
        inventory_item_id: inv.id,
        lot_code: returnLot.lot_code,
        grade: inv.grade,
        stage: inv.stage,
        movement_type: 'manual_adjustment',
        delta_qty: order.requested_qty,
        balance_after_qty: inv.available_qty,
        reference_code: order.order_code,
        actor_id: user.id,
        actor_name: user.full_name,
        note: `Pembatalan ${order.order_code}, stok dikembalikan ke lot ${returnLot.lot_code}.`,
        created_at: nowIso,
      });
    } else if (status === 'dispatched' && !order.is_preorder && inv) {
      inv.reserved_qty = Math.max(0, Number((inv.reserved_qty - order.requested_qty).toFixed(2)));
      inv.version += 1;
      inv.updated_at = nowIso;
    } else if (status === 'approved' && order.is_preorder && inv && inv.available_qty >= order.requested_qty) {
      const fefo = allocateLotsFEFO(inv.id, order.requested_qty);
      if (fefo.ok) {
        inv.available_qty = Number((inv.available_qty - order.requested_qty).toFixed(2));
        inv.reserved_qty = Number((inv.reserved_qty + order.requested_qty).toFixed(2));
        inv.version += 1;
        inv.stock_status_reason = computeDerivedStockReason(inv);
        inv.status_explanation = defaultExplanationForReason(inv.stock_status_reason, inv);
        inv.updated_at = nowIso;
        order.is_preorder = false;
        order.allocated_lots = fefo.allocations;

        store.stock_movements.push({
          id: `mov-${crypto.randomUUID()}`,
          inventory_item_id: inv.id,
          lot_code: fefo.allocations.map((a) => a.lot_code).join(', '),
          grade: inv.grade,
          stage: inv.stage,
          movement_type: 'umkm_dispatch',
          delta_qty: -order.requested_qty,
          balance_after_qty: inv.available_qty,
          reference_code: order.order_code,
          actor_id: user.id,
          actor_name: user.full_name,
          note: `Pre-order ${order.order_code} terpenuhi dari stok baru (${fefo.allocations.map((a) => a.lot_code).join(', ')}).`,
          created_at: nowIso,
        });
      }
    }

    order.status = status as OrderStatus;
    order.updated_at = nowIso;
    db.commit();

    res.json({ order, inventory_item: inv });
  }
);

// ==================== SUPER ADMIN & PRICING MANAGEMENT ====================

apiRouter.get('/admin/users', requireAuth, requireRole('super_admin'), (_req, res) => {
  const store = db.getSnapshot();
  const safeUsers = store.users.map((u) => ({
    id: u.id,
    username: u.username,
    full_name: u.full_name,
    role: u.role,
    default_block_code: u.default_block_code,
    organization_name: u.organization_name,
    is_demo_account: u.is_demo_account,
    created_at: u.created_at,
  }));
  res.json({ users: safeUsers });
});

apiRouter.put('/admin/users/:id/role', requireAuth, requireRole('super_admin'), (req, res) => {
  const { id } = req.params;
  const { role } = req.body ?? {};
  if (!VALID_ROLES.includes(role as UserRole)) {
    res.status(400).json({ error: 'Peran pengguna tidak valid.' });
    return;
  }
  const store = db.getSnapshot();
  const target = store.users.find((u) => u.id === id);
  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  target.role = role as UserRole;
  db.commit();
  res.json({ ok: true, user: toPublicUser(target) });
});

apiRouter.post('/admin/users', requireAuth, requireRole('super_admin'), (req, res) => {
  const { username, password, full_name, role, default_block_code, organization_name } = req.body ?? {};

  if (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())) {
    res.status(400).json({
      error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).',
    });
    return;
  }

  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  if (typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 2 karakter.' });
    return;
  }

  if (!VALID_ROLES.includes(role as UserRole)) {
    res.status(400).json({ error: 'Peran pengguna tidak valid.' });
    return;
  }

  const normalizedUsername = username.trim().toLowerCase();
  const store = db.getSnapshot();

  if (store.users.some((u) => u.username === normalizedUsername)) {
    res.status(409).json({ error: 'Username sudah terdaftar.' });
    return;
  }

  const validBlock =
    role === 'mandor'
      ? store.plantation_blocks.find((b) => b.block_code === default_block_code)?.block_code ??
        store.plantation_blocks[0]?.block_code ??
        'BLK-A1'
      : null;

  const newUser = {
    id: `usr-${crypto.randomUUID()}`,
    username: normalizedUsername,
    full_name: full_name.trim(),
    role: role as UserRole,
    default_block_code: validBlock,
    organization_name:
      role === 'umkm_partner'
        ? (typeof organization_name === 'string' && organization_name.trim()) || full_name.trim()
        : role === 'warehouse_admin'
          ? 'Gudang Pabrik Mitra Utama'
          : null,
    password_hash: hashPassword(password),
    is_demo_account: false,
    created_at: new Date().toISOString(),
  };

  store.users.push(newUser);
  db.commit();

  res.status(201).json({
    ok: true,
    user: toPublicUser(newUser),
  });
});

apiRouter.delete('/admin/users/:id', requireAuth, requireRole('super_admin'), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const store = db.getSnapshot();
  const idx = store.users.findIndex((u) => u.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  if (store.users[idx].id === req.user?.id) {
    res.status(400).json({ error: 'Tidak dapat menghapus akun Anda sendiri saat sedang masuk.' });
    return;
  }
  store.users.splice(idx, 1);
  db.commit();
  res.json({ ok: true });
});

apiRouter.put('/admin/inventory/:id/price', requireAuth, requireRole('super_admin', 'warehouse_admin'), (req, res) => {
  const { id } = req.params;
  const { unit_price_idr } = req.body ?? {};
  const price = Number(unit_price_idr);
  if (!Number.isFinite(price) || price < 0) {
    res.status(400).json({ error: 'Harga satuan IDR harus berupa angka valid >= 0.' });
    return;
  }
  const store = db.getSnapshot();
  const item = store.inventory_items.find((i) => i.id === id);
  if (!item) {
    res.status(404).json({ error: 'Item produk inventaris tidak ditemukan.' });
    return;
  }
  item.unit_price_idr = price;
  item.version += 1;
  item.updated_at = new Date().toISOString();
  db.commit();
  res.json({ ok: true, inventory_item: item });
});

apiRouter.delete('/blocks/:code', requireAuth, requireRole('super_admin', 'warehouse_admin'), (req, res) => {
  const code = req.params.code?.toUpperCase();
  const store = db.getSnapshot();
  const idx = store.plantation_blocks.findIndex((b) => b.block_code.toUpperCase() === code);
  if (idx === -1) {
    res.status(404).json({ error: 'Blok kebun tidak ditemukan.' });
    return;
  }
  store.plantation_blocks.splice(idx, 1);
  db.commit();
  res.json({ ok: true, blocks: store.plantation_blocks });
});

