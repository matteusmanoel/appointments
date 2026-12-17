import { driver, type Driver } from "driver.js";
import "driver.js/dist/driver.css";

const TOUR_DONE_KEY = "navalhia_setup_tour_done";
const TOUR_TRIGGER_KEY = "navalhia_show_setup_tour";

export function markSetupTourTrigger(): void {
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.setItem(TOUR_TRIGGER_KEY, "1");
  }
}

export function shouldRunSetupTour(): boolean {
  if (typeof sessionStorage === "undefined" || typeof localStorage === "undefined") return false;
  if (localStorage.getItem(TOUR_DONE_KEY) === "1") return false;
  return sessionStorage.getItem(TOUR_TRIGGER_KEY) === "1";
}

export function runSetupTour(): Driver | null {
  if (typeof document === "undefined") return null;

  const steps = [
    {
      element: "[data-tour='configuracoes']",
      popover: {
        title: "1. Configure a barbearia",
        description: "Nome, horário e o link que o cliente usa para agendar.",
        side: "right" as const,
        align: "start" as const,
      },
    },
    {
      element: "[data-tour='servicos']",
      popover: {
        title: "2. Cadastre seus serviços",
        description: "Corte, barba e combo, com preço e duração.",
        side: "right" as const,
        align: "start" as const,
      },
    },
    {
      element: "[data-tour='barbeiros']",
      popover: {
        title: "3. Adicione os barbeiros",
        description: "Pelo menos um. A agenda usa a disponibilidade dele.",
        side: "right" as const,
        align: "start" as const,
      },
    },
    {
      element: "[data-tour='agendamentos']",
      popover: {
        title: "4. Acompanhe a agenda",
        description: "Os horários ficam aqui. Depois compartilhe o link.",
        side: "right" as const,
        align: "start" as const,
      },
    },
  ];

  const driverObj = driver({
    showProgress: true,
    animate: true,
    allowClose: true,
    overlayOpacity: 0.6,
    stagePadding: 8,
    stageRadius: 8,
    steps,
    nextBtnText: "Próximo",
    prevBtnText: "Anterior",
    doneBtnText: "Começar",
    progressText: "{{current}} de {{total}}",
    popoverClass: "navalhia-tour-popover",
    onDestroyed: () => {
      if (typeof localStorage !== "undefined") localStorage.setItem(TOUR_DONE_KEY, "1");
      if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(TOUR_TRIGGER_KEY);
    },
  });

  driverObj.drive();
  return driverObj;
}
