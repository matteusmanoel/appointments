import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Plus, Clock, Scissors } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GuideCard, GuideCardRow } from "@/components/guide/GuideCard";
import { ErrorState } from "@/components/ErrorState";
import { barbersApi, type BarberListItem } from "@/lib/api";
import { EntityAvatar } from "@/components/EntityAvatar";
import { PhotoEditor } from "@/components/PhotoEditor";
import { syncPhotoErrorMessage } from "@/lib/image-upload";
import { formatPhoneBR, parsePhoneBR } from "@/lib/input-masks";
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
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/contexts/AuthContext";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { MobileCreateButton } from "@/components/layout/MobileCreateButton";

const DAYS = [
  { key: "monday", label: "Segunda" },
  { key: "tuesday", label: "Terça" },
  { key: "wednesday", label: "Quarta" },
  { key: "thursday", label: "Quinta" },
  { key: "friday", label: "Sexta" },
  { key: "saturday", label: "Sábado" },
  { key: "sunday", label: "Domingo" },
] as const;

const statusMap: Record<string, { label: string; className: string }> = {
  active: { label: "Ativo", className: "badge-success" },
  break: { label: "Intervalo", className: "badge-warning" },
  inactive: {
    label: "Inativo",
    className:
      "bg-muted text-muted-foreground border border-border px-2.5 py-0.5 rounded-full text-xs font-medium",
  },
};

type ScheduleSlot = { start: string; end: string } | null;
type ScheduleRecord = Record<string, ScheduleSlot>;

const defaultSchedule: ScheduleRecord = {
  monday: { start: "09:00", end: "19:00" },
  tuesday: { start: "09:00", end: "19:00" },
  wednesday: { start: "09:00", end: "19:00" },
  thursday: { start: "09:00", end: "19:00" },
  friday: { start: "09:00", end: "19:00" },
  saturday: { start: "09:00", end: "18:00" },
  sunday: null,
};

function formatSchedule(schedule: unknown): string {
  if (!schedule || typeof schedule !== "object") return "—";
  const s = schedule as Record<string, { start?: string; end?: string } | null>;
  const labels = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const parts = DAYS.map((d, i) => {
    const slot = s[d.key];
    if (!slot?.start || !slot?.end) return null;
    return `${labels[i]} ${slot.start}-${slot.end}`;
  }).filter(Boolean);
  return parts.length ? parts.join(", ") : "—";
}

const barberSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  phone: z.string().optional(),
  email: z.string().optional(),
  status: z.enum(["active", "inactive", "break"]),
  commission_percentage: z.coerce.number().min(0).max(100),
  schedule: z.record(
    z.union([z.object({ start: z.string(), end: z.string() }), z.null()]),
  ),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

type BarberFormValues = z.infer<typeof barberSchema>;

type Barber = BarberListItem;

export default function Barbeiros() {
  const queryClient = useQueryClient();
  const { profile, selectedScope } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingBarber, setEditingBarber] = useState<Barber | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Barber | null>(null);
  useMobilePageTitle("Barbeiros");
  const isMobile = useIsMobile();

  const {
    data: barbers = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["barbers"],
    queryFn: () => barbersApi.list(),
  });

  const createMutation = useMutation({
    mutationFn: (body: BarberFormValues) =>
      barbersApi.create({
        name: body.name,
        phone: body.phone || undefined,
        email: body.email || undefined,
        status: body.status,
        commission_percentage: body.commission_percentage,
        schedule: body.schedule,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["barbers"] });
      setCreateOpen(false);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      barbersApi.update(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["barbers"] });
      setFormOpen(false);
      setEditingBarber(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => barbersApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["barbers"] });
      setDeleteTarget(null);
    },
  });

  const form = useForm<BarberFormValues>({
    resolver: zodResolver(barberSchema),
    defaultValues: {
      name: "",
      phone: "",
      email: "",
      status: "active",
      commission_percentage: 40,
      schedule: { ...defaultSchedule },
      barbershop_id: "",
    },
  });

  const openCreate = () => {
    setEditingBarber(null);
    setFormOpen(false);
    form.reset({
      name: "",
      phone: "",
      email: "",
      status: "active",
      commission_percentage: 40,
      schedule: { ...defaultSchedule },
      barbershop_id: getDefaultBarbershopId(
        selectedScope === "__all__" ? "__all__" : profile?.barbershop_id,
        profile,
      ),
    });
    setCreateOpen(true);
  };

  const parseSchedule = (s: unknown): ScheduleRecord => {
    if (!s || typeof s !== "object") return { ...defaultSchedule };
    const out = { ...defaultSchedule };
    DAYS.forEach((d) => {
      const slot = (s as Record<string, unknown>)[d.key];
      if (
        slot &&
        typeof slot === "object" &&
        slot !== null &&
        "start" in slot &&
        "end" in slot
      ) {
        out[d.key] = {
          start: String((slot as { start: string }).start),
          end: String((slot as { end: string }).end),
        };
      } else {
        out[d.key] = null;
      }
    });
    return out;
  };

  const openEdit = (barber: Barber) => {
    setEditingBarber(barber);
    form.reset({
      name: barber.name,
      phone: parsePhoneBR(barber.phone ?? ""),
      email: barber.email ?? "",
      status: (barber.status as "active" | "inactive" | "break") ?? "active",
      commission_percentage: barber.commission_percentage ?? 40,
      schedule: parseSchedule(barber.schedule),
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: BarberFormValues) => {
    if (!editingBarber) return;
    await withToast(
      updateMutation.mutateAsync({
        id: editingBarber.id,
        body: {
          name: values.name,
          phone: values.phone || undefined,
          email: values.email || undefined,
          status: values.status,
          commission_percentage: values.commission_percentage,
          schedule: values.schedule,
        },
      }),
      {
        successMessage: "Barbeiro atualizado.",
        errorMessage: "Erro ao atualizar barbeiro.",
      },
    );
  };

  const onCreateSubmit = async () => {
    const ok = await form.trigger();
    if (!ok) {
      toastError("Revise os dados do barbeiro.");
      return;
    }
    const values = form.getValues();
    if (selectedScope === "__all__" && !values.barbershop_id) {
      form.setError("barbershop_id", { message: "Selecione a filial." });
      return;
    }
    await withToast(createMutation.mutateAsync(values), {
      successMessage: "Barbeiro criado.",
      errorMessage: "Erro ao criar barbeiro.",
    });
  };

  const validateFields = (fields: (keyof BarberFormValues)[]) => async () => {
    const ok = await form.trigger(fields);
    if (ok) return null;
    for (const f of fields) {
      const msg = form.formState.errors[f]?.message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "Revise os dados.";
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
    } catch (e) {
      toastError("Erro ao excluir barbeiro.", e);
    }
  };

  const refreshBarbers = () => {
    queryClient.invalidateQueries({ queryKey: ["barbers"] });
  };

  const renderPhotoEditor = (b: Barber) => (
    <PhotoEditor
      name={b.name}
      photoUrl={b.photo_url}
      size="lg"
      onUpload={async (img) => {
        const res = await barbersApi.uploadPhoto(b.id, {
          image_base64: img.base64,
          content_type: img.contentType,
        });
        refreshBarbers();
        return res.photo_url;
      }}
      onRemove={async () => {
        await barbersApi.deletePhoto(b.id);
        refreshBarbers();
      }}
      onSync={
        b.phone
          ? async () => {
              try {
                const res = await barbersApi.syncPhoto(b.id);
                refreshBarbers();
                return res.photo_url;
              } catch (e) {
                throw new Error(syncPhotoErrorMessage(e));
              }
            }
          : undefined
      }
      syncLabel="Sincronizar do WhatsApp"
    />
  );

  const schedule = form.watch("schedule") ?? defaultSchedule;

  const scheduleEditor = (
        <div className="space-y-3">
          <FormLabel>
            Horário de trabalho <span className="text-destructive">*</span>
          </FormLabel>
          <div className="space-y-0 rounded-lg border p-3 min-w-0">
            {DAYS.map((d) => (
              <div
                key={d.key}
                className="flex min-h-[52px] flex-wrap items-center gap-2 border-b border-border py-2 last:border-0"
              >
                <Checkbox
                  className="border-green-600 data-[state=checked]:bg-green-600 data-[state=checked]:text-white shrink-0"
                  checked={schedule[d.key] !== null}
                  onCheckedChange={(checked) => {
                    form.setValue("schedule", {
                      ...form.getValues("schedule"),
                      [d.key]: checked
                        ? { start: "09:00", end: "18:00" }
                        : null,
                    });
                  }}
                />
                <span className="text-sm w-20 shrink-0">{d.label}</span>
                {schedule[d.key] !== null ? (
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-0 sm:flex-nowrap">
                    <Input
                      type="time"
                      className="h-8 min-w-0 flex-1 sm:w-28 sm:flex-none sm:min-w-[7rem]"
                      value={schedule[d.key]?.start ?? "09:00"}
                      onChange={(e) =>
                        form.setValue("schedule", {
                          ...form.getValues("schedule"),
                          [d.key]: {
                            start: e.target.value,
                            end: schedule[d.key]?.end ?? "18:00",
                          },
                        })
                      }
                    />
                    <span className="shrink-0 text-muted-foreground whitespace-nowrap">
                      até
                    </span>
                    <Input
                      type="time"
                      className="h-8 min-w-0 flex-1 sm:w-28 sm:flex-none sm:min-w-[7rem]"
                      value={schedule[d.key]?.end ?? "18:00"}
                      onChange={(e) =>
                        form.setValue("schedule", {
                          ...form.getValues("schedule"),
                          [d.key]: {
                            start: schedule[d.key]?.start ?? "09:00",
                            end: e.target.value,
                          },
                        })
                      }
                    />
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    Fechado
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
  );

  const watched = form.watch();
  const statusLabels: Record<string, string> = { active: "Ativo", inactive: "Inativo", break: "Intervalo" };
  const isEditing = !!editingBarber;
  const askBarbershop = !isEditing && shouldAskBarbershop(selectedScope, profile);

  /** Etapas compartilhadas: criação (passo a passo) e edição no mobile (lápis do "Confere?"). */
  const barberSteps: StepFlowStep[] = [
    {
      id: "filial",
      question: "Em qual filial este barbeiro trabalha?",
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
      question: "Qual o nome do barbeiro?",
      incentive: "Como aparece na agenda e no WhatsApp.",
      validate: validateFields(["name"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Nome do barbeiro</FormLabel>
                <FormControl>
                  <Input placeholder="Nome completo" aria-label="Nome do barbeiro" autoFocus className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "telefone",
      question: "Qual o telefone dele?",
      incentive: "Opcional. Usado para avisos e contato rápido.",
      optional: true,
      onSkip: () => {
        form.setValue("phone", "");
        form.clearErrors(["phone"]);
      },
      validate: validateFields(["phone"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Telefone</FormLabel>
                <FormControl>
                  <Input
                    type="tel"
                    inputMode="tel"
                    aria-label="Telefone"
                    autoFocus
                    className="h-12 text-base"
                    placeholder="(11) 99999-9999"
                    value={formatPhoneBR(field.value ?? "")}
                    onChange={(e) => field.onChange(parsePhoneBR(e.target.value).slice(0, 11))}
                  />
                </FormControl>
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
      onSkip: () => {
        form.setValue("email", "");
        form.clearErrors(["email"]);
      },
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
    {
      id: "comissao",
      question: "Qual a comissão dele?",
      incentive: "Percentual sobre os serviços (0 a 100).",
      validate: validateFields(["commission_percentage"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="commission_percentage"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Comissão (%)</FormLabel>
                <FormControl>
                  <Input type="number" inputMode="numeric" min={0} max={100} aria-label="Comissão (%)" autoFocus className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "horario",
      question: "Em quais horários ele trabalha?",
      incentive: "Define quando ele aparece na agenda.",
      validate: validateFields(["schedule"]),
      content: <Form {...form}>{scheduleEditor}</Form>,
    },
    {
      id: "status",
      question: "Como está o status dele?",
      incentive: "Barbeiros inativos não recebem novos agendamentos.",
      validate: validateFields(["status"]),
      content: (
        <div role="radiogroup" aria-label="Status" className="space-y-2">
          <StepChoiceCard
            selected={watched.status === "active"}
            onSelect={() => form.setValue("status", "active", { shouldDirty: true })}
            title="Ativo"
          />
          <StepChoiceCard
            selected={watched.status === "break"}
            onSelect={() => form.setValue("status", "break", { shouldDirty: true })}
            title="Intervalo"
          />
          <StepChoiceCard
            selected={watched.status === "inactive"}
            onSelect={() => form.setValue("status", "inactive", { shouldDirty: true })}
            title="Inativo"
          />
        </div>
      ),
    },
  ];

  const barberReviewItems: StepReviewItem[] = [
    { label: "Filial", value: getBarbershopName(profile, watched.barbershop_id), stepId: "filial", hidden: !askBarbershop },
    { label: "Nome", value: watched.name, stepId: "nome" },
    { label: "Telefone", value: watched.phone ? formatPhoneBR(watched.phone) : "", stepId: "telefone" },
    { label: "E-mail", value: watched.email, stepId: "email" },
    { label: "Comissão", value: `${watched.commission_percentage ?? 0}%`, stepId: "comissao" },
    { label: "Horário", value: formatSchedule(watched.schedule), stepId: "horario" },
    { label: "Status", value: statusLabels[watched.status] ?? watched.status, stepId: "status" },
  ];

  return (
    <>
      <div className="animate-fade-in">
        <div className="mb-8 hidden flex-col gap-4 md:flex md:flex-row md:items-center md:justify-between">
          <div className="page-header mb-0">
            <h1 className="page-title">Barbeiros</h1>
            <p className="page-subtitle">Sua equipe</p>
          </div>
          <Button
            className="btn-accent w-full md:w-fit"
            onClick={openCreate}
            aria-label="Adicionar barbeiro"
          >
            <Plus className="w-4 h-4 mr-2" />
            Adicionar Barbeiro
          </Button>
        </div>

        {error && (
          <ErrorState
            className="mb-4"
            message="Não conseguimos carregar os barbeiros. Confira a internet e tente de novo."
            onRetry={() => void refetch()}
          />
        )}
        {isLoading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-48 rounded-lg" />
            ))}
          </div>
        )}
        {!isLoading && !error && (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {barbers.map((barber) => {
              const status = statusMap[barber.status] ?? statusMap.inactive;
              return (
                <div
                  key={barber.id}
                  className="stat-card cursor-pointer"
                  onClick={() => openEdit(barber)}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <EntityAvatar name={barber.name} photoUrl={barber.photo_url} size="lg" />
                      <div>
                        <h3 className="font-semibold text-foreground">
                          {barber.name}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          {barber.phone ?? "—"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={status.className}>{status.label}</span>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <EntityActionsMenu
                          onEdit={() => openEdit(barber)}
                          onDelete={() => setDeleteTarget(barber)}
                          isActive={barber.status === "active"}
                          onDeactivate={async () => {
                            await withToast(
                              updateMutation.mutateAsync({
                                id: barber.id,
                                body: { status: "inactive" },
                              }),
                              {
                                successMessage: "Barbeiro desativado.",
                                errorMessage: "Erro ao desativar barbeiro.",
                              },
                            );
                          }}
                          onActivate={async () => {
                            await withToast(
                              updateMutation.mutateAsync({
                                id: barber.id,
                                body: { status: "active" },
                              }),
                              {
                                successMessage: "Barbeiro ativado.",
                                errorMessage: "Erro ao ativar barbeiro.",
                              },
                            );
                          }}
                          actions={["edit", "delete", "activate", "deactivate"]}
                          aria-label="Menu do barbeiro"
                        />
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border">
                    <div>
                      <p className="text-xs text-muted-foreground">Comissão</p>
                      <p className="text-sm font-medium text-foreground">
                        {barber.commission_percentage}%
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 pt-4 border-t border-border">
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatSchedule(barber.schedule)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!isLoading && !error && barbers.length === 0 && (
          <div className="space-y-4">
            <EmptyState
              icon={<Scissors className="h-12 w-12" strokeWidth={1.5} />}
              title="Nenhum barbeiro cadastrado"
              action={
                <Button onClick={openCreate} className="mt-2">
                  <Plus className="h-4 w-4 mr-2" />
                  Cadastrar barbeiro
                </Button>
              }
            />
            <GuideCardRow>
              <GuideCard
                id="barbeiros-equipe"
                dismissible
                icon={<Scissors />}
                title="Equipe = agenda organizada"
                hint="Cadastre cada barbeiro para dividir horários e comissões."
              />
            </GuideCardRow>
          </div>
        )}
      </div>

      <EntityFormDialog
        open={formOpen && !!editingBarber && !isMobile}
        onOpenChange={setFormOpen}
        title="Editar Barbeiro"
        description="Altere os dados do barbeiro."
        contentClassName="sm:max-w-xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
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
            {editingBarber && renderPhotoEditor(editingBarber)}
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Nome <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="Nome completo" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefone</FormLabel>
                  <FormControl>
                    <Input
                      type="tel"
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
              control={form.control}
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
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Status <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value ?? ""}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="active">Ativo</SelectItem>
                        <SelectItem value="inactive">Inativo</SelectItem>
                        <SelectItem value="break">Intervalo</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="commission_percentage"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Comissão (%) <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="number" min={0} max={100} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {scheduleEditor}
          </form>
        </Form>
      </EntityFormDialog>

      <StepFlowDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Novo barbeiro"
        steps={barberSteps}
        reviewItems={barberReviewItems}
        onSubmit={onCreateSubmit}
        submitLabel="Cadastrar barbeiro"
        submitting={createMutation.isPending}
      />

      {/* Mobile: edição no "Confere?" com ajuste campo a campo (desktop segue no formulário completo). */}
      <StepFlowDialog
        open={formOpen && !!editingBarber && isMobile}
        onOpenChange={setFormOpen}
        mode="edit"
        title="Editar barbeiro"
        steps={barberSteps}
        reviewItems={barberReviewItems}
        reviewFooter={editingBarber ? renderPhotoEditor(editingBarber) : undefined}
        onSubmit={() => form.handleSubmit(onSubmit)()}
        submitLabel="Salvar"
        submitting={updateMutation.isPending}
      />

      {deleteTarget && (
        <ConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title="Excluir barbeiro"
          description="Tem certeza? Esta ação não pode ser desfeita."
          confirmLabel="Excluir"
          variant="destructive"
          onConfirm={handleDelete}
        />
      )}
      <MobileCreateButton label="Adicionar barbeiro" onClick={openCreate} />
    </>
  );
}
