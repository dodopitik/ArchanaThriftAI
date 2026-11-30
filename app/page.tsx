"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import Image from "next/image";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Database,
  Camera,
  FolderOpen,
  ImagePlus,
  Grid2X2,
  Grid3X3,
  Info,
  Landmark,
  Pencil,
  LayoutDashboard,
  List,
  LogOut,
  Mail,
  Moon,
  PackagePlus,
  PiggyBank,
  Printer,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Tag,
  Trash2,
  TrendingUp,
  User,
  UserPlus,
  Users,
  Wallet,
  Bot,
  type LucideIcon,
} from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { createStockReport } from "@/lib/stock-report";
import MarketplacePanel from "./marketplace-panel";
import ApprovalsPanel from "./approvals-panel";
import AiOfficePanel from "./ai-office-panel";

type HatStatus = "AVAILABLE" | "SOLD";
type ViewKey = "dashboard" | "add" | "stock" | "users" | "reports" | "finance" | "config" | "marketplace" | "approvals" | "ai";
type StockView = "list" | "grid2" | "grid4";
type ManagedUserStatus = "ACTIVE" | "INACTIVE";

type Hat = {
  id: string;
  code: string;
  name: string;
  costPrice: number;
  stockQuantity: number;
  status: HatStatus;
  soldPrice: number | null;
  platform: string;
  boughtAt: string;
  soldAt: string | null;
  image: string | null;
  inventoryHatId: string | null;
  createdAt: string | null;
};

type DbHat = {
  id: string;
  code: string;
  name: string;
  cost_price: number;
  stock_quantity?: number | null;
  status: HatStatus;
  sold_price: number | null;
  platform: string | null;
  bought_at: string;
  sold_at: string | null;
  image_url: string | null;
  inventory_hat_id?: string | null;
  created_at?: string | null;
};

type ManagedUser = {
  id: string;
  authUserId: string | null;
  name: string;
  email: string;
  username: string;
  role: string;
  status: ManagedUserStatus;
  createdAt: string;
};

type ApiManagedUser = {
  id: string;
  authUserId: string | null;
  name: string;
  email: string;
  username: string;
  role: string;
  status: ManagedUserStatus;
  createdAt: string;
};

type FormState = {
  name: string;
  costPrice: string;
  stockQuantity: string;
  image: string;
};

type UserFormState = {
  name: string;
  email: string;
  username: string;
  password: string;
  role: string;
  status: ManagedUserStatus;
};

type ReportFormState = {
  soldPrice: string;
  platform: string;
  soldAt: string;
};

type ExpenseType = "owner_draw" | "operational" | "owner_capital" | "savings_deposit" | "savings_withdraw";

type Expense = {
  id: string;
  label: string;
  amount: number;
  type: ExpenseType;
  date: string;
};

type DbExpense = {
  id: string;
  label: string;
  amount: number;
  type: ExpenseType;
  expense_date: string;
};

type ExpenseFormState = {
  label: string;
  amount: string;
  type: ExpenseType;
};

/**
 * Metadata tampilan tiap jenis transaksi keuangan.
 * direction: out = uang keluar, in = uang masuk (suntik modal), save = transfer tabungan.
 */
const EXPENSE_TYPE_META: Record<ExpenseType, { label: string; short: string; direction: "out" | "in" | "save" }> = {
  owner_draw: { label: "Owner Draw — tarik uang untuk owner", short: "Owner Draw", direction: "out" },
  operational: { label: "Pengeluaran Operasional", short: "Operasional", direction: "out" },
  owner_capital: { label: "Talangan Owner — suntik uang pribadi", short: "Talangan Owner", direction: "in" },
  savings_deposit: { label: "Setor ke Tabungan", short: "Setor Tabungan", direction: "save" },
  savings_withdraw: { label: "Tarik dari Tabungan", short: "Tarik Tabungan", direction: "save" },
};

function getExpenseMeta(type: ExpenseType) {
  return EXPENSE_TYPE_META[type] || EXPENSE_TYPE_META.operational;
}

type BulkItem = {
  name: string;
  costPrice: number;
  stockQuantity: number;
};

type ImageTarget = "add" | "edit";

type ChartPeriod = "daily" | "weekly" | "monthly" | "alltime";

type ChartPoint = {
  label: string;
  value: number;
  helper: string;
  fullDate?: string;
};
type ReportPeriod = "all" | "daily" | "weekly" | "monthly";

type ReportRange = {
  title: string;
  subtitle: string;
  start: string;
  end: string;
  fileName: string;
  isAll?: boolean;
};

type AuthLikeUser = {
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
};

const storeName = "Archana Caps";
const logoSrc = "/archana-caps-logo.png";

const defaultImage =
  "https://images.unsplash.com/photo-1521369909029-2afed882baee?q=80&w=800&auto=format&fit=crop";

const initialHats: Hat[] = [];

const initialUsers: ManagedUser[] = [];

const emptyForm: FormState = {
  name: "",
  costPrice: "",
  stockQuantity: "",
  image: "",
};

const emptyUserForm: UserFormState = {
  name: "",
  email: "",
  username: "",
  password: "",
  role: "Staff",
  status: "ACTIVE",
};

const emptyReportForm: ReportFormState = {
  soldPrice: "",
  platform: "Shopee",
  soldAt: "",
};

const emptyExpenseForm: ExpenseFormState = {
  label: "",
  amount: "",
  type: "operational",
};

type FinanceConfig = {
  persenPutarModal: number;
  persenOwner: number;
  persenTabungan: number;
};

type FinanceConfigEntry = FinanceConfig & {
  berlakuMulai: string; // date string YYYY-MM-DD
};

const DEFAULT_FINANCE_CONFIG: FinanceConfig = {
  persenPutarModal: 70,
  persenOwner: 20,
  persenTabungan: 10,
};

const FINANCE_CONFIG_KEY = "archana-caps-finance-config-history";

function loadFinanceConfigHistory(): FinanceConfigEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = window.localStorage.getItem(FINANCE_CONFIG_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is FinanceConfigEntry => (
      Boolean(entry)
      && typeof entry.berlakuMulai === "string"
      && Number.isFinite(Number(entry.persenPutarModal))
      && Number.isFinite(Number(entry.persenOwner))
      && Number.isFinite(Number(entry.persenTabungan))
    )).map((entry) => ({
      berlakuMulai: entry.berlakuMulai,
      persenPutarModal: Number(entry.persenPutarModal),
      persenOwner: Number(entry.persenOwner),
      persenTabungan: Number(entry.persenTabungan),
    }));
  } catch {
    return [];
  }
}

function saveFinanceConfigHistory(history: FinanceConfigEntry[]) {
  window.localStorage.setItem(FINANCE_CONFIG_KEY, JSON.stringify(history));
}

/** Get the config that was active on a given date */
function getConfigForDate(date: string | null, history: FinanceConfigEntry[]): FinanceConfig {
  if (!date || !history.length) return DEFAULT_FINANCE_CONFIG;
  // History sorted newest first — find the first entry where berlakuMulai <= date
  const sorted = [...history].sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai));
  const match = sorted.find((entry) => entry.berlakuMulai <= date);
  return match || DEFAULT_FINANCE_CONFIG;
}

/** Get the currently active config (latest entry or default) */
function getCurrentConfig(history: FinanceConfigEntry[]): FinanceConfig {
  if (!history.length) return DEFAULT_FINANCE_CONFIG;
  const sorted = [...history].sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai));
  return sorted[0];
}

/**
 * Setiap row SOLD adalah satu unit penjualan dan stockQuantity-nya memang 0.
 * Untuk merekonstruksi uang pembelian, unit SOLD tetap harus dihitung satu kali,
 * sedangkan row AVAILABLE memakai jumlah stok yang masih tersisa.
 */
function getPurchasedQuantity(hat: Hat) {
  return hat.status === "SOLD" ? 1 : hat.stockQuantity;
}

function subscribeToClientReady(onStoreChange: () => void) {
  const timeoutId = window.setTimeout(onStoreChange, 0);
  return () => window.clearTimeout(timeoutId);
}

function getClientSnapshot() {
  return true;
}

function getServerSnapshot() {
  return false;
}

function mapDbHat(row: DbHat): Hat {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    costPrice: row.cost_price,
    stockQuantity: row.stock_quantity ?? 0,
    status: row.status,
    soldPrice: row.sold_price,
    platform: row.platform || "",
    boughtAt: row.bought_at,
    soldAt: row.sold_at,
    image: row.image_url,
    inventoryHatId: row.inventory_hat_id || null,
    createdAt: row.created_at || null,
  };
}

function mapApiManagedUser(row: ApiManagedUser): ManagedUser {
  return {
    id: row.id,
    authUserId: row.authUserId,
    name: row.name,
    email: row.email,
    username: row.username || "",
    role: row.role,
    status: row.status,
    createdAt: row.createdAt,
  };
}

function mapDbExpense(row: DbExpense): Expense {
  return {
    id: row.id,
    label: row.label,
    amount: row.amount,
    type: row.type,
    date: row.expense_date,
  };
}

async function getAccessToken(supabase: ReturnType<typeof getSupabaseClient>) {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

function canManageUsers(user: AuthLikeUser | null | undefined) {
  if (!user) return false;
  const createdBy = user.app_metadata?.created_by;
  const role = String(user.app_metadata?.role || user.user_metadata?.role || "");
  // User tanpa created_by = owner workspace utama → selalu bisa manage users
  if (typeof createdBy !== "string") return true;
  // Sub-user: cek role
  return role === "Owner" || role === "Admin";
}

function canManageReports(user: AuthLikeUser | null | undefined) {
  if (!user) return false;
  const createdBy = user.app_metadata?.created_by;
  const role = String(user.app_metadata?.role || user.user_metadata?.role || "");
  if (typeof createdBy !== "string") return true;
  return role === "Owner";
}

function makeLocalId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseBulkItems(value: string): BulkItem[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(.*?)[,;\t|-]\s*([0-9][0-9.]*)$/);
      if (!match) return null;

      const name = match[1].trim();
      const costPrice = Number(match[2].replace(/[^0-9]/g, ""));
      if (!name || !costPrice) return null;

      return { name, costPrice, stockQuantity: 1 };
    })
    .filter((item): item is BulkItem => Boolean(item));
}

function formatRupiah(value: number | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInputValue(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDisplayDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(parseDateInputValue(value));
}

function formatSaleDateTime(hat: Hat) {
  const date = hat.soldAt ? formatDisplayDate(hat.soldAt) : "Tanggal tidak tersedia";
  const createdAt = hat.createdAt ? new Date(hat.createdAt) : null;
  const time = createdAt && !Number.isNaN(createdAt.getTime())
    ? new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(createdAt)
    : "--:--:--";

  return `${date}, ${time}`;
}

function compareSalesNewestFirst(hatA: Hat, hatB: Hat) {
  const timeA = hatA.createdAt ? Date.parse(hatA.createdAt) : Number.NaN;
  const timeB = hatB.createdAt ? Date.parse(hatB.createdAt) : Number.NaN;

  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) return timeB - timeA;
  if (Number.isFinite(timeA) !== Number.isFinite(timeB)) return Number.isFinite(timeB) ? 1 : -1;
  return `${hatB.soldAt || ""}${hatB.code}`.localeCompare(`${hatA.soldAt || ""}${hatA.code}`);
}

function getReportRange(period: ReportPeriod, selectedDate?: string, selectedMonth?: string): ReportRange {
  const today = new Date();
  const todayValue = toDateInputValue(today);

  if (period === "all") {
    return {
      title: "Laporan Seluruh Penjualan",
      subtitle: "Semua periode transaksi SOLD",
      start: "",
      end: "",
      fileName: "archana-caps-laporan-seluruh-penjualan",
      isAll: true,
    };
  }

  if (period === "daily") {
    const dateValue = selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : todayValue;

    return {
      title: "Laporan Harian",
      subtitle: formatDisplayDate(dateValue),
      start: dateValue,
      end: dateValue,
      fileName: `archana-caps-laporan-harian-${dateValue}`,
    };
  }

  if (period === "weekly") {
    const dateValue = selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : todayValue;
    const startDate = parseDateInputValue(dateValue);
    const day = startDate.getDay() || 7;
    startDate.setDate(startDate.getDate() - day + 1);

    const endDate = new Date(startDate);
    endDate.setDate(startDate.getDate() + 6);

    const start = toDateInputValue(startDate);
    const end = toDateInputValue(endDate);

    return {
      title: "Laporan Mingguan",
      subtitle: `${formatDisplayDate(start)} - ${formatDisplayDate(end)}`,
      start,
      end,
      fileName: `archana-caps-laporan-mingguan-${start}`,
    };
  }

  const monthValue = selectedMonth && /^\d{4}-\d{2}$/.test(selectedMonth) ? selectedMonth : todayValue.slice(0, 7);
  const [monthYear, monthIndex] = monthValue.split("-").map(Number);
  const startDate = new Date(monthYear, monthIndex - 1, 1);
  const endDate = new Date(monthYear, monthIndex, 0);
  const start = toDateInputValue(startDate);
  const end = toDateInputValue(endDate);

  return {
    title: "Laporan Bulanan",
    subtitle: new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(startDate),
    start,
    end,
    fileName: `archana-caps-laporan-bulanan-${start.slice(0, 7)}`,
  };
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Konversi input login: kalau tidak ada @ → anggap username */
const USERNAME_EMAIL_SUFFIX = "@archanacaps.internal";

function getAuthErrorMessage(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("invalid login credentials") || normalized.includes("invalid credentials")) {
    return "Email atau password salah.";
  }

  if (normalized.includes("email not confirmed")) {
    return "Email belum dikonfirmasi. Cek inbox email kamu dulu.";
  }

  if (normalized.includes("too many requests")) {
    return "Terlalu banyak percobaan login. Coba lagi beberapa saat.";
  }

  return message || "Login gagal. Coba lagi.";
}

function resizeImageFile(file: File) {
  return new Promise<Blob>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const image = new window.Image();

      image.onload = () => {
        const maxSize = 900;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");

        if (!context) {
          reject(new Error("Browser tidak bisa memproses gambar."));
          return;
        }

        canvas.width = width;
        canvas.height = height;
        context.drawImage(image, 0, 0, width, height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Gagal memproses gambar."))),
          "image/webp",
          0.82,
        );
      };

      image.onerror = () => reject(new Error("File gambar tidak bisa dibaca."));
      image.src = String(reader.result);
    };

    reader.onerror = () => reject(new Error("File gambar tidak bisa dibaca."));
    reader.readAsDataURL(file);
  });
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>{children}</section>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

function Button({ children, className = "", variant = "primary", ...props }: ButtonProps) {
  const styles = {
    primary: "bg-slate-950 text-white hover:bg-slate-800",
    secondary: "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50",
    ghost: "text-slate-500 hover:bg-slate-100 hover:text-slate-950",
  }[variant];

  return (
    <button
      type="button"
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:pointer-events-none disabled:opacity-50 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

function SidebarItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium transition ${
        active ? "bg-slate-950 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-950"
      }`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon className="shrink-0" size={18} />
        <span className="truncate">{label}</span>
      </span>
      {active && <ChevronRight className="shrink-0" size={16} />}
    </button>
  );
}

function MetricCard({ icon: Icon, label, value, helper }: { icon: LucideIcon; label: string; value: string; helper: string }) {
  return (
    <Panel className="p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 break-words text-[clamp(1.15rem,2vw,1.5rem)] font-bold leading-tight text-slate-950">{value}</p>
          <p className="mt-1 text-xs text-slate-400">{helper}</p>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700">
          <Icon size={20} />
        </div>
      </div>
    </Panel>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
          <Icon size={19} />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-950">{title}</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
        </div>
      </div>
      {action && <div className="w-full md:w-auto">{action}</div>}
    </div>
  );
}

function StatusBadge({ status }: { status: HatStatus }) {
  const isSold = status === "SOLD";

  return (
    <span
      className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-bold ${
        isSold ? "bg-slate-950 text-white" : "bg-emerald-50 text-emerald-700"
      }`}
    >
      {isSold ? "Sold" : "Available"}
    </span>
  );
}

function StockViewButton({
  label,
  icon: Icon,
  active,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`flex h-9 items-center justify-center rounded-md px-3 transition ${
        active ? "bg-slate-950 text-white shadow-sm" : "text-slate-500 hover:bg-white hover:text-slate-950"
      }`}
    >
      <Icon size={17} />
    </button>
  );
}

function SalesLineChart({ data, period, onPeriodChange, selectedDate, onDateChange, selectedMonth, onMonthChange }: {
  data: ChartPoint[];
  period: ChartPeriod;
  onPeriodChange: (p: ChartPeriod) => void;
  selectedDate: string;
  onDateChange: (d: string) => void;
  selectedMonth: string;
  onMonthChange: (m: string) => void;
}) {
  const [tooltip, setTooltip] = useState<{ index: number; x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 600; const H = 200; const PAD = { top: 16, right: 16, bottom: 40, left: 60 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const points = data.map((d, i) => ({
    x: PAD.left + (data.length < 2 ? innerW / 2 : (i / (data.length - 1)) * innerW),
    y: PAD.top + innerH - (d.value / maxVal) * innerH,
  }));

  const pathD = points.length < 2
    ? ""
    : points.reduce((acc, p, i) => {
        if (i === 0) return `M ${p.x} ${p.y}`;
        const prev = points[i - 1];
        const cx = (prev.x + p.x) / 2;
        return `${acc} C ${cx} ${prev.y} ${cx} ${p.y} ${p.x} ${p.y}`;
      }, "");

  const areaD = pathD ? `${pathD} L ${points[points.length - 1].x} ${PAD.top + innerH} L ${points[0].x} ${PAD.top + innerH} Z` : "";

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    y: PAD.top + innerH - t * innerH,
    label: formatRupiah(t * maxVal),
  }));

  const periods: { key: ChartPeriod; label: string }[] = [
    { key: "daily", label: "Harian" },
    { key: "weekly", label: "Mingguan" },
    { key: "monthly", label: "Bulanan" },
    { key: "alltime", label: "All Time" },
  ];

  return (
    <Panel className="p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <SectionHeader icon={BarChart3} title="Grafik Penjualan" description="Omzet per periode dari item SOLD." />
        <div className="flex flex-wrap items-center gap-2">
          {/* Period tabs */}
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1 gap-0.5">
            {periods.map((p) => (
              <button key={p.key} type="button" onClick={() => onPeriodChange(p.key)}
                className={`h-8 rounded-md px-3 text-xs font-bold transition ${period === p.key ? "bg-slate-950 text-white shadow-sm" : "text-slate-500 hover:text-slate-950"}`}>
                {p.label}
              </button>
            ))}
          </div>
          {/* Date pickers */}
          {period === "daily" && (
            <input type="date" value={selectedDate} onChange={(e) => onDateChange(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" />
          )}
          {period === "weekly" && (
            <input type="date" value={selectedDate} onChange={(e) => onDateChange(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" />
          )}
          {period === "monthly" && (
            <input type="month" value={selectedMonth} onChange={(e) => onMonthChange(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" />
          )}
        </div>
      </div>

      {data.length === 0 || (data.length === 1 && data[0].value === 0) ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm font-medium text-slate-400">
          Belum ada penjualan pada periode ini.
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-slate-50">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 220 }}
            onMouseLeave={() => setTooltip(null)}
            onMouseMove={(e) => {
              if (!svgRef.current || data.length < 2) return;
              const rect = svgRef.current.getBoundingClientRect();
              const mx = ((e.clientX - rect.left) / rect.width) * W;
              let closest = 0;
              let minDist = Infinity;
              points.forEach((p, i) => { const d = Math.abs(p.x - mx); if (d < minDist) { minDist = d; closest = i; } });
              setTooltip({ index: closest, x: points[closest].x, y: points[closest].y });
            }}>
            <defs>
              <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ef4444" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Y-axis grid lines */}
            {yTicks.map((tick, i) => (
              <g key={i}>
                <line x1={PAD.left} y1={tick.y} x2={W - PAD.right} y2={tick.y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={PAD.left - 6} y={tick.y + 4} textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="system-ui">{tick.label}</text>
              </g>
            ))}

            {/* Area fill */}
            {areaD && <path d={areaD} fill="url(#chartGrad)" />}

            {/* Line */}
            {pathD && <path d={pathD} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}

            {/* X-axis labels */}
            {points.map((p, i) => (
              <text key={i} x={p.x} y={H - 8} textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="system-ui">
                {data[i].label}
              </text>
            ))}

            {/* Dots */}
            {points.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={tooltip?.index === i ? 5 : 3.5}
                fill={tooltip?.index === i ? "#ef4444" : "white"} stroke="#ef4444" strokeWidth="2"
                style={{ transition: "r 0.15s, fill 0.15s" }} />
            ))}

            {/* Tooltip vertical line */}
            {tooltip !== null && (
              <line x1={tooltip.x} y1={PAD.top} x2={tooltip.x} y2={PAD.top + innerH} stroke="#ef4444" strokeWidth="1" strokeDasharray="4 3" opacity="0.5" />
            )}
          </svg>

          {/* Tooltip box */}
          {tooltip !== null && data[tooltip.index] && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg text-center">
              <p className="text-xs font-bold text-slate-500">{data[tooltip.index].fullDate || data[tooltip.index].label}</p>
              <p className="mt-0.5 text-base font-black text-slate-950">{formatRupiah(data[tooltip.index].value)}</p>
              <p className="text-xs font-medium text-red-500">{data[tooltip.index].helper}</p>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function PlatformBreakdown({ data }: { data: ChartPoint[] }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <Panel className="p-4 sm:p-5">
      <SectionHeader icon={CircleDollarSign} title="Channel Penjualan" description="Distribusi omzet berdasarkan platform." />
      <div className="grid gap-3">
        {data.map((item) => {
          const percentage = total ? Math.round((item.value / total) * 100) : 0;

          return (
            <div key={item.label} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="font-bold text-slate-700">{item.label}</span>
                <span className="text-sm font-black text-red-600">{percentage}%</span>
              </div>
              <p className="mt-2 text-xl font-black text-slate-950">{formatRupiah(item.value)}</p>
              <p className="mt-1 text-xs font-medium text-slate-400">{item.helper}</p>
            </div>
          );
        })}

        {!data.length && <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm font-medium text-slate-500">Belum ada penjualan.</div>}
      </div>
    </Panel>
  );
}

function FormulaTooltip({ formula }: { formula: string }) {
  return (
    <div className="group/tip relative ml-auto shrink-0">
      <div className="grid h-6 w-6 cursor-help place-items-center rounded-full text-slate-300 transition group-hover/tip:bg-slate-100 group-hover/tip:text-slate-500">
        <Info size={14} />
      </div>
      <div className="pointer-events-none absolute bottom-full right-0 z-20 mb-2 w-max max-w-[240px] rounded-lg border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-medium leading-5 text-white opacity-0 shadow-lg transition group-hover/tip:pointer-events-auto group-hover/tip:opacity-100">
        {formula}
        <div className="absolute -bottom-1 right-3 h-2 w-2 rotate-45 border-b border-r border-slate-200 bg-slate-900" />
      </div>
    </div>
  );
}

function LoginScreen({
  email,
  password,
  loading,
  message,
  onEmailChange,
  onPasswordChange,
  onSubmit,
}: {
  email: string;
  password: string;
  loading: boolean;
  message: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const isUsername = email.trim().length > 0 && !email.includes("@");
  
  const handleKeyPress = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" && email && password && !loading) {
      onSubmit();
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f1ed] p-3 sm:p-5">
      <section className="grid w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl md:grid-cols-[minmax(0,1.08fr)_440px]">
        <div className="relative overflow-hidden bg-slate-950 p-5 text-white sm:p-8 md:p-10">
          <div className="absolute inset-x-0 bottom-0 h-28 bg-red-700/30 sm:h-40" />
          <div className="relative z-10 flex min-h-[260px] flex-col justify-between gap-6 sm:min-h-[360px] md:min-h-[520px] md:gap-10">
            <div>
              <Image src={logoSrc} alt={storeName} width={320} height={240} className="h-auto w-36 object-contain sm:w-48 md:w-56" priority />
              <p className="mt-5 text-xs font-black uppercase text-red-300 sm:mt-8 sm:text-sm">Inventory Dashboard</p>
              <h1 className="mt-2 max-w-xl text-2xl font-black leading-tight text-white sm:mt-3 sm:text-4xl md:text-5xl md:leading-none">
                Inventory cockpit untuk stok dan penjualan topi.
              </h1>
              <p className="mt-3 max-w-lg text-sm leading-6 text-slate-300 sm:mt-5">
                Kelola topi masuk, stok available, item sold, nota, dan laporan omzet dalam satu dashboard yang siap dipakai harian.
              </p>
            </div>
            <div className="grid gap-2 min-[430px]:grid-cols-3 sm:gap-3">
              <div className="rounded-xl border border-white/10 bg-white/10 p-3 sm:p-4">
                <p className="text-xl font-black sm:text-2xl">Live</p>
                <p className="mt-1 text-xs font-semibold text-slate-300">Stok tersimpan per akun</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 p-3 sm:p-4">
                <p className="text-xl font-black sm:text-2xl">PDF</p>
                <p className="mt-1 text-xs font-semibold text-slate-300">Nota siap cetak</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 p-3 sm:p-4">
                <p className="text-xl font-black sm:text-2xl">Report</p>
                <p className="mt-1 text-xs font-semibold text-slate-300">Omzet dan profit</p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid content-center p-4 sm:p-7 md:p-8">
          <div className="mb-5 sm:mb-7">
            <p className="text-sm font-bold text-red-600">Welcome back</p>
            <h2 className="mt-2 text-2xl font-black text-slate-950 sm:text-3xl">Masuk ke dashboard</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">Masuk dengan email atau username yang terdaftar.</p>
          </div>

          <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-start gap-3">
              <Database className={isSupabaseConfigured ? "mt-0.5 text-emerald-600" : "mt-0.5 text-amber-600"} size={18} />
              <div>
                <p className="text-sm font-black text-slate-950">{isSupabaseConfigured ? "Database connected" : "Demo mode"}</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {isSupabaseConfigured ? "Data inventory tersinkron ke Supabase." : "Mode lokal aktif sampai konfigurasi Supabase tersedia."}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-4">
            <label className="grid gap-2 text-sm font-semibold text-slate-700">
              <span className="flex items-center gap-2">
                Email atau Username
                {isUsername && (
                  <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-xs font-bold text-cyan-700">Username</span>
                )}
              </span>
              <input
                value={email}
                onChange={(event) => onEmailChange(event.target.value)}
                onKeyPress={handleKeyPress}
                placeholder="email@toko.com atau username"
                type="text"
                autoComplete="username"
                className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
              />
            </label>

            <label className="grid gap-2 text-sm font-semibold text-slate-700">
              Password
              <input
                value={password}
                onChange={(event) => onPasswordChange(event.target.value)}
                onKeyPress={handleKeyPress}
                placeholder="minimal 6 karakter"
                type="password"
                autoComplete="current-password"
                className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
              />
            </label>

            {message && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">{message}</p>}

            <Button onClick={onSubmit} disabled={loading || !email || !password} className="w-full">
              <User size={17} />
              {loading ? "Memproses..." : "Masuk"}
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function ThriftHatInventoryApp() {
  const mounted = useSyncExternalStore(subscribeToClientReady, getClientSnapshot, getServerSnapshot);
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window === "undefined") return false;
    const stored = window.localStorage.getItem("archana-dark-mode");
    return stored === null ? window.matchMedia("(prefers-color-scheme: dark)").matches : stored === "true";
  });
  const [activeView, setActiveView] = useState<ViewKey>("dashboard");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("shopee_return")) queueMicrotask(() => setActiveView("marketplace"));
  }, []);
  const [mobileNavVisible, setMobileNavVisible] = useState(true);
  const [stockView, setStockView] = useState<StockView>("grid2");
  const [hats, setHats] = useState<Hat[]>(initialHats);
  const [users, setUsers] = useState<ManagedUser[]>(initialUsers);
  const [query, setQuery] = useState("");
  const [reportQuery, setReportQuery] = useState("");
  const [soldModal, setSoldModal] = useState<Hat | null>(null);
  const [editModal, setEditModal] = useState<Hat | null>(null);
  const [reportEditModal, setReportEditModal] = useState<Hat | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [editForm, setEditForm] = useState<FormState>(emptyForm);
  const [reportForm, setReportForm] = useState<ReportFormState>(emptyReportForm);
  const [userForm, setUserForm] = useState<UserFormState>(emptyUserForm);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [soldPrice, setSoldPrice] = useState("");
  const [platform, setPlatform] = useState("Shopee");
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("all");
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("weekly");
  const [chartDate, setChartDate] = useState(() => toDateInputValue(new Date()));
  const [chartMonth, setChartMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  const [reportDate, setReportDate] = useState(() => toDateInputValue(new Date()));
  const [reportMonth, setReportMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  const [modalMasukPeriod, setModalMasukPeriod] = useState<ReportPeriod>("all");
  const [modalMasukDate, setModalMasukDate] = useState(() => toDateInputValue(new Date()));
  const [modalMasukMonth, setModalMasukMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  const [expensePeriod, setExpensePeriod] = useState<ReportPeriod>("all");
  const [expenseDate, setExpenseDate] = useState(() => toDateInputValue(new Date()));
  const [expenseMonth, setExpenseMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  const [expenseHistoryOpen, setExpenseHistoryOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [bulkText, setBulkText] = useState("");
  const [bulkImages, setBulkImages] = useState<string[]>([]);
  const [uploadingBulkImages, setUploadingBulkImages] = useState(false);
  const bulkImageInputRef = useRef<HTMLInputElement>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseForm, setExpenseForm] = useState<ExpenseFormState>(emptyExpenseForm);
  const [configHistory, setConfigHistory] = useState<FinanceConfigEntry[]>([]);
  const [financeConfig, setFinanceConfig] = useState<FinanceConfig>(DEFAULT_FINANCE_CONFIG);
  const [configForm, setConfigForm] = useState<{ putar: string; owner: string; tabungan: string }>({
    putar: "70", owner: "20", tabungan: "10",
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [canManageUserMenu, setCanManageUserMenu] = useState(false);
  const [canManageReportActions, setCanManageReportActions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [dbMessage, setDbMessage] = useState(isSupabaseConfigured ? "Menunggu login Supabase." : "Mode demo lokal.");
  const [savingAction, setSavingAction] = useState<"single" | "bulk" | "sold" | "sold-print" | "edit" | "user" | "report-edit" | "report-cancel" | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [userDetailModal, setUserDetailModal] = useState<ManagedUser | null>(null);
  const [addUserModalOpen, setAddUserModalOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [imageTarget, setImageTarget] = useState<ImageTarget>("add");
  const [uploadingImage, setUploadingImage] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const editGalleryInputRef = useRef<HTMLInputElement>(null);
  const editCameraInputRef = useRef<HTMLInputElement>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const supabase = useMemo(() => getSupabaseClient(), []);

  useEffect(() => {
    let lastScrollY = window.scrollY;

    function handleScroll() {
      const currentScrollY = window.scrollY;
      setMobileNavVisible(currentScrollY < 24 || currentScrollY < lastScrollY);
      lastScrollY = currentScrollY;
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Load finance config from localStorage
  useEffect(() => {
    const history = loadFinanceConfigHistory();
    // Data browser harus dihidrasi setelah mount agar render server dan render awal client tetap sama.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConfigHistory(history);
    const cfg = getCurrentConfig(history);
    setFinanceConfig(cfg);
    setConfigForm({
      putar: String(cfg.persenPutarModal),
      owner: String(cfg.persenOwner),
      tabungan: String(cfg.persenTabungan),
    });
  }, []);

  const stats = useMemo(() => {
    const available = hats.filter((hat) => hat.status === "AVAILABLE");
    const sold = hats.filter((hat) => hat.status === "SOLD");
    const revenue = sold.reduce((sum, hat) => sum + (hat.soldPrice || 0), 0);
    const costSold = sold.reduce((sum, hat) => sum + hat.costPrice, 0);
    const profit = revenue - costSold;
    const availableCount = available.reduce((sum, hat) => sum + hat.stockQuantity, 0);
    const stockValue = available.reduce((sum, hat) => sum + hat.costPrice * hat.stockQuantity, 0);

    // Finance allocation: profit penuh tiap transaksi memakai persentase yang aktif saat terjual.
    // Profit maupun rugi dialokasikan proporsional. Sisa pembulatan masuk Putar Modal.
    let alokasiBeliBaru = 0;
    let alokasiOwner = 0;
    let alokasiTabungan = 0;
    sold.forEach((hat) => {
      const cfg = getConfigForDate(hat.soldAt, configHistory);
      const itemCost = hat.costPrice;
      const itemRevenue = hat.soldPrice || 0;
      const itemProfit = itemRevenue - itemCost;
      const ownerItem = Math.round(itemProfit * (cfg.persenOwner / 100));
      const tabunganItem = Math.round(itemProfit * (cfg.persenTabungan / 100));
      const putarItem = itemProfit - ownerItem - tabunganItem;
      alokasiBeliBaru += putarItem;
      alokasiOwner += ownerItem;
      alokasiTabungan += tabunganItem;
    });

    // Expenses manual
    const totalOwnerDraw = expenses.filter((e) => e.type === "owner_draw").reduce((sum, e) => sum + e.amount, 0);
    const totalOperational = expenses.filter((e) => e.type === "operational").reduce((sum, e) => sum + e.amount, 0);
    const totalCapitalInjection = expenses.filter((e) => e.type === "owner_capital").reduce((sum, e) => sum + e.amount, 0);
    const totalSavingsDeposit = expenses.filter((e) => e.type === "savings_deposit").reduce((sum, e) => sum + e.amount, 0);
    const totalSavingsWithdraw = expenses.filter((e) => e.type === "savings_withdraw").reduce((sum, e) => sum + e.amount, 0);
    const profitBersih = profit - totalOperational;

    // Restock budget: modal barang terjual + 70% profit bersih
    const soldWithDates = sold.filter((hat) => hat.soldAt);
    const firstSoldDate = soldWithDates.length
      ? soldWithDates.reduce((earliest, hat) => (hat.soldAt! < earliest ? hat.soldAt! : earliest), soldWithDates[0].soldAt!)
      : null;

    // sudahDiRestock = seluruh unit yang dibeli setelah jualan pertama.
    // Row SOLD memiliki stockQuantity 0, tetapi tetap mewakili satu unit yang pernah dibeli.
    const sudahDiRestock = firstSoldDate
      ? hats.filter((hat) => hat.boughtAt > firstSoldDate).reduce((sum, hat) => sum + hat.costPrice * getPurchasedQuantity(hat), 0)
      : 0;

    // Modal awal = total modal seluruh unit yang dibeli SEBELUM/PADA penjualan pertama.
    const modalAwal = firstSoldDate
      ? hats.filter((hat) => hat.boughtAt <= firstSoldDate).reduce((sum, hat) => sum + hat.costPrice * getPurchasedQuantity(hat), 0)
      : hats.reduce((sum, hat) => sum + hat.costPrice * getPurchasedQuantity(hat), 0);

    const summarizePurchaseGroup = (items: Hat[]) => ({
      purchased: items.reduce((sum, hat) => sum + getPurchasedQuantity(hat), 0),
      sold: items.filter((hat) => hat.status === "SOLD").length,
      available: items
        .filter((hat) => hat.status === "AVAILABLE")
        .reduce((sum, hat) => sum + hat.stockQuantity, 0),
      value: items.reduce((sum, hat) => sum + hat.costPrice * getPurchasedQuantity(hat), 0),
    });
    const modalAwalSummary = summarizePurchaseGroup(
      firstSoldDate ? hats.filter((hat) => hat.boughtAt <= firstSoldDate) : hats,
    );
    const restockSummary = summarizePurchaseGroup(
      firstSoldDate ? hats.filter((hat) => hat.boughtAt > firstSoldDate) : [],
    );
    const totalPurchaseSummary = {
      purchased: modalAwalSummary.purchased + restockSummary.purchased,
      sold: modalAwalSummary.sold + restockSummary.sold,
      available: modalAwalSummary.available + restockSummary.available,
      value: modalAwalSummary.value + restockSummary.value,
    };

    const budgetRestock = costSold + alokasiBeliBaru;

    // ===== Model dompet bersaldo nyata =====
    // Tiga dompet: Putar Modal (operasional/restock), Owner (jatah profit), Tabungan.
    // Plus dua posisi owner: Kasbon (owner utang ke bisnis) & Talangan (bisnis utang ke owner).
    let putarModal = costSold + alokasiBeliBaru; // modal terjual balik + jatah putar modal
    let ownerBal = alokasiOwner;
    let tabunganBal = alokasiTabungan;
    let ownerDebt = 0; // Kasbon: owner pinjam dari bisnis
    let ownerCapital = 0; // Talangan: bisnis pinjam dari owner

    // 1) Talangan owner (suntik modal pribadi): uang masuk ke Putar Modal, bisnis berutang ke owner.
    putarModal += totalCapitalInjection;
    ownerCapital += totalCapitalInjection;

    // 2) Setor/tarik tabungan: transfer internal Putar Modal <-> Tabungan.
    putarModal -= totalSavingsDeposit;
    tabunganBal += totalSavingsDeposit;
    tabunganBal -= totalSavingsWithdraw;
    putarModal += totalSavingsWithdraw;

    // 3) Owner draw: lunasi talangan dulu, lalu ambil jatah owner, sisanya jadi kasbon.
    let drawLeft = totalOwnerDraw;
    const repayTalangan = Math.min(drawLeft, ownerCapital);
    ownerCapital -= repayTalangan;
    putarModal -= repayTalangan; // bisnis bayar balik uang yang ditalangi owner
    drawLeft -= repayTalangan;

    const fromOwnerShare = Math.min(drawLeft, Math.max(0, ownerBal));
    ownerBal -= fromOwnerShare;
    drawLeft -= fromOwnerShare;

    let kasbonFromPutar = 0;
    let kasbonFromTabungan = 0;
    if (drawLeft > 0) {
      // Kelebihan tarik = kasbon. Dipinjam dari Putar Modal dulu, lalu Tabungan.
      ownerDebt += drawLeft;
      kasbonFromPutar = Math.min(drawLeft, Math.max(0, putarModal));
      putarModal -= kasbonFromPutar;
      kasbonFromTabungan = drawLeft - kasbonFromPutar;
      tabunganBal -= kasbonFromTabungan;
    }

    // Total owner draw yang membebani dompet Putar Modal (untuk breakdown).
    const ownerDrawDariPutar = repayTalangan + kasbonFromPutar;

    // 4) Pengeluaran operasional manual: keluar dari Putar Modal.
    putarModal -= totalOperational;

    // 5) Restock barang baru (setelah jualan pertama): keluar dari Putar Modal.
    putarModal -= sudahDiRestock;

    // Kalau Putar Modal jebol (minus), tutup dari Tabungan — tapi Tabungan cuma sampai 0,
    // tidak boleh minus. Sisa kekurangan dibiarkan di Putar Modal (minus).
    const ditutupDariTabungan = putarModal < 0 ? Math.min(-putarModal, Math.max(0, tabunganBal)) : 0;
    putarModal += ditutupDariTabungan;
    tabunganBal -= ditutupDariTabungan;

    const cashBisnis = putarModal + ownerBal + tabunganBal;
    const totalAsetBisnis = cashBisnis + stockValue;
    const totalUangKeluar = sudahDiRestock + totalOwnerDraw + totalOperational;
    const nilaiBersihDariModal = modalAwal + profitBersih - totalOwnerDraw;
    const sisaBudgetRestock = putarModal; // sisa dana yang benar-benar ada untuk restock
    const kelebihanTarik = ownerDebt; // kompat lama: kasbon owner

    return {
      available: availableCount, sold: sold.length, revenue, profit, profitBersih,
      stockValue, costSold, alokasiBeliBaru, alokasiOwner, alokasiTabungan,
      budgetRestock, sudahDiRestock, sisaBudgetRestock, kelebihanTarik, modalAwal,
      totalOwnerDraw, totalOperational, totalCapitalInjection, totalSavingsDeposit, totalSavingsWithdraw,
      putarModal, ownerBal, tabunganBal, ownerDebt, ownerCapital, cashBisnis, totalAsetBisnis,
      totalUangKeluar, nilaiBersihDariModal,
      modalAwalSummary, restockSummary, totalPurchaseSummary,
      ownerDrawDariPutar, ditutupDariTabungan,
    };
  }, [hats, expenses, configHistory]);

  const availableHats = hats
    .filter((hat) => hat.status === "AVAILABLE" && hat.stockQuantity > 0)
    .filter((hat) => `${hat.code} ${hat.name}`.toLowerCase().includes(query.toLowerCase()));

  const soldHats = useMemo(
    () =>
      hats
        .filter((hat) => hat.status === "SOLD")
        .sort(compareSalesNewestFirst),
    [hats]
  );
  const activeReportRange = useMemo(() => getReportRange(reportPeriod, reportDate, reportMonth), [reportDate, reportMonth, reportPeriod]);
  const filteredReportHats = useMemo(
    () =>
      soldHats.filter((hat) => {
        const isInPeriod = activeReportRange.isAll || Boolean(hat.soldAt && hat.soldAt >= activeReportRange.start && hat.soldAt <= activeReportRange.end);
        const normalizedQuery = reportQuery.trim().toLowerCase();
        const matchesQuery = !normalizedQuery || `${hat.code} ${hat.name} ${hat.platform}`.toLowerCase().includes(normalizedQuery);
        return isInPeriod && matchesQuery;
      }),
    [activeReportRange, reportQuery, soldHats]
  );
  const reportFinanceSummary = useMemo(() => {
    const periodExpenses = expenses
      .filter((expense) => activeReportRange.isAll || (expense.date >= activeReportRange.start && expense.date <= activeReportRange.end))
      .filter((expense) => getExpenseMeta(expense.type).direction === "out")
      .sort((a, b) => b.date.localeCompare(a.date));
    const revenue = filteredReportHats.reduce((sum, hat) => sum + (hat.soldPrice || 0), 0);
    const cost = filteredReportHats.reduce((sum, hat) => sum + hat.costPrice, 0);
    const grossProfit = revenue - cost;
    const operationalExpense = periodExpenses
      .filter((expense) => expense.type === "operational")
      .reduce((sum, expense) => sum + expense.amount, 0);
    const ownerDraw = periodExpenses
      .filter((expense) => expense.type === "owner_draw")
      .reduce((sum, expense) => sum + expense.amount, 0);
    const totalExpense = operationalExpense + ownerDraw;

    return {
      revenue,
      grossProfit,
      netProfit: grossProfit - operationalExpense,
      operationalExpense,
      ownerDraw,
      totalExpense,
      remainingCash: grossProfit - totalExpense,
    };
  }, [activeReportRange, expenses, filteredReportHats]);
  const bulkItems = useMemo(() => parseBulkItems(bulkText), [bulkText]);

  const modalMasukByDate = useMemo(() => {
    // Determine filter range
    let startDate = "";
    let endDate = "9999-12-31";

    if (modalMasukPeriod === "daily") {
      startDate = modalMasukDate;
      endDate = modalMasukDate;
    } else if (modalMasukPeriod === "weekly") {
      const ref = parseDateInputValue(modalMasukDate);
      const day = ref.getDay() || 7;
      ref.setDate(ref.getDate() - day + 1);
      startDate = toDateInputValue(ref);
      const end = new Date(ref);
      end.setDate(ref.getDate() + 6);
      endDate = toDateInputValue(end);
    } else if (modalMasukPeriod === "monthly") {
      const [y, m] = modalMasukMonth.split("-").map(Number);
      startDate = `${y}-${String(m).padStart(2, "0")}-01`;
      const lastDay = new Date(y, m, 0);
      endDate = toDateInputValue(lastDay);
    }

    const filtered = modalMasukPeriod === "all" ? hats : hats.filter((hat) => hat.boughtAt >= startDate && hat.boughtAt <= endDate);

    const grouped = new Map<string, { total: number; count: number }>();
    filtered.forEach((hat) => {
      const date = hat.boughtAt;
      const current = grouped.get(date) || { total: 0, count: 0 };
      const quantity = getPurchasedQuantity(hat);
      grouped.set(date, { total: current.total + hat.costPrice * quantity, count: current.count + quantity });
    });
    return Array.from(grouped.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, value]) => ({
        date,
        total: value.total,
        count: value.count,
      }));
  }, [hats, modalMasukPeriod, modalMasukDate, modalMasukMonth]);

  const totalModalMasukFiltered = useMemo(() => modalMasukByDate.reduce((sum, e) => sum + e.total, 0), [modalMasukByDate]);
  const totalItemMasukFiltered = useMemo(() => modalMasukByDate.reduce((sum, e) => sum + e.count, 0), [modalMasukByDate]);

  const filteredExpenses = useMemo(() => {
    if (expensePeriod === "all") return expenses;

    let startDate = "";
    let endDate = "9999-12-31";

    if (expensePeriod === "daily") {
      startDate = expenseDate;
      endDate = expenseDate;
    } else if (expensePeriod === "weekly") {
      const ref = parseDateInputValue(expenseDate);
      const day = ref.getDay() || 7;
      ref.setDate(ref.getDate() - day + 1);
      startDate = toDateInputValue(ref);
      const end = new Date(ref);
      end.setDate(ref.getDate() + 6);
      endDate = toDateInputValue(end);
    } else if (expensePeriod === "monthly") {
      const [y, m] = expenseMonth.split("-").map(Number);
      startDate = `${y}-${String(m).padStart(2, "0")}-01`;
      const lastDay = new Date(y, m, 0);
      endDate = toDateInputValue(lastDay);
    }

    return expenses.filter((e) => e.date >= startDate && e.date <= endDate);
  }, [expenses, expensePeriod, expenseDate, expenseMonth]);

  const totalExpenseFiltered = useMemo(
    () => filteredExpenses.filter((e) => getExpenseMeta(e.type).direction === "out").reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses],
  );

  const salesChart = useMemo((): ChartPoint[] => {
    // Hitung semua penjualan per tanggal terlebih dahulu
    const salesByDate = new Map<string, { revenue: number; count: number }>();
    soldHats.forEach((hat) => {
      if (!hat.soldAt) return;
      const current = salesByDate.get(hat.soldAt) || { revenue: 0, count: 0 };
      salesByDate.set(hat.soldAt, { revenue: current.revenue + (hat.soldPrice || 0), count: current.count + 1 });
    });

    if (chartPeriod === "daily") {
      // Harian: setiap jam (0-23) untuk hari yang dipilih
      // Karena soldAt hanya simpan tanggal (tanpa jam), kita tampilkan per item dalam hari itu
      const dayHats = soldHats.filter((h) => h.soldAt === chartDate);
      if (!dayHats.length) return [];
      // Kelompokkan per slot 3 jam: 00-03, 03-06, ... tapi karena sold_at tanpa jam
      // tampilkan total harian dalam 1 titik saja + breakdown item
      const total = dayHats.reduce((s, h) => s + (h.soldPrice || 0), 0);
      return [{ label: chartDate, value: total, helper: `${dayHats.length} item terjual`, fullDate: formatDisplayDate(chartDate) }];
    }

    if (chartPeriod === "weekly") {
      // Mingguan: 7 hari terakhir dari tanggal acuan
      const anchor = parseDateInputValue(chartDate);
      const day = anchor.getDay() || 7;
      const monday = new Date(anchor); monday.setDate(anchor.getDate() - day + 1);
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(monday); d.setDate(monday.getDate() + i);
        const key = toDateInputValue(d);
        const val = salesByDate.get(key) || { revenue: 0, count: 0 };
        const dayNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
        return {
          label: dayNames[d.getDay()] ?? key.slice(8),
          value: val.revenue,
          helper: val.count ? `${val.count} item` : "0 item",
          fullDate: formatDisplayDate(key),
        };
      });
    }

    if (chartPeriod === "monthly") {
      // Bulanan: per hari dalam bulan yang dipilih
      const [yr, mo] = chartMonth.split("-").map(Number);
      const daysInMonth = new Date(yr, mo, 0).getDate();
      return Array.from({ length: daysInMonth }, (_, i) => {
        const day = i + 1;
        const key = `${chartMonth}-${String(day).padStart(2, "0")}`;
        const val = salesByDate.get(key) || { revenue: 0, count: 0 };
        return {
          label: String(day),
          value: val.revenue,
          helper: val.count ? `${val.count} item` : "0 item",
          fullDate: formatDisplayDate(key),
        };
      });
    }

    // All time: per bulan
    const monthMap = new Map<string, { revenue: number; count: number }>();
    salesByDate.forEach(({ revenue, count }, date) => {
      const monthKey = date.slice(0, 7);
      const cur = monthMap.get(monthKey) || { revenue: 0, count: 0 };
      monthMap.set(monthKey, { revenue: cur.revenue + revenue, count: cur.count + count });
    });
    return Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, val]) => {
        const [yr, mo] = monthKey.split("-").map(Number);
        const label = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit" }).format(new Date(yr, mo - 1, 1));
        return { label, value: val.revenue, helper: `${val.count} item`, fullDate: monthKey };
      });
  }, [soldHats, chartPeriod, chartDate, chartMonth]);
  const platformChart = useMemo(() => {
    const salesByPlatform = new Map<string, { revenue: number; count: number }>();

    soldHats.forEach((hat) => {
      const key = hat.platform || "Lainnya";
      const current = salesByPlatform.get(key) || { revenue: 0, count: 0 };
      salesByPlatform.set(key, {
        revenue: current.revenue + (hat.soldPrice || 0),
        count: current.count + 1,
      });
    });

    return Array.from(salesByPlatform.entries())
      .sort(([, valueA], [, valueB]) => valueB.revenue - valueA.revenue)
      .map(([platformName, value]) => ({
        label: platformName,
        value: value.revenue,
        helper: `${value.count} transaksi`,
      }));
  }, [soldHats]);
  const stockGridClass =
    stockView === "list"
      ? "grid gap-3"
      : stockView === "grid2"
        ? "grid grid-cols-2 gap-3"
        : "grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4";

  const loadHats = useCallback(async () => {
    if (!supabase) return;
    setDataLoading(true);

    const token = await getAccessToken(supabase);
    if (!token) {
      setDbMessage("Login Supabase dulu untuk memuat stok.");
      setDataLoading(false);
      return;
    }

    const response = await fetch("/api/hats", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (!response.ok) {
      setDbMessage(`Database error: ${result.error || "Server error"}`);
    } else {
      setHats((result.hats || []).map((row: DbHat) => mapDbHat(row)));
      setDbMessage("Tersambung ke Supabase.");
    }

    setDataLoading(false);
  }, [supabase]);

  const loadUsers = useCallback(async () => {
    if (!supabase) return;

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return;

    const response = await fetch("/api/users", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (!response.ok) {
      setDbMessage(`Gagal load user: ${result.error || "Server error"}`);
      return;
    }

    setUsers((result.users || []).map((row: ApiManagedUser) => mapApiManagedUser(row)));
  }, [supabase]);

  const loadExpenses = useCallback(async () => {
    if (!supabase) return;

    const token = await getAccessToken(supabase);
    if (!token) return;

    const response = await fetch("/api/expenses", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (!response.ok) {
      setDbMessage(`Gagal memuat pengeluaran: ${result.error || "Server error"}`);
      return;
    }
    setExpenses((result.expenses || []).map((row: DbExpense) => mapDbExpense(row)));
  }, [supabase]);

  const refreshData = useCallback(async () => {
    if (!supabase) return;
    setDataLoading(true);
    await Promise.all([loadHats(), loadUsers(), loadExpenses()]);
    setDataLoading(false);
  }, [loadHats, loadUsers, loadExpenses, supabase]);

  async function handleAuth() {
    setMessage("");
    setLoading(true);

    if (!supabase) {
      window.localStorage.setItem("archana-caps-demo-user", email);
      setCurrentUser(email);
      setCanManageReportActions(true);
      setDbMessage("Mode demo lokal. Data belum tersimpan ke database.");
      setLoading(false);
      return;
    }

    const inputTrimmed = email.trim();
    const isEmail = inputTrimmed.includes("@");

    // Login pakai email — langsung tanpa lookup apapun
    if (isEmail) {
      const result = await supabase.auth.signInWithPassword({ email: inputTrimmed, password });
      if (result.error) {
        setMessage(getAuthErrorMessage(result.error.message));
      } else if (result.data.user?.app_metadata?.status === "INACTIVE") {
        await supabase.auth.signOut();
        setMessage("User ini sedang nonaktif. Hubungi admin toko.");
      } else {
        const displayName =
          result.data.user?.user_metadata?.name ||
          result.data.user?.user_metadata?.username ||
          result.data.user?.email ||
          inputTrimmed;
        setCurrentUser(displayName);
        setCanManageUserMenu(canManageUsers(result.data.user));
        setCanManageReportActions(canManageReports(result.data.user));
        if (!canManageUsers(result.data.user)) setActiveView("dashboard");
        setDbMessage("Login berhasil.");
      }
      setLoading(false);
      return;
    }

    // Login pakai username — cari email via API
    let loginEmail: string | null = null;
    try {
      const resp = await fetch("/api/username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: inputTrimmed }),
      });
      if (resp.ok) {
        const data = await resp.json();
        loginEmail = data.email || null;
      }
    } catch {
      // ignore network error, fallback ke email internal
    }

    // Fallback: coba email internal kalau API tidak bisa diakses
    if (!loginEmail) {
      const slug = inputTrimmed.toLowerCase().replace(/[^a-z0-9._-]/g, "");
      loginEmail = `${slug}${USERNAME_EMAIL_SUFFIX}`;
    }

    const result = await supabase.auth.signInWithPassword({ email: loginEmail, password });
    if (result.error) {
      setMessage("Username atau password salah.");
    } else if (result.data.user?.app_metadata?.status === "INACTIVE") {
      await supabase.auth.signOut();
      setMessage("User ini sedang nonaktif. Hubungi admin toko.");
    } else {
      const displayName =
        result.data.user?.user_metadata?.name ||
        result.data.user?.user_metadata?.username ||
        result.data.user?.email ||
        inputTrimmed;
      setCurrentUser(displayName);
      setCanManageUserMenu(canManageUsers(result.data.user));
      setCanManageReportActions(canManageReports(result.data.user));
      if (!canManageUsers(result.data.user)) setActiveView("dashboard");
      setDbMessage("Login berhasil.");
    }

    setLoading(false);
  }

  async function logout() {
    if (supabase) await supabase.auth.signOut();
    window.localStorage.removeItem("archana-caps-demo-user");
    setCurrentUser(null);
    setCanManageUserMenu(false);
    setCanManageReportActions(false);
    setHats(initialHats);
    setUsers(initialUsers);
    setActiveView("dashboard");
    setLogoutConfirmOpen(false);
  }

  useEffect(() => {
    if (!supabase) {
      const demoUser = window.localStorage.getItem("archana-caps-demo-user");
      if (demoUser) {
        queueMicrotask(() => {
          setCurrentUser(demoUser);
          setCanManageReportActions(true);
        });
      }
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user.app_metadata?.status === "INACTIVE") {
        void supabase.auth.signOut();
        setMessage("User ini sedang nonaktif. Hubungi admin toko.");
        return;
      }
      setCurrentUser(data.session?.user.email || null);
      setCanManageUserMenu(canManageUsers(data.session?.user));
      setCanManageReportActions(canManageReports(data.session?.user));
      if (!canManageUsers(data.session?.user)) setActiveView("dashboard");
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        // Logout — reset semua state
        setCurrentUser(null);
        setCanManageUserMenu(false);
        setCanManageReportActions(false);
        return;
      }
      if (session.user.app_metadata?.status === "INACTIVE") {
        void supabase.auth.signOut();
        setCurrentUser(null);
        setCanManageUserMenu(false);
        setCanManageReportActions(false);
        setMessage("User ini sedang nonaktif. Hubungi admin toko.");
        return;
      }
      const displayName =
        session.user.user_metadata?.name ||
        session.user.user_metadata?.username ||
        session.user.email ||
        "";
      setCurrentUser(displayName || null);
      setCanManageUserMenu(canManageUsers(session.user));
      setCanManageReportActions(canManageReports(session.user));
      if (!canManageUsers(session.user)) setActiveView("dashboard");
    });

    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!currentUser || !supabase) return;
    queueMicrotask(() => void refreshData());
  }, [currentUser, refreshData, supabase]);

  useEffect(() => {
    const video = liveVideoRef.current;
    const stream = cameraStreamRef.current;

    if (!cameraOpen || !video || !stream) return;

    video.srcObject = stream;
    const handleReady = () => setCameraReady(true);
    video.addEventListener("loadedmetadata", handleReady);
    video.addEventListener("canplay", handleReady);
    video.play().catch((error) => {
      const message = error instanceof Error ? error.message : "Preview kamera gagal diputar.";
      setCameraError(`Preview kamera gagal diputar: ${message}`);
    });

    return () => {
      video.removeEventListener("loadedmetadata", handleReady);
      video.removeEventListener("canplay", handleReady);
      video.srcObject = null;
    };
  }, [cameraOpen]);

  useEffect(() => {
    return () => stopRealtimeCamera();
  }, []);

  function updateForm(key: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateEditForm(key: keyof FormState, value: string) {
    setEditForm((current) => ({ ...current, [key]: value }));
  }

  function updateReportForm(key: keyof ReportFormState, value: string) {
    setReportForm((current) => ({ ...current, [key]: value }));
  }

  function updateUserForm(key: keyof UserFormState, value: string) {
    setUserForm((current) => ({ ...current, [key]: value }));
  }

  function updateExpenseForm(key: keyof ExpenseFormState, value: string) {
    setExpenseForm((current) => ({ ...current, [key]: value }));
  }

  async function addExpense() {
    if (!expenseForm.label.trim() || !expenseForm.amount) return;

    const payload = {
      label: expenseForm.label.trim(),
      amount: Number(expenseForm.amount),
      type: expenseForm.type,
      expense_date: toDateInputValue(new Date()),
    };

    if (supabase) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum mencatat pengeluaran.");
        return;
      }

      const response = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal simpan pengeluaran: ${result.error || "Server error"}`);
        return;
      }

      setExpenses((current) => [mapDbExpense(result.expense as DbExpense), ...current]);
    } else {
      const newExpense: Expense = {
        id: makeLocalId(),
        label: payload.label,
        amount: payload.amount,
        type: payload.type as Expense["type"],
        date: payload.expense_date,
      };
      setExpenses((current) => [newExpense, ...current]);
    }

    setExpenseForm(emptyExpenseForm);
    setDbMessage(`Pengeluaran "${payload.label}" tercatat.`);
  }

  async function deleteExpense(id: string) {
    if (supabase && !id.startsWith("local-")) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum menghapus pengeluaran.");
        return;
      }

      const response = await fetch("/api/expenses", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal hapus pengeluaran: ${result.error || "Server error"}`);
        return;
      }
    }

    setExpenses((current) => current.filter((e) => e.id !== id));
    setDbMessage("Pengeluaran dihapus.");
  }

  function saveConfig() {
    const putar = Number(configForm.putar) || 0;
    const owner = Number(configForm.owner) || 0;
    const tabungan = Number(configForm.tabungan) || 0;
    const total = putar + owner + tabungan;

    if (total !== 100) {
      setDbMessage(`Total persentase alokasi harus 100%. Sekarang: ${total}%`);
      return;
    }

    const newConfig: FinanceConfig = {
      persenPutarModal: putar,
      persenOwner: owner,
      persenTabungan: tabungan,
    };

    const newEntry: FinanceConfigEntry = {
      ...newConfig,
      berlakuMulai: toDateInputValue(new Date()),
    };

    const updatedHistory = [...configHistory, newEntry];
    setConfigHistory(updatedHistory);
    saveFinanceConfigHistory(updatedHistory);
    setFinanceConfig(newConfig);
    setDbMessage(`Pengaturan keuangan disimpan. Berlaku mulai hari ini (${formatDisplayDate(newEntry.berlakuMulai)}). Transaksi sebelumnya tidak terpengaruh.`);
  }

  function resetConfig() {
    setFinanceConfig(DEFAULT_FINANCE_CONFIG);
    setConfigForm({
      putar: String(DEFAULT_FINANCE_CONFIG.persenPutarModal),
      owner: String(DEFAULT_FINANCE_CONFIG.persenOwner),
      tabungan: String(DEFAULT_FINANCE_CONFIG.persenTabungan),
    });
    // Reset = tambah entry baru dengan default, bukan hapus history
    const newEntry: FinanceConfigEntry = {
      ...DEFAULT_FINANCE_CONFIG,
      berlakuMulai: toDateInputValue(new Date()),
    };
    const updatedHistory = [...configHistory, newEntry];
    setConfigHistory(updatedHistory);
    saveFinanceConfigHistory(updatedHistory);
    setDbMessage("Pengaturan keuangan direset ke default. Berlaku mulai hari ini.");
  }

  function setTargetImage(value: string) {
    if (imageTarget === "edit") {
      updateEditForm("image", value);
      return;
    }

    updateForm("image", value);
  }

  async function uploadImageBlob(blob: Blob): Promise<string> {
    if (!supabase) throw new Error("Supabase belum dikonfigurasi.");
    const token = await getAccessToken(supabase);
    if (!token) throw new Error("Login dulu sebelum upload foto.");

    const formData = new FormData();
    formData.append("file", blob, "image.webp");

    const response = await fetch("/api/hats/image", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || "Gagal upload foto.");
    }

    const { url } = await response.json();
    return url;
  }

  async function handleImageFile(file: File | undefined, target: ImageTarget = imageTarget) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setDbMessage("File harus berupa gambar.");
      return;
    }

    setUploadingImage(true);
    try {
      const blob = await resizeImageFile(file);
      const url = await uploadImageBlob(blob);
      if (target === "edit") {
        updateEditForm("image", url);
      } else {
        updateForm("image", url);
      }
      setDbMessage("Foto berhasil diupload.");
    } catch (error) {
      setDbMessage(error instanceof Error ? error.message : "Gagal upload foto.");
    } finally {
      setUploadingImage(false);
    }
  }

  function clearFormImage(target: ImageTarget = "add") {
    if (target === "edit") {
      updateEditForm("image", "");
    } else {
      updateForm("image", "");
    }

    if (galleryInputRef.current) galleryInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (editGalleryInputRef.current) editGalleryInputRef.current.value = "";
    if (editCameraInputRef.current) editCameraInputRef.current.value = "";
  }

  function stopRealtimeCamera() {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    setCameraReady(false);
  }

  function closeRealtimeCamera() {
    stopRealtimeCamera();
    setCameraOpen(false);
    setCameraError("");
  }

  async function openRealtimeCamera(target: ImageTarget = "add") {
    setCameraError("");
    setCameraReady(false);
    setImageTarget(target);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Browser belum mendukung kamera realtime. Pakai opsi kamera file sebagai fallback.");
      (target === "edit" ? editCameraInputRef.current : cameraInputRef.current)?.click();
      return;
    }

    if (!window.isSecureContext) {
      setCameraError("Kamera realtime butuh HTTPS atau localhost. Jika dibuka dari IP http://172.24.0.1, browser biasanya memblokir kamera.");
      (target === "edit" ? editCameraInputRef.current : cameraInputRef.current)?.click();
      return;
    }

    try {
      stopRealtimeCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });

      cameraStreamRef.current = stream;
      setCameraOpen(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Kamera tidak bisa dibuka.";
      setCameraError(`Kamera tidak bisa dibuka: ${message}`);
      (target === "edit" ? editCameraInputRef.current : cameraInputRef.current)?.click();
    }
  }

  async function captureRealtimePhoto() {
    const video = liveVideoRef.current;

    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError("Preview kamera belum siap. Coba tunggu sebentar lalu ambil foto lagi.");
      return;
    }

    const canvas = document.createElement("canvas");
    const maxSize = 900;
    const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Browser tidak bisa mengambil foto dari kamera.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    closeRealtimeCamera();

    setUploadingImage(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Gagal memproses foto."))),
          "image/webp",
          0.82,
        );
      });
      const url = await uploadImageBlob(blob);
      setTargetImage(url);
      setDbMessage("Foto berhasil diupload.");
    } catch (error) {
      setDbMessage(error instanceof Error ? error.message : "Gagal upload foto.");
    } finally {
      setUploadingImage(false);
    }
  }

  function makeHat(item: BulkItem, index: number, image: string | null = null): Hat {
    return {
      id: makeLocalId(),
      code: `HT${String(hats.length + index + 1).padStart(4, "0")}`,
      name: item.name,
      costPrice: item.costPrice,
      stockQuantity: item.stockQuantity,
      status: "AVAILABLE",
      soldPrice: null,
      platform: "",
      boughtAt: toDateInputValue(new Date()),
      soldAt: null,
      image,
      inventoryHatId: null,
      createdAt: new Date().toISOString(),
    };
  }

  async function addHats(items: BulkItem[], image: string | null = null, images: string[] = []) {
    if (!items.length) return false;
    // If images array is provided, map each item to corresponding image
    const newHats = items.map((item, index) => {
      const itemImage = images.length > 0 ? (images[index] || null) : image;
      return makeHat(item, index, itemImage);
    });

    if (supabase) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum menyimpan item.");
        return false;
      }

      const rows = newHats.map((hat) => ({
        code: hat.code,
        name: hat.name,
        cost_price: hat.costPrice,
        stock_quantity: hat.stockQuantity,
        status: hat.status,
        sold_price: hat.soldPrice,
        platform: hat.platform,
        bought_at: hat.boughtAt,
        sold_at: hat.soldAt,
        image_url: hat.image,
      }));

      const response = await fetch("/api/hats", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rows }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal simpan: ${result.error || "Server error"}`);
        return false;
      }

      setHats((current) => [...(result.hats || []).map((row: DbHat) => mapDbHat(row)), ...current]);
      setDbMessage(`${newHats.length} item tersimpan ke Supabase.`);
    } else {
      setHats((current) => [...newHats, ...current]);
    }

    return true;
  }

  async function addHat() {
    if (!form.name.trim() || !form.costPrice) return;

    setSavingAction("single");
    const saved = await addHats(
      [
        {
          name: form.name.trim(),
          costPrice: Number(form.costPrice),
          stockQuantity: form.stockQuantity ? Number(form.stockQuantity) : 1,
        },
      ],
      form.image.trim() || null
    );
    setSavingAction(null);
    if (!saved) return;

    setForm(emptyForm);
    setActiveView("stock");
  }

  async function addBulkHats() {
    if (!bulkItems.length) return;

    setSavingAction("bulk");
    const saved = await addHats(bulkItems, null, bulkImages);
    setSavingAction(null);
    if (!saved) return;

    setBulkText("");
    setBulkImages([]);
    setActiveView("stock");
  }

  async function handleBulkImageFiles(files: FileList | null) {
    if (!files || files.length === 0) return;

    const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length === 0) {
      setDbMessage("Pilih file gambar yang valid.");
      return;
    }

    if (!supabase) {
      setDbMessage("Upload gambar memerlukan konfigurasi Supabase.");
      return;
    }

    setUploadingBulkImages(true);
    const uploadedUrls: string[] = [];

    try {
      for (const file of imageFiles) {
        const blob = await resizeImageFile(file);
        const url = await uploadImageBlob(blob);
        uploadedUrls.push(url);
      }
      setBulkImages((current) => [...current, ...uploadedUrls]);
      setDbMessage(`${uploadedUrls.length} gambar berhasil diupload.`);
    } catch (error) {
      setDbMessage(error instanceof Error ? error.message : "Gagal upload beberapa gambar.");
    } finally {
      setUploadingBulkImages(false);
      if (bulkImageInputRef.current) bulkImageInputRef.current.value = "";
    }
  }

  function removeBulkImage(index: number) {
    setBulkImages((current) => current.filter((_, i) => i !== index));
  }

  function clearAllBulkImages() {
    setBulkImages([]);
    if (bulkImageInputRef.current) bulkImageInputRef.current.value = "";
  }

  function printReceipt(hat: Hat) {
    if (!hat.soldPrice || !hat.soldAt) {
      setDbMessage("Nota hanya bisa dicetak untuk item yang sudah SOLD.");
      return;
    }

    const receiptNumber = `INV-${hat.code}-${hat.soldAt.replaceAll("-", "")}-${hat.id.slice(0, 8).toUpperCase()}`;
    const logoUrl = `${window.location.origin}${logoSrc}`;
    const receiptWindow = window.open("", "_blank", "width=420,height=720");

    if (!receiptWindow) {
      setDbMessage("Popup nota diblokir browser. Izinkan popup untuk mencetak nota.");
      return;
    }

    receiptWindow.document.write(`<!doctype html>
<html>
  <head>
    <title>${escapeHtml(receiptNumber)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      @page { size: 80mm auto; margin: 8mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        color: #111827;
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
      }
      .receipt {
        width: 100%;
        max-width: 320px;
        margin: 0 auto;
      }
      .center { text-align: center; }
      .brand {
        font-size: 20px;
        font-weight: 900;
        letter-spacing: 0;
      }
      .logo {
        width: 64px;
        height: 64px;
        border-radius: 12px;
        object-fit: cover;
        margin-bottom: 8px;
      }
      .muted { color: #6b7280; }
      .line {
        border-top: 1px dashed #9ca3af;
        margin: 14px 0;
      }
      .row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        margin: 8px 0;
      }
      .label { color: #6b7280; }
      .value {
        text-align: right;
        font-weight: 700;
      }
      .item-name {
        margin-top: 8px;
        font-size: 15px;
        font-weight: 800;
      }
      .total {
        font-size: 18px;
        font-weight: 900;
      }
      .note {
        margin-top: 18px;
        text-align: center;
        line-height: 1.5;
      }
      .screen-actions {
        display: flex;
        gap: 8px;
        margin: 18px auto 0;
        max-width: 320px;
      }
      button {
        flex: 1;
        height: 40px;
        border: 0;
        border-radius: 8px;
        background: #020617;
        color: white;
        font-weight: 800;
        cursor: pointer;
      }
      @media print {
        .screen-actions { display: none; }
      }
    </style>
  </head>
  <body>
    <main class="receipt">
      <div class="center">
        <img class="logo" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(storeName)}" />
        <div class="brand">${escapeHtml(storeName)}</div>
        <div class="muted">Nota penjualan ${storeName}</div>
      </div>

      <div class="line"></div>

      <div class="row">
        <span class="label">No Nota</span>
        <span class="value">${escapeHtml(receiptNumber)}</span>
      </div>
      <div class="row">
        <span class="label">Tanggal</span>
        <span class="value">${escapeHtml(hat.soldAt)}</span>
      </div>
      <div class="row">
        <span class="label">Platform</span>
        <span class="value">${escapeHtml(hat.platform || "-")}</span>
      </div>

      <div class="line"></div>

      <div class="muted">Item</div>
      <div class="item-name">${escapeHtml(hat.name)}</div>
      <div class="row">
        <span class="label">Kode</span>
        <span class="value">${escapeHtml(hat.code)}</span>
      </div>

      <div class="line"></div>

      <div class="row total">
        <span>Total</span>
        <span>${formatRupiah(hat.soldPrice)}</span>
      </div>

      <div class="line"></div>

      <p class="note muted">Terima kasih sudah belanja.<br />Simpan nota ini sebagai bukti transaksi.</p>
    </main>
    <div class="screen-actions">
      <button onclick="window.print()">Cetak / Save PDF</button>
      <button onclick="window.close()">Tutup</button>
    </div>
    <script>
      window.addEventListener("load", () => setTimeout(() => window.print(), 250));
    </script>
  </body>
</html>`);
    receiptWindow.document.close();
  }

  async function markAsSold(shouldPrintReceipt = false) {
    if (!soldModal || !soldPrice || soldModal.stockQuantity < 1) return;
    setSavingAction(shouldPrintReceipt ? "sold-print" : "sold");

    const saleDetails = {
      sold_price: Number(soldPrice),
      platform,
      sold_at: toDateInputValue(new Date()),
    };

    let inventoryHat: Hat = { ...soldModal, stockQuantity: soldModal.stockQuantity - 1 };
    let soldHat: Hat = {
      ...soldModal,
      id: makeLocalId(),
      stockQuantity: 0,
      status: "SOLD",
      soldPrice: saleDetails.sold_price,
      platform: saleDetails.platform,
      soldAt: saleDetails.sold_at,
      inventoryHatId: soldModal.id,
      createdAt: new Date().toISOString(),
    };

    if (supabase) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum update sold.");
        setSavingAction(null);
        return;
      }

      const response = await fetch("/api/hats", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: soldModal.id, action: "SELL", sale: saleDetails }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal update sold: ${result.error || "Server error"}`);
        setSavingAction(null);
        return;
      }

      inventoryHat = mapDbHat(result.inventoryHat as DbHat);
      soldHat = mapDbHat(result.sale as DbHat);
      setDbMessage(`Penjualan tersimpan. Sisa stok ${inventoryHat.stockQuantity}.`);
    } else {
      setDbMessage(`Penjualan tersimpan. Sisa stok ${inventoryHat.stockQuantity}.`);
    }

    setHats((current) => [soldHat, ...current.map((hat) => (hat.id === soldModal.id ? inventoryHat : hat))]);
    setSoldModal(null);
    setSoldPrice("");
    setPlatform("Shopee");
    setSavingAction(null);

    if (shouldPrintReceipt) {
      printReceipt(soldHat);
    }
  }

  async function deleteHat(hat: Hat) {
    const confirmed = window.confirm(`Hapus ${hat.code} - ${hat.name} dari stok?`);
    if (!confirmed) return;

    setDeletingId(hat.id);

    if (supabase && !hat.id.startsWith("demo-") && !hat.id.startsWith("local-")) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum hapus item.");
        setDeletingId(null);
        return;
      }

      const response = await fetch("/api/hats", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: hat.id }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal hapus item: ${result.error || "Server error"}`);
        setDeletingId(null);
        return;
      }
    }

    setHats((current) => current.filter((item) => item.id !== hat.id));
    setDbMessage(`${hat.code} dihapus dari stok.`);
    setDeletingId(null);
  }

  function openEditModal(hat: Hat) {
    setEditModal(hat);
    setEditForm({
      name: hat.name,
      costPrice: String(hat.costPrice),
      stockQuantity: String(hat.stockQuantity),
      image: hat.image || "",
    });
  }

  async function saveEditedHat() {
    if (!editModal || !editForm.name.trim() || !editForm.costPrice) return;

    setSavingAction("edit");

    const updates = {
      name: editForm.name.trim(),
      cost_price: Number(editForm.costPrice),
      stock_quantity: editForm.stockQuantity ? Number(editForm.stockQuantity) : 1,
      image_url: editForm.image.trim() || null,
    };

    if (supabase && !editModal.id.startsWith("demo-") && !editModal.id.startsWith("local-")) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum edit item.");
        setSavingAction(null);
        return;
      }

      const response = await fetch("/api/hats", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: editModal.id, updates }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal edit item: ${result.error || "Server error"}`);
        setSavingAction(null);
        return;
      }
    }

    const editedHat: Hat = {
      ...editModal,
      name: updates.name,
      costPrice: updates.cost_price,
      stockQuantity: updates.stock_quantity,
      image: updates.image_url,
    };

    setHats((current) => current.map((hat) => (hat.id === editModal.id ? editedHat : hat)));
    setDbMessage(`${editModal.code} berhasil diperbarui.`);
    setEditModal(null);
    setEditForm(emptyForm);
    setSavingAction(null);
  }

  function openReportEditModal(hat: Hat) {
    if (!canManageReportActions) {
      setDbMessage("Hanya Owner yang bisa mengubah laporan SOLD.");
      return;
    }

    setReportEditModal(hat);
    setReportForm({
      soldPrice: String(hat.soldPrice || ""),
      platform: hat.platform || "Shopee",
      soldAt: hat.soldAt || toDateInputValue(new Date()),
    });
  }

  async function saveReportEdit() {
    if (!reportEditModal || !reportForm.soldPrice || !reportForm.soldAt) return;
    if (!canManageReportActions) {
      setDbMessage("Hanya Owner yang bisa mengubah laporan SOLD.");
      return;
    }

    setSavingAction("report-edit");

    const updates = {
      sold_price: Number(reportForm.soldPrice),
      platform: reportForm.platform.trim() || "Lainnya",
      sold_at: reportForm.soldAt,
    };

    if (supabase && !reportEditModal.id.startsWith("demo-") && !reportEditModal.id.startsWith("local-")) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum edit laporan.");
        setSavingAction(null);
        return;
      }

      const response = await fetch("/api/hats", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: reportEditModal.id, updates, requireOwner: true }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal edit laporan: ${result.error || "Server error"}`);
        setSavingAction(null);
        return;
      }
    }

    setHats((current) =>
      current.map((hat) =>
        hat.id === reportEditModal.id
          ? {
              ...hat,
              soldPrice: updates.sold_price,
              platform: updates.platform,
              soldAt: updates.sold_at,
            }
          : hat
      )
    );
    setDbMessage(`Laporan ${reportEditModal.code} berhasil diperbarui.`);
    setReportEditModal(null);
    setReportForm(emptyReportForm);
    setSavingAction(null);
  }

  async function cancelReportSale(hat: Hat) {
    if (!canManageReportActions) {
      setDbMessage("Hanya Owner yang bisa menghapus laporan SOLD.");
      return;
    }

    const confirmed = window.confirm(`Retur ${hat.code} - ${hat.name}? Stok barang akan bertambah 1 dan transaksi ini dihapus dari laporan.`);
    if (!confirmed) return;

    setSavingAction("report-cancel");

    let restoredInventory: Hat | null = null;
    let removedSaleId: string | null = hat.inventoryHatId ? hat.id : null;

    if (supabase && !hat.id.startsWith("demo-") && !hat.id.startsWith("local-")) {
      const token = await getAccessToken(supabase);
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum hapus laporan.");
        setSavingAction(null);
        return;
      }

      const response = await fetch("/api/hats", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: hat.id, action: "RETURN" }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal hapus laporan: ${result.error || "Server error"}`);
        setSavingAction(null);
        return;
      }

      restoredInventory = mapDbHat(result.inventoryHat as DbHat);
      removedSaleId = result.removedSaleId ? String(result.removedSaleId) : null;
    } else if (hat.inventoryHatId) {
      const source = hats.find((item) => item.id === hat.inventoryHatId && item.status === "AVAILABLE");
      if (!source) {
        setDbMessage("Barang asal transaksi tidak ditemukan.");
        setSavingAction(null);
        return;
      }
      restoredInventory = { ...source, stockQuantity: source.stockQuantity + 1 };
    } else {
      restoredInventory = {
        ...hat,
        status: "AVAILABLE",
        stockQuantity: Math.max(0, hat.stockQuantity) + 1,
        soldPrice: null,
        platform: "",
        soldAt: null,
      };
    }

    setHats((current) => {
      if (!restoredInventory) return current;
      if (removedSaleId) {
        return current
          .filter((item) => item.id !== removedSaleId)
          .map((item) => (item.id === restoredInventory.id ? restoredInventory : item));
      }
      return current.map((item) => (item.id === restoredInventory.id ? restoredInventory : item));
    });
    setDbMessage(`Retur ${hat.code} berhasil. Stok bertambah 1 dan transaksi dihapus dari laporan.`);
    setSavingAction(null);
  }

  function startEditUser(user: ManagedUser) {
    setEditingUserId(user.id);
    const isUsernameEmail = user.email.endsWith(USERNAME_EMAIL_SUFFIX);
    setUserForm({
      name: user.name,
      email: isUsernameEmail ? "" : user.email,
      username: user.username || (isUsernameEmail ? user.email.replace(USERNAME_EMAIL_SUFFIX, "") : ""),
      password: "",
      role: user.role,
      status: user.status,
    });
    setAddUserModalOpen(true);
  }

  function resetUserForm() {
    setEditingUserId(null);
    setUserForm(emptyUserForm);
    setAddUserModalOpen(false);
  }

  async function saveUser() {
    if (!userForm.name.trim() || (!userForm.email.trim() && !userForm.username.trim()) || (!editingUserId && userForm.password.length < 6)) return;
    setSavingAction("user");

    // Resolve email: kalau ada email pakai email, kalau hanya username pakai konversi internal
    const username = userForm.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    const resolvedEmail = userForm.email.trim() || `${username}${USERNAME_EMAIL_SUFFIX}`;

    const userPayload = {
      name: userForm.name.trim(),
      email: resolvedEmail,
      username: username || undefined,
      password: userForm.password,
      role: userForm.role.trim() || "Staff",
      status: userForm.status,
    };

    if (supabase) {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum membuat user.");
        setSavingAction(null);
        return;
      }

      const response = await fetch("/api/users", {
        method: editingUserId ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(editingUserId ? { id: editingUserId, ...userPayload } : userPayload),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal simpan user: ${result.error || "Server error"}`);
        setSavingAction(null);
        return;
      }

      const savedUser = mapApiManagedUser(result.user as ApiManagedUser);
      if (editingUserId) {
        setUsers((current) => current.map((user) => (user.id === editingUserId ? savedUser : user)));
      } else {
        setUsers((current) => [savedUser, ...current]);
      }
    } else if (editingUserId) {
      setUsers((current) =>
        current.map((user) =>
          user.id === editingUserId
            ? { ...user, name: userPayload.name, email: userPayload.email, role: userPayload.role, status: userPayload.status }
            : user
        )
      );
    } else {
      setUsers((current) => [
        {
          id: makeLocalId(),
          authUserId: null,
          name: userPayload.name,
          email: userPayload.email,
          username: username,
          role: userPayload.role,
          status: userPayload.status,
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
    }

    setDbMessage(editingUserId ? "User berhasil diperbarui." : `User "${userForm.name.trim()}" berhasil ditambahkan. ${username ? `Login pakai username: ${username}` : ""}`);
    resetUserForm();
    setSavingAction(null);
  }

  async function deleteUser(user: ManagedUser) {
    const confirmed = window.confirm(`Hapus user ${user.name}?`);
    if (!confirmed) return;

    setDeletingUserId(user.id);

    if (supabase && !user.id.startsWith("demo-") && !user.id.startsWith("local-")) {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setDbMessage("Login Supabase dulu sebelum menghapus user.");
        setDeletingUserId(null);
        return;
      }

      const response = await fetch("/api/users", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: user.id }),
      });
      const result = await response.json();

      if (!response.ok) {
        setDbMessage(`Gagal hapus user: ${result.error || "Server error"}`);
        setDeletingUserId(null);
        return;
      }
    }

    setUsers((current) => current.filter((item) => item.id !== user.id));
    if (editingUserId === user.id) resetUserForm();
    setDbMessage(`${user.name} dihapus dari daftar user.`);
    setDeletingUserId(null);
  }

  function printSalesReport(period: ReportPeriod, rangeOverride?: ReportRange) {
    const range = rangeOverride || getReportRange(period, reportDate, reportMonth);
    const normalizedQuery = reportQuery.trim().toLowerCase();
    const reportHats = soldHats
      .filter((hat) => range.isAll || Boolean(hat.soldAt && hat.soldAt >= range.start && hat.soldAt <= range.end))
      .filter((hat) => !normalizedQuery || `${hat.code} ${hat.name} ${hat.platform}`.toLowerCase().includes(normalizedQuery))
      .sort(compareSalesNewestFirst);
    const revenue = reportHats.reduce((sum, hat) => sum + (hat.soldPrice || 0), 0);
    const cost = reportHats.reduce((sum, hat) => sum + hat.costPrice, 0);
    const profit = revenue - cost;
    const reportExpenses = expenses
      .filter((expense) => range.isAll || (expense.date >= range.start && expense.date <= range.end))
      .filter((expense) => getExpenseMeta(expense.type).direction === "out")
      .sort((a, b) => b.date.localeCompare(a.date));
    const operationalExpense = reportExpenses.filter((expense) => expense.type === "operational").reduce((sum, expense) => sum + expense.amount, 0);
    const ownerDraw = reportExpenses.filter((expense) => expense.type === "owner_draw").reduce((sum, expense) => sum + expense.amount, 0);
    const totalExpense = operationalExpense + ownerDraw;
    const netProfit = profit - operationalExpense;
    const remaining = profit - totalExpense;
    const averageProfit = reportHats.length ? profit / reportHats.length : 0;
    const logoUrl = `${window.location.origin}${logoSrc}`;
    const reportWindow = window.open("", "_blank", "width=980,height=720");

    if (!reportWindow) {
      setDbMessage("Popup laporan diblokir browser. Izinkan popup untuk mencetak PDF.");
      return;
    }

    const rows = reportHats
      .map(
        (hat, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>
            <strong>${escapeHtml(hat.code)}</strong>
            <span>${escapeHtml(hat.name)}</span>
          </td>
          <td>${escapeHtml(formatSaleDateTime(hat))}</td>
          <td>${escapeHtml(hat.platform || "-")}</td>
          <td class="money">${formatRupiah(hat.costPrice)}</td>
          <td class="money">${formatRupiah(hat.soldPrice)}</td>
          <td class="money strong${(hat.soldPrice || 0) - hat.costPrice < 0 ? ' negative' : ''}">${(hat.soldPrice || 0) - hat.costPrice < 0 ? '-' : ''}${formatRupiah(Math.abs((hat.soldPrice || 0) - hat.costPrice))}</td>
        </tr>`
      )
      .join("");
    const expenseRows = reportExpenses
      .map((expense, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(formatDisplayDate(expense.date))}</td>
          <td><strong>${escapeHtml(expense.label)}</strong></td>
          <td>${escapeHtml(getExpenseMeta(expense.type).short)}</td>
          <td class="money negative strong">-${formatRupiah(expense.amount)}</td>
        </tr>`)
      .join("");

    reportWindow.document.write(`<!doctype html>
<html>
  <head>
    <title>${escapeHtml(range.fileName)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      @page { size: A4; margin: 14mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        color: #0f172a;
        background: #f8fafc;
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
      }
      .sheet {
        width: 100%;
        min-height: 100vh;
        margin: 0 auto;
        background: white;
        padding: 24px;
      }
      .letterhead {
        display: grid;
        grid-template-columns: 96px 1fr;
        gap: 18px;
        align-items: center;
        border-bottom: 3px solid #0f172a;
        padding-bottom: 16px;
      }
      .logo {
        width: 88px;
        height: 88px;
        object-fit: contain;
      }
      .store {
        margin: 0;
        font-size: 28px;
        font-weight: 900;
        letter-spacing: 0;
      }
      .tagline {
        margin: 4px 0 0;
        color: #475569;
        font-weight: 700;
      }
      .meta {
        margin-top: 6px;
        color: #64748b;
        line-height: 1.5;
      }
      .title-row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        margin: 22px 0 16px;
      }
      h2 {
        margin: 0;
        font-size: 22px;
      }
      .period {
        margin-top: 4px;
        color: #64748b;
        font-weight: 700;
      }
      .printed {
        color: #64748b;
        font-size: 11px;
        text-align: right;
      }
      .summary {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 10px;
        margin-bottom: 18px;
      }
      .card {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 12px;
      }
      .card span {
        display: block;
        color: #64748b;
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
      }
      .card strong {
        display: block;
        margin-top: 6px;
        font-size: 15px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th {
        background: #0f172a;
        color: white;
        font-size: 10px;
        letter-spacing: 0;
        text-align: left;
        text-transform: uppercase;
      }
      th, td {
        border: 1px solid #e2e8f0;
        padding: 9px 8px;
        vertical-align: top;
      }
      td span {
        display: block;
        margin-top: 3px;
        color: #475569;
        font-weight: 700;
      }
      .money {
        text-align: right;
        white-space: nowrap;
      }
      .strong {
        color: #047857;
        font-weight: 900;
      }
      .negative {
        color: #b91c1c !important;
      }
      .section-title {
        margin: 22px 0 8px;
        font-size: 15px;
      }
      .result {
        border: 2px solid #0f172a;
        background: #f8fafc;
      }
      .empty {
        border: 1px dashed #cbd5e1;
        border-radius: 8px;
        color: #64748b;
        font-weight: 700;
        padding: 24px;
        text-align: center;
      }
      .signatures {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 40px;
        margin-top: 34px;
        page-break-inside: avoid;
      }
      .signature {
        text-align: center;
        color: #475569;
        font-weight: 700;
      }
      .signature-line {
        border-top: 1px solid #94a3b8;
        margin: 56px auto 0;
        max-width: 180px;
        padding-top: 8px;
      }
      .screen-actions {
        display: flex;
        gap: 8px;
        margin: 16px auto;
        max-width: 360px;
      }
      button {
        flex: 1;
        height: 42px;
        border: 0;
        border-radius: 8px;
        background: #020617;
        color: white;
        font-weight: 800;
        cursor: pointer;
      }
      @media print {
        body { background: white; }
        .sheet { min-height: auto; padding: 0; }
        .screen-actions { display: none; }
      }
    </style>
  </head>
  <body>
    <main class="sheet">
      <header class="letterhead">
        <img class="logo" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(storeName)}" />
        <div>
          <h1 class="store">${escapeHtml(storeName)}</h1>
          <p class="tagline">Inventory dan Laporan Penjualan Topi Thrift</p>
          <p class="meta">Rekap penjualan, pengeluaran, profit, dan sisa bersih berdasarkan periode yang sama.</p>
        </div>
      </header>

      <section class="title-row">
        <div>
          <h2>${escapeHtml(range.title)}</h2>
          <div class="period">${escapeHtml(range.subtitle)}</div>
        </div>
        <div class="printed">Dicetak<br />${escapeHtml(new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeStyle: "short" }).format(new Date()))}</div>
      </section>

      <section class="summary">
        <div class="card"><span>Item Terjual</span><strong>${reportHats.length} pcs</strong></div>
        <div class="card"><span>Omzet</span><strong>${formatRupiah(revenue)}</strong></div>
        <div class="card"><span>Modal</span><strong>${formatRupiah(cost)}</strong></div>
        <div class="card"><span>Profit Kotor</span><strong>${formatRupiah(profit)}</strong></div>
      </section>

      ${
        reportHats.length
          ? `<table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Item</th>
                  <th>Tanggal</th>
                  <th>Platform</th>
                  <th>Modal</th>
                  <th>Jual</th>
                  <th>Profit</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>`
          : `<div class="empty">Belum ada item SOLD pada periode laporan ini.</div>`
      }

      <h3 class="section-title">Riwayat Pengeluaran Periode</h3>
      ${reportExpenses.length
        ? `<table>
            <thead><tr><th>No</th><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th>Jumlah</th></tr></thead>
            <tbody>${expenseRows}</tbody>
          </table>`
        : `<div class="empty">Tidak ada pengeluaran pada periode laporan ini.</div>`}

      <h3 class="section-title">Hasil Keuangan Periode</h3>
      <section class="summary">
        <div class="card"><span>Profit Kotor</span><strong>${formatRupiah(profit)}</strong></div>
        <div class="card"><span>Pengeluaran Operasional</span><strong>-${formatRupiah(operationalExpense)}</strong></div>
        <div class="card"><span>Profit Bersih</span><strong>${formatRupiah(netProfit)}</strong></div>
        <div class="card"><span>Owner Draw</span><strong>-${formatRupiah(ownerDraw)}</strong></div>
      </section>
      <section class="summary">
        <div class="card"><span>Operasional Manual</span><strong>${formatRupiah(operationalExpense)}</strong></div>
        <div class="card"><span>Owner Draw</span><strong>${formatRupiah(ownerDraw)}</strong></div>
        <div class="card result"><span>Sisa Kas Setelah Owner Draw</span><strong class="${remaining < 0 ? "negative" : "strong"}">${remaining < 0 ? "-" : ""}${formatRupiah(Math.abs(remaining))}</strong></div>
        <div class="card"><span>Margin Bersih</span><strong>${revenue ? ((netProfit / revenue) * 100).toFixed(1) : "0.0"}%</strong></div>
      </section>

      <section class="summary" style="margin-top: 18px;">
        <div class="card"><span>Avg Profit/Item</span><strong>${formatRupiah(averageProfit)}</strong></div>
        <div class="card"><span>Total Pengeluaran</span><strong>${formatRupiah(totalExpense)}</strong></div>
        <div class="card"><span>Periode Mulai</span><strong>${escapeHtml(range.isAll ? "-" : formatDisplayDate(range.start))}</strong></div>
        <div class="card"><span>Periode Akhir</span><strong>${escapeHtml(range.isAll ? "-" : formatDisplayDate(range.end))}</strong></div>
      </section>

      <section class="signatures">
        <div class="signature">
          Dibuat oleh
          <div class="signature-line">Admin</div>
        </div>
        <div class="signature">
          Mengetahui
          <div class="signature-line">Owner</div>
        </div>
      </section>
    </main>
    <div class="screen-actions">
      <button onclick="window.print()">Cetak / Save PDF</button>
      <button onclick="window.close()">Tutup</button>
    </div>
    <script>
      window.addEventListener("load", () => setTimeout(() => window.print(), 300));
    </script>
  </body>
</html>`);
    reportWindow.document.close();
  }

  if (!mounted) {
    return <main className="min-h-screen bg-slate-100" />;
  }

  if (!currentUser) {
    return (
      <LoginScreen
        email={email}
        password={password}
        loading={loading}
        message={message}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onSubmit={handleAuth}
      />
    );
  }

  const navItems: Array<{ key: ViewKey; label: string; icon: LucideIcon }> = [
    { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { key: "add", label: "Topi Masuk", icon: PackagePlus },
    { key: "stock", label: "Stok", icon: Boxes },
    { key: "marketplace", label: "Marketplace", icon: Tag },
    { key: "approvals", label: "Approvals", icon: ShieldCheck },
    { key: "ai", label: "AI Office", icon: Bot },
    { key: "finance", label: "Keuangan", icon: Landmark },
    ...(canManageUserMenu ? [{ key: "users" as ViewKey, label: "User", icon: Users }] : []),
    { key: "reports", label: "Laporan", icon: BarChart3 },
    { key: "config", label: "Pengaturan", icon: Settings },
  ];

  function changeView(view: ViewKey) {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleDarkMode() {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem("archana-dark-mode", String(next));
      return next;
    });
  }

  return (
    <div className={`${darkMode ? "dark" : ""} min-h-screen bg-slate-100 text-slate-950 transition-colors duration-300`}>
      <header
        className={`fixed inset-x-0 top-0 z-40 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur transition-transform duration-300 lg:hidden ${
          mobileNavVisible ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div className="grid gap-2 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Image src={logoSrc} alt={storeName} width={120} height={84} className="h-10 w-auto shrink-0 object-contain" priority />
              <div className="min-w-0">
                <p className="text-sm font-black text-slate-950">{storeName}</p>
                <p className="truncate text-xs font-medium text-slate-500">{currentUser}</p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={toggleDarkMode}
                title={darkMode ? "Gunakan mode terang" : "Gunakan mode gelap"}
                aria-label={darkMode ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
                aria-pressed={darkMode}
                className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
              >
                {darkMode ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <button
                type="button"
                onClick={refreshData}
                disabled={!supabase || dataLoading}
                title="Refresh"
                aria-label="Refresh data"
                className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50"
              >
                <RefreshCw size={17} />
              </button>
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
                title="Logout"
                aria-label="Logout"
                className="grid h-10 w-10 place-items-center rounded-lg bg-slate-950 text-white transition hover:bg-slate-800"
              >
                <LogOut size={17} />
              </button>
            </div>
          </div>

          <nav className="grid auto-cols-fr grid-flow-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => changeView(item.key)}
                  title={item.label}
                  aria-label={item.label}
                  className={`grid h-11 place-items-center rounded-lg transition ${
                    activeView === item.key ? "bg-slate-950 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-950"
                  }`}
                >
                  <Icon size={19} />
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-7xl gap-4 p-3 pt-28 sm:p-4 sm:pt-28 md:gap-5 md:p-6 md:pt-28 lg:grid-cols-[260px_minmax(0,1fr)] lg:pt-6">
        <aside className="hidden h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-6 lg:block">
          <div className="grid gap-3 border-b border-slate-100 pb-4">
            <Image src={logoSrc} alt={storeName} width={220} height={160} className="h-auto w-36 object-contain" priority />
            <p className="truncate text-xs font-medium text-slate-500">{currentUser}</p>
          </div>

          <nav className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5 lg:grid-cols-1">
            {navItems.map((item) => (
              <SidebarItem
                key={item.key}
                icon={item.icon}
                label={item.label}
                active={activeView === item.key}
                onClick={() => changeView(item.key)}
              />
            ))}
          </nav>

          <div className="mt-4 rounded-xl border border-cyan-100 bg-cyan-50 p-4 text-cyan-950">
            <div className="flex items-start gap-2">
              <Database className="mt-0.5 shrink-0" size={16} />
              <div>
                <p className="text-sm font-bold">{isSupabaseConfigured ? "Database" : "Demo"}</p>
                <p className="mt-1 text-xs leading-5 text-cyan-800">{dbMessage}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-2">
            <Button variant="secondary" onClick={toggleDarkMode} aria-pressed={darkMode}>
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
              {darkMode ? "Mode Terang" : "Mode Gelap"}
            </Button>
            <Button variant="secondary" onClick={refreshData} disabled={!supabase || dataLoading}>
              <RefreshCw size={16} />
              {dataLoading ? "Loading..." : "Refresh"}
            </Button>
            <Button variant="ghost" onClick={() => setLogoutConfirmOpen(true)}>
              <LogOut size={16} />
              Logout
            </Button>
          </div>
        </aside>

        <main className="min-w-0 space-y-5">
          {(activeView === "dashboard" || activeView === "reports") && (
            <>
              <motion.section
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="overflow-hidden rounded-2xl bg-slate-950 text-white shadow-sm"
              >
                <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_220px] md:p-7">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-red-300">{storeName} Dashboard</p>
                    <h1 className="mt-2 max-w-2xl text-3xl font-black leading-tight text-white md:text-4xl">
                      Pantau stok, omzet, dan performa penjualan toko.
                    </h1>
                    <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
                      Ringkasan ini membantu membaca barang available, item sold, omzet, profit, dan channel penjualan.
                    </p>
                  </div>
                  <div className="grid content-end gap-3 rounded-xl bg-white/10 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">Nilai stok</p>
                    <p className="text-2xl font-black">{formatRupiah(stats.stockValue)}</p>
                    <Button variant="secondary" onClick={() => printSalesReport("monthly")} className="w-full border-white/15 bg-white text-slate-950 hover:bg-slate-100">
                      <Printer size={17} />
                      Cetak PDF Bulanan
                    </Button>
                  </div>
                </div>
              </motion.section>

              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard icon={Boxes} label="Stok Available" value={`${stats.available} pcs`} helper="Siap dijual" />
                <MetricCard icon={CheckCircle2} label="Topi Terjual" value={`${stats.sold} pcs`} helper="Semua periode" />
                <MetricCard icon={Wallet} label="Omzet" value={formatRupiah(stats.revenue)} helper="Dari item sold" />
                <MetricCard icon={TrendingUp} label="Profit Kotor" value={formatRupiah(stats.profit)} helper="Jual dikurangi modal" />
              </section>

              <section className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
                <SalesLineChart
                  data={salesChart}
                  period={chartPeriod}
                  onPeriodChange={setChartPeriod}
                  selectedDate={chartDate}
                  onDateChange={setChartDate}
                  selectedMonth={chartMonth}
                  onMonthChange={setChartMonth}
                />
                <PlatformBreakdown data={platformChart} />
              </section>
            </>
          )}

          {activeView === "marketplace" && <MarketplacePanel />}
          {activeView === "approvals" && <ApprovalsPanel />}
          {activeView === "ai" && <AiOfficePanel />}
          {activeView === "add" && (
            <Panel className="p-4 sm:p-5">
              <SectionHeader icon={ImagePlus} title="Catat Topi Masuk" description="Tambahkan satu item atau paste daftar item secara massal." />

              <div className="grid gap-4 lg:grid-cols-2">
                <label className="grid gap-2 text-sm font-semibold text-slate-700">
                  Nama topi
                  <input value={form.name} onChange={(event) => updateForm("name", event.target.value)} placeholder="Nike vintage navy" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">
                  Harga modal
                  <input value={form.costPrice} onChange={(event) => updateForm("costPrice", event.target.value.replace(/[^0-9]/g, ""))} placeholder="45000" inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700 lg:col-span-2">
                  <span>Jumlah stok <span className="font-medium text-slate-400">(opsional)</span></span>
                  <input value={form.stockQuantity} onChange={(event) => updateForm("stockQuantity", event.target.value.replace(/[^0-9]/g, ""))} placeholder="1" inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700 lg:col-span-2">
                  URL foto opsional
                  <input value={form.image} onChange={(event) => updateForm("image", event.target.value)} placeholder="Kosongkan jika belum ada foto" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>
                <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 lg:col-span-2">
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => void handleImageFile(event.target.files?.[0], "add")}
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(event) => void handleImageFile(event.target.files?.[0], "add")}
                  />

                  <div className="grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center">
                    <div className="relative">
                      <Image
                        src={form.image || defaultImage}
                        alt="Preview foto topi"
                        width={240}
                        height={180}
                        className="aspect-[4/3] w-full rounded-lg object-cover sm:w-[120px]"
                        unoptimized={form.image.startsWith("data:")}
                      />
                      {uploadingImage && (
                        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40">
                          <div className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        </div>
                      )}
                    </div>
                    <div className="grid gap-3">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Button variant="secondary" onClick={() => galleryInputRef.current?.click()}>
                          <FolderOpen size={16} />
                          Galeri
                        </Button>
                        <Button variant="secondary" onClick={() => galleryInputRef.current?.click()}>
                          <ImagePlus size={16} />
                          File
                        </Button>
                        <Button variant="secondary" onClick={() => openRealtimeCamera("add")}>
                          <Camera size={16} />
                          Kamera
                        </Button>
                      </div>
                      {cameraError && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">{cameraError}</p>}
                      {form.image && (
                        <Button variant="ghost" onClick={() => clearFormImage("add")} className="h-9 justify-self-start px-3">
                          Hapus foto
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
                <Button onClick={addHat} disabled={savingAction === "single" || !form.name.trim() || !form.costPrice || uploadingImage} className="lg:col-span-2">
                  <PackagePlus size={17} />
                  {uploadingImage ? "Mengupload foto..." : savingAction === "single" ? "Menyimpan..." : "Simpan ke Stok"}
                </Button>
              </div>

              <div className="mt-6 border-t border-slate-100 pt-5">
                <SectionHeader icon={PackagePlus} title="Tambah Massal" description="Paste satu item per baris dengan format nama dan modal." />
                <div className="grid gap-4">
                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Daftar item
                    <textarea
                      value={bulkText}
                      onChange={(event) => setBulkText(event.target.value)}
                      placeholder={"Nike vintage navy, 45000\nNew Era black snapback, 60000\nAdidas red cap - 35000"}
                      rows={5}
                      className="min-h-32 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                    />
                  </label>

                  {/* Upload Multiple Images */}
                  <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-700">Upload Gambar Massal (Opsional)</h4>
                        <p className="mt-1 text-xs leading-5 text-slate-400">
                          Gambar akan diurutkan sesuai list dari atas ke bawah. Item tanpa gambar akan menggunakan foto default.
                        </p>
                      </div>
                      {bulkImages.length > 0 && (
                        <Button variant="ghost" onClick={clearAllBulkImages} className="h-8 shrink-0 px-3 text-xs">
                          Hapus Semua
                        </Button>
                      )}
                    </div>

                    <input
                      ref={bulkImageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(event) => void handleBulkImageFiles(event.target.files)}
                    />

                    <div className="grid gap-3">
                      <Button
                        variant="secondary"
                        onClick={() => bulkImageInputRef.current?.click()}
                        disabled={uploadingBulkImages}
                        className="w-full"
                      >
                        <ImagePlus size={16} />
                        {uploadingBulkImages ? "Mengupload..." : "Pilih Gambar (Multiple)"}
                      </Button>

                      {bulkImages.length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {bulkImages.map((url, index) => (
                            <div key={index} className="group relative overflow-hidden rounded-lg border border-slate-200 bg-white">
                              <Image
                                src={url}
                                alt={`Gambar ${index + 1}`}
                                width={200}
                                height={150}
                                className="aspect-[4/3] w-full object-cover"
                                unoptimized
                              />
                              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/70 to-transparent p-2">
                                <span className="text-xs font-bold text-white">#{index + 1}</span>
                                <button
                                  type="button"
                                  onClick={() => removeBulkImage(index)}
                                  className="grid h-7 w-7 place-items-center rounded-md bg-red-500 text-white transition hover:bg-red-600"
                                  title="Hapus gambar"
                                  aria-label={`Hapus gambar ${index + 1}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {bulkImages.length > 0 && (
                        <p className="text-xs font-medium text-slate-500">
                          {bulkImages.length} gambar terupload. Gambar #{bulkImages.length + 1} dst akan pakai foto default.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-600">
                        {bulkItems.length ? `${bulkItems.length} item siap disimpan · jumlah stok default 1` : "Belum ada baris valid"}
                      </p>
                      {bulkItems.length > 0 && bulkImages.length > 0 && (
                        <p className="mt-1 text-xs font-medium text-slate-400">
                          {Math.min(bulkItems.length, bulkImages.length)} item akan pakai foto upload, {Math.max(0, bulkItems.length - bulkImages.length)} foto default
                        </p>
                      )}
                    </div>
                    <Button onClick={addBulkHats} disabled={!bulkItems.length || savingAction === "bulk"} className="w-full sm:w-auto">
                      <PackagePlus size={17} />
                      {savingAction === "bulk" ? "Menyimpan..." : "Simpan Massal"}
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>
          )}

          {(activeView === "dashboard" || activeView === "stock") && (
            <Panel className="p-4 sm:p-5">
              <SectionHeader
                icon={Boxes}
                title="Stok Available"
                description="Cari item dan tandai sold saat barang laku."
                action={
                  <div className="grid w-full gap-3 md:w-auto md:min-w-[360px]">
                    <div className="relative w-full">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari kode atau nama..." className="h-11 w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm font-medium outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                      <StockViewButton label="Tampilan list" icon={List} active={stockView === "list"} onClick={() => setStockView("list")} />
                      <StockViewButton label="Tampilan 2 grid" icon={Grid2X2} active={stockView === "grid2"} onClick={() => setStockView("grid2")} />
                      <StockViewButton label="Tampilan 4 grid" icon={Grid3X3} active={stockView === "grid4"} onClick={() => setStockView("grid4")} />
                    </div>
                  </div>
                }
              />

              <div className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">Laporan stok dan penjualan</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Unduh data untuk analisis stok cepat keluar, stok mandek, dan penjualan.</p>
                </div>
                <Button variant="secondary" disabled={dataLoading || !hats.length} onClick={() => {
                  const today = new Date().toLocaleDateString("sv-SE");
                  const file = new Blob([createStockReport(hats, today)], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(file);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `laporan-stok-${today}.csv`;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }} className="w-full shrink-0 sm:w-auto">
                  <ArrowDownCircle size={16} /> Unduh Laporan CSV
                </Button>
              </div>

              <div className={stockGridClass}>
                {availableHats.map((hat) => (
                  <article
                    key={hat.id}
                    className={
                      stockView === "list"
                        ? "grid gap-4 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[80px_minmax(0,1fr)_auto] sm:items-center"
                        : "grid min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white"
                    }
                  >
                    <Image
                      src={hat.image || defaultImage}
                      alt={hat.name}
                      width={320}
                      height={220}
                      unoptimized={Boolean(hat.image?.startsWith("data:"))}
                      className={
                        stockView === "list"
                          ? "h-36 w-full rounded-lg object-cover sm:h-20 sm:w-20"
                          : stockView === "grid2"
                            ? "aspect-[4/3] h-auto w-full object-cover"
                            : "aspect-square h-auto w-full object-cover"
                      }
                    />
                    <div className={stockView === "list" ? "min-w-0" : "grid min-w-0 gap-3 p-3"}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className={`${stockView === "list" ? "text-base" : "text-sm"} line-clamp-2 font-bold leading-snug text-slate-950`}>
                            {hat.name}
                          </h3>
                          {stockView === "list" && <StatusBadge status={hat.status} />}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-slate-500">
                          <span className="rounded-full bg-slate-100 px-3 py-1">{hat.code}</span>
                          <span className="rounded-full bg-slate-100 px-3 py-1">Modal: {formatRupiah(hat.costPrice)}</span>
                          <span className="rounded-full bg-cyan-50 px-3 py-1 text-cyan-700">Jumlah stok: {hat.stockQuantity}</span>
                        </div>
                      </div>
                      {stockView !== "list" && <StatusBadge status={hat.status} />}
                    </div>
                    <div className={stockView === "list" ? "grid min-w-[270px] gap-2 sm:grid-cols-3" : "m-3 mt-0 grid grid-cols-3 gap-1.5"}>
                      <Button
                        variant="secondary"
                        onClick={() => openEditModal(hat)}
                        title="Edit item"
                        aria-label={`Edit ${hat.name}`}
                        className={stockView === "list" ? "h-10 w-full px-3" : "h-9 w-full px-2 text-xs"}
                      >
                        <Pencil size={16} />
                        <span className={stockView === "list" ? "" : "sr-only"}>Edit</span>
                      </Button>
                      <Button
                        onClick={() => setSoldModal(hat)}
                        title="Tandai SOLD"
                        aria-label={`Tandai ${hat.name} SOLD`}
                        className={stockView === "list" ? "h-10 w-full px-3" : "h-9 w-full px-2 text-xs"}
                      >
                        <CheckCircle2 size={16} />
                        <span className={stockView === "list" ? "" : "sr-only"}>SOLD</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void deleteHat(hat)}
                        disabled={deletingId === hat.id}
                        title="Hapus item"
                        aria-label={`Hapus ${hat.name}`}
                        className={stockView === "list" ? "h-10 w-full px-3" : "h-9 w-full px-2 text-xs"}
                      >
                        <Trash2 size={16} />
                        <span className={stockView === "list" ? "" : "sr-only"}>{deletingId === hat.id ? "Hapus..." : "Hapus"}</span>
                      </Button>
                    </div>
                  </article>
                ))}

                {!availableHats.length && (
                  <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm font-medium text-slate-500">
                    Tidak ada stok available.
                  </div>
                )}
              </div>
            </Panel>
          )}

          {activeView === "users" && (
            <Panel className="p-4 sm:p-5">
              {/* Header + tombol tambah user */}
              <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <Users size={19} />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-950">Daftar User</h2>
                    <p className="mt-1 text-sm text-slate-500">Kelola akun yang bisa mengakses dashboard toko.</p>
                  </div>
                </div>
                {canManageUserMenu && (
                  <Button onClick={() => { resetUserForm(); setAddUserModalOpen(true); }} className="shrink-0 bg-blue-600 hover:bg-blue-500">
                    <UserPlus size={16} />
                    Tambah User
                  </Button>
                )}
              </div>

              {/* Kartu mobile */}
              <div className="grid gap-3 lg:hidden">
                {users.map((user) => (
                  <article key={user.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate font-black text-slate-950">{user.name}</h3>
                        <div className="mt-1 grid gap-0.5">
                          {user.username && (
                            <p className="flex items-center gap-1.5 text-xs font-bold text-cyan-600">
                              <User size={12} /> @{user.username}
                            </p>
                          )}
                          {!user.email.endsWith(USERNAME_EMAIL_SUFFIX) && (
                            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-slate-400">
                              <Mail size={12} /> {user.email}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-black ${user.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {user.status === "ACTIVE" ? "Aktif" : "Nonaktif"}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
                        <ShieldCheck size={12} /> {user.role}
                      </span>
                      <div className="flex gap-1.5">
                        <Button variant="secondary" onClick={() => setUserDetailModal(user)} className="h-8 px-2.5 text-xs">
                          <User size={13} /> Lihat
                        </Button>
                        {canManageUserMenu && (
                          <>
                            <Button variant="secondary" onClick={() => startEditUser(user)} className="h-8 px-2.5">
                              <Pencil size={13} />
                            </Button>
                            <Button variant="secondary" onClick={() => void deleteUser(user)} disabled={deletingUserId === user.id} className="h-8 px-2.5">
                              <Trash2 size={13} />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
                {!users.length && (
                  <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Belum ada user.</div>
                )}
              </div>

              {/* Tabel desktop */}
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Nama</th>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {users.map((user) => (
                      <tr key={user.id} className="hover:bg-slate-50/50">
                        <td className="px-4 py-3 font-bold text-slate-950">{user.name}</td>
                        <td className="px-4 py-3">
                          {user.username
                            ? <span className="font-bold text-cyan-700">@{user.username}</span>
                            : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {user.email.endsWith(USERNAME_EMAIL_SUFFIX)
                            ? <span className="text-slate-300 italic text-xs">username only</span>
                            : user.email}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-600">{user.role}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-3 py-1 text-xs font-black ${user.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                            {user.status === "ACTIVE" ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-2">
                            <Button variant="secondary" onClick={() => setUserDetailModal(user)} className="h-8 px-3 text-xs">
                              <User size={13} /> Lihat
                            </Button>
                            {canManageUserMenu && (
                              <>
                                <Button variant="secondary" onClick={() => startEditUser(user)} className="h-8 px-3 text-xs">
                                  <Pencil size={13} /> Edit
                                </Button>
                                <Button variant="secondary" onClick={() => void deleteUser(user)} disabled={deletingUserId === user.id} className="h-8 px-3 text-xs">
                                  <Trash2 size={13} /> {deletingUserId === user.id ? "..." : "Hapus"}
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!users.length && (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">Belum ada user.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {(activeView === "dashboard" || activeView === "finance") && (
            <Panel className="p-4 sm:p-5">
              <SectionHeader
                icon={Landmark}
                title="Keuangan"
                description="Ringkasan arus uang bisnis — penjualan, modal, profit, dan status bisnis."
              />

              {/* Finance Cards */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="relative rounded-xl border-2 border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-700">
                      <Boxes size={18} />
                    </div>
                    <p className="text-xs font-bold uppercase text-slate-600">Nilai Stok</p>
                    <FormulaTooltip formula="Σ Harga Modal semua item yang masih AVAILABLE (stok saat ini)" />
                  </div>
                  <p className="mt-3 text-xl font-black text-slate-950">{formatRupiah(stats.stockValue)}</p>
                  <p className="mt-1 text-xs font-medium text-slate-500">{stats.available} item di stok</p>
                </div>

                <div className="relative rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                      <ArrowUpCircle size={18} />
                    </div>
                    <p className="text-xs font-bold uppercase text-slate-600">Total Penjualan</p>
                    <FormulaTooltip formula="Σ Harga Jual semua item SOLD" />
                  </div>
                  <p className="mt-3 text-xl font-black text-slate-950">{formatRupiah(stats.revenue)}</p>
                  <p className="mt-1 text-xs font-medium text-emerald-600">Uang masuk dari {stats.sold} item sold</p>
                </div>

                <div className="relative rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-red-50 text-red-600">
                      <ArrowDownCircle size={18} />
                    </div>
                    <p className="text-xs font-bold uppercase text-slate-600">Modal Terjual</p>
                    <FormulaTooltip formula="Σ Harga Modal item yang sudah SOLD" />
                  </div>
                  <p className="mt-3 text-xl font-black text-slate-950">{formatRupiah(stats.costSold)}</p>
                  <p className="mt-1 text-xs font-medium text-red-600">Modal produk yang sudah laku</p>
                </div>

                <div className="relative rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-50 text-cyan-600">
                      <TrendingUp size={18} />
                    </div>
                    <p className="text-xs font-bold uppercase text-slate-600">Profit Kotor</p>
                    <FormulaTooltip formula="Total Penjualan − Modal Terjual" />
                  </div>
                  <p className="mt-3 text-xl font-black text-slate-950">{formatRupiah(stats.profit)}</p>
                  <p className="mt-1 text-xs font-medium text-cyan-600">Penjualan − Modal</p>
                </div>
              </div>

              {/* Profit Bersih - Standalone card */}
              <div className="mt-3">
                <div className={`relative rounded-xl border-2 p-5 ${stats.profitBersih >= 0 ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                  <div className="flex items-center gap-2">
                    <div className={`grid h-9 w-9 place-items-center rounded-lg ${stats.profitBersih >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                      <Landmark size={18} />
                    </div>
                    <p className={`text-xs font-bold uppercase ${stats.profitBersih >= 0 ? "text-emerald-900" : "text-red-900"}`}>Profit Bersih</p>
                    <FormulaTooltip formula={`Profit Kotor − pengeluaran operasional yang dicatat (${formatRupiah(stats.totalOperational)})`} />
                  </div>
                  <p className={`mt-3 text-3xl font-black ${stats.profitBersih >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                    {formatRupiah(stats.profitBersih)}
                  </p>
                  <p className={`mt-1 text-xs font-medium ${stats.profitBersih >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                    Setelah pengeluaran operasional {formatRupiah(stats.totalOperational)}
                  </p>
                </div>
              </div>

              {/* Status Bisnis */}
              <div className={`mt-4 flex items-center justify-between gap-4 rounded-xl border-2 p-4 ${stats.profitBersih >= 0 ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                <div>
                  <p className={`text-xs font-bold uppercase ${stats.profitBersih >= 0 ? "text-emerald-900" : "text-red-900"}`}>Status Bisnis</p>
                  <p className={`mt-1 text-2xl font-black ${stats.profitBersih >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                    {stats.profitBersih >= 0 ? "UNTUNG" : "RUGI"}
                  </p>
                </div>
                <div className="text-right">
                  <p className={`text-xs font-medium ${stats.profitBersih >= 0 ? "text-emerald-700" : "text-red-700"}`}>Margin bersih</p>
                  <p className={`text-lg font-black ${stats.profitBersih >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                    {stats.revenue ? Math.round((stats.profitBersih / stats.revenue) * 100) : 0}%
                  </p>
                </div>
              </div>

              {/* Posisi Keuangan: kas likuid + persediaan */}
              <div className="mt-5">
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="text-sm font-black uppercase tracking-wide text-slate-500">Posisi Keuangan Bisnis</h3>
                  <FormulaTooltip formula="Kas Likuid = uang yang belum dibelanjakan. Total Aset = Kas Likuid + nilai modal stok AVAILABLE. Restock mengubah kas menjadi stok, jadi mengurangi kas tetapi tidak langsung mengurangi total aset." />
                </div>

                <div className={`rounded-xl border-2 p-5 ${stats.cashBisnis >= 0 ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                  {/* Saldo utama */}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className={`text-xs font-black uppercase ${stats.cashBisnis >= 0 ? "text-emerald-900" : "text-red-900"}`}>Kas Likuid Bisnis Saat Ini</p>
                      <p className={`text-3xl font-black ${stats.cashBisnis >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                        {formatRupiah(stats.cashBisnis)}
                      </p>
                      <p className={`mt-1 text-xs font-semibold ${stats.cashBisnis >= 0 ? "text-emerald-700" : "text-red-700"}`}>Total 3 dompet; belum termasuk nilai stok</p>
                    </div>
                    <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${stats.cashBisnis >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                      <Wallet size={24} />
                    </div>
                  </div>

                  {/* 3 Dompet */}
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className={`rounded-xl border-2 p-3 ${stats.putarModal >= 0 ? "border-cyan-200 bg-cyan-50" : "border-red-200 bg-red-50"}`}>
                      <div className="flex items-center gap-2">
                        <Repeat size={15} className={stats.putarModal >= 0 ? "text-cyan-600" : "text-red-600"} />
                        <p className="text-xs font-black uppercase text-slate-500">Putar Modal</p>
                      </div>
                      <p className={`mt-2 text-lg font-black ${stats.putarModal >= 0 ? "text-cyan-700" : "text-red-700"}`}>{formatRupiah(stats.putarModal)}</p>
                      <p className="mt-1 text-[11px] font-medium text-slate-400">Dana buat restock & operasional</p>
                    </div>
                    <div className={`rounded-xl border-2 p-3 ${stats.ownerBal >= 0 ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                      <div className="flex items-center gap-2">
                        <Wallet size={15} className="text-emerald-600" />
                        <p className="text-xs font-black uppercase text-slate-500">Owner</p>
                      </div>
                      <p className="mt-2 text-lg font-black text-emerald-700">{formatRupiah(stats.ownerBal)}</p>
                      <p className="mt-1 text-[11px] font-medium text-slate-400">Jatah owner yang belum ditarik</p>
                    </div>
                    <div className={`rounded-xl border-2 p-3 ${stats.tabunganBal >= 0 ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"}`}>
                      <div className="flex items-center gap-2">
                        <PiggyBank size={15} className={stats.tabunganBal >= 0 ? "text-amber-600" : "text-red-600"} />
                        <p className="text-xs font-black uppercase text-slate-500">Tabungan</p>
                      </div>
                      <p className={`mt-2 text-lg font-black ${stats.tabunganBal >= 0 ? "text-amber-700" : "text-red-700"}`}>{formatRupiah(stats.tabunganBal)}</p>
                      <p className="mt-1 text-[11px] font-medium text-slate-400">{stats.tabunganBal >= 0 ? "Tabungan darurat bisnis" : "Kepakai nutup kekurangan dana"}</p>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-xs font-bold text-slate-700">Nilai Stok Saat Ini</p>
                      <p className="mt-1 text-lg font-black text-slate-800">{formatRupiah(stats.stockValue)}</p>
                      <p className="mt-1 text-[11px] font-medium text-slate-400">{stats.available} item AVAILABLE</p>
                    </div>
                    <div className="rounded-lg border border-cyan-200 bg-cyan-50 p-3">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-cyan-700">Total Aset Bisnis</p>
                        <FormulaTooltip formula="Kas Likuid + nilai modal stok AVAILABLE" />
                      </div>
                      <p className="mt-1 text-lg font-black text-cyan-800">{formatRupiah(stats.totalAsetBisnis)}</p>
                      <p className="mt-1 text-[11px] font-medium text-cyan-600">Kas + stok, bukan kas yang bisa langsung dipakai</p>
                    </div>
                    <div className="rounded-lg border border-violet-200 bg-violet-50 p-3">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-violet-700">Nilai Bersih dari Modal</p>
                        <FormulaTooltip formula="Modal awal + profit bersih − owner draw. Pengeluaran operasional sudah termasuk di profit bersih." />
                      </div>
                      <p className="mt-1 text-lg font-black text-violet-800">{formatRupiah(stats.nilaiBersihDariModal)}</p>
                      <p className="mt-1 text-[11px] font-medium text-violet-600">Rekonsiliasi terhadap modal awal</p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2.5 text-xs font-medium leading-5 text-cyan-800">
                    Restock bukan uang hilang: pembelian mengubah kas menjadi persediaan. Posisi saat ini adalah <strong>{formatRupiah(stats.cashBisnis)} kas likuid</strong> + <strong>{formatRupiah(stats.stockValue)} stok</strong> = <strong>{formatRupiah(stats.totalAsetBisnis)} total aset</strong>.
                  </div>

                  <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="border-b border-slate-200 px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-black uppercase text-slate-600">Rekonsiliasi Modal Barang</p>
                        <FormulaTooltip formula="Dibeli = Terjual + Tersedia. Nilai modal pembelian = modal barang terjual + nilai modal stok aktif." />
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-xs">
                        <thead className="bg-slate-50 text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-left font-bold">Sumber</th>
                            <th className="px-3 py-2 text-right font-bold">Dibeli</th>
                            <th className="px-3 py-2 text-right font-bold">Terjual</th>
                            <th className="px-3 py-2 text-right font-bold">Tersedia</th>
                            <th className="px-3 py-2 text-right font-bold">Nilai Modal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {[
                            { label: "Modal awal", summary: stats.modalAwalSummary },
                            { label: "Restock", summary: stats.restockSummary },
                          ].map(({ label, summary }) => (
                            <tr key={label}>
                              <td className="px-3 py-2 font-semibold">{label}</td>
                              <td className="px-3 py-2 text-right">{summary.purchased}</td>
                              <td className="px-3 py-2 text-right">{summary.sold}</td>
                              <td className="px-3 py-2 text-right">{summary.available}</td>
                              <td className="px-3 py-2 text-right font-semibold">{formatRupiah(summary.value)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t border-slate-200 bg-slate-50 text-slate-800">
                          <tr>
                            <td className="px-3 py-2 font-black">Total</td>
                            <td className="px-3 py-2 text-right font-black">{stats.totalPurchaseSummary.purchased}</td>
                            <td className="px-3 py-2 text-right font-black">{stats.totalPurchaseSummary.sold}</td>
                            <td className="px-3 py-2 text-right font-black">{stats.totalPurchaseSummary.available}</td>
                            <td className="px-3 py-2 text-right font-black">{formatRupiah(stats.totalPurchaseSummary.value)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    <div className="grid gap-1 border-t border-slate-200 px-3 py-2.5 text-[11px] font-medium text-slate-500 sm:grid-cols-2">
                      <p>{stats.totalPurchaseSummary.purchased} dibeli = {stats.totalPurchaseSummary.sold} terjual + {stats.totalPurchaseSummary.available} tersedia</p>
                      <p className="sm:text-right">{formatRupiah(stats.costSold)} modal terjual + {formatRupiah(stats.stockValue)} stok = {formatRupiah(stats.totalPurchaseSummary.value)}</p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs leading-5 text-violet-800">
                    <p className="font-black uppercase">Persamaan Nilai Bersih</p>
                    <p className="mt-1 font-medium">
                      {formatRupiah(stats.modalAwal)} modal awal + {formatRupiah(stats.profitBersih)} profit bersih − {formatRupiah(stats.totalOwnerDraw)} owner draw = <strong>{formatRupiah(stats.nilaiBersihDariModal)}</strong>
                    </p>
                  </div>

                  {/* Status Kasbon / Talangan Owner */}
                  {(stats.ownerDebt > 0 || stats.ownerCapital > 0) && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {stats.ownerDebt > 0 && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                          <p className="text-xs font-black uppercase text-red-500">Kasbon Owner</p>
                          <p className="mt-1 text-lg font-black text-red-700">{formatRupiah(stats.ownerDebt)}</p>
                          <p className="mt-1 text-[11px] font-medium text-red-500/80">Owner narik lebih dari jatah → owner utang ke bisnis. Otomatis lunas dari jatah profit berikutnya.</p>
                        </div>
                      )}
                      {stats.ownerCapital > 0 && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                          <p className="text-xs font-black uppercase text-emerald-600">Talangan Owner</p>
                          <p className="mt-1 text-lg font-black text-emerald-700">{formatRupiah(stats.ownerCapital)}</p>
                          <p className="mt-1 text-[11px] font-medium text-emerald-600/80">Owner nombok pakai uang pribadi → bisnis utang ke owner. Bisa ditarik balik kapan saja.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Ringkasan masuk vs keluar */}
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                      <p className="text-xs font-bold text-emerald-600">Uang Masuk</p>
                      <p className="mt-1 text-lg font-black text-emerald-700">{formatRupiah(stats.revenue + stats.totalCapitalInjection)}</p>
                      <p className="mt-1 text-xs text-emerald-600/70">{stats.sold} item terjual{stats.totalCapitalInjection > 0 ? " + talangan owner" : ""}</p>
                    </div>
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                      <p className="text-xs font-bold text-red-500">Uang Keluar</p>
                      <p className="mt-1 text-lg font-black text-red-700">{formatRupiah(stats.totalUangKeluar)}</p>
                      <p className="mt-1 text-xs text-red-500/70">Restock + ongkos + pengeluaran</p>
                    </div>
                  </div>

                  {/* Modal awal + catatan defisit */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Landmark size={15} className="text-slate-400" />
                      <span className="text-xs font-semibold text-slate-500">Modal Awal Startup (sumber aset awal)</span>
                    </div>
                    <span className="text-sm font-black text-slate-700">{formatRupiah(stats.modalAwal)}</span>
                  </div>
                  {stats.cashBisnis < 0 && (
                    <p className="mt-2 text-xs leading-5 text-red-600">
                      Cash minus {formatRupiah(Math.abs(stats.cashBisnis))} — artinya pengeluaran (terutama owner draw) sudah memakan habis hasil jualan dan menutup kekurangannya dari modal awal/uang pribadi. Kurangi tarikan atau catat talangan owner kalau kamu nombok.
                    </p>
                  )}

                  {/* Detail pengeluaran */}
                  <details className="mt-3 rounded-lg border border-slate-200 bg-white">
                    <summary className="cursor-pointer px-3 py-2.5 text-xs font-bold text-slate-500 hover:text-slate-700">
                      Lihat rincian uang keluar
                    </summary>
                    <div className="grid gap-1.5 border-t border-slate-100 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-500">Restock barang baru</span>
                        <span className="font-bold text-slate-700">{formatRupiah(stats.sudahDiRestock)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-500">Owner draw</span>
                        <span className="font-bold text-slate-700">{formatRupiah(stats.totalOwnerDraw)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-500">Pengeluaran operasional</span>
                        <span className="font-bold text-slate-700">{formatRupiah(stats.totalOperational)}</span>
                      </div>
                    </div>
                  </details>
                </div>
              </div>

              {/* Expense / Pengeluaran Manual */}
              <div className="mt-5">
                <h3 className="mb-3 text-sm font-black uppercase tracking-wide text-slate-500">Catat Pengeluaran</h3>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px_190px_auto]">
                    <input
                      value={expenseForm.label}
                      onChange={(event) => updateExpenseForm("label", event.target.value)}
                      placeholder="Keterangan (misal: tarik profit, beli plastik)"
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                    />
                    <input
                      value={expenseForm.amount}
                      onChange={(event) => updateExpenseForm("amount", event.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="Jumlah"
                      inputMode="numeric"
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                    />
                    <select
                      value={expenseForm.type}
                      onChange={(event) => updateExpenseForm("type", event.target.value)}
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                    >
                      <optgroup label="Uang keluar">
                        <option value="operational">Pengeluaran Operasional</option>
                        <option value="owner_draw">Owner Draw (tarik owner)</option>
                      </optgroup>
                      <optgroup label="Uang masuk / transfer">
                        <option value="owner_capital">Talangan Owner (nombok)</option>
                        <option value="savings_deposit">Setor Tabungan</option>
                        <option value="savings_withdraw">Tarik Tabungan</option>
                      </optgroup>
                    </select>
                    <Button onClick={() => void addExpense()} disabled={!expenseForm.label.trim() || !expenseForm.amount} className="h-11">
                      + Catat
                    </Button>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    {getExpenseMeta(expenseForm.type).direction === "out"
                      ? "Uang keluar dari dompet Putar Modal / jatah Owner."
                      : getExpenseMeta(expenseForm.type).direction === "in"
                      ? "Uang pribadi owner masuk ke bisnis. Dicatat sebagai Talangan (bisnis berutang ke owner)."
                      : "Transfer internal antara Putar Modal dan Tabungan — total cash bisnis tidak berubah."}
                  </p>
                </div>

                {/* Toggle Riwayat */}
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setExpenseHistoryOpen((v) => !v)}
                    className={`flex h-10 w-full items-center justify-between gap-3 rounded-xl border px-4 text-sm font-bold transition ${
                      expenseHistoryOpen
                        ? "border-slate-300 bg-slate-100 text-slate-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span>{expenseHistoryOpen ? "Sembunyikan" : "Lihat"} Riwayat Pengeluaran ({expenses.length})</span>
                    <ChevronRight size={16} className={`shrink-0 transition ${expenseHistoryOpen ? "rotate-90" : ""}`} />
                  </button>
                </div>

                {expenseHistoryOpen && (
                  <>
                    {/* Filter Pengeluaran */}
                    <div className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="grid grid-cols-4 gap-1 rounded-lg bg-white p-1">
                        {[
                          { key: "all", label: "Semua" },
                          { key: "daily", label: "Harian" },
                          { key: "weekly", label: "Mingguan" },
                          { key: "monthly", label: "Bulanan" },
                        ].map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setExpensePeriod(item.key as ReportPeriod)}
                            className={`h-9 rounded-md text-xs font-black transition ${
                              expensePeriod === item.key ? "bg-slate-950 text-white shadow-sm" : "text-slate-500 hover:bg-slate-100"
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      {expensePeriod !== "all" && (
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          {(expensePeriod === "daily" || expensePeriod === "weekly") && (
                            <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
                              {expensePeriod === "weekly" ? "Tanggal acuan minggu" : "Pilih tanggal"}
                              <input
                                type="date"
                                value={expenseDate}
                                onChange={(event) => setExpenseDate(event.target.value)}
                                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                              />
                            </label>
                          )}
                          {expensePeriod === "monthly" && (
                            <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
                              Pilih bulan
                              <input
                                type="month"
                                value={expenseMonth}
                                onChange={(event) => setExpenseMonth(event.target.value)}
                                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                              />
                            </label>
                          )}
                          <div className="flex items-end">
                            <div className="rounded-lg bg-white px-3 py-2">
                              <p className="text-xs font-bold text-slate-400">Total periode ini</p>
                              <p className="text-sm font-black text-red-600">-{formatRupiah(totalExpenseFiltered)} ({filteredExpenses.length} transaksi)</p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Table Pengeluaran */}
                    {filteredExpenses.length > 0 && (
                      <>
                        {/* Mobile cards */}
                        <div className="mt-3 grid gap-2 lg:hidden">
                          {filteredExpenses.map((expense) => {
                            const meta = getExpenseMeta(expense.type);
                            const styleByDir = {
                              out: { box: "bg-red-50 text-red-600", amount: "text-red-600", sign: "-" },
                              in: { box: "bg-emerald-50 text-emerald-600", amount: "text-emerald-600", sign: "+" },
                              save: { box: "bg-cyan-50 text-cyan-600", amount: "text-cyan-600", sign: "" },
                            }[meta.direction];
                            return (
                            <div key={expense.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                              <div className="flex items-center gap-3">
                                <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${styleByDir.box}`}>
                                  {meta.direction === "out" ? <ArrowDownCircle size={16} /> : meta.direction === "in" ? <ArrowUpCircle size={16} /> : <PiggyBank size={16} />}
                                </div>
                                <div>
                                  <p className="text-sm font-bold text-slate-950">{expense.label}</p>
                                  <p className="text-xs font-medium text-slate-400">
                                    {meta.short} • {formatDisplayDate(expense.date)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <p className={`text-sm font-black ${styleByDir.amount}`}>{styleByDir.sign}{formatRupiah(expense.amount)}</p>
                                <button
                                  type="button"
                                  onClick={() => void deleteExpense(expense.id)}
                                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                  title="Hapus"
                                  aria-label={`Hapus ${expense.label}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                            );
                          })}
                        </div>

                        {/* Desktop table */}
                        <div className="mt-3 hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
                          <table className="w-full min-w-[600px] text-left text-sm">
                            <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-500">
                              <tr>
                                <th className="px-4 py-3">Tanggal</th>
                                <th className="px-4 py-3">Keterangan</th>
                                <th className="px-4 py-3">Tipe</th>
                                <th className="px-4 py-3 text-right">Jumlah</th>
                                <th className="px-4 py-3">Aksi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {filteredExpenses.map((expense) => {
                                const meta = getExpenseMeta(expense.type);
                                const badge = {
                                  out: "bg-red-50 text-red-700",
                                  in: "bg-emerald-50 text-emerald-700",
                                  save: "bg-cyan-50 text-cyan-700",
                                }[meta.direction];
                                const amountTone = {
                                  out: "text-red-600",
                                  in: "text-emerald-600",
                                  save: "text-cyan-600",
                                }[meta.direction];
                                const sign = meta.direction === "out" ? "-" : meta.direction === "in" ? "+" : "";
                                return (
                                <tr key={expense.id}>
                                  <td className="px-4 py-3 font-medium text-slate-600">{formatDisplayDate(expense.date)}</td>
                                  <td className="px-4 py-3 font-bold text-slate-950">{expense.label}</td>
                                  <td className="px-4 py-3">
                                    <span className={`rounded-full px-3 py-1 text-xs font-black ${badge}`}>
                                      {meta.short}
                                    </span>
                                  </td>
                                  <td className={`px-4 py-3 text-right font-black ${amountTone}`}>{sign}{formatRupiah(expense.amount)}</td>
                                  <td className="px-4 py-3">
                                    <button
                                      type="button"
                                      onClick={() => void deleteExpense(expense.id)}
                                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                      title="Hapus"
                                      aria-label={`Hapus ${expense.label}`}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="bg-slate-50">
                              <tr>
                                <td colSpan={3} className="px-4 py-3 text-xs font-black uppercase text-slate-500">Total</td>
                                <td className="px-4 py-3 text-right font-black text-red-700">-{formatRupiah(totalExpenseFiltered)}</td>
                                <td />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </>
                    )}

                    {!filteredExpenses.length && (
                      <div className="mt-3 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm font-medium text-slate-500">
                        Belum ada pengeluaran pada periode ini.
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Budget Restock = Dompet Putar Modal */}
              <div className="mt-5">
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="text-sm font-black uppercase tracking-wide text-slate-500">Dana Restock (Putar Modal)</h3>
                  <FormulaTooltip formula={`Saldo dompet Putar Modal = modal terjual balik + alokasi profit/rugi per item + talangan/tarik tabungan − restock − operasional − tarikan owner yang membebani dompet ini − setor tabungan.`} />
                </div>
                <div className={`rounded-xl border-2 p-5 ${stats.sisaBudgetRestock >= 0 ? "border-cyan-200 bg-cyan-50" : "border-red-200 bg-red-50"}`}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase text-slate-400">Sisa Dana Restock</p>
                      <p className={`mt-2 text-3xl font-black ${stats.sisaBudgetRestock >= 0 ? "text-cyan-700" : "text-red-700"}`}>
                        {formatRupiah(stats.sisaBudgetRestock)}
                      </p>
                      <p className={`mt-1 text-xs font-medium ${stats.sisaBudgetRestock >= 0 ? "text-cyan-600" : "text-red-600"}`}>
                        {stats.sisaBudgetRestock >= 0 ? "Masih bisa belanja barang baru" : "Dana restock minus — sudah kepakai buat tarikan/operasional"}
                      </p>
                    </div>
                    <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl ${stats.sisaBudgetRestock >= 0 ? "bg-cyan-100 text-cyan-700" : "bg-red-100 text-red-700"}`}>
                      <Repeat size={26} />
                    </div>
                  </div>

                  <div className="mt-4 grid gap-2 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-slate-500">Modal barang terjual (balik modal)</span>
                      <span className="font-bold text-slate-950">{formatRupiah(stats.costSold)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-slate-500">+ Alokasi profit/rugi per item (putar modal)</span>
                      <span className="font-bold text-slate-950">{formatRupiah(stats.alokasiBeliBaru)}</span>
                    </div>
                    {stats.totalCapitalInjection > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-emerald-600">+ Talangan owner</span>
                        <span className="font-bold text-emerald-700">+{formatRupiah(stats.totalCapitalInjection)}</span>
                      </div>
                    )}
                    {stats.totalSavingsWithdraw > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-cyan-600">+ Tarik tabungan</span>
                        <span className="font-bold text-cyan-700">+{formatRupiah(stats.totalSavingsWithdraw)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-red-500">− Sudah di-restock (setelah jualan pertama)</span>
                      <span className="font-bold text-red-600">-{formatRupiah(stats.sudahDiRestock)}</span>
                    </div>
                    {stats.totalOperational > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-red-500">− Pengeluaran operasional manual</span>
                        <span className="font-bold text-red-600">-{formatRupiah(stats.totalOperational)}</span>
                      </div>
                    )}
                    {stats.ownerDrawDariPutar > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-red-500">− Tarikan owner yang membebani dana ini</span>
                        <span className="font-bold text-red-600">-{formatRupiah(stats.ownerDrawDariPutar)}</span>
                      </div>
                    )}
                    {stats.totalSavingsDeposit > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-red-500">− Setor ke tabungan</span>
                        <span className="font-bold text-red-600">-{formatRupiah(stats.totalSavingsDeposit)}</span>
                      </div>
                    )}
                    {stats.ditutupDariTabungan > 0 && (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-amber-600">+ Ditutup dari tabungan (dana kurang)</span>
                        <span className="font-bold text-amber-700">+{formatRupiah(stats.ditutupDariTabungan)}</span>
                      </div>
                    )}
                    <div className="border-t border-slate-100 pt-2">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-black text-slate-700">= Sisa dana restock</span>
                        <span className={`font-black ${stats.sisaBudgetRestock >= 0 ? "text-cyan-700" : "text-red-700"}`}>{formatRupiah(stats.sisaBudgetRestock)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Alokasi Profit */}
              <div className="mt-5">
                <h3 className="mb-3 text-sm font-black uppercase tracking-wide text-slate-500">Alokasi Profit</h3>
                {stats.profitBersih < 0 && (
                  <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                    Bisnis masih rugi {formatRupiah(Math.abs(stats.profitBersih))}. Angka minus di bawah = defisit yang perlu ditutup dulu sebelum ada profit nyata.
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border-2 border-cyan-200 bg-cyan-50 p-4">
                    <div className="flex items-center gap-2">
                      <div className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-100 text-cyan-700">
                        <Repeat size={18} />
                      </div>
                      <span className="text-xs font-black uppercase text-cyan-900">{financeConfig.persenPutarModal}% Putar Modal</span>
                      <FormulaTooltip formula={`Profit/rugi dialokasikan per item; Putar Modal menerima sisa pembulatan agar total alokasi selalu tepat.`} />
                    </div>
                    <p className="mt-3 text-xl font-black text-cyan-900">{formatRupiah(stats.alokasiBeliBaru)}</p>
                    <p className="mt-1 text-xs font-semibold text-cyan-800">Untuk beli barang baru</p>
                  </div>

                  <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-4">
                    <div className="flex items-center gap-2">
                      <div className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
                        <Wallet size={18} />
                      </div>
                      <span className="text-xs font-black uppercase text-emerald-900">{financeConfig.persenOwner}% Owner</span>
                      <FormulaTooltip formula={`Dihitung per item: profit atau rugi item × ${financeConfig.persenOwner}%, lalu dibulatkan ke rupiah terdekat.`} />
                    </div>
                    <p className="mt-3 text-xl font-black text-emerald-900">{formatRupiah(stats.alokasiOwner)}</p>
                    <p className="mt-1 text-xs font-semibold text-emerald-800">Profit untuk owner</p>
                  </div>

                  <div className="rounded-xl border-2 border-amber-200 bg-amber-50 p-4">
                    <div className="flex items-center gap-2">
                      <div className="grid h-9 w-9 place-items-center rounded-lg bg-amber-100 text-amber-700">
                        <PiggyBank size={18} />
                      </div>
                      <span className="text-xs font-black uppercase text-amber-900">{financeConfig.persenTabungan}% Tabungan</span>
                      <FormulaTooltip formula={`Dihitung per item: profit atau rugi item × ${financeConfig.persenTabungan}%, lalu dibulatkan ke rupiah terdekat.`} />
                    </div>
                    <p className="mt-3 text-xl font-black text-amber-900">{formatRupiah(stats.alokasiTabungan)}</p>
                    <p className="mt-1 text-xs font-semibold text-amber-800">Tabungan bisnis darurat</p>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-slate-600">Total Profit Transaksi yang Dialokasikan</span>
                    <span className="text-lg font-black text-slate-950">{formatRupiah(stats.profit)}</span>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-200">
                    <div className="flex h-full">
                      <div className="h-full bg-cyan-500" style={{ width: `${financeConfig.persenPutarModal}%` }} />
                      <div className="h-full bg-emerald-500" style={{ width: `${financeConfig.persenOwner}%` }} />
                      <div className="h-full bg-amber-500" style={{ width: `${financeConfig.persenTabungan}%` }} />
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 text-xs font-semibold text-slate-500">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />Putar Modal {financeConfig.persenPutarModal}%</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Owner {financeConfig.persenOwner}%</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />Tabungan {financeConfig.persenTabungan}%</span>
                  </div>
                </div>
              </div>

              {/* Modal Masuk per Tanggal */}
              <div className="mt-5">
                <h3 className="mb-3 text-sm font-black uppercase tracking-wide text-slate-500">Modal Masuk per Tanggal</h3>

                {/* Filter */}
                <div className="mb-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-white p-1">
                    {[
                      { key: "all", label: "Semua" },
                      { key: "daily", label: "Harian" },
                      { key: "weekly", label: "Mingguan" },
                      { key: "monthly", label: "Bulanan" },
                    ].map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setModalMasukPeriod(item.key as ReportPeriod)}
                        className={`h-9 rounded-md text-xs font-black transition ${
                          modalMasukPeriod === item.key ? "bg-slate-950 text-white shadow-sm" : "text-slate-500 hover:bg-slate-100"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {modalMasukPeriod !== "all" && (
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      {(modalMasukPeriod === "daily" || modalMasukPeriod === "weekly") && (
                        <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
                          {modalMasukPeriod === "weekly" ? "Tanggal acuan minggu" : "Pilih tanggal"}
                          <input
                            type="date"
                            value={modalMasukDate}
                            onChange={(event) => setModalMasukDate(event.target.value)}
                            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                          />
                        </label>
                      )}
                      {modalMasukPeriod === "monthly" && (
                        <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
                          Pilih bulan
                          <input
                            type="month"
                            value={modalMasukMonth}
                            onChange={(event) => setModalMasukMonth(event.target.value)}
                            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                          />
                        </label>
                      )}
                      <div className="flex items-end">
                        <div className="rounded-lg bg-white px-3 py-2">
                          <p className="text-xs font-bold text-slate-400">Total periode ini</p>
                          <p className="text-sm font-black text-slate-950">{formatRupiah(totalModalMasukFiltered)} ({totalItemMasukFiltered} item)</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid gap-2">
                  {modalMasukByDate.map((entry) => (
                    <div key={entry.date} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">
                          <PackagePlus size={16} />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-950">{formatDisplayDate(entry.date)}</p>
                          <p className="text-xs font-medium text-slate-400">{entry.count} item masuk</p>
                        </div>
                      </div>
                      <p className="text-sm font-black text-red-600">-{formatRupiah(entry.total)}</p>
                    </div>
                  ))}
                  {!modalMasukByDate.length && (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm font-medium text-slate-500">
                      Belum ada data barang masuk pada periode ini.
                    </div>
                  )}
                </div>
              </div>
            </Panel>
          )}

          {activeView === "config" && (
            <Panel className="p-4 sm:p-5">
              <SectionHeader
                icon={Settings}
                title="Pengaturan Keuangan"
                description="Konfigurasi persentase alokasi profit."
              />

              <div className="grid gap-6">
                {/* Persentase Alokasi */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <h4 className="text-sm font-black text-slate-700">Persentase Alokasi Profit</h4>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Pembagian keuntungan setiap transaksi ke 3 pos. Total harus 100%.
                  </p>
                  <div className="mt-4 grid gap-3">
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">
                      <span className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full bg-cyan-500" />
                        Putar Modal (%)
                      </span>
                      <input
                        value={configForm.putar}
                        onChange={(event) => setConfigForm((c) => ({ ...c, putar: event.target.value.replace(/[^0-9]/g, "") }))}
                        placeholder="70"
                        inputMode="numeric"
                        className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                      />
                    </label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">
                      <span className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full bg-emerald-500" />
                        Owner (%)
                      </span>
                      <input
                        value={configForm.owner}
                        onChange={(event) => setConfigForm((c) => ({ ...c, owner: event.target.value.replace(/[^0-9]/g, "") }))}
                        placeholder="20"
                        inputMode="numeric"
                        className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                      />
                    </label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">
                      <span className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full bg-amber-500" />
                        Tabungan Bisnis (%)
                      </span>
                      <input
                        value={configForm.tabungan}
                        onChange={(event) => setConfigForm((c) => ({ ...c, tabungan: event.target.value.replace(/[^0-9]/g, "") }))}
                        placeholder="10"
                        inputMode="numeric"
                        className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                      />
                    </label>
                  </div>

                  {/* Total indicator */}
                  <div className={`mt-3 rounded-lg p-3 ${
                    (Number(configForm.putar) || 0) + (Number(configForm.owner) || 0) + (Number(configForm.tabungan) || 0) === 100
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-red-50 text-red-700"
                  }`}>
                    <p className="text-xs font-black">
                      Total: {(Number(configForm.putar) || 0) + (Number(configForm.owner) || 0) + (Number(configForm.tabungan) || 0)}%
                      {(Number(configForm.putar) || 0) + (Number(configForm.owner) || 0) + (Number(configForm.tabungan) || 0) === 100
                        ? " ✓"
                        : " — harus 100%"}
                    </p>
                  </div>

                  <p className="mt-2 text-xs text-slate-400">
                    Saat ini: <span className="font-bold text-slate-700">{financeConfig.persenPutarModal}/{financeConfig.persenOwner}/{financeConfig.persenTabungan}</span>
                  </p>
                </div>
              </div>

              {/* Preview */}
              <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
                <h4 className="text-sm font-black text-slate-700">Preview Pengaturan Baru</h4>
                <div className="mt-3 grid gap-2 text-sm">
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-medium text-slate-500">Alokasi putar modal</span>
                    <span className="font-bold text-cyan-700">{configForm.putar || 0}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-medium text-slate-500">Alokasi owner</span>
                    <span className="font-bold text-emerald-700">{configForm.owner || 0}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-medium text-slate-500">Alokasi tabungan</span>
                    <span className="font-bold text-amber-700">{configForm.tabungan || 0}%</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <Button variant="secondary" onClick={resetConfig}>
                  <RefreshCw size={16} />
                  Reset ke Default
                </Button>
                <Button
                  onClick={saveConfig}
                  disabled={(Number(configForm.putar) || 0) + (Number(configForm.owner) || 0) + (Number(configForm.tabungan) || 0) !== 100}
                >
                  <Settings size={16} />
                  Simpan Pengaturan
                </Button>
              </div>

              {/* Riwayat Perubahan Config */}
              {configHistory.length > 0 && (
                <div className="mt-5">
                  <h4 className="mb-3 text-sm font-black text-slate-700">Riwayat Perubahan</h4>
                  <div className="grid gap-2">
                    {[...configHistory].sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai)).map((entry, index) => (
                      <div key={`${entry.berlakuMulai}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                        <div>
                          <p className="text-sm font-bold text-slate-950">Berlaku mulai {formatDisplayDate(entry.berlakuMulai)}</p>
                          <p className="mt-1 text-xs font-medium text-slate-400">
                            Alokasi {entry.persenPutarModal}/{entry.persenOwner}/{entry.persenTabungan}
                          </p>
                        </div>
                        {index === 0 && (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">Aktif</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Panel>
          )}

          {(activeView === "dashboard" || activeView === "reports") && (
            <>
              <Panel className="p-4 sm:p-5">
                <SectionHeader icon={CircleDollarSign} title="Ringkasan Bisnis" description="Gambaran cepat performa toko." />
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-xl bg-slate-950 p-5 text-white">
                    <p className="text-sm font-semibold text-slate-300">Nilai modal stok</p>
                    <p className="mt-2 text-3xl font-black">{formatRupiah(stats.stockValue)}</p>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-500">
                      <Tag size={16} />
                      Avg profit/item
                    </span>
                    <span className="font-black text-slate-950">{formatRupiah(stats.sold ? stats.profit / stats.sold : 0)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-500">
                      <CircleDollarSign size={16} />
                      Margin
                    </span>
                    <span className="font-black text-slate-950">{stats.revenue ? Math.round((stats.profit / stats.revenue) * 100) : 0}%</span>
                  </div>
                </div>
              </Panel>

              <Panel className="p-4 sm:p-5">
                <SectionHeader
                  icon={BarChart3}
                  title="Laporan Penjualan"
                  description="Data item terjual terbaru, bisa dilihat semua periode atau difilter per hari, minggu, dan bulan."
                  action={
                    <div className="grid gap-2">
                      <Button variant="secondary" onClick={() => printSalesReport(reportPeriod, activeReportRange)} className="w-full whitespace-nowrap px-3">
                        <Printer size={16} />
                        Cetak PDF
                      </Button>
                    </div>
                  }
                />

                <div className="mb-5 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="grid gap-2 sm:grid-cols-4">
                    {[
                      { key: "all", label: "Semua" },
                      { key: "daily", label: "Harian" },
                      { key: "weekly", label: "Mingguan" },
                      { key: "monthly", label: "Bulanan" },
                    ].map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setReportPeriod(item.key as ReportPeriod)}
                        className={`h-10 rounded-lg text-sm font-black transition ${
                          reportPeriod === item.key ? "bg-slate-950 text-white shadow-sm" : "bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {reportPeriod !== "all" && (
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      {(reportPeriod === "daily" || reportPeriod === "weekly") && (
                        <label className="grid gap-2 text-sm font-semibold text-slate-700">
                          {reportPeriod === "weekly" ? "Tanggal acuan minggu" : "Pilih hari"}
                          <input
                            type="date"
                            value={reportDate}
                            onChange={(event) => setReportDate(event.target.value)}
                            className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                          />
                        </label>
                      )}
                      {reportPeriod === "monthly" && (
                        <label className="grid gap-2 text-sm font-semibold text-slate-700">
                          Pilih bulan
                          <input
                            type="month"
                            value={reportMonth}
                            onChange={(event) => setReportMonth(event.target.value)}
                            className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                          />
                        </label>
                      )}
                      <div className="rounded-lg bg-white p-3">
                        <p className="text-xs font-bold uppercase text-slate-400">Periode Aktif</p>
                        <p className="mt-1 text-sm font-black text-slate-950">{activeReportRange.subtitle}</p>
                      </div>
                    </div>
                  )}

                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Cari topi terjual
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                      <input value={reportQuery} onChange={(event) => setReportQuery(event.target.value)} placeholder="Cari kode, nama topi, atau platform..." className="h-11 w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm font-medium outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                    </div>
                  </label>

                </div>

                <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-bold uppercase text-slate-400">Omzet Periode</p>
                    <p className="mt-2 text-xl font-black text-slate-950">{formatRupiah(reportFinanceSummary.revenue)}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    <p className="text-xs font-bold uppercase text-emerald-700">Profit Bersih</p>
                    <p className="mt-2 text-xl font-black text-emerald-800">{formatRupiah(reportFinanceSummary.netProfit)}</p>
                    <p className="mt-1 text-xs font-medium text-emerald-700">Kotor {formatRupiah(reportFinanceSummary.grossProfit)} − operasional {formatRupiah(reportFinanceSummary.operationalExpense)}</p>
                  </div>
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                    <p className="text-xs font-bold uppercase text-red-700">Pengeluaran Periode</p>
                    <p className="mt-2 text-xl font-black text-red-800">-{formatRupiah(reportFinanceSummary.totalExpense)}</p>
                    <p className="mt-1 text-xs font-medium text-red-700">Operasional {formatRupiah(reportFinanceSummary.operationalExpense)} · Owner {formatRupiah(reportFinanceSummary.ownerDraw)}</p>
                  </div>
                  <div className={`rounded-xl border p-4 ${reportFinanceSummary.remainingCash >= 0 ? "border-cyan-200 bg-cyan-50" : "border-red-300 bg-red-50"}`}>
                    <p className={`text-xs font-bold uppercase ${reportFinanceSummary.remainingCash >= 0 ? "text-cyan-700" : "text-red-700"}`}>Sisa Kas Setelah Owner Draw</p>
                    <p className={`mt-2 text-xl font-black ${reportFinanceSummary.remainingCash >= 0 ? "text-cyan-900" : "text-red-900"}`}>
                      {reportFinanceSummary.remainingCash < 0 ? "-" : ""}{formatRupiah(Math.abs(reportFinanceSummary.remainingCash))}
                    </p>
                    <p className="mt-1 text-xs font-medium text-slate-500">Profit bersih − owner draw</p>
                  </div>
                </div>

                <div className="grid gap-3 lg:hidden">
                  {filteredReportHats.map((hat) => (
                    <article key={hat.id} className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-400">{hat.code}</p>
                          <h3 className="mt-1 line-clamp-2 font-black leading-snug text-slate-950">{hat.name}</h3>
                          <p className="mt-1 text-xs font-semibold text-slate-400">{hat.platform || "-"}</p>
                          <p className="mt-1 text-xs font-bold text-cyan-700">{formatSaleDateTime(hat)}</p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Button variant="secondary" onClick={() => printReceipt(hat)} className="h-9 px-3">
                            <Printer size={15} />
                          </Button>
                          {canManageReportActions && (
                            <>
                              <Button variant="secondary" onClick={() => openReportEditModal(hat)} className="h-9 px-3" title="Edit laporan" aria-label={`Edit laporan ${hat.name}`}>
                                <Pencil size={15} />
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() => void cancelReportSale(hat)}
                                disabled={savingAction === "report-cancel"}
                                className="h-9 px-3"
                                title="Hapus laporan"
                                aria-label={`Hapus laporan ${hat.name}`}
                              >
                                <Trash2 size={15} />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="mt-4 grid gap-2 text-xs min-[430px]:grid-cols-3">
                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="font-bold text-slate-400">Modal</p>
                          <p className="mt-1 font-black text-slate-700">{formatRupiah(hat.costPrice)}</p>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="font-bold text-slate-400">Jual</p>
                          <p className="mt-1 font-black text-slate-700">{formatRupiah(hat.soldPrice)}</p>
                        </div>
                        <div className="rounded-lg bg-emerald-50 p-3">
                          <p className="font-bold text-emerald-600">Profit</p>
                          <p className="mt-1 font-black text-emerald-700">{formatRupiah((hat.soldPrice || 0) - hat.costPrice)}</p>
                        </div>
                      </div>
                    </article>
                  ))}
                  {!filteredReportHats.length && (
                    <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm font-medium text-slate-500">
                      {reportQuery.trim() ? "Topi terjual yang dicari tidak ditemukan pada periode ini." : "Belum ada item SOLD pada periode ini."}
                    </div>
                  )}
                </div>

                <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Kode</th>
                        <th className="px-4 py-3">Item</th>
                        <th className="px-4 py-3">Tanggal & Waktu</th>
                        <th className="px-4 py-3">Modal</th>
                        <th className="px-4 py-3">Jual</th>
                        <th className="px-4 py-3">Profit</th>
                        <th className="px-4 py-3">Nota</th>
                        {canManageReportActions && <th className="px-4 py-3">Aksi Owner</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredReportHats.map((hat) => (
                        <tr key={hat.id}>
                          <td className="px-4 py-4 font-semibold text-slate-500">{hat.code}</td>
                          <td className="px-4 py-4">
                            <p className="font-bold text-slate-950">{hat.name}</p>
                            <p className="mt-1 text-xs text-slate-400">{hat.platform || "-"}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-xs font-bold text-cyan-700">{formatSaleDateTime(hat)}</td>
                          <td className="px-4 py-4 font-medium text-slate-600">{formatRupiah(hat.costPrice)}</td>
                          <td className="px-4 py-4 font-medium text-slate-600">{formatRupiah(hat.soldPrice)}</td>
                          <td className={`px-4 py-4 font-bold ${(hat.soldPrice || 0) - hat.costPrice >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                            {(hat.soldPrice || 0) - hat.costPrice < 0 ? "-" : ""}{formatRupiah(Math.abs((hat.soldPrice || 0) - hat.costPrice))}
                          </td>
                          <td className="px-4 py-4">
                            <Button variant="secondary" onClick={() => printReceipt(hat)} className="h-9 px-3">
                              <Printer size={15} />
                              Cetak
                            </Button>
                          </td>
                          {canManageReportActions && (
                            <td className="px-4 py-4">
                              <div className="flex gap-2">
                                <Button variant="secondary" onClick={() => openReportEditModal(hat)} className="h-9 px-3">
                                  <Pencil size={15} />
                                  Edit
                                </Button>
                                <Button variant="secondary" onClick={() => void cancelReportSale(hat)} disabled={savingAction === "report-cancel"} className="h-9 px-3">
                                  <Trash2 size={15} />
                                  Hapus
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                      {!filteredReportHats.length && (
                        <tr>
                          <td colSpan={canManageReportActions ? 8 : 7} className="px-4 py-10 text-center text-sm font-medium text-slate-500">
                            {reportQuery.trim() ? "Topi terjual yang dicari tidak ditemukan pada periode ini." : "Belum ada item SOLD pada periode ini."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}
        </main>
      </div>

      {/* Modal Tambah / Edit User */}
      {addUserModalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-950/60 backdrop-blur-sm" onClick={resetUserForm}>
          <div className="flex min-h-full items-end justify-center p-0 sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <h2 className="text-base font-black text-slate-950">
                  {editingUserId ? "Edit User" : "Tambah User Baru"}
                </h2>
                <button type="button" onClick={resetUserForm} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                  ✕
                </button>
              </div>

              <div className="grid gap-4 p-5">
                <label className="grid gap-2 text-sm font-semibold text-slate-700">
                  Nama lengkap
                  <input value={userForm.name} onChange={(e) => updateUserForm("name", e.target.value)} placeholder="Nama staff"
                    className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Username
                    <input value={userForm.username} onChange={(e) => updateUserForm("username", e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ""))}
                      placeholder="kasir1" autoComplete="off"
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                    {userForm.username && <p className="text-xs text-slate-400">Login: <b>@{userForm.username}</b></p>}
                  </label>
                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Email <span className="font-normal text-slate-400">(opsional)</span>
                    <input value={userForm.email} onChange={(e) => updateUserForm("email", e.target.value)} placeholder="staff@email.com" type="email"
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                  </label>
                </div>

                <label className="grid gap-2 text-sm font-semibold text-slate-700">
                  Password {editingUserId ? <span className="font-normal text-slate-400">(kosongkan jika tidak ganti)</span> : ""}
                  <input value={userForm.password} onChange={(e) => updateUserForm("password", e.target.value)}
                    placeholder={editingUserId ? "Kosongkan jika tidak diganti" : "Minimal 6 karakter"} type="password"
                    className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Role
                    <select value={userForm.role} onChange={(e) => updateUserForm("role", e.target.value)}
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100">
                      <option>Owner</option>
                      <option>Admin</option>
                      <option>Staff</option>
                      <option>Kasir</option>
                    </select>
                  </label>
                  <label className="grid gap-2 text-sm font-semibold text-slate-700">
                    Status
                    <select value={userForm.status} onChange={(e) => updateUserForm("status", e.target.value as ManagedUserStatus)}
                      className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100">
                      <option value="ACTIVE">Aktif</option>
                      <option value="INACTIVE">Nonaktif</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 px-5 py-4">
                <Button variant="secondary" onClick={resetUserForm}>Batal</Button>
                <Button
                  onClick={() => void saveUser()}
                  disabled={savingAction === "user" || !userForm.name.trim() || (!userForm.email.trim() && !userForm.username.trim()) || (!editingUserId && userForm.password.length < 6)}
                  className="bg-blue-600 hover:bg-blue-500"
                >
                  <UserPlus size={16} />
                  {savingAction === "user" ? "Menyimpan..." : editingUserId ? "Simpan" : "Tambah"}
                </Button>
              </div>
            </motion.div>
          </div>
        </div>
      )}

      {/* Modal Detail User */}
      {userDetailModal && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-950/60 backdrop-blur-sm" onClick={() => setUserDetailModal(null)}>
          <div className="flex min-h-full items-end justify-center p-0 sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex flex-col items-center gap-3">
                <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-600">
                  <User size={28} />
                </div>
                <div className="text-center">
                  <h2 className="text-lg font-black text-slate-950">{userDetailModal.name}</h2>
                  <span className={`mt-1 inline-block rounded-full px-3 py-0.5 text-xs font-black ${userDetailModal.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                    {userDetailModal.status === "ACTIVE" ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-400 uppercase">Role</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-700">
                    <ShieldCheck size={13} />{userDetailModal.role}
                  </span>
                </div>
                {userDetailModal.username && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-slate-400 uppercase">Username</span>
                    <span className="font-bold text-cyan-700">@{userDetailModal.username}</span>
                  </div>
                )}
                <div className="flex items-start justify-between gap-3">
                  <span className="text-xs font-bold text-slate-400 uppercase">Email</span>
                  <span className="text-right text-sm font-bold text-slate-700 break-all">
                    {userDetailModal.email.endsWith(USERNAME_EMAIL_SUFFIX)
                      ? <span className="italic text-slate-400 text-xs">username only</span>
                      : userDetailModal.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-400 uppercase">Bergabung</span>
                  <span className="text-sm font-bold text-slate-700">
                    {new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(new Date(userDetailModal.createdAt))}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={() => { setUserDetailModal(null); startEditUser(userDetailModal); }}>
                  <Pencil size={15} /> Edit
                </Button>
                <Button onClick={() => setUserDetailModal(null)}>Tutup</Button>
              </div>
            </motion.div>
          </div>
        </div>
      )}

      {logoutConfirmOpen && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="bg-slate-950 p-5 text-white">
              <div className="flex items-start gap-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/10 text-red-200">
                  <LogOut size={22} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xl font-black">Logout dashboard?</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-300">Sesi kamu akan ditutup dan kembali ke halaman login.</p>
                </div>
              </div>
            </div>

            <div className="grid gap-4 p-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-bold uppercase text-slate-400">Akun aktif</p>
                <p className="mt-1 truncate text-sm font-black text-slate-950">{currentUser}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="secondary" onClick={() => setLogoutConfirmOpen(false)}>
                  Batal
                </Button>
                <Button onClick={() => void logout()} className="bg-red-600 hover:bg-red-700">
                  <LogOut size={16} />
                  Ya, Logout
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {soldModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex gap-4">
              <Image src={soldModal.image || defaultImage} alt={soldModal.name} width={160} height={160} unoptimized={Boolean(soldModal.image?.startsWith("data:"))} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0">
                <h3 className="text-xl font-black text-slate-950">Tandai SOLD</h3>
                <p className="mt-1 truncate text-sm font-medium text-slate-500">{soldModal.code} - {soldModal.name}</p>
                <p className="mt-1 text-xs font-semibold text-slate-400">Modal {formatRupiah(soldModal.costPrice)} · Stok tersedia {soldModal.stockQuantity}</p>
              </div>
            </div>

            <div className="mt-5 grid gap-4">
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Harga jual aktual
                <input value={soldPrice} onChange={(event) => setSoldPrice(event.target.value.replace(/[^0-9]/g, ""))} placeholder="120000" inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Platform
                <select value={platform} onChange={(event) => setPlatform(event.target.value)} className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100">
                  <option>Shopee</option>
                  <option>TikTok</option>
                  <option>Instagram</option>
                  <option>Offline</option>
                  <option>Tokopedia</option>
                </select>
              </label>
              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                <Button variant="secondary" onClick={() => setSoldModal(null)}>
                  Batal
                </Button>
                <Button onClick={() => markAsSold(false)} disabled={savingAction === "sold" || savingAction === "sold-print"}>
                  {savingAction === "sold" ? "Menyimpan..." : "Simpan SOLD"}
                </Button>
                <Button onClick={() => markAsSold(true)} disabled={savingAction === "sold" || savingAction === "sold-print"}>
                  <Printer size={16} />
                  {savingAction === "sold-print" ? "Menyimpan..." : "SOLD + Nota"}
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {reportEditModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex gap-4">
              <Image src={reportEditModal.image || defaultImage} alt={reportEditModal.name} width={160} height={160} unoptimized={Boolean(reportEditModal.image?.startsWith("data:"))} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0">
                <h3 className="text-xl font-black text-slate-950">Edit Laporan SOLD</h3>
                <p className="mt-1 truncate text-sm font-medium text-slate-500">{reportEditModal.code} - {reportEditModal.name}</p>
                <p className="mt-1 text-xs font-semibold text-slate-400">Khusus Owner</p>
              </div>
            </div>

            <div className="mt-5 grid gap-4">
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Harga jual
                <input value={reportForm.soldPrice} onChange={(event) => updateReportForm("soldPrice", event.target.value.replace(/[^0-9]/g, ""))} placeholder="120000" inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Tanggal SOLD
                <input value={reportForm.soldAt} onChange={(event) => updateReportForm("soldAt", event.target.value)} type="date" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Platform
                <select value={reportForm.platform} onChange={(event) => updateReportForm("platform", event.target.value)} className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100">
                  <option>Shopee</option>
                  <option>TikTok</option>
                  <option>Instagram</option>
                  <option>Offline</option>
                  <option>Tokopedia</option>
                  <option>Lainnya</option>
                </select>
              </label>

              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setReportEditModal(null);
                    setReportForm(emptyReportForm);
                  }}
                >
                  Batal
                </Button>
                <Button onClick={() => void saveReportEdit()} disabled={savingAction === "report-edit" || !reportForm.soldPrice || !reportForm.soldAt}>
                  {savingAction === "report-edit" ? "Menyimpan..." : "Simpan Laporan"}
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {editModal && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="grid w-full max-w-lg gap-4 rounded-2xl bg-white p-5 shadow-2xl">
            <div>
              <h3 className="text-xl font-black text-slate-950">Edit Stok Topi</h3>
              <p className="mt-1 text-sm font-medium text-slate-500">{editModal.code}</p>
            </div>

            <div className="grid gap-4">
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Nama topi
                <input value={editForm.name} onChange={(event) => updateEditForm("name", event.target.value)} className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                Harga modal
                <input value={editForm.costPrice} onChange={(event) => updateEditForm("costPrice", event.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                <span>Jumlah stok <span className="font-medium text-slate-400">(opsional)</span></span>
                <input value={editForm.stockQuantity} onChange={(event) => updateEditForm("stockQuantity", event.target.value.replace(/[^0-9]/g, ""))} placeholder="1" inputMode="numeric" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-slate-700">
                URL foto opsional
                <input value={editForm.image} onChange={(event) => updateEditForm("image", event.target.value)} placeholder="Kosongkan jika belum ada foto" className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" />
              </label>

              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <input ref={editGalleryInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => void handleImageFile(event.target.files?.[0], "edit")} />
                <input ref={editCameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => void handleImageFile(event.target.files?.[0], "edit")} />

                <div className="grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center">
                  <div className="relative">
                    <Image
                      src={editForm.image || defaultImage}
                      alt="Preview foto edit"
                      width={240}
                      height={180}
                      className="aspect-[4/3] w-full rounded-lg object-cover sm:w-[120px]"
                      unoptimized={editForm.image.startsWith("data:")}
                    />
                    {uploadingImage && (
                      <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40">
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      </div>
                    )}
                  </div>
                  <div className="grid gap-3">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Button variant="secondary" onClick={() => editGalleryInputRef.current?.click()}>
                        <FolderOpen size={16} />
                        Galeri
                      </Button>
                      <Button variant="secondary" onClick={() => editGalleryInputRef.current?.click()}>
                        <ImagePlus size={16} />
                        File
                      </Button>
                      <Button variant="secondary" onClick={() => openRealtimeCamera("edit")}>
                        <Camera size={16} />
                        Kamera
                      </Button>
                    </div>
                    {editForm.image && (
                      <Button variant="ghost" onClick={() => clearFormImage("edit")} className="h-9 justify-self-start px-3">
                        Hapus foto
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Button onClick={saveEditedHat} disabled={savingAction === "edit" || !editForm.name.trim() || !editForm.costPrice || uploadingImage} className="sm:order-2">
                {uploadingImage ? "Mengupload foto..." : savingAction === "edit" ? "Menyimpan..." : "Simpan Edit"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setEditModal(null);
                  setEditForm(emptyForm);
                }}
                className="sm:order-1"
              >
                Batal
              </Button>
            </div>
          </motion.div>
        </div>
      )}

      {cameraOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="grid w-full max-w-lg gap-4 rounded-2xl bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-950">Ambil Foto Realtime</h3>
                <p className="mt-1 text-sm font-medium text-slate-500">Arahkan kamera ke topi, lalu ambil foto.</p>
              </div>
              <Button variant="ghost" onClick={closeRealtimeCamera} className="h-9 px-3">
                Tutup
              </Button>
            </div>

            <video ref={liveVideoRef} playsInline muted autoPlay className="aspect-[4/3] w-full rounded-xl bg-slate-950 object-cover" />

            {cameraError && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{cameraError}</p>}

            <div className="grid gap-3 sm:grid-cols-2">
              <Button variant="secondary" onClick={closeRealtimeCamera}>
                Batal
              </Button>
              <Button onClick={captureRealtimePhoto} disabled={!cameraReady}>
                <Camera size={16} />
                {cameraReady ? "Ambil Foto" : "Menyiapkan..."}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
