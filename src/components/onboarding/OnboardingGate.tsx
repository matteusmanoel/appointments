import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { shouldShowOnboarding } from "@/lib/onboarding-flow";
import { OnboardingFlow } from "./OnboardingFlow";

/** Overlay de tela cheia exibido após a primeira troca de senha (admin). */
export function OnboardingGate() {
  const { profile } = useAuth();
  const { pathname } = useLocation();
  const [closed, setClosed] = useState(false);

  if (closed || !profile || profile.must_change_password) return null;
  if (profile.role?.toLowerCase() !== "admin") return null;
  if (pathname.startsWith("/app/onboarding-inicial")) return null;
  if (!shouldShowOnboarding(profile.barbershop_id)) return null;

  return (
    <div className="fixed inset-0 z-50 bg-background">
      <OnboardingFlow onFinish={() => setClosed(true)} />
    </div>
  );
}

export default OnboardingGate;
