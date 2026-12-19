import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  Search,
  Phone,
  Calendar,
  DollarSign,
  Trophy,
  User,
  LayoutGrid,
  LayoutList,
  AlertTriangle,
  SlidersHorizontal,
} from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { clientsApi, whatsappApi, ApiError, type Client } from "@/lib/api";
import { EntityAvatar } from "@/components/EntityAvatar";
import { PhotoEditor } from "@/components/PhotoEditor";
import { ReviewNotesField } from "@/components/clients/ReviewNotesField";
import {
  ConfirmDialog,
  EntityActionsMenu,
  EntityFormDialog,
  StepChoiceCard,
  StepFlowDialog,
  type StepFlowStep,
  type StepReviewItem,
} from "@/components/shared";
import { getBarbershopName, getDefaultBarbershopId, shouldAskBarbershop } from "@/lib/barbershop";
import { toastError, withToast } from "@/lib/toast-helpers";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatPhoneDisplay, formatPhoneEditable, parsePhoneBR } from "@/lib/input-masks";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ClientDrawer } from "@/components/clients/ClientDrawer";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { MobileCreateButton } from "@/components/layout/MobileCreateButton";
import { formatPhone } from "@/lib/format";

const clientSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  phone: z
    .string()
    .min(10, "Telefone deve ter pelo menos 10 dígitos")
    .max(15, "Telefone deve ter no máximo 15 dígitos")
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

type ClientFormValues = z.infer<typeof clientSchema>;

type ReactivationStatus = "active" | "at_risk" | "churned" | "returning" | "unknown";

const REACTIVATION_LABELS: Record<ReactivationStatus, string> = {
  active: "Ativo",
  at_risk: "Em risco",
  churned: "Perdido",
  returning: "Retornando",
  unknown: "Desconhecido",
};

const REACTIVATION_VARIANTS: Record<ReactivationStatus, "default" | "secondary" | "destructive" | "outline"> = {
  active: "default",
  at_risk: "secondary",
  churned: "destructive",
  returning: "outline",
  unknown: "outline",
};

function ReactivationBadge({ status }: { status?: string | null }) {
  if (!status || status === "unknown") return null;
  const s = status as ReactivationStatus;
  return (
    <Badge variant={REACTIVATION_VARIANTS[s] ?? "outline"} className="text-xs shrink-0">
      {REACTIVATION_LABELS[s] ?? s}
    </Badge>
  );
}

function formatDate(dateString: string | null | undefined) {
  if (!dateString) return "—";
  return new Date(dateString).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

export default function Clientes() {
  const queryClient = useQueryClient();
  const { profile, selectedScope } = useAuth();
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 300);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [reactivationFilter, setReactivationFilter] = useState<string>("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  useMobilePageTitle("Clientes");
  const isMobile = useIsMobile();
  const [drawerClient, setDrawerClient] = useState<Client | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);

  const {
    data: clients = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["clients", search, reactivationFilter],
    queryFn: () =>
      clientsApi.list({
        search: search || undefined,
        reactivation_status: reactivationFilter || undefined,
      }),
  });

  const createMutation = useMutation({
    mutationFn: (body: ClientFormValues) =>
      clientsApi.create({
        name: body.name,
        phone: body.phone,
        email: body.email || undefined,
        notes: body.notes || undefined,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      setCreateOpen(false);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      clientsApi.update(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      setFormOpen(false);
      setEditingClient(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => clientsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      setDeleteTarget(null);
    },
  });

  const form = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
    defaultValues: { name: "", phone: "", email: "", notes: "", barbershop_id: "" },
  });

  const openCreate = () => {
    setEditingClient(null);
    setFormOpen(false);
    form.reset({
      name: "",
      phone: "",
      email: "",
      notes: "",
      barbershop_id: getDefaultBarbershopId(
        selectedScope === "__all__" ? "__all__" : profile?.barbershop_id,
        profile,
      ),
    });
    setCreateOpen(true);
  };

  const openEdit = (client: Client) => {
    setEditingClient(client);
    form.reset({
      name: client.name,
      phone: parsePhoneBR(client.phone ?? ""),
      email: client.email ?? "",
      notes: client.notes ?? "",
    });
    setFormOpen(true);
  };

  const openDrawer = (client: Client) => {
    setDrawerClient(client);
  };

  // Deep links: ?editar=<id> abre o formulário de edição; ?cliente=<id> abre a ficha.
  const [searchParams, setSearchParams] = useSearchParams();
  const editarId = searchParams.get("editar");
  const clienteId = searchParams.get("cliente");
  useEffect(() => {
    const targetId = editarId ?? clienteId;
    if (!targetId) return;
    const mode = editarId ? "edit" : "view";
    let cancelled = false;
    const clearParam = () =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(mode === "edit" ? "editar" : "cliente");
          return next;
        },
        { replace: true },
      );
    const apply = (c: Client) => {
      if (cancelled) return;
      if (mode === "edit") openEdit(c);
      else openDrawer(c);
      clearParam();
    };
    const found = clients.find((c) => c.id === targetId);
    if (found) {
      apply(found);
    } else {
      clientsApi
        .get(targetId)
        .then(apply)
        .catch(() => {
          if (!cancelled) {
            toastError("Não encontramos este cliente.");
            clearParam();
          }
        });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editarId, clienteId]);

  const onSubmit = async (values: ClientFormValues) => {
    if (!editingClient) return;
    await withToast(
      updateMutation.mutateAsync({
        id: editingClient.id,
        body: {
          name: values.name,
          phone: values.phone,
          email: values.email || undefined,
          notes: values.notes || undefined,
        },
      }),
      { successMessage: "Cliente atualizado.", errorMessage: "Erro ao atualizar cliente." },
    );
  };

  const onCreateSubmit = async () => {
    const ok = await form.trigger();
    if (!ok) {
      toastError("Revise os dados do cliente.");
      return;
    }
    const values = form.getValues();
    if (selectedScope === "__all__" && !values.barbershop_id) {
      form.setError("barbershop_id", { message: "Selecione a filial." });
      return;
    }
    await withToast(createMutation.mutateAsync(values), {
      successMessage: "Cliente criado.",
      errorMessage: "Erro ao criar cliente.",
    });
  };

  const validateFields = (fields: (keyof ClientFormValues)[]) => async () => {
    const ok = await form.trigger(fields);
    if (ok) return null;
    for (const f of fields) {
      const msg = form.formState.errors[f]?.message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "Revise os dados.";
  };

  const watched = form.watch();
  const isEditing = !!editingClient;
  const askBarbershop = !isEditing && shouldAskBarbershop(selectedScope, profile);

  /** Etapas compartilhadas: criação (passo a passo) e edição no mobile (lápis do "Confere?"). */
  const clientSteps: StepFlowStep[] = [
    {
      id: "filial",
      question: "Em qual filial este cliente é atendido?",
      incentive: "Você pode ajustar depois.",
      skip: !askBarbershop,
      validate: () => (form.getValues("barbershop_id") ? null : "Selecione a filial."),
      content: (
        <div role="radiogroup" className="space-y-2">
          {(profile?.barbershops ?? []).map((b) => (
            <StepChoiceCard
              key={b.id}
              selected={watched.barbershop_id === b.id}
              onSelect={() => form.setValue("barbershop_id", b.id, { shouldDirty: true })}
              title={b.name}
            />
          ))}
        </div>
      ),
    },
    {
      id: "nome",
      question: "Qual o nome do cliente?",
      incentive: "Como aparece na agenda e no WhatsApp.",
      validate: validateFields(["name"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Nome do cliente</FormLabel>
                <FormControl>
                  <Input placeholder="Nome completo" aria-label="Nome do cliente" autoFocus className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "whatsapp",
      question: "Qual o WhatsApp dele?",
      incentive: "É por ele que o cliente recebe lembretes e confirmações.",
      validate: validateFields(["phone"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">WhatsApp</FormLabel>
                <FormControl>
                  <Input
                    type="tel"
                    inputMode="tel"
                    aria-label="WhatsApp"
                    autoFocus
                    className="h-12 text-base"
                    placeholder="+55 (45) 99999-9999"
                    value={formatPhoneEditable(field.value)}
                    onChange={(e) => field.onChange(parsePhoneBR(e.target.value).slice(0, 15))}
                  />
                </FormControl>
                <p className="text-xs text-muted-foreground">DDI + DDD. Ex.: +55 45 99999-9999</p>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "email",
      question: "Qual o e-mail dele?",
      incentive: "Opcional.",
      optional: true,
      validate: validateFields(["email"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">E-mail</FormLabel>
                <FormControl>
                  <Input type="email" placeholder="email@exemplo.com" aria-label="E-mail" autoFocus className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
  ];

  const clientReviewItems: StepReviewItem[] = [
    { label: "Filial", value: getBarbershopName(profile, watched.barbershop_id), stepId: "filial", hidden: !askBarbershop },
    { label: "Nome", value: watched.name, stepId: "nome" },
    { label: "WhatsApp", value: formatPhoneDisplay(watched.phone), stepId: "whatsapp" },
    { label: "E-mail", value: watched.email, stepId: "email" },
  ];

  const refreshClient = () => {
    queryClient.invalidateQueries({ queryKey: ["clients"] });
    queryClient.invalidateQueries({ queryKey: ["client"] });
  };

  const renderPhotoEditor = (c: Client) => (
    <PhotoEditor
      name={c.name}
      photoUrl={c.photo_url}
      size="lg"
      onUpload={async (img) => {
        const res = await clientsApi.uploadPhoto(c.id, {
          image_base64: img.base64,
          content_type: img.contentType,
        });
        refreshClient();
        return res.photo_url;
      }}
      onRemove={async () => {
        await clientsApi.deletePhoto(c.id);
        refreshClient();
      }}
      onSync={async () => {
        try {
          const res = await whatsappApi.syncContactPhoto(c.phone);
          refreshClient();
          return res.photo_url;
        } catch (err) {
          throw new Error(
            err instanceof ApiError && err.message.trim()
              ? err.message
              : "Não foi possível buscar a foto do WhatsApp.",
          );
        }
      }}
    />
  );

  const notesField = (
    <ReviewNotesField
      label="Observação"
      value={watched.notes}
      onChange={(v) => form.setValue("notes", v, { shouldDirty: true })}
      placeholder="Anotações internas sobre o cliente"
    />
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
    } catch (e) {
      toastError("Erro ao excluir cliente.", e);
    }
  };

  const FILTER_PILLS: { value: string; label: string }[] = [
    { value: "", label: "Todos" },
    { value: "at_risk", label: "Em risco" },
    { value: "churned", label: "Perdidos" },
    { value: "returning", label: "Retornando" },
    { value: "active", label: "Ativos" },
  ];

  return (
    <>
      <div className="animate-fade-in">
        <div className="mb-8 hidden flex-col gap-4 md:flex md:flex-row md:items-center md:justify-between">
          <div className="page-header mb-0">
            <h1 className="page-title">Clientes</h1>
            <p className="page-subtitle">Histórico e fidelidade</p>
          </div>
          <Button className="btn-accent w-full md:w-fit" onClick={openCreate} aria-label="Adicionar cliente">
            <Plus className="w-4 h-4 mr-2" />
            Adicionar Cliente
          </Button>
        </div>

        {/* Search + View Toggle */}
        <div className="stat-card mb-4">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
              <input
                type="search"
                placeholder="Nome ou telefone"
                className="input-field w-full min-w-0 pl-10 text-ellipsis"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Buscar cliente por nome ou telefone"
              />
            </div>
            <button
              type="button"
              className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted md:hidden"
              onClick={() => setFiltersOpen(true)}
              aria-label={reactivationFilter ? "Filtros ativos" : "Filtros"}
            >
              <SlidersHorizontal className="h-5 w-5" />
              {reactivationFilter ? (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
              ) : null}
            </button>
            <div className="flex items-center border border-border rounded-lg overflow-hidden shrink-0">
              <button
                type="button"
                aria-label="Modo cards"
                onClick={() => setViewMode("cards")}
                className={cn(
                  "p-2 transition-colors",
                  viewMode === "cards"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted"
                )}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Modo tabela"
                onClick={() => setViewMode("table")}
                className={cn(
                  "p-2 transition-colors",
                  viewMode === "table"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted"
                )}
              >
                <LayoutList className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Reactivation filter pills */}
        <div className="mb-6 hidden flex-wrap gap-2 md:flex">
          {FILTER_PILLS.map((pill) => (
            <button
              key={pill.value}
              type="button"
              onClick={() => setReactivationFilter(pill.value)}
              className={cn(
                "px-3 py-1 rounded-full text-sm font-medium transition-colors border",
                reactivationFilter === pill.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:bg-muted"
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {error && (
          <ErrorState
            className="mb-4"
            message="Não conseguimos carregar os clientes. Confira a internet e tente de novo."
            onRetry={() => void refetch()}
          />
        )}

        {isLoading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-40 rounded-lg" />
            ))}
          </div>
        )}

        {/* Cards view */}
        {!isLoading && !error && viewMode === "cards" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {clients.map((client) => (
              <div
                key={client.id}
                className="stat-card cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => openDrawer(client)}
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <EntityAvatar name={client.name} photoUrl={client.photo_url} size="lg" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-foreground truncate">{client.name}</h3>
                        <ReactivationBadge status={client.reactivation_status} />
                      </div>
                      <p className="text-sm text-muted-foreground flex items-center gap-1">
                        <Phone className="w-3 h-3 shrink-0" />
                        {formatPhone(client.phone)}
                      </p>
                    </div>
                  </div>
                  <span onClick={(e) => e.stopPropagation()}>
                    <EntityActionsMenu
                      onEdit={() => openEdit(client)}
                      onDelete={() => setDeleteTarget(client)}
                      aria-label="Menu do cliente"
                    />
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-4 border-t border-border">
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-info" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">{client.total_visits}</p>
                    <p className="text-xs text-muted-foreground">Visitas</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <DollarSign className="w-3.5 h-3.5 text-success" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      R$ {Number(client.total_spent).toLocaleString("pt-BR")}
                    </p>
                    <p className="text-xs text-muted-foreground">Total</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <Trophy className="w-3.5 h-3.5 text-warning" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">{client.loyalty_points}</p>
                    <p className="text-xs text-muted-foreground">Pontos</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      {formatDate(client.last_appointment_at)}
                    </p>
                    <p className="text-xs text-muted-foreground">Última</p>
                  </div>
                </div>
                {(client.no_show_count ?? 0) > 0 && (
                  <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-border text-xs text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {client.no_show_count} {(client.no_show_count ?? 0) > 1 ? "faltas" : "falta"}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Table view */}
        {!isLoading && !error && viewMode === "table" && clients.length > 0 && (
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead className="text-right">Visitas</TableHead>
                  <TableHead className="text-right">Total gasto</TableHead>
                  <TableHead>Última visita</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((client) => (
                  <TableRow
                    key={client.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => openDrawer(client)}
                  >
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <EntityAvatar name={client.name} photoUrl={client.photo_url} size="sm" />
                        {client.name}
                        {(client.no_show_count ?? 0) > 0 && (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatPhone(client.phone)}</TableCell>
                    <TableCell className="text-right">{client.total_visits}</TableCell>
                    <TableCell className="text-right">
                      R$ {Number(client.total_spent).toLocaleString("pt-BR")}
                    </TableCell>
                    <TableCell>{formatDate(client.last_appointment_at)}</TableCell>
                    <TableCell>
                      <ReactivationBadge status={client.reactivation_status} />
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <EntityActionsMenu
                        onEdit={() => openEdit(client)}
                        onDelete={() => setDeleteTarget(client)}
                        aria-label="Menu do cliente"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {!isLoading && !error && clients.length === 0 && (
          <EmptyState
            icon={<User className="h-12 w-12" strokeWidth={1.5} />}
            title="Nenhum cliente encontrado"
            description="Cadastre para agendar e fidelizar."
            action={
              <Button onClick={openCreate} className="mt-2">
                <Plus className="h-4 w-4 mr-2" />
                Cadastrar cliente
              </Button>
            }
          />
        )}
      </div>

      {/* Client Detail Drawer */}
      <ClientDrawer
        client={drawerClient}
        onClose={() => setDrawerClient(null)}
        onEdit={(c) => {
          setDrawerClient(null);
          openEdit(c);
        }}
      />

      <EntityFormDialog
        open={formOpen && !!editingClient && !isMobile}
        onOpenChange={setFormOpen}
        title="Editar Cliente"
        description="Altere os dados do cliente."
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancelar</Button>
            <Button
              onClick={form.handleSubmit(onSubmit)}
              disabled={updateMutation.isPending}
            >
              Salvar
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {editingClient && renderPhotoEditor(editingClient)}
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome <span className="text-destructive">*</span></FormLabel>
                  <FormControl><Input placeholder="Nome completo" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefone <span className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input
                      type="tel"
                      placeholder="+55 (45) 99999-9999"
                      value={formatPhoneEditable(field.value)}
                      onChange={(e) => field.onChange(parsePhoneBR(e.target.value).slice(0, 15))}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">DDI + DDD. Ex.: +55 45 99999-9999</p>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail</FormLabel>
                  <FormControl><Input type="email" placeholder="email@exemplo.com" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Anotações sobre o cliente" className="resize-none" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      </EntityFormDialog>

      <StepFlowDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Novo cliente"
        steps={clientSteps}
        reviewItems={clientReviewItems}
        reviewFooter={notesField}
        onSubmit={onCreateSubmit}
        submitLabel="Cadastrar cliente"
        submitting={createMutation.isPending}
      />

      {/* Mobile: edição no "Confere?" com ajuste campo a campo (desktop segue no formulário completo). */}
      <StepFlowDialog
        open={formOpen && !!editingClient && isMobile}
        onOpenChange={setFormOpen}
        mode="edit"
        title="Editar cliente"
        steps={clientSteps}
        reviewItems={clientReviewItems}
        reviewFooter={
          <>
            {editingClient && renderPhotoEditor(editingClient)}
            {notesField}
          </>
        }
        onSubmit={() => form.handleSubmit(onSubmit)()}
        submitLabel="Salvar"
        submitting={updateMutation.isPending}
      />

      {deleteTarget && (
        <ConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title="Excluir cliente"
          description="Tem certeza? Esta ação não pode ser desfeita."
          confirmLabel="Excluir"
          variant="destructive"
          onConfirm={handleDelete}
        />
      )}
      <MobileCreateButton label="Adicionar cliente" onClick={openCreate} />
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side="bottom"
          className="rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <SheetHeader className="text-left">
            <SheetTitle>Filtros</SheetTitle>
            <SheetDescription className="sr-only">Situação dos clientes</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-2">
            <Label>Situação</Label>
            <div className="flex flex-wrap gap-2">
              {FILTER_PILLS.map((pill) => (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => setReactivationFilter(pill.value)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm font-medium transition-colors",
                    reactivationFilter === pill.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-6 flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              onClick={() => setReactivationFilter("")}
              disabled={!reactivationFilter}
            >
              Limpar
            </Button>
            <Button type="button" className="h-11 flex-1" onClick={() => setFiltersOpen(false)}>
              Ver resultados
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
