import { AppThemeProvider } from "@/components/shared/AppThemeProvider";
import { RouteError } from "@/components/RouteError";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { shouldRetryQuery } from "@/lib/query-retry";
import { nativeAiUiEnabled } from "@/lib/native-ai-ui";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { createBrowserRouter, RouterProvider, Outlet, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UpgradeGate } from "@/components/UpgradeGate";
import { MainLayout } from "@/components/layout/MainLayout";
import { LoadingState } from "@/components/LoadingState";
import { AppIndexRedirect } from "@/components/AppIndexRedirect";
import { TrackingRoot } from "@/components/TrackingRoot";
import { ConsentBanner } from "@/components/ConsentBanner";
import { LoadingIntro } from "@/components/LoadingIntro";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import Privacidade from "./pages/Privacidade";
import Termos from "./pages/Termos";
import Cancelamento from "./pages/Cancelamento";
import PublicBooking from "./pages/PublicBooking";
import RescheduleOrCancel from "./pages/RescheduleOrCancel";
import NotFound from "./pages/NotFound";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Agendamentos = lazy(() => import("./pages/Agendamentos"));
const Barbeiros = lazy(() => import("./pages/Barbeiros"));
const Servicos = lazy(() => import("./pages/Servicos"));
const Clientes = lazy(() => import("./pages/Clientes"));
const Fidelidade = lazy(() => import("./pages/Fidelidade"));
const Configuracoes = lazy(() => import("./pages/Configuracoes"));
const Integracoes = lazy(() => import("./pages/Integracoes"));
const Relatorios = lazy(() => import("./pages/Relatorios"));
const Docs = lazy(() => import("./pages/Docs"));
const AjudaWhatsApp = lazy(() => import("./pages/AjudaWhatsApp"));
const WhatsAppInterno = lazy(() => import("./pages/WhatsAppInterno"));
const OnboardingInicial = lazy(() => import("./pages/OnboardingInicial"));
const Planos = lazy(() => import("./pages/Planos"));
const Inteligencia = lazy(() => import("./pages/Inteligencia"));

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Sem retry em 401/4xx; no máximo 2 em rede/5xx (ver lib/query-retry.ts). Antes: retry infinito.
      retry: shouldRetryQuery,
    },
  },
});

const AppLayout = () => (
  <ProtectedRoute>
    <MainLayout>
      <Outlet />
    </MainLayout>
  </ProtectedRoute>
);

const RootLayout = () => (
  <AuthProvider>
    <TrackingRoot />
    <Outlet />
    <ConsentBanner />
  </AuthProvider>
);

const appChildren = [
  { index: true, element: <AppIndexRedirect /> },
  { path: "link", element: <Navigate to="/app/configuracoes?open=booking" replace /> },
  { path: "dashboard", element: <Suspense fallback={<LoadingState fullPage />}><Dashboard /></Suspense> },
  { path: "inteligencia", element: <Suspense fallback={<LoadingState fullPage />}><Inteligencia /></Suspense> },
  { path: "agendamentos", element: <Suspense fallback={<LoadingState fullPage />}><Agendamentos /></Suspense> },
  { path: "barbeiros", element: <Suspense fallback={<LoadingState fullPage />}><Barbeiros /></Suspense> },
  { path: "servicos", element: <Suspense fallback={<LoadingState fullPage />}><Servicos /></Suspense> },
  { path: "clientes", element: <Suspense fallback={<LoadingState fullPage />}><Clientes /></Suspense> },
  { path: "fidelidade", element: <Suspense fallback={<LoadingState fullPage />}><UpgradeGate featureName="Fidelidade"><Fidelidade /></UpgradeGate></Suspense> },
  { path: "integracoes", element: <Suspense fallback={<LoadingState fullPage />}><Integracoes /></Suspense> },
  ...(nativeAiUiEnabled
    ? [
        {
          path: "whatsapp-interno",
          element: (
            <Suspense fallback={<LoadingState fullPage />}>
              <UpgradeGate featureName="Atendimento">
                <WhatsAppInterno />
              </UpgradeGate>
            </Suspense>
          ),
        },
      ]
    : [
        {
          path: "whatsapp-interno",
          element: <Navigate to="/app" replace />,
        },
      ]),
  { path: "configuracoes", element: <Suspense fallback={<LoadingState fullPage />}><Configuracoes /></Suspense> },
  { path: "relatorios", element: <Suspense fallback={<LoadingState fullPage />}><Relatorios /></Suspense> },
  { path: "onboarding-inicial", element: <Suspense fallback={<LoadingState fullPage />}><OnboardingInicial /></Suspense> },
  { path: "planos", element: <Suspense fallback={<LoadingState fullPage />}><Planos /></Suspense> },
  { path: "ajuda/whatsapp", element: <Suspense fallback={<LoadingState fullPage />}><AjudaWhatsApp /></Suspense> },
] as const;

const router = createBrowserRouter(
  [
    {
      element: <RootLayout />,
      errorElement: <RouteError />,
      children: [
        { path: "/", element: <Landing /> },
        { path: "/login", element: <Login /> },
        { path: "/onboarding", element: <Onboarding /> },
        { path: "/privacidade", element: <Privacidade /> },
        { path: "/termos", element: <Termos /> },
        { path: "/cancelamento", element: <Cancelamento /> },
        { path: "/docs", element: <Suspense fallback={<LoadingState fullPage />}><Docs /></Suspense> },
        { path: "/b/:slug", element: <PublicBooking /> },
        { path: "/reagendar/:token", element: <RescheduleOrCancel /> },
        { path: "/cancelar/:token", element: <RescheduleOrCancel /> },
        {
          path: "/app",
          element: <AppLayout />,
          children: [...appChildren],
        },
        { path: "*", element: <NotFound /> },
      ],
    },
  ],
  {
    future: {
      v7_startTransition: true,
      v7_relativeSplatPath: true,
    },
  }
);

const subscribeToRouter = (onChange: () => void) => router.subscribe(onChange);
const getRouterPathname = () => router.state.location.pathname;

const App = () => {
  // Pathname vindo do router (o ThemeProvider fica fora dele) para forçar dark nas rotas públicas.
  const pathname = useSyncExternalStore(subscribeToRouter, getRouterPathname, getRouterPathname);
  return (
    <QueryClientProvider client={queryClient}>
      <AppThemeProvider pathname={pathname}>
        <TooltipProvider delayDuration={0}>
          <Toaster />
          <Sonner />
          <LoadingIntro />
          <RouterProvider router={router} />
        </TooltipProvider>
      </AppThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
