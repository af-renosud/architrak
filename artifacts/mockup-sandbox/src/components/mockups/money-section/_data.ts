// Realistic sample data for the quotation "After signing" money section.
// Mirrors the user's real project (DV260940 deposit + situation n°1 draft).
export const QUOTATION = { code: "DVP0000612", contractor: "VENIER BÂTIMENT", signedTtc: "152 418,00 €" };

export const INVOICES = [
  { id: 1, kind: "Deposit" as const, number: "DV260940", date: "25/09/2026", ttc: "20 902,20 €", ht: "19 002,00 €", status: "Approved", certified: "C1", notes: 0 },
  { id: 2, kind: "Situation n°1" as const, number: "FC261113", date: "02/12/2026", ttc: "32 418,00 €", ht: "27 015,00 €", status: "Pending", certified: null, notes: 1 },
];

export const SITUATIONS = [
  { id: 1, number: 1, file: "FC261113.pdf", netHt: "27 015,00 €", status: "Draft" as const, linesToReview: 18, flagged: 12 },
];

export const AVENANTS: { id: number; type: "pv" | "mv"; description: string; date: string; ht: string; status: string }[] = [];

export const SITUATION_LINES = [
  { n: 1, desc: "Mise en place échafaudage 4 mois pour façades et toitures", totalHt: "15 925,00 €", prev: 0, claimed: null, approved: 0, flag: null },
  { n: 2, desc: "Mise en place d'engin de levage", totalHt: "2 550,00 €", prev: 0, claimed: null, approved: 0, flag: null },
  { n: 3, desc: "Demande d'autorisation de voirie", totalHt: "70,00 €", prev: 0, claimed: 100, approved: 100, flag: "Saut" },
  { n: 4, desc: "Démolition platelage bois existant", totalHt: "1 430,00 €", prev: 0, claimed: 100, approved: 100, flag: "Saut" },
  { n: 5, desc: "Dépose de la mezzanine bois", totalHt: "550,00 €", prev: 0, claimed: 100, approved: 100, flag: "Saut" },
  { n: 6, desc: "Dépose escalier bois et garde corps de la mezzanine", totalHt: "250,00 €", prev: 0, claimed: 100, approved: 100, flag: "Saut" },
  { n: 7, desc: "Dépose complète toiture et charpente", totalHt: "11 830,00 €", prev: 0, claimed: null, approved: 0, flag: null },
  { n: 11, desc: "Dépose complète installations plomberie sanitaire", totalHt: "2 680,00 €", prev: 0, claimed: 50, approved: 50, flag: null },
];
