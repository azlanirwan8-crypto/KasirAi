export type UserRole = 'mandor' | 'warehouse_admin' | 'umkm_partner' | 'super_admin';

export type TeaGrade = 'grade_a_peko' | 'grade_b_young' | 'grade_c_mature';

export type ProductStage = 'raw_leaf' | 'processed_tea' | 'packaged_product';

export type BatchStatus = 'submitted' | 'verified' | 'split_verified' | 'rejected';

export type StockStatusReason =
  | 'available'
  | 'low_stock'
  | 'awaiting_harvest'
  | 'in_processing'
  | 'packaging_out'
  | 'sold_out';

export type StockMovementType =
  | 'intake_harvest'
  | 'processing_consume'
  | 'processing_output'
  | 'manual_adjustment'
  | 'umkm_dispatch';

export type OrderStatus =
  | 'pending'
  | 'approved'
  | 'dispatched'
  | 'completed'
  | 'cancelled';

export interface UserRecord {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  default_block_code: string | null;
  organization_name: string | null;
  password_hash: string;
  is_demo_account?: boolean;
  created_at: string;
}

export interface PublicUser {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  default_block_code: string | null;
  organization_name: string | null;
  is_demo_account?: boolean;
  created_at: string;
}

export interface SessionRecord {
  token_hash: string;
  user_id: string;
  expires_at: string;
  created_at: string;
}

export interface PlantationBlock {
  block_code: string;
  block_name: string;
  elevation_m: number;
  region_name: string;
  daily_target_kg: number;
  qr_payload: string;
}

export interface BatchSplitAllocation {
  grade: TeaGrade;
  weight_kg: number;
}

export interface HarvestBatch {
  id: string;
  batch_code: string;
  mandor_id: string;
  mandor_name: string;
  block_code: string;
  weight_kg: number;
  suggested_grade: TeaGrade | null;
  final_grade: TeaGrade;
  split_allocations: BatchSplitAllocation[] | null;
  manual_override: boolean;
  override_reason: string | null;
  moisture_estimate_pct: number | null;
  ai_confidence: number | null;
  ai_notes: string | null;
  photo_storage_path: string | null;
  status: BatchStatus;
  warehouse_notes: string | null;
  verified_by: string | null;
  verified_at: string | null;
  verified_weight_kg?: number | null;
  intake_target?: 'wip_withering' | 'ready_raw' | null;
  device_recorded_at: string;
  server_received_at: string;
  client_offline_id: string | null;
}

export interface InventoryItem {
  id: string;
  sku_code: string;
  stage: ProductStage;
  grade: TeaGrade;
  name: string;
  description: string;
  unit: 'kg' | 'pack';
  pack_weight_kg: number;
  available_qty: number;
  wip_qty: number;
  reserved_qty: number;
  safety_stock_qty: number;
  unit_price_idr: number;
  stock_status_reason: StockStatusReason;
  status_explanation: string;
  substitute_item_id: string | null;
  next_estimated_arrival: string | null;
  version: number;
  updated_at: string;
}

export interface InventoryLot {
  id: string;
  lot_code: string;
  inventory_item_id: string;
  grade: TeaGrade;
  stage: ProductStage;
  source_reference: string;
  initial_qty: number;
  remaining_qty: number;
  received_at: string;
  best_before_at: string;
  status: 'active' | 'depleted' | 'expired';
}

export interface ProcessingBatch {
  id: string;
  process_code: string;
  input_item_id: string;
  output_item_id: string;
  input_qty: number;
  output_qty: number;
  yield_ratio: number;
  actor_id: string;
  actor_name: string;
  note: string;
  created_at: string;
}

export interface StockMovement {
  id: string;
  inventory_item_id: string;
  lot_code: string | null;
  grade: TeaGrade;
  stage: ProductStage;
  movement_type: StockMovementType;
  delta_qty: number;
  balance_after_qty: number;
  reference_code: string;
  actor_id: string;
  actor_name: string;
  note: string;
  created_at: string;
}

export interface UmkmOrder {
  id: string;
  order_code: string;
  umkm_user_id: string;
  umkm_name: string;
  organization_name: string;
  inventory_item_id: string;
  grade: TeaGrade;
  stage: ProductStage;
  requested_qty: number;
  unit: 'kg' | 'pack';
  total_price_idr: number;
  is_preorder: boolean;
  allocated_lots: Array<{ lot_code: string; qty: number }>;
  status: OrderStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface StockRecommendation {
  inventory_item_id: string;
  item_name: string;
  stage: ProductStage;
  grade: TeaGrade;
  available_qty: number;
  wip_qty: number;
  safety_stock_qty: number;
  avg_daily_usage: number;
  recommended_restock_qty: number;
  priority_level: 'urgent' | 'watch' | 'healthy';
  recommendation_source: 'baseline_rule' | 'weighted_moving_average';
  fifo_fefo_alert: string | null;
  guidance_text: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  sessions: SessionRecord[];
  plantation_blocks: PlantationBlock[];
  harvest_batches: HarvestBatch[];
  inventory_items: InventoryItem[];
  inventory_lots: InventoryLot[];
  processing_batches: ProcessingBatch[];
  stock_movements: StockMovement[];
  umkm_orders: UmkmOrder[];
}

export type InspectionStatus = 'tea_detected' | 'not_tea' | 'unclear_image' | 'service_fallback';

export interface LeafInspectionResult {
  is_tea_related: boolean;
  status: InspectionStatus;
  suggested_grade: TeaGrade | null;
  estimated_moisture_pct: number | null;
  confidence_score: number;
  visual_indicators: string[];
  assistant_summary: string;
  next_action: 'retake_photo' | 'confirm_grade_or_continue' | 'manual_input';
  disclaimer: string;
}
