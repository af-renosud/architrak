import { Mail } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { SectionHeader } from "@/components/ui/section-header";
import { DocumentInbox } from "@/components/inbox/DocumentInbox";

/** Inbox → Documents: the global document inbox (backstop) across projects. */
export default function EmailDocuments() {
  return (
    <AppLayout>
      <div className="space-y-6">
        <SectionHeader icon={Mail} title="Documents" subtitle="Devis · Factures · Situations · Honoraires" />
        <DocumentInbox />
      </div>
    </AppLayout>
  );
}
