import { useNavigate } from "react-router-dom";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";

export default function OnboardingInicial() {
  const navigate = useNavigate();
  return (
    <div className="fixed inset-0 z-50 bg-background">
      <OnboardingFlow onFinish={() => navigate("/app/dashboard")} />
    </div>
  );
}
