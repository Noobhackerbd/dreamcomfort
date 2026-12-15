// components/funnel/PillowLanding.tsx — picks the pregnancy-pillow landing design from
// Admin → Landing → Design: the new design (LandingScreenFresh) or the original one
// (LandingScreen, unchanged). Same products, prices, order form and tracking either way.
import type { LandingConfig } from "@/lib/landing";
import { getLandingDesign } from "@/lib/settings";
import { LandingScreen } from "@/components/funnel/LandingScreen";
import { LandingScreenFresh } from "@/components/funnel/LandingScreenFresh";

export async function PillowLanding(props: {
  config: LandingConfig;
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const { design } = await getLandingDesign();
  return design === "old" ? <LandingScreen {...props} /> : <LandingScreenFresh {...props} />;
}
