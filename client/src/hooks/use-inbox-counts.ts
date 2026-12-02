import { useQuery } from "@tanstack/react-query";

interface GmailStatusCounts {
  needsAttentionCount?: number;
  needsProjectCount?: number;
}

interface FailedNoticeGroupCount {
  failedCount: number;
}

export interface InboxCounts {
  documents: number;
  messages: number;
  total: number;
}

/**
 * Action-needed counts for the Inbox, reusing the exact queries the
 * Documents and Messages screens already run (same query keys, so the
 * cache is shared and confirming/fixing an item updates the badge):
 * - Documents: emailed documents needing review (same figure the
 *   dashboard banner shows).
 * - Messages: open payment suggestions awaiting confirmation plus failed
 *   contractor payment notices awaiting a retry.
 */
export function useInboxCounts(): InboxCounts {
  const { data: gmailStatus } = useQuery<GmailStatusCounts>({
    queryKey: ["/api/gmail/status"],
    refetchInterval: 60_000,
  });
  const { data: suggestions } = useQuery<unknown[]>({
    queryKey: ["/api/certificat-payment-suggestions"],
    refetchInterval: 60_000,
  });
  const { data: failedNotices } = useQuery<FailedNoticeGroupCount[]>({
    queryKey: ["/api/failed-contractor-notices"],
    refetchInterval: 60_000,
  });

  const documents = gmailStatus?.needsAttentionCount ?? gmailStatus?.needsProjectCount ?? 0;
  const suggestionCount = Array.isArray(suggestions) ? suggestions.length : 0;
  const failedCount = Array.isArray(failedNotices)
    ? failedNotices.reduce((sum, group) => sum + (group.failedCount ?? 0), 0)
    : 0;
  const messages = suggestionCount + failedCount;
  return { documents, messages, total: documents + messages };
}
