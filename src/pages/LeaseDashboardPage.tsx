import ConsumerLeases from "@/components/consumer/dashboard/ConsumerLeases";
import SEO from "@/components/SEO";

export default function LeaseDashboardPage() {
  return <main className="page-container max-w-5xl py-6 sm:py-8">
    <SEO title="My leases | 1145" noindex />
    <ConsumerLeases />
  </main>;
}
