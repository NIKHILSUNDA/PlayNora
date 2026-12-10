/**
 * Display name of a venue: the FULL stored name, with the " | " separator shown as a space.
 * "REPPP | Vasant Kunj" -> "REPPP Vasant Kunj", "REPPP | Mehrauli" -> "REPPP Mehrauli".
 * Never cut the name at the "|": two venues of one brand (REPPP) would then both read just "REPPP".
 */
export const venueName = (n: string): string => n.replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim();
