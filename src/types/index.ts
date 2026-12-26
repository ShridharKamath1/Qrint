export type ColorMode = 'bw' | 'color';
export type SidesMode = 'single' | 'double';
export type FlipEdge = 'long' | 'short' | null;
export type Orientation = 'portrait' | 'landscape';
export type PaperSize = 'A4' | 'A3' | 'Legal';
export type PaymentStatus = 'unpaid' | 'paid';
export type OrderStatus = 'pending' | 'printing' | 'completed' | 'cancelled';
export type UserRole = 'shop_owner' | 'super_admin';
export type ShopAccountStatus = 'pending' | 'active' | 'suspended';

export interface ShopRates {
  bw_single: number;
  bw_double: number;
  color_single: number;
  color_double: number;
  size_multipliers: {
    A4: number;
    Legal: number;
    A3: number;
  };
}

export interface User {
  id: string;
  email: string;
  owner_name: string;
  role: UserRole;
  created_at: string;
}

export interface Shop {
  id: string;
  owner_id?: string;
  shop_name: string;
  slug: string;
  location: string;
  contact_email?: string;
  is_open: boolean;
  account_status: ShopAccountStatus;
  currency: string;
  rates: ShopRates;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  file_name: string;
  file_url?: string | null;
  file_type: string;
  file_size: number;
  page_count: number;
  effective_pages: number;
  copies: number;
  color_mode: ColorMode;
  sides: SidesMode;
  flip_edge: FlipEdge;
  orientation: Orientation;
  paper_size: PaperSize;
  page_range: string;
  item_price: number;
  file_deleted: boolean;
}

export interface PrintOrder {
  id: string;
  token_number: number;
  token_label: string;
  order_date: string;
  shop_id: string;
  customer_name: string;
  customer_pin: string;
  customer_note: string;
  total_price: number;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  files_deleted: boolean;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
  shop?: Shop;
}

export interface PrintSpecConfig {
  copies: number;
  color_mode: ColorMode;
  sides: SidesMode;
  flip_edge: 'long' | 'short';
  orientation: Orientation;
  paper_size: PaperSize;
  page_range_mode: 'all' | 'custom';
  page_range_text: string;
}

export interface AdminShopRecord extends Shop {
  owner_name: string;
  owner_email: string;
  total_orders: number;
  completed_orders: number;
  gmv_completed: number;
  active_files: number;
}

export interface AdminKpis {
  total_shops: number;
  active_shops: number;
  pending_shops: number;
  suspended_shops: number;
  orders_today: number;
  orders_all_time: number;
  pages_printed: number;
  platform_gmv: number;
  active_files_count: number;
  active_storage_bytes: number;
  expired_files_count: number;
  expired_storage_bytes: number;
  orphaned_files_count: number;
  orphaned_storage_bytes: number;
  reclaimable_bytes: number;
}

export interface AdminRecentOrder {
  id: string;
  token_label: string;
  shop_name: string;
  currency: string;
  customer_name: string;
  total_price: number;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  created_at: string;
}

export interface AdminOverviewResponse {
  kpis: AdminKpis;
  recent_shops: Array<Shop & { owner_name: string; owner_email: string; total_orders: number }>;
  recent_orders: AdminRecentOrder[];
}

export interface ExpiredFileRecord {
  item_id: string;
  order_id: string;
  token_label: string;
  shop_id: string;
  shop_name: string;
  shop_slug: string;
  customer_name: string;
  order_status: OrderStatus;
  file_name: string;
  file_type: string;
  file_size: number;
  exists_on_disk: boolean;
  created_at: string;
  age_hours: number;
}

export interface OrphanedFileRecord {
  stored_name: string;
  file_size: number;
  modified_at: string;
  age_hours: number;
}

export interface AdminMaintenanceResponse {
  expired_files: ExpiredFileRecord[];
  orphaned_files: OrphanedFileRecord[];
  summary: {
    active_files_count: number;
    active_storage_bytes: number;
    expired_files_count: number;
    expired_storage_bytes: number;
    orphaned_files_count: number;
    orphaned_storage_bytes: number;
    reclaimable_bytes: number;
  };
}
