/** Amenities an admin can switch on for a venue. Shared by the admin form, the public venue page and the API validation. */
export const AMENITY_CATALOG = [
  { name: "Washroom", note: "Clean & hygienic" },
  { name: "Parking", note: "Easy vehicle parking" },
  { name: "Drinking Water", note: "Fresh & filtered" },
  { name: "Sitting Area", note: "Relax between games" },
  { name: "Floodlights", note: "Play after dark" },
  { name: "Changing Room", note: "Freshen up before & after" },
  { name: "Cafe", note: "Snacks & drinks" },
  { name: "First Aid", note: "First-aid kit on site" },
  { name: "Wi-Fi", note: "Free guest Wi-Fi" },
  { name: "Equipment Rental", note: "Rent bats, balls & more" },
  { name: "CCTV Secured", note: "24x7 surveillance" },
  { name: "Air Conditioned", note: "Cool indoor courts" },
] as const;

export const AMENITY_NAMES: readonly string[] = AMENITY_CATALOG.map((a) => a.name);
export const DEFAULT_AMENITIES = ["Washroom", "Parking", "Drinking Water", "Sitting Area"];
