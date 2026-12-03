import { DocumentInbox } from "@/components/inbox/DocumentInbox";

interface IntakeTabProps {
  projectId: number | string;
  isArchived?: boolean;
}

/** Project → Inbox: the same document inbox, filtered to this project. */
export function IntakeTab({ projectId, isArchived = false }: IntakeTabProps) {
  return <DocumentInbox projectId={Number(projectId)} isArchived={isArchived} />;
}
