export interface SlotGame {
  id: number; title: string; sport: string; venue: string; phase: "LIVE" | "UPCOMING"; date: string; start: string; end: string;
  total: number; online: number; host: number; offline: number; left: number;
}
export interface SlotBoard { venue: SlotGame[]; hosting: SlotGame[] }
