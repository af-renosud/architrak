import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import LoginPage from "@/pages/login";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Projects from "@/pages/projects";
import ProjectDetail from "@/pages/project-detail";
import Contractors from "@/pages/contractors";
import ContractorDetail from "@/pages/contractor-detail";
import FinancialTracking from "@/pages/financial-tracking";
import CertificatsPage from "@/pages/certificats";
import DocumentChainPage from "@/pages/document-chain";
import Fees from "@/pages/fees";
import ArchitectFeeInvoices from "@/pages/architect-fee-invoices";
import InboxPage, { InboxRedirect } from "@/pages/inbox";
import SettingsPage from "@/pages/settings";
import CostBenchmarks from "@/pages/cost-benchmarks";
import AdminTransientFailures from "@/pages/admin-transient-failures";
import AdminWebhookDlq from "@/pages/admin-webhook-dlq";
import AdminMirrorRestore from "@/pages/admin-mirror-restore";
import AdminDriveUploads from "@/pages/admin-drive-uploads";
import AdminIntakeJobs from "@/pages/admin-intake-jobs";
import AdminPennylanePushes from "@/pages/admin-pennylane-pushes";
import AdminSignedPdfRecovery from "@/pages/admin-signed-pdf-recovery";
import AdminArchisignRendering from "@/pages/admin-archisign-rendering";
import { Loader2 } from "lucide-react";
import { ScrollNavigation } from "@/components/layout/ScrollNavigation";
import JobsJotter from "@/components/jobs/JobsJotter";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/projets" component={Projects} />
      <Route path="/projets/:id" component={ProjectDetail} />
      <Route path="/entreprises" component={Contractors} />
      <Route path="/entreprises/:id" component={ContractorDetail} />
      <Route path="/suivi-financier" component={FinancialTracking} />
      <Route path="/certificats" component={CertificatsPage} />
      <Route path="/devis/:id/document-chain" component={DocumentChainPage} />
      <Route path="/honoraires" component={Fees} />
      <Route path="/honoraires/factures-detectees" component={ArchitectFeeInvoices} />
      <Route path="/inbox" component={InboxPage} />
      <Route path="/documents">{() => <InboxRedirect view="documents" />}</Route>
      <Route path="/communications">{() => <InboxRedirect view="messages" />}</Route>
      <Route path="/benchmarks" component={CostBenchmarks} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/admin/ops/transient-failures" component={AdminTransientFailures} />
      <Route path="/admin/ops/webhook-dlq" component={AdminWebhookDlq} />
      <Route path="/admin/ops/mirror-restore" component={AdminMirrorRestore} />
      <Route path="/admin/ops/drive-uploads" component={AdminDriveUploads} />
      <Route path="/admin/ops/intake-jobs" component={AdminIntakeJobs} />
      <Route path="/admin/ops/pennylane-pushes" component={AdminPennylanePushes} />
      <Route path="/admin/ops/signed-pdf-recovery" component={AdminSignedPdfRecovery} />
      <Route path="/admin/ops/archisign-rendering-drift" component={AdminArchisignRendering} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AuthGate() {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#F8F9FA]">
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: "#0B2545" }} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  return <><Router /><ScrollNavigation /><JobsJotter /></>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <AuthGate />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
