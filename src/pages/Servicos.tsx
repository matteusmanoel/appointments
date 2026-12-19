import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Plus, Clock, DollarSign, Percent, Package } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GuideCard, GuideCardRow } from "@/components/guide/GuideCard";
import { ErrorState } from "@/components/ErrorState";
import { servicesApi } from "@/lib/api";
import {
  formatCurrencyDigits,
  numberToCurrencyDigits,
  parseCurrencyDigitsToNumber,
} from "@/lib/input-masks";
import {
  ConfirmDialog,
  EntityActionsMenu,
  EntityFormDialog,
  FieldInfo,
  StepChoiceCard,
  StepFlowDialog,
  type StepFlowStep,
  type StepReviewItem,
} from "@/components/shared";
import { useIsMobile } from "@/hooks/use-mobile";
import { getBarbershopName, getDefaultBarbershopId, shouldAskBarbershop } from "@/lib/barbershop";
import {
  LOYALTY_POINTS_HELP,
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_HELP,
  SERVICE_CATEGORY_LABELS,
  SERVICE_TEMPLATES,
  templatesMissing,
  type ServiceCategory,
} from "@/lib/service-templates";
import { toastSuccess, toastError, withToast } from "@/lib/toast-helpers";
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
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { MobileCreateButton } from "@/components/layout/MobileCreateButton";
import { formatBRL } from "@/lib/format";
const categoryColors: Record<string, string> = {
  corte: "bg-primary/10 text-primary border-primary/20",
  combo: "bg-accent/10 text-accent border-accent/20",
  barba: "bg-info/10 text-info border-info/20",
  adicional: "bg-warning/10 text-warning border-warning/20",
  tratamento: "bg-chart-4/10 text-chart-4 border-chart-4/20",
};

const serviceSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  description: z.string().optional(),
  price: z.coerce.number().min(0.01, "Preço deve ser maior que zero"),
  duration_minutes: z.coerce.number().min(1, "Duração mínima 1 min"),
  category: z.enum(SERVICE_CATEGORIES).optional().default("corte"),
  is_active: z.boolean().optional().default(true),
  points_to_earn: z.coerce.number().int().min(0).optional().default(0),
  points_to_redeem: z
    .union([z.coerce.number().int().min(0), z.literal("")])
    .optional(),
  barbershop_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

type ServiceFormValues = z.infer<typeof serviceSchema>;

type Service = {
  id: string;
  name: string;
  description?: string;
  price: number;
  duration_minutes: number;
  commission_percentage?: number;
  category: string;
  is_active: boolean;
  points_to_earn?: number;
  points_to_redeem?: number | null;
};

type CreateServicePayload = Parameters<typeof servicesApi.create>[0];

export default function Servicos() {
  const queryClient = useQueryClient();
  const { profile, selectedScope } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Service | null>(null);
  const [applyingTemplates, setApplyingTemplates] = useState(false);
  const applyingTemplatesRef = useRef(false);
  useMobilePageTitle("Serviços");
  const isMobile = useIsMobile();

  const {
    data: services = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["services"],
    queryFn: () => servicesApi.list(),
  });

  const createMutation = useMutation({
    mutationFn: (body: CreateServicePayload) =>
      servicesApi.create({
        name: body.name,
        description: body.description,
        price: body.price,
        duration_minutes: body.duration_minutes,
        category: body.category,
        is_active: body.is_active,
        points_to_earn: body.points_to_earn,
        points_to_redeem: body.points_to_redeem,
        ...(selectedScope === "__all__" && body.barbershop_id
          ? { barbershop_id: body.barbershop_id }
          : {}),
      }),
    onSuccess: async () => {
      await queryClient.refetchQueries({ queryKey: ["services"] });
      setCreateOpen(false);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      servicesApi.update(id, body),
    onSuccess: async () => {
      await queryClient.refetchQueries({ queryKey: ["services"] });
      setFormOpen(false);
      setEditingService(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => servicesApi.delete(id),
    onSuccess: async () => {
      await queryClient.refetchQueries({ queryKey: ["services"] });
      setDeleteTarget(null);
    },
  });

  const form = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: "",
      description: "",
      price: 35,
      duration_minutes: 30,
      category: "corte",
      is_active: true,
      points_to_earn: 0,
      points_to_redeem: "",
      barbershop_id: "",
    },
  });

  const openCreate = () => {
    setEditingService(null);
    setFormOpen(false);
    form.reset({
      name: "",
      description: "",
      price: 35,
      duration_minutes: 30,
      category: "corte",
      is_active: true,
      points_to_earn: 0,
      points_to_redeem: "",
      barbershop_id: getDefaultBarbershopId(
        selectedScope === "__all__" ? "__all__" : profile?.barbershop_id,
        profile,
      ),
    });
    setCreateOpen(true);
  };

  const openEdit = (service: Service) => {
    setEditingService(service);
    form.reset({
      name: service.name,
      description: service.description ?? "",
      price: service.price,
      duration_minutes: service.duration_minutes,
      category: (service.category as ServiceCategory) ?? "corte",
      is_active: service.is_active ?? true,
      points_to_earn: service.points_to_earn ?? 0,
      points_to_redeem: service.points_to_redeem ?? "",
    });
    setFormOpen(true);
  };

  const onSubmit = async (values: ServiceFormValues) => {
    if (!editingService) return;
    await withToast(
      updateMutation.mutateAsync({
        id: editingService.id,
        body: {
          name: values.name,
          description: values.description || undefined,
          price: values.price,
          duration_minutes: values.duration_minutes,
          category: values.category,
          is_active: values.is_active,
          points_to_earn: values.points_to_earn ?? 0,
          points_to_redeem:
            values.points_to_redeem === ""
              ? null
              : (values.points_to_redeem ?? null),
        },
      }),
      {
        successMessage: "Serviço atualizado.",
        errorMessage: "Erro ao atualizar serviço.",
      },
    );
  };

  const onCreateSubmit = async () => {
    const ok = await form.trigger();
    if (!ok) {
      toastError("Revise os dados do serviço.");
      return;
    }
    const values = form.getValues();
    if (selectedScope === "__all__" && !values.barbershop_id) {
      form.setError("barbershop_id", { message: "Selecione a filial." });
      return;
    }
    await withToast(
      createMutation.mutateAsync({
        name: values.name,
        description: values.description || undefined,
        price: values.price,
        duration_minutes: values.duration_minutes,
        category: values.category,
        is_active: values.is_active,
        points_to_earn: values.points_to_earn ?? 0,
        points_to_redeem:
          values.points_to_redeem === ""
            ? undefined
            : (values.points_to_redeem ?? undefined),
        barbershop_id: values.barbershop_id || undefined,
      }),
      {
        successMessage: "Serviço criado.",
        errorMessage: "Erro ao criar serviço.",
      },
    );
  };

  const validateFields = (fields: (keyof ServiceFormValues)[]) => async () => {
    const ok = await form.trigger(fields);
    if (ok) return null;
    for (const f of fields) {
      const msg = form.formState.errors[f]?.message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "Revise os dados.";
  };

  const watched = form.watch();
  const priceNumber = Number(watched.price);
  const isEditing = !!editingService;
  const askBarbershop = !isEditing && shouldAskBarbershop(selectedScope, profile);

  /** Etapas compartilhadas: criação (passo a passo) e edição no mobile (lápis do "Confere?"). */
  const serviceSteps: StepFlowStep[] = [
    {
      id: "filial",
      question: "Em qual filial fica este serviço?",
      incentive: "Cada filial tem seu próprio catálogo.",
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
      question: "Qual o nome do serviço?",
      incentive: "Como aparece na agenda e no WhatsApp.",
      validate: validateFields(["name"]),
      content: (
        <Form {...form}>
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="sr-only">Nome do serviço</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Corte masculino" autoFocus className="h-12 text-base" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {!isEditing && (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">Sugestões rápidas</p>
                <div className="flex flex-wrap gap-2">
                  {SERVICE_TEMPLATES.map((t) => (
                    <Button
                      key={t.name}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-full"
                      onClick={() => {
                        form.setValue("name", t.name, { shouldValidate: true });
                        form.setValue("price", t.price);
                        form.setValue("duration_minutes", t.duration_minutes);
                        form.setValue("category", t.category);
                      }}
                    >
                      {t.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Form>
      ),
    },
    {
      id: "categoria",
      question: "Qual a categoria?",
      incentive: SERVICE_CATEGORY_HELP,
      content: (
        <div role="radiogroup" aria-label="Categoria" className="space-y-2">
          {SERVICE_CATEGORIES.map((c) => (
            <StepChoiceCard
              key={c}
              selected={(watched.category ?? "corte") === c}
              onSelect={() => form.setValue("category", c, { shouldDirty: true })}
              title={SERVICE_CATEGORY_LABELS[c]}
            />
          ))}
        </div>
      ),
    },
    {
      id: "preco",
      question: "Quanto custa?",
      incentive: "O preço aparece para o cliente na hora de agendar.",
      validate: validateFields(["price"]),
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="price"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Preço</FormLabel>
                <FormControl>
                  <div className="flex h-12 w-full items-center rounded-md border border-input bg-background px-3">
                    <span className="text-sm text-muted-foreground">R$</span>
                    <Input
                      type="text"
                      inputMode="numeric"
                      placeholder="0,00"
                      aria-label="Preço"
                      autoFocus
                      className="h-11 border-0 bg-transparent px-2 text-base shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                      value={formatCurrencyDigits(numberToCurrencyDigits(field.value))}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "").slice(0, 12);
                        field.onChange(parseCurrencyDigitsToNumber(digits));
                      }}
                    />
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "duracao",
      question: "Quanto tempo leva?",
      incentive: "A duração organiza a agenda (em minutos).",
      validate: validateFields(["duration_minutes"]),
      content: (
        <Form {...form}>
          <div className="space-y-3">
            <FormField
              control={form.control}
              name="duration_minutes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="sr-only">Duração (minutos)</FormLabel>
                  <FormControl>
                    <Input
                      type="text"
                      inputMode="numeric"
                      placeholder="30"
                      aria-label="Duração (minutos)"
                      autoFocus
                      className="h-12 text-base"
                      value={field.value === undefined || Number.isNaN(Number(field.value)) ? "" : String(field.value)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
                        field.onChange(digits === "" ? "" : Number(digits));
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="flex flex-wrap gap-2">
              {[15, 30, 45, 60, 90].map((m) => (
                <Button
                  key={m}
                  type="button"
                  variant={Number(watched.duration_minutes) === m ? "default" : "outline"}
                  size="sm"
                  className="rounded-full"
                  onClick={() => form.setValue("duration_minutes", m, { shouldValidate: true, shouldDirty: true })}
                >
                  {m} min
                </Button>
              ))}
            </div>
          </div>
        </Form>
      ),
    },
    {
      id: "descricao",
      question: "Quer descrever o serviço?",
      incentive: "Opcional. Ajuda o cliente a escolher.",
      optional: true,
      content: (
        <Form {...form}>
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Descrição</FormLabel>
                <FormControl>
                  <Input placeholder="Breve descrição" aria-label="Descrição" autoFocus className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      ),
    },
    {
      id: "pontos",
      question: "Participa da Fidelidade?",
      incentive: "Opcional. Defina quantos pontos o cliente ganha e quantos precisa para resgatar.",
      optional: true,
      validate: validateFields(["points_to_earn", "points_to_redeem"]),
      content: (
        <Form {...form}>
          <div className="grid grid-cols-2 gap-3">
            <FormField
              control={form.control}
              name="points_to_earn"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-1">
                    Pontos que ganha
                    <FieldInfo label="Sobre os pontos de fidelidade" text={LOYALTY_POINTS_HELP} />
                  </FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
                      placeholder="0"
                      className="h-12 text-base"
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? 0 : Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="points_to_redeem"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Pontos para resgatar</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Não participa"
                      className="h-12 text-base"
                      value={field.value === "" ? "" : field.value}
                      onChange={(e) => field.onChange(e.target.value === "" ? "" : Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </Form>
      ),
    },
    {
      id: "ativo",
      question: "O serviço está ativo?",
      incentive: "Serviços inativos não aparecem para agendar.",
      skip: !isEditing,
      content: (
        <div role="radiogroup" aria-label="Status" className="space-y-2">
          <StepChoiceCard
            selected={watched.is_active !== false}
            onSelect={() => form.setValue("is_active", true, { shouldDirty: true })}
            title="Ativo"
            description="Aparece na agenda e no agendamento online."
          />
          <StepChoiceCard
            selected={watched.is_active === false}
            onSelect={() => form.setValue("is_active", false, { shouldDirty: true })}
            title="Inativo"
            description="Fica oculto para novos agendamentos."
          />
        </div>
      ),
    },
  ];

  const pointsLabel =
    watched.points_to_redeem === "" || watched.points_to_redeem === undefined
      ? Number(watched.points_to_earn) > 0
        ? `Ganha ${watched.points_to_earn} pts`
        : "Não participa"
      : `Ganha ${watched.points_to_earn ?? 0} pts · resgata com ${watched.points_to_redeem}`;

  const serviceReviewItems: StepReviewItem[] = [
    {
      label: "Filial",
      value: getBarbershopName(profile, watched.barbershop_id),
      stepId: "filial",
      hidden: !askBarbershop,
    },
    { label: "Nome", value: watched.name, stepId: "nome" },
    {
      label: "Categoria",
      value: SERVICE_CATEGORY_LABELS[(watched.category ?? "corte") as ServiceCategory],
      stepId: "categoria",
    },
    { label: "Preço", value: Number.isFinite(priceNumber) ? formatBRL(priceNumber) : "", stepId: "preco" },
    {
      label: "Duração",
      value: watched.duration_minutes ? `${watched.duration_minutes} min` : "",
      stepId: "duracao",
    },
    { label: "Descrição", value: watched.description, stepId: "descricao" },
    { label: "Fidelidade", value: pointsLabel, stepId: "pontos" },
    { label: "Status", value: watched.is_active === false ? "Inativo" : "Ativo", stepId: "ativo", hidden: !isEditing },
  ];

  const applyTemplates = async () => {
    if (applyingTemplatesRef.current) return;
    const missing = templatesMissing(services.map((service) => service.name));
    if (missing.length === 0) {
      toastSuccess("Esses serviços já estão cadastrados.");
      return;
    }
    if (selectedScope === "__all__" && !profile?.barbershop_id) {
      toastError("Selecione uma filial para usar o template.");
      return;
    }
    applyingTemplatesRef.current = true;
    setApplyingTemplates(true);
    let created = 0;
    try {
      for (const template of missing) {
        await servicesApi.create({
          name: template.name,
          price: template.price,
          duration_minutes: template.duration_minutes,
          category: template.category,
          is_active: true,
          ...(selectedScope === "__all__" && profile?.barbershop_id
            ? { barbershop_id: profile.barbershop_id }
            : {}),
        });
        created += 1;
      }
      await queryClient.refetchQueries({ queryKey: ["services"] });
      toastSuccess(
        created === 1
          ? "1 serviço adicionado. Ajuste o preço se quiser."
          : `${created} serviços adicionados. Ajuste os preços se quiser.`,
      );
    } catch (e) {
      await queryClient.refetchQueries({ queryKey: ["services"] });
      toastError(
        created > 0
          ? "Alguns serviços entraram. Tente de novo para completar."
          : "Não foi possível adicionar os serviços.",
        e,
      );
    } finally {
      applyingTemplatesRef.current = false;
      setApplyingTemplates(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toastSuccess("Serviço excluído.");
    } catch (e) {
      toastError("Erro ao excluir serviço.", e);
    }
  };

  return (
    <>
      <div className="animate-fade-in">
        <div className="mb-8 hidden flex-col gap-4 md:flex md:flex-row md:items-center md:justify-between">
          <div className="page-header mb-0">
            <h1 className="page-title">Serviços</h1>
            <p className="page-subtitle">Serviços e preços</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <Button
              variant="outline"
              className="w-full md:w-fit"
              onClick={() => void applyTemplates()}
              disabled={applyingTemplates || isLoading}
            >
              {applyingTemplates ? "Adicionando..." : "Usar template"}
            </Button>
            <Button
              className="btn-accent w-full md:w-fit"
              onClick={openCreate}
              aria-label="Adicionar serviço"
            >
              <Plus className="w-4 h-4 mr-2" />
              Adicionar Serviço
            </Button>
          </div>
        </div>

        {error && (
          <ErrorState
            className="mb-4"
            message="Não conseguimos carregar os serviços. Confira a internet e tente de novo."
            onRetry={() => void refetch()}
          />
        )}
        {isLoading && (
          <div className="stat-card space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}
        {!isLoading && !error && services.length > 0 && (
          <div className="space-y-3 md:hidden">
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => void applyTemplates()} disabled={applyingTemplates}>
                {applyingTemplates ? "Adicionando..." : "Usar template"}
              </Button>
            </div>
            {services.map((service) => (
              <div
                key={service.id}
                className="stat-card p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    className="text-left flex-1 min-w-0"
                    onClick={() => openEdit(service as Service)}
                  >
                    <p className="font-medium text-foreground truncate">
                      {service.name}
                    </p>
                    {service.description ? (
                      <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">
                        {service.description}
                      </p>
                    ) : null}
                  </button>
                  <span
                    onClick={(e) => e.stopPropagation()}
                    className="shrink-0"
                  >
                    <EntityActionsMenu
                      onEdit={() => openEdit(service as Service)}
                      onDelete={() => setDeleteTarget(service as Service)}
                      aria-label="Menu do serviço"
                    />
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <DollarSign className="w-3.5 h-3.5 text-success" />
                    {formatBRL(service.price)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {service.duration_minutes} min
                  </span>
                  <span className="flex items-center gap-1">
                    <Percent className="w-3.5 h-3.5 text-accent" />
                    {service.commission_percentage ?? 0}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        {!isLoading && !error && services.length === 0 && (
          <GuideCardRow className="mb-4">
            <GuideCard
              id="servicos-template"
              dismissible
              icon={<Package />}
              title="Comece em 1 clique"
              hint="Use um template e só ajuste os preços."
            />
          </GuideCardRow>
        )}
        {!isLoading && !error && services.length === 0 && (
          <div className="stat-card md:hidden">
            <div className="flex min-h-[220px] flex-col items-center justify-center p-8">
              <EmptyState
                icon={<Package className="h-12 w-12" strokeWidth={1.5} />}
                title="Nenhum serviço cadastrado"
                action={
                  <div className="mt-2 flex flex-col items-center gap-2">
                    <Button onClick={() => void applyTemplates()} disabled={applyingTemplates}>
                      {applyingTemplates ? "Adicionando..." : "Usar template"}
                    </Button>
                    <Button variant="outline" onClick={openCreate}>
                      <Plus className="h-4 w-4 mr-2" />
                      Cadastrar serviço
                    </Button>
                  </div>
                }
              />
            </div>
          </div>
        )}
        {!isLoading && !error && (
          <div className="stat-card overflow-hidden hidden md:block">
            {services.length === 0 ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center p-8">
                <EmptyState
                  icon={<Package className="h-12 w-12" strokeWidth={1.5} />}
                  title="Nenhum serviço cadastrado"
                    action={
                    <div className="mt-2 flex flex-col items-center gap-2 sm:flex-row">
                      <Button onClick={() => void applyTemplates()} disabled={applyingTemplates}>
                        {applyingTemplates ? "Adicionando..." : "Usar template"}
                      </Button>
                      <Button variant="outline" onClick={openCreate}>
                        <Plus className="h-4 w-4 mr-2" />
                        Cadastrar serviço
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-4 px-4 text-sm font-medium text-muted-foreground">
                        Serviço
                      </th>
                      <th className="text-left py-4 px-4 text-sm font-medium text-muted-foreground">
                        Categoria
                      </th>
                      <th className="text-right py-4 px-4 text-sm font-medium text-muted-foreground">
                        Preço
                      </th>
                      <th className="text-right py-4 px-4 text-sm font-medium text-muted-foreground">
                        Duração
                      </th>
                      <th className="text-right py-4 px-4 text-sm font-medium text-muted-foreground">
                        Comissão
                      </th>
                      <th className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((service) => (
                      <tr
                        key={service.id}
                        className="table-row cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => openEdit(service as Service)}
                      >
                        <td className="py-4 px-4">
                          <div>
                            <p className="font-medium text-foreground">
                              {service.name}
                            </p>
                            {service.description && (
                              <p className="text-sm text-muted-foreground">
                                {service.description}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border capitalize ${categoryColors[service.category] ?? "bg-muted text-muted-foreground"}`}
                          >
                            {SERVICE_CATEGORY_LABELS[service.category as ServiceCategory] ?? service.category}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <DollarSign className="w-3.5 h-3.5 text-success" />
                            <span className="font-medium text-foreground">
                              {formatBRL(service.price)}
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                            <span className="text-foreground">
                              {service.duration_minutes} min
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Percent className="w-3.5 h-3.5 text-accent" />
                            <span className="text-foreground">
                              {service.commission_percentage ?? 0}%
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                          >
                            <EntityActionsMenu
                              onEdit={() => openEdit(service as Service)}
                              onDelete={() => setDeleteTarget(service as Service)}
                              aria-label="Menu do serviço"
                            />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <EntityFormDialog
        open={formOpen && !!editingService && !isMobile}
        onOpenChange={setFormOpen}
        title="Editar Serviço"
        description="Altere os dados do serviço."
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
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Nome <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Corte masculino" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição</FormLabel>
                  <FormControl>
                    <Input placeholder="Breve descrição" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Preço <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <div className="flex h-10 w-full items-center rounded-md border border-input bg-background px-3">
                        <span className="text-sm text-muted-foreground">
                          R$
                        </span>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder="0,00"
                          className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 px-2 h-9"
                          value={formatCurrencyDigits(
                            numberToCurrencyDigits(field.value),
                          )}
                          onChange={(e) => {
                            const digits = e.target.value
                              .replace(/\D/g, "")
                              .slice(0, 12);
                            field.onChange(parseCurrencyDigitsToNumber(digits));
                          }}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="duration_minutes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Duração (min) <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="number" min={1} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-1">
                    Categoria
                    <FieldInfo label="Sobre a categoria" text={SERVICE_CATEGORY_HELP} />
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ""}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Categoria" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {SERVICE_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {SERVICE_CATEGORY_LABELS[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="space-y-3">
              <p className="flex items-center gap-1 text-sm font-medium">
                Fidelidade
                <FieldInfo label="Sobre os pontos de fidelidade" text={LOYALTY_POINTS_HELP} />
              </p>
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="points_to_earn"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Pontos que o cliente ganha</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        placeholder="0"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? 0 : Number(e.target.value),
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
                name="points_to_redeem"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Pontos para resgatar</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        placeholder="Não participa"
                        value={field.value === "" ? "" : field.value}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? "" : Number(e.target.value),
                          )
                        }
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      Vazio = fora da Fidelidade
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            </div>
            <FormField
              control={form.control}
              name="is_active"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between">
                  <FormLabel>
                    Ativo <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          </form>
        </Form>
      </EntityFormDialog>

      <StepFlowDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Novo serviço"
        steps={serviceSteps}
        reviewItems={serviceReviewItems}
        onSubmit={onCreateSubmit}
        submitLabel="Cadastrar serviço"
        submitting={createMutation.isPending}
      />

      {/* Mobile: edição no "Confere?" com ajuste campo a campo (desktop segue no formulário completo). */}
      <StepFlowDialog
        open={formOpen && !!editingService && isMobile}
        onOpenChange={setFormOpen}
        mode="edit"
        title="Editar serviço"
        steps={serviceSteps}
        reviewItems={serviceReviewItems}
        onSubmit={() => form.handleSubmit(onSubmit)()}
        submitLabel="Salvar"
        submitting={updateMutation.isPending}
      />

      {deleteTarget && (
        <ConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title="Excluir serviço"
          description="Tem certeza? Esta ação não pode ser desfeita."
          confirmLabel="Excluir"
          variant="destructive"
          onConfirm={handleDelete}
        />
      )}
      <MobileCreateButton label="Adicionar serviço" onClick={openCreate} />
    </>
  );
}
