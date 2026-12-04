/**
 * Shared look for the quotation "After signing" document cards (invoices,
 * situations, avenants): each record is one bounded white card with a
 * type-coloured edge and a single navy primary action.
 */
export const moneyGroupTitle = "flex items-center gap-2.5 text-[15px] font-semibold text-foreground";
export const moneyGroupCount = "text-[12px] font-normal text-muted-foreground";
export const moneyCard =
  "overflow-hidden rounded-xl border border-[#d7dde2] border-l-[4px] bg-white shadow-[0_2px_4px_#0b254506] transition-shadow hover:shadow-[0_4px_14px_#0b254512]";
export const moneyCardBody = "flex flex-wrap items-center gap-4 px-5 py-4";
export const moneyCardFooter =
  "flex flex-wrap items-center justify-between gap-2 border-t border-[#eff0f1] bg-[#fdfdfc] px-5 py-2.5 text-[11px] text-[#85909a]";
export const moneyIconTile = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl";
export const moneyKindLabel = "mb-1 text-[11px] font-medium text-[#798591]";
export const moneyCardTitle = "text-[17px] font-semibold tracking-[-0.4px] text-foreground";
export const moneyPrimaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#193d65] disabled:opacity-50 disabled:cursor-not-allowed";
export const moneySecondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#d6dce1] bg-white px-3 py-2 text-[12px] font-medium text-[#0B2545] transition-colors hover:bg-[#eef2f5] disabled:opacity-50 disabled:cursor-not-allowed";
export const moneyFooterLink = "inline-flex items-center gap-1.5 hover:text-[#0B2545]";
export const moneyEmptyState =
  "flex items-center gap-4 rounded-xl border border-dashed border-[#ccd4da] bg-[#eeefed] px-5 py-5";

/** Left-edge and icon-tile colours per document type. */
export const MONEY_KIND_COLORS = {
  deposit: { edge: "#668aab", tile: "bg-[#eaf1f7] text-[#5d81a1]" },
  invoice: { edge: "#8d88a8", tile: "bg-[#f0eef5] text-[#827b9d]" },
  situation: { edge: "#d5aa60", tile: "bg-[#faf0df] text-[#a37a38]" },
  pv: { edge: "#5f9a7a", tile: "bg-[#eaf4ee] text-[#4f8467]" },
  mv: { edge: "#c27a6a", tile: "bg-[#f8ebe8] text-[#a8604f]" },
} as const;
