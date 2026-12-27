import { getServerSupabase } from "@/lib/supabase/server";
import { getLandingConfig, getLandingVariants } from "@/lib/landing";
import { LandingEditor } from "./LandingEditor";
import { LandingVariants } from "./LandingVariants";
import { DesignSwitch } from "./DesignSwitch";
import { getLandingDesign } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AdminLanding() {
  const supabase = getServerSupabase();
  const [config, variants, { data: products }, design] = await Promise.all([
    getLandingConfig(),
    getLandingVariants(),
    supabase.from("products").select("slug, name_bn, name_en, price, images").eq("is_active", true).order("created_at", { ascending: false }),
    getLandingDesign(),
  ]);

  const opts = (products ?? []).map((p: any) => ({
    slug: p.slug,
    name: p.name_bn || p.name_en,
    price: Number(p.price ?? 0),
    image: p.images?.[0] ?? null,
    images: Array.isArray(p.images) ? (p.images as string[]).slice(0, 6) : [],
  }));

  // The built-in "PREMIUM QUALITY" photo of the design that is live (new / original).
  const defaultWhy = design.design === "old" ? "/dc-why.jpg" : "/dc-why-v2.jpg";

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">Landing page</h1>
      <p className="text-sm dc-muted mb-5">Edit the homepage single-product landing funnel.</p>
      <DesignSwitch initial={design.design} history={design.history} />
      <LandingEditor initial={config} products={opts} defaultWhy={defaultWhy} />

      <div className="mt-8 pt-8" style={{ borderTop: "1px solid var(--a-border)" }}>
        <LandingVariants initial={variants} products={opts} mainWhyImage={config.whyImage || ""} defaultWhy={defaultWhy} />
      </div>
    </div>
  );
}
