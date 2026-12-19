import { useMemo, useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  addDays,
  subDays,
  addMonths,
  subMonths,
  addYears,
  subYears,
  format,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  isSameMonth,
  isSameDay,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Calendar as CalendarIcon,
  CalendarX,
  Plus,
  ChevronLeft,
  ChevronRight,
  Phone,
  MessageCircle,
  Copy,
  PhoneCall,
  CheckCircle2,
  BadgeCheck,
  UserX,
  Ban,
  Clock,
  List,
  LayoutGrid,
  Pencil,
  Search,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  appointmentsApi,
  barbersApi,
  barbershopsApi,
  clientsApi,
  servicesApi,
  type AppointmentListItem,
  type UnavailabilityInterval,
  serviceLabel,
} from "@/lib/api";
import { getTimeSlotsForDay } from "@/lib/slots";
import { getBarbershopName, getDefaultBarbershopId, shouldAskBarbershop } from "@/lib/barbershop";
import {
  ConfirmDialog,
  EntityActionsMenu,
  EntityFormDialog,
  EntitySelectWithCreate,
  EntityMultiSelectWithCreate,
  FieldInfo,
  StepChoiceCard,
  StepFlowDialog,
  type StepFlowStep,
  type StepReviewItem,
} from "@/components/shared";
import { ReviewOptionalField } from "@/components/shared/ReviewOptionalField";
import { SERVICE_CATEGORY_HELP } from "@/lib/service-templates";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPhoneBR, formatPhoneDisplay, formatPhoneEditable, parsePhoneBR } from "@/lib/input-masks";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DatePicker } from "@/components/ui/date-picker";
import { DateHourPicker } from "@/components/ui/date-hour-picker";
import { MonthPicker } from "@/components/ui/month-picker";
import { YearPicker } from "@/components/ui/year-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { MobileCreateButton } from "@/components/layout/MobileCreateButton";
import { resolveInitialAgendaView } from "@/lib/agenda-view";
import {
  FiltersBar,
  FiltersBarField,
} from "@/components/appointments/FiltersBar";
import { EntityAvatar } from "@/components/EntityAvatar";
import { DayTimeline, DayTimelineSkeleton } from "@/components/appointments/DayTimeline";
import { formatTimelineDayLabel, WeekDayStrip } from "@/components/appointments/WeekDayStrip";
import { formatBRL, formatPhone } from "@/lib/format";
import { closedDayMessage, getClosedDayInfo, parseDateParam } from "@/lib/closed-day";

const TIME_SLOTS = [
  "08:00",
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
  "18:30",
  "19:00",
  "19:30",
];

type Appointment = AppointmentListItem;

const WEEKDAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

function appointmentDayKey(scheduledDate: string | null | undefined): string {
  return scheduledDate != null ? String(scheduledDate).slice(0, 10) : "";
}

function AppointmentDayDots({
  count,
  size = "md",
}: {
  count: number;
  size?: "sm" | "md";
}) {
  const slot = size === "sm" ? "h-1" : "h-1.5";
  if (count <= 0) return <span className={slot} aria-hidden />;
  const max = size === "sm" ? 3 : 5;
  const shown = Math.min(count, max);
  const extra = count - shown;
  const dot = size === "sm" ? "h-1 w-1" : "h-1.5 w-1.5";
  return (
    <span
      className="inline-flex max-w-full flex-wrap items-center gap-0.5"
      aria-hidden
    >
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={`${dot} shrink-0 rounded-full bg-primary`} />
      ))}
      {extra > 0 ? (
        <span className="text-[9px] leading-none text-muted-foreground">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function formatAppointmentDateTime(
  scheduled_date: string | null | undefined,
  scheduled_time: string | null | undefined,
): string {
  const datePart =
    scheduled_date != null ? String(scheduled_date).trim().slice(0, 10) : "";
  const date =
    datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart)
      ? new Date(datePart + "T12:00:00")
      : null;
  const dateStr =
    date && !Number.isNaN(date.getTime())
      ? format(date, "dd/MM/yyyy", { locale: ptBR })
      : "—";
  const timeStr =
    scheduled_time != null ? String(scheduled_time).slice(0, 5) : "—";
  return `${dateStr} ${timeStr}`;
}

function formatAppointmentDateTimeVerbose(
  scheduled_date: string | null | undefined,
  scheduled_time: string | null | undefined,
): string {
  const datePart =
    scheduled_date != null ? String(scheduled_date).trim().slice(0, 10) : "";
  const date =
    datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart)
      ? new Date(datePart + "T12:00:00")
      : null;
  const dateStr =
    date && !Number.isNaN(date.getTime())
      ? (() => {
          const s = format(date, "EEE, d 'de' MMMM", { locale: ptBR });
          return s.charAt(0).toUpperCase() + s.slice(1);
        })()
      : "—";
  const timeStr =
    scheduled_time != null && /^\d{1,2}:\d{2}/.test(String(scheduled_time))
      ? String(scheduled_time).slice(0, 5)
      : "—";
  return `${dateStr} · ${timeStr}`;
}

function AgendamentosMonthSkeleton() {
  return (
    <div className="stat-card h-full flex flex-col min-h-0 p-3 sm:p-4">
      <div className="grid grid-cols-7 gap-1 text-center mb-2 shrink-0">
        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
          <Skeleton key={d} className="h-4 w-10 mx-auto" />
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 flex-1 min-h-0 content-start">
        {Array.from({ length: 35 }).map((_, i) => (
          <Skeleton key={i} className="min-h-[100px] sm:min-h-[120px] rounded-md" />
        ))}
      </div>
    </div>
  );
}

function AgendamentosListSkeleton() {
  return (
    <div className="overflow-y-auto flex-1 min-h-0 -mx-1 px-1 pb-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="stat-card p-4 flex flex-col gap-3 min-h-[140px] border border-border/60"
          >
            <div className="flex justify-between gap-2">
              <div className="space-y-2 flex-1 min-w-0">
                <Skeleton className="h-5 w-[72%] max-w-[14rem]" />
                <Skeleton className="h-3 w-[40%] max-w-[8rem]" />
              </div>
              <Skeleton className="h-8 w-8 rounded-md shrink-0" />
            </div>
            <Skeleton className="h-4 w-[88%]" />
            <Skeleton className="h-4 w-[70%]" />
            <Skeleton className="h-4 w-[55%]" />
            <div className="flex justify-between items-center mt-auto pt-1">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-5 w-16" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const appointmentFormSchema = z.object({
  client_id: z.string().min(1, "Selecione o cliente"),
  barber_id: z.string().min(1, "Selecione o barbeiro"),
  service_id: z.string().optional(),
  service_ids: z.array(z.string()).min(1, "Selecione ao menos um serviço"),
  scheduled_date: z.string(),
  scheduled_time: z.string().min(1, "Horário obrigatório"),
  notes: z.string().optional(),
  status: z
    .enum(["pending", "confirmed", "completed", "cancelled", "no_show"])
    .optional(),
  price: z.number().min(0).optional(),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

type AppointmentFormValues = z.infer<typeof appointmentFormSchema>;

const clientCreateSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  phone: z
    .string()
    .min(10, "Telefone deve ter pelo menos 10 dígitos")
    .refine((v) => /^\d+$/.test(v), "Use apenas números"),
  email: z
    .string()
    .optional()
    .refine(
      (v) => !v || v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "E-mail inválido",
    ),
  notes: z.string().optional(),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

const barberCreateSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  phone: z.string().optional(),
  email: z.string().optional(),
  status: z.enum(["active", "inactive", "break"]),
  commission_percentage: z.coerce.number().min(0).max(100),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

const defaultBarberSchedule: Record<
  string,
  { start: string; end: string } | null
> = {
  monday: { start: "09:00", end: "19:00" },
  tuesday: { start: "09:00", end: "19:00" },
  wednesday: { start: "09:00", end: "19:00" },
  thursday: { start: "09:00", end: "19:00" },
  friday: { start: "09:00", end: "19:00" },
  saturday: { start: "09:00", end: "18:00" },
  sunday: null,
};

const serviceCreateSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  description: z.string().optional(),
  price: z.coerce.number().min(0.01, "Preço deve ser maior que zero"),
  duration_minutes: z.coerce.number().min(1, "Duração mínima 1 min"),
  category: z
    .enum(["corte", "combo", "barba", "adicional", "tratamento"])
    .optional()
    .default("corte"),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

export default function Agendamentos() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const { profile, selectedScope } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [priceManuallyEdited, setPriceManuallyEdited] = useState(false);
  const isMobile = useIsMobile();
  const viewParam = searchParams.get("view");
  // Padrão: cronograma (grade por profissional) em mobile e desktop. Lista só via ?view=lista.
  const initialView = resolveInitialAgendaView(viewParam);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const searchParam = searchParams.get("search") ?? "";
  const statusParam = searchParams.get("status") ?? "__all__";
  const gradeViewParam = searchParams.get("grade_view") ?? "day";
  const gradeDateParam = searchParams.get("date");
  const gradeStatusParam = searchParams.get("status");

  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    if (gradeDateParam && /^\d{4}-\d{2}-\d{2}$/.test(gradeDateParam)) {
      const d = new Date(gradeDateParam + "T12:00:00");
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  });
  const [gradeViewMode, setGradeViewMode] = useState<"day" | "month" | "year">(
    gradeViewParam === "month"
      ? "month"
      : gradeViewParam === "year"
        ? "year"
        : "day",
  );
  const filterSearch = searchParam;
  const setFilterSearch = (v: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v.trim()) next.set("search", v.trim());
      else next.delete("search");
      return next;
    });
  };
  const [gradeStatus, setGradeStatus] = useState<string>(
    gradeStatusParam ?? "__all__",
  );
  const [formOpen, setFormOpen] = useState(false);
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [createBarberOpen, setCreateBarberOpen] = useState(false);
  const [createServiceOpen, setCreateServiceOpen] = useState(false);
  const [appointmentModalMode, setAppointmentModalMode] = useState<
    "view" | "edit"
  >("view");
  const editFormSnapshotRef = useRef<AppointmentFormValues | null>(null);
  const [slotForCreate, setSlotForCreate] = useState<{
    time: string;
    barberId: string;
  } | null>(null);
  const [editingAppointment, setEditingAppointment] =
    useState<Appointment | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [completeTarget, setCompleteTarget] = useState<Appointment | null>(null);
  const [completeTime, setCompleteTime] = useState<string>("");
  const [viewMode, setViewMode] = useState<"grade" | "lista">(initialView);
  const [listRange, setListRange] = useState<{
    from: Date | null;
    to: Date | null;
  }>(() => {
    if (fromParam && toParam) {
      const fromDate = new Date(fromParam + "T12:00:00");
      const toDate = new Date(toParam + "T12:00:00");
      if (
        !Number.isNaN(fromDate.getTime()) &&
        !Number.isNaN(toDate.getTime())
      ) {
        return { from: fromDate, to: toDate };
      }
    }
    const today = new Date();
    return {
      from: startOfWeek(today, { weekStartsOn: 0 }),
      to: endOfWeek(today, { weekStartsOn: 0 }),
    };
  });
  const [listStatus, setListStatus] = useState<string>(
    statusParam || "__all__",
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  useMobilePageTitle("Agendamentos");

  const dateStr = format(selectedDate, "yyyy-MM-dd");

  /** Reage a ?date=YYYY-MM-DD (ex.: redirecionamento após criar agendamento), inclusive já montado. */
  useEffect(() => {
    const d = parseDateParam(gradeDateParam);
    if (!d) return;
    const str = format(d, "yyyy-MM-dd");
    setSelectedDate((cur) => (format(cur, "yyyy-MM-dd") === str ? cur : d));
    if (!viewParam) {
      setViewMode("grade");
      setGradeViewMode("day");
    }
  }, [gradeDateParam, viewParam]);

  /** Vai para o dia informado na visão de cronograma. */
  const goToDate = (value: string | null | undefined) => {
    const d = parseDateParam(value ? String(value).slice(0, 10) : null);
    if (!d) return;
    setSelectedDate(d);
    setViewMode("grade");
    setGradeViewMode("day");
  };
  const listFromStr = listRange?.from
    ? format(listRange.from, "yyyy-MM-dd")
    : undefined;
  const listToStr = listRange?.to
    ? format(listRange.to, "yyyy-MM-dd")
    : undefined;

  useEffect(() => {
    const params = new URLSearchParams();
    params.set("view", viewMode);
    if (viewMode === "lista") {
      if (listFromStr && listToStr) {
        params.set("from", listFromStr);
        params.set("to", listToStr);
      }
      if (filterSearch.trim()) params.set("search", filterSearch.trim());
      if (listStatus && listStatus !== "__all__") {
        params.set("status", listStatus);
      }
    } else {
      params.set("grade_view", gradeViewMode);
      params.set("date", format(selectedDate, "yyyy-MM-dd"));
      if (filterSearch.trim()) params.set("search", filterSearch.trim());
      if (gradeStatus && gradeStatus !== "__all__") {
        params.set("status", gradeStatus);
      }
    }
    setSearchParams(params);
  }, [
    viewMode,
    listFromStr,
    listToStr,
    filterSearch,
    listStatus,
    gradeViewMode,
    selectedDate,
    gradeStatus,
    setSearchParams,
  ]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT"
      )
        return;
      const key = e.key.toLowerCase();
      if (key === "d") setGradeViewMode("day");
      else if (key === "m") setGradeViewMode("month");
      else if (key === "a") setGradeViewMode("year");
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const resetListFilters = () => {
    const today = new Date();
    setListRange({
      from: startOfWeek(today, { weekStartsOn: 0 }),
      to: endOfWeek(today, { weekStartsOn: 0 }),
    });
    setFilterSearch("");
    setListStatus("__all__");
  };

  const { data: barbers = [] } = useQuery({
    queryKey: ["barbers"],
    queryFn: () => barbersApi.list(),
  });

  const gradeMonthFrom =
    gradeViewMode === "month"
      ? format(startOfMonth(selectedDate), "yyyy-MM-dd")
      : undefined;
  const gradeMonthTo =
    gradeViewMode === "month"
      ? format(endOfMonth(selectedDate), "yyyy-MM-dd")
      : undefined;

  const {
    data: appointments = [],
    isLoading,
    isError: appointmentsError,
    refetch: refetchAppointments,
  } = useQuery({
    queryKey: [
      "appointments",
      dateStr,
      gradeViewMode,
      filterSearch,
      gradeStatus,
    ],
    queryFn: () =>
      appointmentsApi.list({
        date: dateStr,
        status: gradeStatus !== "__all__" ? gradeStatus : undefined,
        search: filterSearch.trim() || undefined,
      }),
    enabled: viewMode === "grade" && gradeViewMode === "day",
    refetchInterval: 5000,
  });

  const { data: monthAppointments = [], isLoading: monthLoading } = useQuery({
    queryKey: [
      "appointments",
      "month",
      gradeMonthFrom,
      gradeMonthTo,
      filterSearch,
      gradeStatus,
    ],
    queryFn: () =>
      appointmentsApi.list({
        from: gradeMonthFrom,
        to: gradeMonthTo,
        status: gradeStatus !== "__all__" ? gradeStatus : undefined,
        search: filterSearch.trim() || undefined,
      }),
    enabled:
      viewMode === "grade" &&
      gradeViewMode === "month" &&
      !!gradeMonthFrom &&
      !!gradeMonthTo,
    refetchInterval: 5000,
  });

  const gradeYear = selectedDate.getFullYear();
  const gradeYearFrom =
    gradeViewMode === "year" ? `${gradeYear}-01-01` : undefined;
  const gradeYearTo =
    gradeViewMode === "year" ? `${gradeYear}-12-31` : undefined;

  const { data: yearAppointments = [], isLoading: yearLoading } = useQuery({
    queryKey: [
      "appointments",
      "year",
      gradeYearFrom,
      gradeYearTo,
      filterSearch,
      gradeStatus,
    ],
    queryFn: () =>
      appointmentsApi.list({
        from: gradeYearFrom,
        to: gradeYearTo,
        status: gradeStatus !== "__all__" ? gradeStatus : undefined,
        search: filterSearch.trim() || undefined,
      }),
    enabled:
      viewMode === "grade" &&
      gradeViewMode === "year" &&
      !!gradeYearFrom &&
      !!gradeYearTo,
    refetchInterval: 5000,
  });

  const yearCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const apt of yearAppointments) {
      const key = appointmentDayKey(apt.scheduled_date);
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [yearAppointments]);

  const {
    data: listAppointmentsRaw = [],
    isLoading: listLoading,
    isError: listError,
    refetch: refetchList,
  } = useQuery({
    queryKey: [
      "appointments",
      "list",
      listFromStr,
      listToStr,
      filterSearch,
      listStatus || null,
    ],
    queryFn: () =>
      appointmentsApi.list({
        from: listFromStr,
        to: listToStr,
        status: listStatus && listStatus !== "__all__" ? listStatus : undefined,
        search: filterSearch.trim() || undefined,
      }),
    enabled: viewMode === "lista" && !!listFromStr && !!listToStr,
    refetchInterval: 5000,
  });

  const listAppointments = listAppointmentsRaw;

  const { data: clients = [] } = useQuery({
    queryKey: ["clients"],
    queryFn: () => clientsApi.list(),
  });

  const { data: services = [] } = useQuery({
    queryKey: ["services"],
    queryFn: () => servicesApi.list(),
  });

  const createClientForm = useForm<z.infer<typeof clientCreateSchema>>({
    resolver: zodResolver(clientCreateSchema),
    defaultValues: {
      name: "",
      phone: "",
      email: "",
      notes: "",
      barbershop_id: "",
    },
  });
  const createBarberForm = useForm<z.infer<typeof barberCreateSchema>>({
    resolver: zodResolver(barberCreateSchema),
    defaultValues: {
      name: "",
      phone: "",
      email: "",
      status: "active",
      commission_percentage: 40,
      barbershop_id: "",
    },
  });
  const createServiceForm = useForm<z.infer<typeof serviceCreateSchema>>({
    resolver: zodResolver(serviceCreateSchema),
    defaultValues: {
      name: "",
      description: "",
      price: 35,
      duration_minutes: 30,
      category: "corte",
      barbershop_id: "",
    },
  });

  const createClientMutation = useMutation({
    mutationFn: (body: z.infer<typeof clientCreateSchema>) =>
      clientsApi.create({
        name: body.name,
        phone: body.phone,
        email: body.email || undefined,
        notes: body.notes || undefined,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: async (data: { id: string }) => {
      await queryClient.refetchQueries({ queryKey: ["clients"] });
      setCreateClientOpen(false);
      createClientForm.reset();
      form.setValue("client_id", data.id, { shouldDirty: true });
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao criar cliente"),
  });
  const createBarberMutation = useMutation({
    mutationFn: (body: z.infer<typeof barberCreateSchema>) =>
      barbersApi.create({
        name: body.name,
        phone: body.phone || undefined,
        email: body.email || undefined,
        status: body.status,
        commission_percentage: body.commission_percentage,
        schedule: defaultBarberSchedule,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: async (data: { id: string }) => {
      await queryClient.refetchQueries({ queryKey: ["barbers"] });
      setCreateBarberOpen(false);
      createBarberForm.reset();
      form.setValue("barber_id", data.id, { shouldDirty: true });
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao criar barbeiro"),
  });
  const createServiceMutation = useMutation({
    mutationFn: (body: z.infer<typeof serviceCreateSchema>) =>
      servicesApi.create({
        name: body.name,
        description: body.description || undefined,
        price: body.price,
        duration_minutes: body.duration_minutes,
        category: body.category ?? "corte",
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: (data: { id: string }) => {
      queryClient.invalidateQueries({ queryKey: ["services"] });
      setCreateServiceOpen(false);
      createServiceForm.reset();
      form.setValue(
        "service_ids",
        [...form.getValues("service_ids"), data.id],
        { shouldDirty: true },
      );
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao criar serviço"),
  });

  const { data: barbershop } = useQuery({
    queryKey: ["barbershop"],
    queryFn: () => barbershopsApi.get(),
    retry: false,
    staleTime: 2 * 60 * 1000,
  });

  const { data: closuresList = [] } = useQuery({
    queryKey: ["barbershops", "closures"],
    queryFn: () => barbershopsApi.closures.list(),
  });

  const closureForDate = (d: Date) => {
    const str = format(d, "yyyy-MM-dd");
    return closuresList.find((c) => String(c.closure_date).slice(0, 10) === str) ?? null;
  };
  const hasBusinessHours = !!barbershop?.business_hours && typeof barbershop.business_hours === "object";
  const selectedDayClosed = getClosedDayInfo(selectedDate, barbershop?.business_hours, closuresList);

  const timeSlots = (() => {
    const c = closureForDate(selectedDate);
    if (c?.status === "closed") return [];
    return getTimeSlotsForDay(
      barbershop?.business_hours,
      selectedDate,
      c?.status === "open_partial"
        ? {
            closure: {
              start_time: c.start_time,
              end_time: c.end_time,
              unavailability_intervals: c.unavailability_intervals,
            },
          }
        : undefined,
    );
  })();
  // Só usa a grade padrão quando os horários de funcionamento não estão configurados.
  const slotsToShow = selectedDayClosed.closed ? [] : timeSlots.length > 0 || hasBusinessHours ? timeSlots : TIME_SLOTS;

  const dayUnavailability: UnavailabilityInterval[] = (() => {
    const closure = closureForDate(selectedDate);
    if (closure?.status === "closed") return [];
    if (closure?.status === "open_partial") return closure.unavailability_intervals ?? [];
    const day = barbershop?.business_hours?.[WEEKDAY_KEYS[selectedDate.getDay()]];
    if (!day || typeof day !== "object") return [];
    return day.unavailability_intervals ?? [];
  })();

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      client_id: "",
      barber_id: "",
      service_id: "",
      service_ids: [],
      scheduled_date: dateStr,
      scheduled_time: "09:00",
      notes: "",
      status: "pending",
      price: 0,
      barbershop_id: "",
    },
  });

  const editDateStr = form.watch("scheduled_date");
  const editBarberId = form.watch("barber_id");
  const watchedServiceIds = form.watch("service_ids");
  const watchedPrice = form.watch("price");
  const watchedStatus = form.watch("status");
  const watchedTime = form.watch("scheduled_time");

  const selectedServices = useMemo(() => {
    const ids = watchedServiceIds ?? [];
    if (ids.length === 0) return [];
    const byId = new Map(services.map((s) => [s.id, s]));
    return ids.map((id) => byId.get(id)).filter(Boolean) as typeof services;
  }, [services, watchedServiceIds]);

  const computedTotals = useMemo(() => {
    const totalPrice = selectedServices.reduce(
      (sum, s) => sum + Number(s.price ?? 0),
      0,
    );
    const totalDuration = selectedServices.reduce(
      (sum, s) => sum + Number(s.duration_minutes ?? 0),
      0,
    );
    return {
      totalPrice,
      totalDuration:
        totalDuration || (editingAppointment?.duration_minutes ?? 30),
    };
  }, [selectedServices, editingAppointment?.duration_minutes]);

  useEffect(() => {
    if (editingAppointment || priceManuallyEdited) return;
    form.setValue("price", computedTotals.totalPrice, {
      shouldDirty: false,
      shouldTouch: false,
    });
  }, [computedTotals.totalPrice, editingAppointment, form, priceManuallyEdited]);

  const { data: editDayAppointments = [] } = useQuery({
    queryKey: ["appointments", editDateStr],
    queryFn: () => appointmentsApi.list({ date: editDateStr }),
    enabled: formOpen && !!editDateStr,
  });

  /** Refetch todas as queries de agenda + métricas que dependem dos mesmos dados. */
  const invalidateAppointmentRelatedQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["appointments"] });
    void queryClient.invalidateQueries({ queryKey: ["reports", "mvp-metrics"] });
  };

  const createMutation = useMutation({
    mutationFn: async (body: AppointmentFormValues) => {
      const ids = body.service_ids ?? [];
      const created = await appointmentsApi.create({
        client_id: body.client_id,
        barber_id: body.barber_id,
        service_ids: ids,
        scheduled_date: body.scheduled_date,
        scheduled_time: (body.scheduled_time ?? "00:00").slice(0, 5),
        notes: body.notes,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      });
      const price = Number(body.price ?? 0);
      if (
        priceManuallyEdited &&
        price > 0 &&
        price !== Number(created.price ?? 0)
      ) {
        await appointmentsApi.update(created.id, { price });
      }
      return created;
    },
    onSuccess: (created, body) => {
      invalidateAppointmentRelatedQueries();
      setFormOpen(false);
      setSlotForCreate(null);
      setPriceManuallyEdited(false);
      goToDate(created?.scheduled_date ?? body.scheduled_date);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: {
        status?: string;
        scheduled_date?: string;
        scheduled_time?: string;
        notes?: string;
        price?: number;
        service_ids?: string[];
      };
    }) => appointmentsApi.update(id, body),
    onSuccess: () => {
      invalidateAppointmentRelatedQueries();
      setFormOpen(false);
      setEditingAppointment(null);
      setPriceManuallyEdited(false);
    },
  });

  const inlineUpdateMutation = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: {
        status?: string;
        scheduled_date?: string;
        scheduled_time?: string;
        notes?: string;
        price?: number;
        service_ids?: string[];
        completed_time?: string;
      };
    }) => appointmentsApi.update(id, body),
    onSuccess: (updated) => {
      invalidateAppointmentRelatedQueries();
      setEditingAppointment((cur) =>
        cur && cur.id === updated.id
          ? ({ ...cur, ...updated } as Appointment)
          : cur,
      );
      form.setValue(
        "status",
        (updated.status as AppointmentFormValues["status"]) ?? "pending",
        { shouldDirty: false, shouldTouch: false },
      );
      if (updated.scheduled_date) {
        form.setValue(
          "scheduled_date",
          String(updated.scheduled_date).slice(0, 10),
          {
            shouldDirty: false,
            shouldTouch: false,
          },
        );
      }
      if (updated.scheduled_time) {
        form.setValue(
          "scheduled_time",
          String(updated.scheduled_time).slice(0, 5),
          {
            shouldDirty: false,
            shouldTouch: false,
          },
        );
      }
      const nextIds = (updated as Appointment).service_ids;
      if (Array.isArray(nextIds)) {
        form.setValue("service_ids", nextIds, {
          shouldDirty: false,
          shouldTouch: false,
        });
      }
      if (updated.price != null) {
        form.setValue("price", Number(updated.price) || 0, {
          shouldDirty: false,
          shouldTouch: false,
        });
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => appointmentsApi.cancel(id),
    onSuccess: () => {
      invalidateAppointmentRelatedQueries();
      setCancelTarget(null);
    },
  });

  const normalizeTime = (t: string) => t.slice(0, 5);

  const gradeDayAppointments = appointments;
  const gradeBarbers = barbers;
  const gradeMonthAppointments = monthAppointments;

  // Agendamento já existente que continua no mesmo dia não é bloqueado: o fechamento pode ter sido
  // cadastrado depois, e o dono ainda precisa conseguir editar/cancelar esse horário.
  const keepsOriginalDate =
    !!editingAppointment && String(editingAppointment.scheduled_date).slice(0, 10) === editDateStr;
  const editDayClosed = (() => {
    if (keepsOriginalDate) return { closed: false, reason: undefined };
    const d = parseDateParam(editDateStr);
    return d ? getClosedDayInfo(d, barbershop?.business_hours, closuresList) : { closed: false, reason: undefined };
  })();

  const editSlotsToShow = (() => {
    if (!editDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(editDateStr))
      return hasBusinessHours ? [] : TIME_SLOTS;
    const d = new Date(editDateStr + "T12:00:00");
    if (editDayClosed.closed) return [];
    const c = closureForDate(d);
    const options =
      c?.status === "open_partial"
        ? {
            closure: {
              start_time: c.start_time,
              end_time: c.end_time,
              unavailability_intervals: c.unavailability_intervals,
            },
          }
        : undefined;
    const slots = getTimeSlotsForDay(barbershop?.business_hours, d, options);
    return slots.length > 0 || hasBusinessHours ? slots : TIME_SLOTS;
  })();

  // Dia fechado: limpa qualquer horário já selecionado (não se mexe em agendamento só em modo visualização).
  useEffect(() => {
    if (!editDayClosed.closed || !watchedTime) return;
    if (editingAppointment && appointmentModalMode !== "edit") return;
    form.setValue("scheduled_time", "", { shouldDirty: true });
  }, [editDayClosed.closed, watchedTime, editingAppointment, appointmentModalMode, form]);

  const isEditTimeAvailable = (time: string) => {
    if (!editBarberId) return !editingAppointment;
    const [h, m] = time.split(":").map(Number);
    const startMins = (h ?? 0) * 60 + (m ?? 0);
    const endMins = startMins + (computedTotals.totalDuration ?? 30);
    return !editDayAppointments.some((apt) => {
      if (editingAppointment && apt.id === editingAppointment.id) return false;
      if (apt.status === "cancelled" || apt.status === "no_show") return false;
      if (apt.barber_id !== editBarberId) return false;
      const [ah, am] = String(apt.scheduled_time)
        .slice(0, 5)
        .split(":")
        .map(Number);
      const aStart = (ah ?? 0) * 60 + (am ?? 0);
      const aEnd =
        apt.status === "completed" && apt.completed_time != null
          ? (() => {
              const [eh, em] = String(apt.completed_time).slice(0, 5).split(":").map(Number);
              return (eh ?? 0) * 60 + (em ?? 0);
            })()
          : aStart + (apt.duration_minutes ?? 30);
      return startMins < aEnd && endMins > aStart;
    });
  };

  /** Filial padrão dos cadastros (pré-selecionada; etapa pulada com uma única filial). */
  const defaultBarbershopId = getDefaultBarbershopId(
    selectedScope === "__all__" ? "__all__" : profile?.barbershop_id,
    profile,
  );
  const askBarbershop = shouldAskBarbershop(selectedScope, profile);
  /** Filial para os cadastros rápidos (cliente/barbeiro/serviço) abertos dentro do agendamento. */
  const quickCreateBarbershopId = () => form.getValues("barbershop_id") || defaultBarbershopId;
  const openQuickCreateClient = () => {
    createClientForm.reset({ name: "", phone: "", email: "", notes: "", barbershop_id: quickCreateBarbershopId() });
    setCreateClientOpen(true);
  };
  const openQuickCreateBarber = () => {
    createBarberForm.reset({
      name: "",
      phone: "",
      email: "",
      status: "active",
      commission_percentage: 40,
      barbershop_id: quickCreateBarbershopId(),
    });
    setCreateBarberOpen(true);
  };
  const openQuickCreateService = () => {
    createServiceForm.reset({
      name: "",
      description: "",
      price: 35,
      duration_minutes: 30,
      category: "corte",
      barbershop_id: quickCreateBarbershopId(),
    });
    setCreateServiceOpen(true);
  };

  const openCreate = (time: string, barberId: string) => {
    setEditingAppointment(null);
    setSlotForCreate({ time, barberId });
    setPriceManuallyEdited(false);
    form.reset({
      client_id: "",
      barber_id: barberId,
      service_id: "",
      service_ids: [],
      scheduled_date: dateStr,
      scheduled_time: time,
      notes: "",
      status: "pending",
      price: 0,
      barbershop_id: defaultBarbershopId,
    });
    setFormOpen(true);
  };

  const openCreateFromButton = () => {
    setEditingAppointment(null);
    setSlotForCreate(null);
    setPriceManuallyEdited(false);
    form.reset({
      client_id: "",
      barber_id: barbers.length === 1 ? barbers[0].id : "",
      service_id: "",
      service_ids: [],
      scheduled_date: dateStr,
      scheduled_time: slotsToShow[0] ?? "",
      notes: "",
      status: "pending",
      price: 0,
      barbershop_id: defaultBarbershopId,
    });
    setFormOpen(true);
  };

  const normDate = (d: string | undefined) => (d ? String(d).slice(0, 10) : "");
  const normTime = (t: string | undefined) => (t ? String(t).slice(0, 5) : "");

  const getClientWhatsAppUrl = (
    phone: string | undefined,
    message?: string,
  ) => {
    const digits = String(phone ?? "").replace(/\D/g, "");
    if (!digits) return "#";
    const number = digits.startsWith("55") ? digits : `55${digits}`;
    if (!message || !message.trim()) return `https://wa.me/${number}`;
    return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  };

  const openEdit = (apt: Appointment) => {
    setSlotForCreate(null);
    setEditingAppointment(apt);
    setAppointmentModalMode("view");
    setPriceManuallyEdited(false);
    const ids = apt.service_ids?.length
      ? apt.service_ids
      : apt.service_id
        ? [apt.service_id]
        : [];
    form.reset({
      client_id: apt.client_id,
      barber_id: apt.barber_id,
      service_id: ids[0] ?? "",
      service_ids: ids,
      scheduled_date: normDate(apt.scheduled_date),
      scheduled_time: normTime(apt.scheduled_time),
      notes: "",
      status: (apt.status as AppointmentFormValues["status"]) || "pending",
      price: Number(apt.price) || 0,
    });
    setFormOpen(true);
  };

  useEffect(() => {
    if (formOpen && editingAppointment) {
      setAppointmentModalMode("view");
      editFormSnapshotRef.current = form.getValues();
    }
  }, [formOpen, editingAppointment, form]);

  useEffect(() => {
    const apt = location.state?.editAppointment as Appointment | undefined;
    if (apt) {
      setSlotForCreate(null);
      setEditingAppointment(apt);
      setPriceManuallyEdited(false);
      const ids = apt.service_ids?.length
        ? apt.service_ids
        : apt.service_id
          ? [apt.service_id]
          : [];
      form.reset({
        client_id: apt.client_id,
        barber_id: apt.barber_id,
        service_id: ids[0] ?? "",
        service_ids: ids,
        scheduled_date: normDate(apt.scheduled_date),
        scheduled_time: normTime(apt.scheduled_time),
        notes: "",
        status: (apt.status as AppointmentFormValues["status"]) || "pending",
        price: Number(apt.price) || 0,
      });
      setFormOpen(true);
      navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true, state: {} },
      );
    }
  }, [location.state, location.pathname, form, navigate]);

  const onSubmit = async (values: AppointmentFormValues) => {
    const submitDate = parseDateParam(values.scheduled_date);
    const sameDateAsBefore =
      !!editingAppointment && String(editingAppointment.scheduled_date).slice(0, 10) === values.scheduled_date;
    if (submitDate && !sameDateAsBefore) {
      const closedInfo = getClosedDayInfo(submitDate, barbershop?.business_hours, closuresList);
      if (closedInfo.closed) {
        toastError(closedDayMessage(closedInfo), undefined, "Escolha outra data para salvar o agendamento.");
        return;
      }
    }
    try {
      if (
        !editingAppointment &&
        selectedScope === "__all__" &&
        !values.barbershop_id
      ) {
        form.setError("barbershop_id", { message: "Selecione a filial." });
        return;
      }
      if (editingAppointment) {
        const movingToAnotherBarber =
          values.barber_id !== editingAppointment.barber_id;
        const ids = values.service_ids ?? [];
        const origIds = editingAppointment.service_ids?.length
          ? editingAppointment.service_ids
          : editingAppointment.service_id
            ? [editingAppointment.service_id]
            : [];
        const servicesChanged =
          ids.length !== origIds.length ||
          ids.some((id, i) => id !== origIds[i]);
        const desiredPrice = Number(values.price ?? 0);

        if (movingToAnotherBarber) {
          const created = await appointmentsApi.create({
            client_id: editingAppointment.client_id,
            barber_id: values.barber_id,
            service_ids: ids,
            scheduled_date: values.scheduled_date,
            scheduled_time: (values.scheduled_time ?? "00:00").slice(0, 5),
            notes: values.notes,
            ...(selectedScope === "__all__" && values.barbershop_id
              ? { barbershop_id: values.barbershop_id }
              : {}),
          });
          if (
            priceManuallyEdited &&
            desiredPrice > 0 &&
            desiredPrice !== Number(created.price ?? 0)
          ) {
            await appointmentsApi.update(created.id, { price: desiredPrice });
          }
          await appointmentsApi.cancel(editingAppointment.id);
          invalidateAppointmentRelatedQueries();
          goToDate(created?.scheduled_date ?? values.scheduled_date);
          toastSuccess("Agendamento movido para outro barbeiro.");
          setFormOpen(false);
          setEditingAppointment(null);
          setCancelTarget(null);
          setPriceManuallyEdited(false);
          return;
        }

        const baseBody = {
          status: values.status ?? editingAppointment.status ?? "pending",
          scheduled_date: values.scheduled_date,
          scheduled_time: values.scheduled_time?.slice(0, 5),
          notes: values.notes,
        };

        if (servicesChanged && ids.length > 0) {
          await updateMutation.mutateAsync({
            id: editingAppointment.id,
            body: { ...baseBody, service_ids: ids },
          });
          // Se o gestor quiser sobrescrever o valor (desconto/ajuste), fazemos um PATCH separado.
          if (
            priceManuallyEdited &&
            desiredPrice > 0 &&
            desiredPrice !== computedTotals.totalPrice
          ) {
            await appointmentsApi.update(editingAppointment.id, {
              price: desiredPrice,
            });
          }
          toastSuccess("Agendamento atualizado.");
        } else {
          await updateMutation.mutateAsync({
            id: editingAppointment.id,
            body: {
              ...baseBody,
              ...(priceManuallyEdited && desiredPrice > 0
                ? { price: desiredPrice }
                : {}),
            },
          });
          toastSuccess("Agendamento atualizado.");
        }
      } else {
        await createMutation.mutateAsync(values);
        toastSuccess("Agendamento criado.");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.includes("Horário já ocupado") || msg.includes("já ocupado")) {
        toastError(
          "Horário já ocupado para este barbeiro",
          e,
          "Escolha outro horário ou outro barbeiro.",
        );
      } else {
        toastError(
          editingAppointment
            ? "Erro ao atualizar agendamento."
            : "Erro ao criar agendamento.",
          e,
        );
      }
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    try {
      await cancelMutation.mutateAsync(cancelTarget.id);
      setFormOpen(false);
      setEditingAppointment(null);
      setCancelTarget(null);
    } catch (e) {
      toastError("Erro ao cancelar agendamento.", e);
    }
  };

  /** Ações do modal "Revisar agendamento": CTA principal em linha própria + secundárias em grade. */
  const reviewFooter = (() => {
    if (!editingAppointment) return null;
    const status = watchedStatus ?? editingAppointment.status;
    const confirmAction = (
      <Button
        key="confirm"
        type="button"
        className="min-h-11"
        onClick={() =>
          inlineUpdateMutation
            .mutateAsync({ id: editingAppointment.id, body: { status: "confirmed" } })
            .then(() => {
              toastSuccess("Marcado como confirmado.");
              setFormOpen(false);
            })
            .catch((e) => toastError("Não foi possível confirmar.", e))
        }
      >
        <CheckCircle2 className="mr-2 h-4 w-4" />
        Confirmar
      </Button>
    );
    const completeAction = (primary: boolean) => (
      <Button
        key="complete"
        type="button"
        variant={primary ? "default" : "outline"}
        className="min-h-11"
        onClick={() => {
          const now = new Date();
          setCompleteTime(
            `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
          );
          setCompleteTarget(editingAppointment);
        }}
      >
        <BadgeCheck className="mr-1.5 h-4 w-4" />
        Concluir
      </Button>
    );
    const noShowAction = (
      <Button
        key="faltou"
        type="button"
        variant="outline"
        className="min-h-11"
        onClick={() =>
          inlineUpdateMutation
            .mutateAsync({ id: editingAppointment.id, body: { status: "no_show" } })
            .then(() => {
              toastSuccess("Marcado como faltou.");
              setFormOpen(false);
            })
            .catch((e) => toastError("Não foi possível marcar falta.", e))
        }
      >
        <UserX className="mr-1.5 h-4 w-4" />
        Faltou
      </Button>
    );
    const cancelAction = (
      <Button
        key="cancel"
        type="button"
        variant="destructive"
        className="min-h-11"
        onClick={() => setCancelTarget(editingAppointment)}
      >
        <Ban className="mr-1.5 h-4 w-4" />
        Cancelar
      </Button>
    );

    if (status === "completed" || status === "cancelled") {
      return (
        <Button type="button" variant="outline" className="col-span-2 min-h-11" onClick={() => setFormOpen(false)}>
          Fechar
        </Button>
      );
    }
    const primary = status === "confirmed" ? completeAction(true) : confirmAction;
    const secondary =
      status === "confirmed"
        ? [noShowAction, cancelAction]
        : status === "no_show"
          ? [completeAction(false), cancelAction]
          : [completeAction(false), noShowAction, cancelAction];
    return (
      <>
        <div className="col-span-2">{primary}</div>
        <div className={cn("col-span-2 grid gap-2", secondary.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {secondary}
        </div>
      </>
    );
  })();

  /* ---------- Novo agendamento: fluxo passo a passo ---------- */
  const createClientId = form.watch("client_id");
  const createBarbershopId = form.watch("barbershop_id");
  const createNotes = form.watch("notes");
  const createDateOptions = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 14 }, (_, i) => addDays(today, i));
  }, []);
  const createDateObj =
    editDateStr && /^\d{4}-\d{2}-\d{2}$/.test(editDateStr) ? new Date(editDateStr + "T12:00:00") : null;
  const createDateClosed = editDayClosed.closed;
  const createClient = clients.find((c) => c.id === createClientId);
  const createBarber = barbers.find((b) => b.id === editBarberId);

  const fieldError = (name: keyof AppointmentFormValues, fallback: string) =>
    (form.formState.errors[name]?.message as string | undefined) || fallback;

  const isEditingAppointment = !!editingAppointment;
  const watchedStatusValue = form.watch("status");
  const STATUS_LABELS: Record<string, string> = {
    pending: "Pendente",
    confirmed: "Confirmado",
    completed: "Concluído",
    no_show: "Faltou",
    cancelled: "Cancelado",
  };

  /** Etapas compartilhadas: criação (passo a passo) e edição no mobile (lápis do "Confere?"). */
  const createAppointmentSteps: StepFlowStep[] = [
    {
      id: "client",
      skip: isEditingAppointment,
      question: "Para qual cliente?",
      incentive: "Busque pelo nome ou telefone. Cliente novo? Cadastre aqui mesmo.",
      validate: async () =>
        (await form.trigger("client_id")) ? null : fieldError("client_id", "Selecione o cliente."),
      content: (
        <div className="space-y-3">
          <EntitySelectWithCreate
            value={createClientId}
            onValueChange={(v) => form.setValue("client_id", v, { shouldValidate: true })}
            options={clients.map((c) => ({
              value: c.id,
              label: `${c.name} – ${formatPhone(c.phone)}`,
            }))}
            placeholder="Selecione o cliente"
            createLabel="Novo cliente"
            onSelectCreate={openQuickCreateClient}
            emptyTitle="Nenhum cliente cadastrado ainda"
            emptyDescription="Cadastre agora e ele já fica selecionado."
            triggerClassName="h-12 w-full text-base"
          />
          <Button type="button" variant="outline" className="min-h-11 w-full gap-2" onClick={openQuickCreateClient}>
            <Plus className="h-4 w-4" />
            Novo cliente
          </Button>
        </div>
      ),
    },
    {
      id: "barbershop",
      question: "Em qual filial?",
      incentive: "Já deixamos a filial atual marcada.",
      skip: !askBarbershop || isEditingAppointment,
      validate: () => (form.getValues("barbershop_id") ? null : "Selecione a filial."),
      content: (
        <div role="radiogroup" aria-label="Filial" className="space-y-2">
          {(profile?.barbershops ?? []).map((b) => (
            <StepChoiceCard
              key={b.id}
              selected={createBarbershopId === b.id}
              onSelect={() => form.setValue("barbershop_id", b.id, { shouldValidate: true })}
              title={b.name || "Unidade"}
            />
          ))}
        </div>
      ),
    },
    {
      id: "services",
      question: "Quais serviços?",
      incentive: "Pode marcar mais de um. O valor soma sozinho.",
      validate: async () =>
        (await form.trigger("service_ids")) ? null : fieldError("service_ids", "Selecione ao menos um serviço."),
      content: (
        <div className="space-y-2">
          {services.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhum serviço cadastrado ainda.</p>
          )}
          <div role="group" aria-label="Serviços" className="space-y-2">
            {services.map((s) => {
              const ids = watchedServiceIds ?? [];
              const selected = ids.includes(s.id);
              return (
                <StepChoiceCard
                  key={s.id}
                  mode="checkbox"
                  selected={selected}
                  onSelect={() =>
                    form.setValue(
                      "service_ids",
                      selected ? ids.filter((id) => id !== s.id) : [...ids, s.id],
                      { shouldValidate: true, shouldDirty: true },
                    )
                  }
                  title={s.name}
                  description={`${s.duration_minutes} min`}
                  meta={formatBRL(s.price)}
                />
              );
            })}
          </div>
          <Button type="button" variant="outline" className="min-h-11 w-full gap-2" onClick={openQuickCreateService}>
            <Plus className="h-4 w-4" />
            Novo serviço
          </Button>
          {(watchedServiceIds?.length ?? 0) > 0 && (
            <p className="text-sm text-muted-foreground">
              Total: <span className="font-semibold text-foreground">{formatBRL(computedTotals.totalPrice)}</span> ·{" "}
              {computedTotals.totalDuration} min
            </p>
          )}
        </div>
      ),
    },
    {
      id: "barber",
      question: "Com qual barbeiro?",
      incentive: "Escolha quem vai atender.",
      validate: async () =>
        (await form.trigger("barber_id")) ? null : fieldError("barber_id", "Selecione o barbeiro."),
      content: (
        <div className="space-y-2">
          <div role="radiogroup" aria-label="Barbeiro" className="space-y-2">
            {barbers.map((b) => (
              <StepChoiceCard
                key={b.id}
                selected={editBarberId === b.id}
                onSelect={() => form.setValue("barber_id", b.id, { shouldValidate: true })}
                title={
                  <span className="flex items-center gap-2">
                    <EntityAvatar name={b.name} photoUrl={b.photo_url} size="xs" />
                    <span className="truncate">{b.name}</span>
                  </span>
                }
              />
            ))}
          </div>
          <Button type="button" variant="outline" className="min-h-11 w-full gap-2" onClick={openQuickCreateBarber}>
            <Plus className="h-4 w-4" />
            Novo barbeiro
          </Button>
          {editingAppointment && editBarberId && editBarberId !== editingAppointment.barber_id && (
            <p className="text-xs text-muted-foreground">
              Ao salvar, este agendamento será cancelado e um novo será criado para o barbeiro escolhido.
            </p>
          )}
        </div>
      ),
    },
    {
      id: "datetime",
      question: "Qual dia e horário?",
      incentive: "Horários ocupados ficam bloqueados.",
      validate: () => {
        const values = form.getValues();
        if (!values.scheduled_date) return "Escolha o dia.";
        if (createDateClosed) return `${closedDayMessage(editDayClosed)}. Escolha outra data.`;
        if (isEditingAppointment) return values.scheduled_time ? null : "Escolha o horário.";
        if (!values.scheduled_time) return "Escolha o horário.";
        if (!editSlotsToShow.includes(values.scheduled_time.slice(0, 5)))
          return "Escolha um dos horários disponíveis.";
        if (!isEditTimeAvailable(values.scheduled_time.slice(0, 5)))
          return "Esse horário já está ocupado para este barbeiro. Escolha outro.";
        return null;
      },
      content: (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium">Dia</p>
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 scrollbar-thin">
              {createDateOptions.map((d) => {
                const key = format(d, "yyyy-MM-dd");
                const selected = key === editDateStr;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => form.setValue("scheduled_date", key, { shouldValidate: true })}
                    className={cn(
                      "flex min-h-14 min-w-14 shrink-0 flex-col items-center justify-center rounded-xl border px-2 text-xs transition-colors touch-manipulation",
                      selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary/50",
                    )}
                  >
                    <span className="capitalize">{format(d, "EEE", { locale: ptBR }).replace(".", "")}</span>
                    <span className="text-base font-semibold">{format(d, "dd")}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2">
              <DatePicker
                value={createDateObj}
                onChange={(d) => d && form.setValue("scheduled_date", format(d, "yyyy-MM-dd"), { shouldValidate: true })}
                placeholder="Outra data"
                size="touch"
              />
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Horário</p>
            {createDateClosed || editSlotsToShow.length === 0 ? (
              <p role="alert" className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                {createDateClosed ? closedDayMessage(editDayClosed) : "Sem horários disponíveis neste dia."}
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                {editSlotsToShow.map((t) => {
                  const available =
                    isEditTimeAvailable(t) || (isEditingAppointment && t === (watchedTime ?? "").slice(0, 5));
                  const selected = (watchedTime ?? "").slice(0, 5) === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={!available}
                      aria-pressed={selected}
                      onClick={() => form.setValue("scheduled_time", t, { shouldValidate: true })}
                      className={cn(
                        "h-11 rounded-lg border text-sm font-medium transition-colors touch-manipulation",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background hover:bg-muted",
                        !available && "cursor-not-allowed opacity-40 line-through hover:bg-background",
                      )}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "price",
      question: "Qual o valor?",
      incentive: "Soma dos serviços. Ajuste se quiser dar desconto.",
      optional: !isEditingAppointment,
      content: (
        <div className="space-y-1.5">
          <Label htmlFor="create-appointment-price">Valor (R$)</Label>
          <Input
            id="create-appointment-price"
            type="number"
            inputMode="decimal"
            step="0.5"
            min={0}
            autoFocus
            className="h-12 text-base"
            value={Number(watchedPrice ?? 0)}
            onChange={(e) => {
              setPriceManuallyEdited(true);
              form.setValue("price", Number(e.target.value));
            }}
          />
          <p className="text-xs text-muted-foreground">Duração: {computedTotals.totalDuration} min</p>
        </div>
      ),
    },
    {
      id: "status",
      question: "Qual o status?",
      incentive: "Situação atual do agendamento.",
      skip: !isEditingAppointment,
      content: (
        <div role="radiogroup" aria-label="Status" className="space-y-2">
          {(["pending", "confirmed", "completed", "no_show", "cancelled"] as const).map((st) => (
            <StepChoiceCard
              key={st}
              selected={(watchedStatusValue ?? "confirmed") === st}
              onSelect={() => form.setValue("status", st, { shouldDirty: true })}
              title={STATUS_LABELS[st]}
            />
          ))}
        </div>
      ),
    },
  ];

  const appointmentNotesField = (
    <ReviewOptionalField
      label="Observação"
      value={createNotes}
      placeholder="Ex.: cliente prefere máquina 2 nas laterais"
      onChange={(v) => form.setValue("notes", v, { shouldDirty: true })}
    />
  );

  const appointmentReviewItems: StepReviewItem[] = [
    {
      label: "Cliente",
      value: isEditingAppointment ? editingAppointment?.client_name : createClient?.name,
      stepId: isEditingAppointment ? undefined : "client",
    },
    {
      label: "Filial",
      value: getBarbershopName(profile, createBarbershopId),
      stepId: "barbershop",
      hidden: !askBarbershop || isEditingAppointment,
    },
    {
      label: "Serviços",
      value: selectedServices.length > 0 ? selectedServices.map((s) => s.name).join(", ") : undefined,
      stepId: "services",
    },
    { label: "Barbeiro", value: createBarber?.name, stepId: "barber" },
    { label: "Data", value: createDateObj ? format(createDateObj, "dd/MM/yyyy") : undefined, stepId: "datetime" },
    { label: "Horário", value: (watchedTime ?? "").slice(0, 5) || undefined, stepId: "datetime" },
    {
      label: "Valor",
      value: `${formatBRL(Number(watchedPrice ?? 0))} · ${computedTotals.totalDuration} min`,
      stepId: "price",
    },
    { label: "Status", value: STATUS_LABELS[watchedStatusValue ?? "confirmed"], stepId: "status", hidden: !isEditingAppointment },
  ];

  const activeStatus = viewMode === "grade" ? gradeStatus : listStatus;
  const setActiveStatus = viewMode === "grade" ? setGradeStatus : setListStatus;
  const mobileFiltersActive =
    filterSearch.trim() !== "" || activeStatus !== "__all__";
  const clearMobileFilters = () => {
    setFilterSearch("");
    setActiveStatus("__all__");
  };
  const stepGradePeriod = (dir: 1 | -1) =>
    setSelectedDate((d) =>
      gradeViewMode === "day"
        ? addDays(d, dir)
        : gradeViewMode === "month"
          ? addMonths(d, dir)
          : addYears(d, dir),
    );
  const listRangeLabel =
    listRange.from && listRange.to
      ? isSameDay(listRange.from, listRange.to)
        ? format(listRange.from, "d 'de' MMM", { locale: ptBR })
        : `${format(listRange.from, "d MMM", { locale: ptBR })} – ${format(listRange.to, "d MMM", { locale: ptBR })}`
      : "Período";

  return (
    <>
      <div
        className={cn(
          "animate-fade-in flex flex-col flex-1 min-h-0",
          isMobile &&
            viewMode === "grade" &&
            gradeViewMode === "day" &&
            "h-[calc(100dvh-5.5rem)]",
        )}
      >
        {!isMobile && (
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
            <div className="page-header mb-0">
              <h1 className="page-title">Agendamentos</h1>
              <p className="page-subtitle">Sua agenda de atendimentos</p>
            </div>
            <Button
              className="btn-accent w-full md:w-fit"
              onClick={openCreateFromButton}
              aria-label="Novo agendamento"
            >
              <Plus className="w-4 h-4 mr-2" />
              Novo Agendamento
            </Button>
          </div>
        )}

        {isMobile && (
          <div className="mb-3 flex shrink-0 flex-col gap-2">
            <div className="flex items-center gap-2">
              {viewMode === "grade" ? (
                <Tabs
                  value={gradeViewMode}
                  onValueChange={(v) =>
                    setGradeViewMode(v as "day" | "month" | "year")
                  }
                >
                  <TabsList className="h-10 p-1 grid grid-cols-3">
                    <TabsTrigger value="day" className="px-3 text-sm">
                      Dia
                    </TabsTrigger>
                    <TabsTrigger value="month" className="px-3 text-sm">
                      Mês
                    </TabsTrigger>
                    <TabsTrigger value="year" className="px-3 text-sm">
                      Ano
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              ) : (
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                  {listRangeLabel}
                </p>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="relative h-10 w-10"
                  onClick={() => setFiltersOpen(true)}
                  aria-label={mobileFiltersActive ? "Filtros ativos" : "Filtros"}
                >
                  <SlidersHorizontal className="h-5 w-5" />
                  {mobileFiltersActive && (
                    <span
                      className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary"
                      aria-hidden
                    />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  onClick={() =>
                    setViewMode(viewMode === "grade" ? "lista" : "grade")
                  }
                  aria-label={viewMode === "grade" ? "Ver em lista" : "Ver grade"}
                >
                  {viewMode === "grade" ? (
                    <List className="h-5 w-5" />
                  ) : (
                    <LayoutGrid className="h-5 w-5" />
                  )}
                </Button>
              </div>
            </div>
            {viewMode === "grade" &&
              (gradeViewMode === "day" ? (
                <WeekDayStrip
                  selectedDate={selectedDate}
                  onSelect={setSelectedDate}
                />
              ) : (
                <div className="flex h-11 items-center overflow-hidden rounded-xl border bg-muted/30">
                  <button
                    type="button"
                    className="flex h-full w-11 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted"
                    onClick={() => stepGradePeriod(-1)}
                    aria-label={gradeViewMode === "month" ? "Mês anterior" : "Ano anterior"}
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div className="h-full min-w-0 flex-1 border-x border-border">
                    {gradeViewMode === "month" ? (
                      <MonthPicker
                        value={selectedDate}
                        onChange={setSelectedDate}
                        className="h-full w-full min-w-0 justify-center rounded-none border-0 text-base font-medium"
                      />
                    ) : (
                      <YearPicker
                        value={selectedDate}
                        onChange={setSelectedDate}
                        className="h-full w-full min-w-0 justify-center rounded-none border-0 text-base font-medium"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    className="flex h-full w-11 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted"
                    onClick={() => stepGradePeriod(1)}
                    aria-label={gradeViewMode === "month" ? "Próximo mês" : "Próximo ano"}
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              ))}
          </div>
        )}

        <Tabs
          value={viewMode}
          onValueChange={(v) => setViewMode(v as "grade" | "lista")}
          className="w-full flex flex-col flex-1 min-h-0"
        >
          {!isMobile && (
            <TabsList className="mb-0 w-full grid grid-cols-2">
              <TabsTrigger value="grade" className="gap-2">
                <LayoutGrid className="w-4 h-4" />
                Grade
              </TabsTrigger>
              <TabsTrigger value="lista" className="gap-2">
                <List className="w-4 h-4" />
                Agenda
              </TabsTrigger>
            </TabsList>
          )}

          <TabsContent
            value="grade"
            className={cn(
              "mt-0 flex flex-col flex-1 min-h-0 data-[state=inactive]:hidden",
              !isMobile && "pt-4",
            )}
          >
            {!isMobile && (
            <div className="stat-card mb-4 shrink-0">
              <div className="grid grid-cols-1 md:grid-cols-[auto_1fr_auto] gap-3 items-center">
                <div className="flex flex-wrap items-center justify-start gap-2 min-w-0">
                  <Tabs
                    value={gradeViewMode}
                    onValueChange={(v) =>
                      setGradeViewMode(v as "day" | "month" | "year")
                    }
                  >
                    <TabsList className="h-12 p-1 grid grid-cols-3">
                      <TabsTrigger
                        value="day"
                        className="text-sm font-medium px-4"
                      >
                        Dia
                      </TabsTrigger>
                      <TabsTrigger
                        value="month"
                        className="text-sm font-medium px-4"
                      >
                        Mês
                      </TabsTrigger>
                      <TabsTrigger
                        value="year"
                        className="text-sm font-medium px-4"
                      >
                        Ano
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
                <div className="flex flex-1 min-w-0 justify-center">
                  <div className="flex items-center border rounded-xl overflow-hidden bg-muted/30">
                    <button
                      type="button"
                      className="p-4 hover:bg-muted transition-colors h-14 flex items-center justify-center"
                      onClick={() =>
                        setSelectedDate((d) =>
                          gradeViewMode === "day"
                            ? subDays(d, 1)
                            : gradeViewMode === "month"
                              ? subMonths(d, 1)
                              : subYears(d, 1),
                        )
                      }
                      aria-label={
                        gradeViewMode === "day"
                          ? "Dia anterior"
                          : gradeViewMode === "month"
                            ? "Mês anterior"
                            : "Ano anterior"
                      }
                    >
                      <ChevronLeft className="w-6 h-6 text-muted-foreground" />
                    </button>
                    {gradeViewMode === "day" && (
                      <button
                        type="button"
                        className="px-4 h-14 text-sm font-medium border-l border-border hover:bg-muted"
                        onClick={() => setSelectedDate(new Date())}
                      >
                        Hoje
                      </button>
                    )}
                    <div
                      className={`${gradeViewMode === "day" ? "w-[220px]" : "w-[320px]"} min-h-[3.5rem] h-full flex items-center justify-center shrink-0 border-x border-border`}
                    >
                      {gradeViewMode === "day" && (
                        <DatePicker
                          value={selectedDate}
                          onChange={(d) => d && setSelectedDate(d)}
                          formatDate={formatTimelineDayLabel}
                          className="w-full min-w-0 flex items-center justify-center gap-2 text-base font-medium border-0 rounded-none h-full"
                        />
                      )}
                      {gradeViewMode === "month" && (
                        <MonthPicker
                          value={selectedDate}
                          onChange={setSelectedDate}
                          className="w-full min-w-0 border-0 rounded-none justify-center text-base font-medium h-full"
                        />
                      )}
                      {gradeViewMode === "year" && (
                        <YearPicker
                          value={selectedDate}
                          onChange={setSelectedDate}
                          className="w-full min-w-0 border-0 rounded-none justify-center text-base font-medium h-full"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      className="p-4 hover:bg-muted transition-colors h-14 flex items-center justify-center"
                      onClick={() =>
                        setSelectedDate((d) =>
                          gradeViewMode === "day"
                            ? addDays(d, 1)
                            : gradeViewMode === "month"
                              ? addMonths(d, 1)
                              : addYears(d, 1),
                        )
                      }
                      aria-label={
                        gradeViewMode === "day"
                          ? "Próximo dia"
                          : gradeViewMode === "month"
                            ? "Próximo mês"
                            : "Próximo ano"
                      }
                    >
                      <ChevronRight className="w-6 h-6 text-muted-foreground" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  <div className="relative min-w-[180px]">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Cliente, barbeiro ou serviço"
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      className="pl-8 h-10 w-full"
                    />
                  </div>
                  <Select value={gradeStatus} onValueChange={setGradeStatus}>
                    <SelectTrigger className="w-[130px]">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Todos</SelectItem>
                      <SelectItem value="pending">Pendente</SelectItem>
                      <SelectItem value="confirmed">Confirmado</SelectItem>
                      <SelectItem value="completed">Concluído</SelectItem>
                      <SelectItem value="cancelled">Cancelado</SelectItem>
                      <SelectItem value="no_show">Faltou</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col">
              {gradeViewMode === "day" && (
                <>
                  {appointmentsError && !isLoading && (
                    <ErrorState
                      className="mb-3"
                      message="Não conseguimos carregar a agenda. Confira a internet e tente de novo. Enquanto isso, os horários abaixo podem não mostrar os atendimentos."
                      onRetry={() => void refetchAppointments()}
                    />
                  )}
                  {isLoading && (
                    <DayTimelineSkeleton
                      barberCount={Math.max(barbers.length, 3)}
                    />
                  )}
                  {!isLoading && timeSlots.length === 0 && (
                    <div className="stat-card flex flex-1 min-h-0 items-center justify-center">
                      <EmptyState
                        icon={
                          <CalendarX className="h-12 w-12" strokeWidth={1.5} />
                        }
                        title="Barbearia fechada neste dia"
                        description={
                          selectedDayClosed.reason
                            ? `Motivo: ${selectedDayClosed.reason}`
                            : "Não há horários disponíveis para agendamento."
                        }
                      />
                    </div>
                  )}
                  {!isLoading && timeSlots.length > 0 && barbers.length === 0 && (
                    <div className="stat-card flex flex-1 min-h-0 items-center justify-center p-8">
                      <EmptyState
                        icon={<Users className="h-12 w-12" strokeWidth={1.5} />}
                        title="Cadastre um barbeiro para ver a grade"
                        description="Os horários são organizados por profissional. Adicione pelo menos um barbeiro em Barbeiros para visualizar os slots e criar agendamentos na grade."
                        action={
                          <Button
                            type="button"
                            className="mt-2"
                            onClick={() => navigate("/app/barbeiros")}
                          >
                            Ir para Barbeiros
                          </Button>
                        }
                      />
                    </div>
                  )}
                  {!isLoading && timeSlots.length > 0 && barbers.length > 0 && (
                    <DayTimeline
                      barbers={gradeBarbers}
                      appointments={gradeDayAppointments}
                      slots={timeSlots}
                      date={selectedDate}
                      unavailability={dayUnavailability}
                      onOpen={openEdit}
                      onCreate={openCreate}
                    />
                  )}
                </>
              )}

              {gradeViewMode === "month" && (
                <>
                  {monthLoading && <AgendamentosMonthSkeleton />}
                  {!monthLoading && (
                    <div className="stat-card h-full flex flex-col min-h-0">
                      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground mb-2 shrink-0">
                        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                          (d) => (
                            <div key={d}>{d}</div>
                          ),
                        )}
                      </div>
                      <div className="grid grid-cols-7 gap-1 flex-1 min-h-0 overflow-auto content-start">
                        {(() => {
                          const start = startOfMonth(selectedDate);
                          const end = endOfMonth(selectedDate);
                          const startPad = start.getDay();
                          const lastDay = end.getDate();
                          const days: (Date | null)[] = [];
                          for (let i = 0; i < startPad; i++) days.push(null);
                          for (let dayNum = 1; dayNum <= lastDay; dayNum++) {
                            days.push(
                              new Date(
                                selectedDate.getFullYear(),
                                selectedDate.getMonth(),
                                dayNum,
                              ),
                            );
                          }
                          return days.map((day, i) => {
                            if (!day)
                              return (
                                <div
                                  key={`pad-${i}`}
                                  className="min-h-[4.5rem] rounded bg-muted/20"
                                />
                              );
                            const dayStr = format(day, "yyyy-MM-dd");
                            const dayCount = gradeMonthAppointments.filter(
                              (a) => appointmentDayKey(a.scheduled_date) === dayStr,
                            ).length;
                            return (
                              <button
                                type="button"
                                key={dayStr}
                                className="min-h-[4.5rem] cursor-pointer rounded border border-border p-2 overflow-hidden text-left flex flex-col gap-1.5 hover:bg-muted/30 transition-colors"
                                aria-label={
                                  dayCount > 0
                                    ? `${format(day, "d 'de' MMMM", { locale: ptBR })}, ${dayCount} agendamento${dayCount > 1 ? "s" : ""}`
                                    : format(day, "d 'de' MMMM", { locale: ptBR })
                                }
                                onClick={() => {
                                  setSelectedDate(day);
                                  setGradeViewMode("day");
                                }}
                              >
                                <div className="text-xs font-medium text-muted-foreground">
                                  {format(day, "d")}
                                </div>
                                {dayCount > 0 && (
                                  <AppointmentDayDots count={dayCount} />
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  )}
                </>
              )}

              {gradeViewMode === "year" && (
                <div className="stat-card h-full flex flex-col min-h-0 overflow-auto">
                  {yearLoading ? (
                    <AgendamentosMonthSkeleton />
                  ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {Array.from({ length: 12 }, (_, i) => {
                      const monthDate = new Date(gradeYear, i, 1);
                      const monthLabel = format(monthDate, "MMMM", {
                        locale: ptBR,
                      });
                      const startPad = monthDate.getDay();
                      const lastDay = endOfMonth(monthDate).getDate();
                      const cells: (Date | null)[] = [];
                      for (let p = 0; p < startPad; p++) cells.push(null);
                      for (let dayNum = 1; dayNum <= lastDay; dayNum++) {
                        cells.push(new Date(gradeYear, i, dayNum));
                      }
                      return (
                        <div
                          key={i}
                          className="rounded-lg border border-border p-3"
                        >
                          <button
                            type="button"
                            className="mb-2 text-sm font-medium capitalize text-foreground hover:text-primary"
                            onClick={() => {
                              setSelectedDate(monthDate);
                              setGradeViewMode("month");
                            }}
                          >
                            {monthLabel}
                          </button>
                          <div className="grid grid-cols-7 gap-y-1">
                            {cells.map((day, idx) => {
                              if (!day) {
                                return <span key={`pad-${i}-${idx}`} />;
                              }
                              const dayStr = format(day, "yyyy-MM-dd");
                              const count = yearCounts.get(dayStr) ?? 0;
                              return (
                                <button
                                  key={dayStr}
                                  type="button"
                                  className="flex cursor-pointer flex-col items-center gap-0.5 rounded py-0.5 hover:bg-muted"
                                  aria-label={
                                    count > 0
                                      ? `${format(day, "d 'de' MMMM", { locale: ptBR })}, ${count} agendamento${count > 1 ? "s" : ""}`
                                      : format(day, "d 'de' MMMM", { locale: ptBR })
                                  }
                                  onClick={() => {
                                    setSelectedDate(day);
                                    setGradeViewMode("day");
                                  }}
                                >
                                  <span className="text-[11px] leading-none text-muted-foreground">
                                    {day.getDate()}
                                  </span>
                                  <AppointmentDayDots count={count} size="sm" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent
            value="lista"
            className="mt-0 flex flex-col flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden"
          >
            <div className="flex flex-col flex-1 min-h-0 gap-4">
              {!isMobile && (
              <FiltersBar
                left={
                  <FiltersBarField label="Buscar" width="barber">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="Cliente, barbeiro ou serviço"
                        value={filterSearch}
                        onChange={(e) => setFilterSearch(e.target.value)}
                        className="pl-8 h-10 w-full min-w-[160px]"
                      />
                    </div>
                  </FiltersBarField>
                }
                center={
                  <FiltersBarField label="Período" width="date">
                    <DateRangePicker
                      value={listRange}
                      onChange={setListRange}
                      className="w-full"
                    />
                  </FiltersBarField>
                }
                right={
                  <FiltersBarField label="Status" width="status">
                    <Select value={listStatus} onValueChange={setListStatus}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">Todos</SelectItem>
                        <SelectItem value="pending">Pendente</SelectItem>
                        <SelectItem value="confirmed">Confirmado</SelectItem>
                        <SelectItem value="completed">Concluído</SelectItem>
                        <SelectItem value="cancelled">Cancelado</SelectItem>
                        <SelectItem value="no_show">Faltou</SelectItem>
                      </SelectContent>
                    </Select>
                  </FiltersBarField>
                }
              />
              )}
              {listLoading ? (
                <AgendamentosListSkeleton />
              ) : listError ? (
                <ErrorState
                  className="flex-1"
                  message="Não conseguimos carregar a agenda. Confira a internet e tente de novo."
                  onRetry={() => void refetchList()}
                />
              ) : listAppointments.length === 0 ? (
                <div className="stat-card flex flex-1 min-h-0 flex-col gap-3 items-center justify-center py-12">
                  <EmptyState
                    icon={<List className="h-12 w-12" strokeWidth={1.5} />}
                    title={
                      filterSearch.trim() || listStatus !== "__all__"
                        ? "Nenhum agendamento para os filtros selecionados"
                        : "Nenhum agendamento no período"
                    }
                    description={
                      filterSearch.trim() || listStatus !== "__all__"
                        ? "Tente outros filtros ou amplie o período."
                        : "Não há agendamentos no intervalo escolhido."
                    }
                  />
                  {(filterSearch.trim() || listStatus !== "__all__") && (
                    <div className="flex justify-center">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetListFilters}
                      >
                        Limpar filtros
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-y-auto flex-1 min-h-0 -mx-1 px-1 pb-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {listAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openEdit(apt)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openEdit(apt);
                        }
                      }}
                      aria-label={`Agendamento de ${apt.client_name}, ${formatAppointmentDateTimeVerbose(apt.scheduled_date, apt.scheduled_time)}`}
                      className="stat-card p-4 flex flex-col gap-2 min-h-[140px] cursor-pointer hover:ring-2 hover:ring-primary/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-shadow rounded-lg"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <EntityAvatar name={apt.client_name} photoUrl={apt.client_photo_url} size="sm" className="shrink-0" />
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">
                              {apt.client_name}
                            </p>
                            {apt.client_phone && (
                              <p className="text-xs text-muted-foreground">
                                {formatPhoneDisplay(apt.client_phone)}
                              </p>
                            )}
                          </div>
                        </div>
                        <span onClick={(e) => e.stopPropagation()}>
                          <EntityActionsMenu
                            onEdit={() => openEdit(apt)}
                            onDelete={() => setCancelTarget(apt)}
                            aria-label="Menu do agendamento"
                          />
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {formatAppointmentDateTimeVerbose(
                          apt.scheduled_date,
                          apt.scheduled_time,
                        )}
                      </p>
                      <p className="text-sm">
                        <span className="text-muted-foreground">
                          Barbeiro:{" "}
                        </span>
                        <span className="inline-flex items-center gap-1.5 align-middle font-medium">
                          <EntityAvatar name={apt.barber_name} photoUrl={apt.barber_photo_url} size="xs" className="h-5 w-5 text-[8px]" />
                          {apt.barber_name}
                        </span>
                      </p>
                      <p className="text-sm">
                        <span className="text-muted-foreground">Serviço: </span>
                        {serviceLabel(apt.service_names, apt.service_name)}
                      </p>
                      <div className="flex items-center justify-between mt-1">
                        <span
                          className={
                            apt.status === "completed"
                              ? "text-success text-sm font-medium"
                              : apt.status === "cancelled" ||
                                  apt.status === "no_show"
                                ? "text-muted-foreground text-sm"
                                : "text-warning text-sm font-medium"
                          }
                        >
                          {apt.status === "pending"
                            ? "Pendente"
                            : apt.status === "confirmed"
                              ? "Confirmado"
                              : apt.status === "completed"
                                ? "Concluído"
                                : apt.status === "cancelled"
                                  ? "Cancelado"
                                  : "Faltou"}
                        </span>
                        <span className="font-medium text-foreground">
                          {formatBRL(apt.price)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <MobileCreateButton label="Novo agendamento" onClick={openCreateFromButton} />

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side="bottom"
          className="rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <SheetHeader className="text-left">
            <SheetTitle>Filtros</SheetTitle>
            <SheetDescription className="sr-only">
              Busca e status dos agendamentos
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            {viewMode === "lista" && (
              <div className="space-y-2">
                <Label>Período</Label>
                <DateRangePicker
                  value={listRange}
                  onChange={setListRange}
                  className="w-full"
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="agendamentos-filtro-busca">Buscar</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="agendamentos-filtro-busca"
                  placeholder="Cliente, barbeiro ou serviço"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  className="h-11 w-full pl-8 text-base"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={activeStatus} onValueChange={setActiveStatus}>
                <SelectTrigger className="h-11 w-full" aria-label="Status">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos</SelectItem>
                  <SelectItem value="pending">Pendente</SelectItem>
                  <SelectItem value="confirmed">Confirmado</SelectItem>
                  <SelectItem value="completed">Concluído</SelectItem>
                  <SelectItem value="cancelled">Cancelado</SelectItem>
                  <SelectItem value="no_show">Faltou</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-6 flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              onClick={clearMobileFilters}
              disabled={!mobileFiltersActive}
            >
              Limpar
            </Button>
            <Button
              type="button"
              className="h-11 flex-1"
              onClick={() => setFiltersOpen(false)}
            >
              Ver resultados
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <StepFlowDialog
        open={formOpen && !editingAppointment}
        onOpenChange={(o) => {
          setFormOpen(o);
          if (!o) setSlotForCreate(null);
        }}
        title="Novo agendamento"
        reviewItems={appointmentReviewItems}
        submitLabel="Criar agendamento"
        reviewFooter={appointmentNotesField}
        submitting={createMutation.isPending}
        onSubmit={async () => {
          const ok = await form.trigger();
          if (!ok) return;
          await onSubmit(form.getValues());
        }}
        steps={createAppointmentSteps}
      />

      <StepFlowDialog
        open={formOpen && !!editingAppointment && isMobile && appointmentModalMode === "edit"}
        onOpenChange={(o) => {
          if (o) return;
          const snap = editFormSnapshotRef.current;
          if (snap) form.reset(snap);
          setAppointmentModalMode("view");
        }}
        mode="edit"
        title="Editar agendamento"
        submitLabel="Salvar"
        submitting={updateMutation.isPending || createMutation.isPending}
        steps={createAppointmentSteps}
        reviewItems={appointmentReviewItems}
        reviewFooter={appointmentNotesField}
        onSubmit={async () => {
          await form.handleSubmit(onSubmit)();
        }}
      />

      <EntityFormDialog
        open={formOpen && !!editingAppointment && !(isMobile && appointmentModalMode === "edit")}
        onOpenChange={setFormOpen}
        title="Revisar agendamento"
        description={
          appointmentModalMode === "view"
            ? "Confira os dados e confirme com o cliente."
            : "Altere os dados e salve."
        }
        contentClassName="sm:max-w-3xl"
        headerActions={
          editingAppointment && appointmentModalMode === "view" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10 gap-1.5"
              onClick={() => setAppointmentModalMode("edit")}
            >
              <Pencil className="h-3.5 w-3.5" />
              Editar
            </Button>
          ) : undefined
        }
        footer={
          editingAppointment && appointmentModalMode === "view" ? (
            reviewFooter
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  const snap = editFormSnapshotRef.current;
                  if (snap) form.reset(snap);
                  setAppointmentModalMode("view");
                }}
              >
                Cancelar edição
              </Button>
              <Button
                onClick={form.handleSubmit(onSubmit)}
                disabled={updateMutation.isPending || createMutation.isPending || editDayClosed.closed}
              >
                Salvar alterações
              </Button>
            </>
          )
        }
      >
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {editingAppointment && appointmentModalMode === "view" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EntityAvatar
                        name={editingAppointment.client_name}
                        photoUrl={editingAppointment.client_photo_url}
                        size="md"
                      />
                      <p className="text-lg font-semibold text-foreground">
                        {editingAppointment.client_name}
                      </p>
                      <span
                        className={[
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border",
                          watchedStatus === "completed"
                            ? "bg-success/10 text-success border-success/20"
                            : watchedStatus === "confirmed"
                              ? "bg-accent/10 text-accent border-accent/20"
                              : watchedStatus === "pending"
                                ? "bg-warning/10 text-warning border-warning/20"
                                : watchedStatus === "no_show"
                                  ? "bg-muted text-muted-foreground border-border"
                                  : "bg-destructive/10 text-destructive border-destructive/20",
                        ].join(" ")}
                      >
                        {watchedStatus === "pending"
                          ? "Pendente"
                          : watchedStatus === "confirmed"
                            ? "Confirmado"
                            : watchedStatus === "completed"
                              ? "Concluído"
                              : watchedStatus === "cancelled"
                                ? "Cancelado"
                                : "Faltou"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-2 pr-1">
                        <Phone className="h-4 w-4" />
                        {formatPhoneEditable(editingAppointment.client_phone)}
                      </span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted transition-colors"
                        onClick={() => {
                          const digits = String(
                            editingAppointment.client_phone ?? "",
                          ).replace(/\D/g, "");
                          if (!digits) return;
                          navigator.clipboard.writeText(digits);
                          toastSuccess("Telefone copiado.");
                        }}
                        aria-label="Copiar telefone"
                      >
                        <Copy className="h-4 w-4" />
                        Copiar
                      </button>
                      <a
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted transition-colors"
                        href={`tel:${String(editingAppointment.client_phone ?? "").replace(/\D/g, "")}`}
                      >
                        <PhoneCall className="h-4 w-4" />
                        Ligar
                      </a>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 hover:bg-green-600/10 hover:text-green-600 hover:border-green-600/30"
                    asChild
                  >
                    <a
                      href={getClientWhatsAppUrl(
                        editingAppointment.client_phone,
                        [
                          `Olá, ${editingAppointment.client_name}!`,
                          `Aqui é da ${barbershop?.name ?? "NavalhIA"}.`,
                          "",
                          `Sobre seu agendamento em ${String(editDateStr ?? editingAppointment.scheduled_date).slice(0, 10)} às ${String(watchedTime ?? editingAppointment.scheduled_time).slice(0, 5)}.`,
                          `Serviço(s): ${
                            selectedServices.length > 0
                              ? selectedServices.map((s) => s.name).join(", ")
                              : serviceLabel(
                                  editingAppointment.service_names,
                                  editingAppointment.service_name,
                                )
                          }`,
                          `Valor: R$ ${Number(watchedPrice ?? editingAppointment.price ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                        ].join("\n"),
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="h-4 w-4" />
                      WhatsApp
                    </a>
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                    <p className="text-xs text-muted-foreground">Agendamento</p>
                    <p className="mt-1 text-sm font-medium text-foreground flex items-start gap-2">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      {formatAppointmentDateTime(
                        editDateStr,
                        watchedTime ?? editingAppointment.scheduled_time,
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                    <p className="text-xs text-muted-foreground">Barbeiro</p>
                    <p className="mt-1 flex items-center gap-2 text-sm font-medium text-foreground">
                      <EntityAvatar
                        name={barbers.find((b) => b.id === editBarberId)?.name ?? editingAppointment.barber_name}
                        photoUrl={
                          barbers.find((b) => b.id === editBarberId)?.photo_url ??
                          editingAppointment.barber_photo_url
                        }
                        size="xs"
                      />
                      {(barbers.find((b) => b.id === editBarberId)?.name ??
                        editingAppointment.barber_name) ||
                        "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                    <p className="text-xs text-muted-foreground">Duração</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {computedTotals.totalDuration} min
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                    <p className="text-xs text-muted-foreground">Valor</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      R${" "}
                      {Number(
                        watchedPrice ?? editingAppointment.price ?? 0,
                      ).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  </div>
                  {editingAppointment.commission_amount != null && (
                    <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                      <p className="text-xs text-muted-foreground">Comissão</p>
                      <p className="mt-1 text-sm font-medium text-foreground">
                        R${" "}
                        {Number(editingAppointment.commission_amount).toLocaleString(
                          "pt-BR",
                          { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                        )}
                      </p>
                    </div>
                  )}
                  <div
                    className={`rounded-lg border border-border/60 bg-muted/30 px-4 py-3 ${
                      editingAppointment.commission_amount == null
                        ? "sm:col-span-2"
                        : ""
                    }`}
                  >
                    <p className="text-xs text-muted-foreground">Serviços</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {selectedServices.length > 0
                        ? serviceLabel(selectedServices.map((s) => s.name))
                        : serviceLabel(
                            editingAppointment.service_names,
                            editingAppointment.service_name,
                          )}
                    </p>
                  </div>
                </div>
              </div>
            )}
            {editingAppointment && appointmentModalMode === "edit" && (
              <div className="grid gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="barber_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Barbeiro (mover){" "}
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <EntitySelectWithCreate
                          value={field.value}
                          onValueChange={field.onChange}
                          options={barbers.map((b) => ({
                            value: b.id,
                            label: b.name,
                          }))}
                          placeholder="Selecione o barbeiro"
                          createLabel="Criar novo barbeiro"
                          onSelectCreate={openQuickCreateBarber}
                          emptyTitle="Nenhum barbeiro cadastrado ainda"
                          emptyDescription="Cadastre agora e ele já fica selecionado."
                          triggerClassName="w-full"
                        />
                      </FormControl>
                      {editingAppointment &&
                        field.value !== editingAppointment.barber_id && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Ao salvar, este agendamento será cancelado e um novo
                            será criado para o barbeiro escolhido.
                          </p>
                        )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="scheduled_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Data e horário{" "}
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <DateHourPicker
                          value={{
                            date:
                              field.value &&
                              /^\d{4}-\d{2}-\d{2}$/.test(field.value)
                                ? new Date(field.value + "T12:00:00")
                                : null,
                            time:
                              form.watch("scheduled_time")?.slice(0, 5) ||
                              "09:00",
                          }}
                          onChange={({ date, time }) => {
                            if (date)
                              field.onChange(format(date, "yyyy-MM-dd"));
                            form.setValue(
                              "scheduled_time",
                              time?.slice(0, 5) || "09:00",
                              { shouldValidate: true },
                            );
                          }}
                          placeholder="Selecione data e hora"
                          timeStep={30}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {editingAppointment ? (
                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Status</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value ?? "confirmed"}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Status" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="pending">Pendente</SelectItem>
                            <SelectItem value="confirmed">
                              Confirmado
                            </SelectItem>
                            <SelectItem value="completed">Concluído</SelectItem>
                            <SelectItem value="no_show">
                              Faltou
                            </SelectItem>
                            <SelectItem value="cancelled">Cancelado</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}

                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="service_ids"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Serviços <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <EntityMultiSelectWithCreate
                            value={field.value}
                            onChange={field.onChange}
                            options={services.map((s) => ({
                              value: s.id,
                              label: s.name,
                              subtitle: `${formatBRL(s.price)} · ${s.duration_minutes} min`,
                            }))}
                            placeholder="Selecione os serviços"
                            createLabel="Criar novo serviço"
                            onSelectCreate={openQuickCreateService}
                            emptyTitle="Nenhum serviço cadastrado"
                            emptyDescription="Cadastre um serviço para agendar."
                            emptyActionLabel="Cadastrar serviço"
                            onEmptyAction={openQuickCreateService}
                            trigger={
                              <button
                                type="button"
                                className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm"
                              >
                                {field.value.length === 0
                                  ? "Selecione os serviços"
                                  : field.value.length === 1
                                    ? (services.find(
                                        (s) => s.id === field.value[0],
                                      )?.name ?? "1 serviço")
                                    : `${field.value.length} serviços`}
                                <ChevronRight className="h-4 w-4 rotate-90 opacity-50" />
                              </button>
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Valor (R$)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="decimal"
                            step="0.5"
                            min={0}
                            value={Number(field.value ?? 0)}
                            onChange={(e) => {
                              setPriceManuallyEdited(true);
                              field.onChange(Number(e.target.value));
                            }}
                          />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">
                          Duração:{" "}
                          <span className="font-medium">
                            {computedTotals.totalDuration} min
                          </span>
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {editingAppointment && editDayClosed.closed && (
                  <p
                    role="alert"
                    className="md:col-span-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  >
                    {closedDayMessage(editDayClosed)}. Escolha outra data para salvar.
                  </p>
                )}
                {editingAppointment && !editDayClosed.closed && (
                  <div className="md:col-span-2">
                    <FormField
                      control={form.control}
                      name="scheduled_time"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            Horário <span className="text-destructive">*</span>
                          </FormLabel>
                          <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-input bg-background p-2 scrollbar-thin">
                            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                              {editSlotsToShow.map((t) => {
                                const available =
                                  isEditTimeAvailable(t) || t === field.value;
                                const selected = field.value === t;
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    disabled={!available}
                                    onClick={() => field.onChange(t)}
                                    className={[
                                      "h-10 rounded-md border text-sm font-medium transition-colors",
                                      selected
                                        ? "bg-primary text-primary-foreground border-primary"
                                        : "bg-background border-input hover:bg-muted",
                                      !available &&
                                        "opacity-50 cursor-not-allowed hover:bg-background",
                                    ]
                                      .filter(Boolean)
                                      .join(" ")}
                                  >
                                    {t}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                )}
              </div>
            )}
          </form>
        </Form>
      </EntityFormDialog>

      {cancelTarget && (
        <ConfirmDialog
          open={!!cancelTarget}
          onOpenChange={(open) => !open && setCancelTarget(null)}
          title="Cancelar agendamento"
          description="Tem certeza que deseja cancelar este agendamento?"
          confirmLabel="Cancelar agendamento"
          variant="destructive"
          onConfirm={handleCancel}
        />
      )}

      <Dialog
        open={!!completeTarget}
        onOpenChange={(open) => {
          if (!open) setCompleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Concluir agendamento</DialogTitle>
            <DialogDescription>
              Informe o horário em que o serviço foi finalizado. O restante do
              período ficará disponível para novos agendamentos.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor="complete-time">Horário de término</Label>
              <Input
                id="complete-time"
                type="time"
                value={completeTime}
                onChange={(e) => setCompleteTime(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCompleteTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => {
                if (!completeTarget) return;
                const time = completeTime.trim().slice(0, 5);
                if (!/^\d{2}:\d{2}$/.test(time)) {
                  toastError("Informe um horário válido (HH:mm).");
                  return;
                }
                inlineUpdateMutation
                  .mutateAsync({
                    id: completeTarget.id,
                    body: { status: "completed", completed_time: time },
                  })
                  .then(() => {
                    toastSuccess("Marcado como concluído.");
                    setCompleteTarget(null);
                    setFormOpen(false);
                  })
                  .catch((e) =>
                    toastError("Não foi possível concluir.", e),
                  );
              }}
              disabled={inlineUpdateMutation.isPending}
            >
              Concluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EntityFormDialog
        open={createClientOpen}
        onOpenChange={setCreateClientOpen}
        title="Novo cliente"
        description="Preencha os dados do cliente para usar no agendamento."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCreateClientOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={createClientForm.handleSubmit((v) => {
                if (selectedScope === "__all__" && !v.barbershop_id) {
                  createClientForm.setError("barbershop_id", {
                    message: "Selecione a filial.",
                  });
                  return;
                }
                createClientMutation.mutate(v);
              })}
              disabled={createClientMutation.isPending}
            >
              Criar
            </Button>
          </>
        }
      >
        <Form {...createClientForm}>
          <form
            onSubmit={createClientForm.handleSubmit((v) => {
              if (selectedScope === "__all__" && !v.barbershop_id) {
                createClientForm.setError("barbershop_id", {
                  message: "Selecione a filial.",
                });
                return;
              }
              createClientMutation.mutate(v);
            })}
            className="space-y-4"
          >
            {selectedScope === "__all__" &&
              profile?.barbershops &&
              profile.barbershops.length > 0 && (
                <FormField
                  control={createClientForm.control}
                  name="barbershop_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Filial <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={field.value || ""}
                        onValueChange={field.onChange}
                        required
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Selecione a filial" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {profile.barbershops.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            <FormField
              control={createClientForm.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome *</FormLabel>
                  <FormControl>
                    <Input placeholder="Nome completo" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createClientForm.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefone *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="(11) 99999-9999"
                      value={formatPhoneBR(field.value)}
                      onChange={(e) =>
                        field.onChange(
                          parsePhoneBR(e.target.value).slice(0, 11),
                        )
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createClientForm.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="email@exemplo.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createClientForm.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações</FormLabel>
                  <FormControl>
                    <Input placeholder="Observações" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      </EntityFormDialog>

      <EntityFormDialog
        open={createBarberOpen}
        onOpenChange={setCreateBarberOpen}
        title="Novo barbeiro"
        description="Preencha os dados do barbeiro para usar no agendamento."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCreateBarberOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={createBarberForm.handleSubmit((v) => {
                if (selectedScope === "__all__" && !v.barbershop_id) {
                  createBarberForm.setError("barbershop_id", {
                    message: "Selecione a filial.",
                  });
                  return;
                }
                createBarberMutation.mutate(v);
              })}
              disabled={createBarberMutation.isPending}
            >
              Criar
            </Button>
          </>
        }
      >
        <Form {...createBarberForm}>
          <form
            onSubmit={createBarberForm.handleSubmit((v) => {
              if (selectedScope === "__all__" && !v.barbershop_id) {
                createBarberForm.setError("barbershop_id", {
                  message: "Selecione a filial.",
                });
                return;
              }
              createBarberMutation.mutate(v);
            })}
            className="space-y-4"
          >
            {selectedScope === "__all__" &&
              profile?.barbershops &&
              profile.barbershops.length > 0 && (
                <FormField
                  control={createBarberForm.control}
                  name="barbershop_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Filial <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={field.value || ""}
                        onValueChange={field.onChange}
                        required
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Selecione a filial" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {profile.barbershops.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            <FormField
              control={createBarberForm.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome *</FormLabel>
                  <FormControl>
                    <Input placeholder="Nome do barbeiro" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createBarberForm.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefone</FormLabel>
                  <FormControl>
                    <Input placeholder="Telefone" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createBarberForm.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="email@exemplo.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createBarberForm.control}
              name="status"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Status</FormLabel>
                  <Select value={field.value ?? ""} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="active">Ativo</SelectItem>
                      <SelectItem value="break">Intervalo</SelectItem>
                      <SelectItem value="inactive">Inativo</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createBarberForm.control}
              name="commission_percentage"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Comissão (%)</FormLabel>
                  <FormControl>
                    <Input type="number" min={0} max={100} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      </EntityFormDialog>

      <EntityFormDialog
        open={createServiceOpen}
        onOpenChange={setCreateServiceOpen}
        title="Novo serviço"
        description="Preencha os dados do serviço para usar no agendamento."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCreateServiceOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={createServiceForm.handleSubmit((v) => {
                if (selectedScope === "__all__" && !v.barbershop_id) {
                  createServiceForm.setError("barbershop_id", {
                    message: "Selecione a filial.",
                  });
                  return;
                }
                createServiceMutation.mutate(v);
              })}
              disabled={createServiceMutation.isPending}
            >
              Criar
            </Button>
          </>
        }
      >
        <Form {...createServiceForm}>
          <form
            onSubmit={createServiceForm.handleSubmit((v) => {
              if (selectedScope === "__all__" && !v.barbershop_id) {
                createServiceForm.setError("barbershop_id", {
                  message: "Selecione a filial.",
                });
                return;
              }
              createServiceMutation.mutate(v);
            })}
            className="space-y-4"
          >
            {selectedScope === "__all__" &&
              profile?.barbershops &&
              profile.barbershops.length > 0 && (
                <FormField
                  control={createServiceForm.control}
                  name="barbershop_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Filial <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={field.value || ""}
                        onValueChange={field.onChange}
                        required
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Selecione a filial" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {profile.barbershops.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            <FormField
              control={createServiceForm.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome *</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Corte masculino" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createServiceForm.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição</FormLabel>
                  <FormControl>
                    <Input placeholder="Descrição" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createServiceForm.control}
              name="price"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Preço (R$) *</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.01" min={0} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createServiceForm.control}
              name="duration_minutes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Duração (min) *</FormLabel>
                  <FormControl>
                    <Input type="number" min={1} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={createServiceForm.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-1">
                    Categoria
                    <FieldInfo label="Sobre a categoria" text={SERVICE_CATEGORY_HELP} />
                  </FormLabel>
                  <Select value={field.value ?? ""} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="corte">Corte</SelectItem>
                      <SelectItem value="combo">Combo</SelectItem>
                      <SelectItem value="barba">Barba</SelectItem>
                      <SelectItem value="adicional">Adicional</SelectItem>
                      <SelectItem value="tratamento">Tratamento</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      </EntityFormDialog>
    </>
  );
}
