/**
 * Commander Format Panel, 2026-12-14. Each entry was checked against the
 * published category and Scryfall's game_changer_category. Use Oracle IDs
 * so alternate printings count alike, including on decks loaded before the
 * next ingest. Membership itself still comes from the live game_changer flag.
 * https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
 */
export const GAME_CHANGER_CATEGORIES = {
  disruption: "Disruption",
  tutor: "Tutors",
  advantage: "Resource Advantage",
  fastmana: "Permanent Fast Mana",
  combo: "Combo Pieces",
} as const;

export type GameChangerCategory = keyof typeof GAME_CHANGER_CATEGORIES;

export const REVIEWED_GAME_CHANGERS: ReadonlyMap<string, GameChangerCategory> = new Map<
  string,
  GameChangerCategory
>([
  // Disruption
  ["8d03d050-391c-4311-8c42-4ee632d40fdc", "disruption"], // Aura Shards
  ["d85aa59b-c6aa-4b2f-885c-59d6e5e6e8b9", "disruption"], // Braids, Cabal Minion
  ["d75b9c82-1b49-4c3e-a1b5-aeef57d6644b", "disruption"], // Cyclonic Rift
  ["aadd10d0-6dd0-4bdc-8d93-ff08e29a5863", "disruption"], // Drannith Magistrate
  ["4eb813fd-2d5a-4b02-8193-662681ef4e7d", "disruption"], // Farewell
  ["d09c9cba-fdd2-479b-ad5d-d05181c3e3f9", "disruption"], // Fierce Guardianship
  ["956381ba-6d37-4a8a-846c-bad79222dbee", "disruption"], // Force of Will
  ["73e7a2ad-d11c-4867-b97d-f971809da778", "disruption"], // Glacial Chasm
  ["1f8d4d5f-e82f-45f3-823e-1bb6b536eb18", "disruption"], // Grand Arbiter Augustin IV
  ["ed7bdb3e-5c51-4547-9266-76a791e0b2b0", "disruption"], // Humility
  ["ab26fbe2-e808-48b9-8d0d-3fbb6c3d554f", "disruption"], // Narset, Parter of Veils
  ["f8dab16e-1d50-443e-9431-8b6f1cf61c9c", "disruption"], // Notion Thief
  ["1f438b8f-fe23-4f3b-ab2e-f6c33676c462", "disruption"], // Opposition Agent
  ["ea5103f5-27e0-4eb1-902c-7f34652d6bf3", "disruption"], // Orcish Bowmasters
  ["0d4ecdb1-ec90-497f-a7a4-1c68092b8757", "disruption"], // Teferi's Protection
  ["8485cfaa-1dbf-432b-b5d0-92a6aa6a329b", "disruption"], // Tergrid, God of Fright
  ["69b409b3-fa16-4c79-8b46-215a7036ed46", "disruption"], // The Tabernacle at Pendrell Vale
  // Tutors
  ["28b46183-c62f-47b1-9fee-3ba148202cab", "tutor"], // Crop Rotation
  ["9a1412db-45ad-46ea-8f12-a85d203113d8", "tutor"], // Demonic Consultation
  ["82004860-e589-4e38-8d61-8c0210e4ea39", "tutor"], // Demonic Tutor
  ["c5229c17-b7be-4b05-b683-f2277edc4849", "tutor"], // Enlightened Tutor
  ["299fc083-0834-4064-8344-f895aff68867", "tutor"], // Entomb
  ["a54f0869-94c8-42af-9080-166efb9486a4", "tutor"], // Gamble
  ["58aec411-167d-4709-8560-793eaaed62c5", "tutor"], // Gifts Ungiven
  ["16cd0b90-f70c-4efa-b252-8de8784ef9a3", "tutor"], // Imperial Seal
  ["3c9faba7-f2d3-4978-be94-020dc8003dc0", "tutor"], // Intuition
  ["fb81f95c-70f8-4eb7-8d15-15d0ae23ec03", "tutor"], // Mystical Tutor
  ["8c1fe337-375a-4add-93b6-0ac39ed72b4f", "tutor"], // Natural Order
  ["119d719d-e965-45b4-9bc9-ac03211b10c2", "tutor"], // Survival of the Fittest
  ["1a85ba2b-ae10-4917-954a-7709b75a9740", "tutor"], // Tainted Pact
  ["ededbdae-d9dc-4206-9335-d7158f2d7700", "tutor"], // Vampiric Tutor
  ["e8863518-0bfa-49c3-8c6e-6c9116a81051", "tutor"], // Worldly Tutor
  // Resource Advantage
  ["2bd111bb-ce02-414c-b5b7-e0e037d8d96b", "advantage"], // Bolas's Citadel
  ["aa959340-c869-4caa-92c7-572bd8d23eef", "advantage"], // Field of the Dead
  ["f759d112-76db-4091-a22b-b9f19ab6fa5f", "advantage"], // Griselbrand
  ["0fd114c4-092b-4e28-b0dc-ef529f3bc73e", "advantage"], // Jeska's Will
  ["74d3277a-38e5-4732-afed-084a56148f20", "advantage"], // Mana Drain
  ["94a844d2-0574-45a7-b347-e0e329767c42", "advantage"], // Necropotence
  ["53236dd7-845a-444c-96d5-f41ed7325d8f", "advantage"], // Rhystic Study
  ["463865bc-087e-477b-9e86-84e77f1ad931", "advantage"], // Seedborn Muse
  ["153376c9-dffd-458c-8ce3-a4c8269bc4e9", "advantage"], // Smothering Tithe
  ["52b88034-bf0f-4d29-b776-40ce421f1107", "advantage"], // Sylvan Primordial
  ["3aa83ed2-f48b-4ce6-a614-2c54ddf50538", "advantage"], // The One Ring
  // Permanent Fast Mana
  ["23467047-6dba-4498-b783-1ebc4f74b8c2", "fastmana"], // Ancient Tomb
  ["ec3d4466-547c-4e02-b1b5-a156ec4637e9", "fastmana"], // Chrome Mox
  ["7c427c3d-ecd8-45ef-bebd-8f10f4a311db", "fastmana"], // Gaea's Cradle
  ["c0adbddc-b070-4c5f-afe0-0474c72a9251", "fastmana"], // Gemstone Caverns
  ["229d6627-1292-4ae1-8849-b0f956fa6540", "fastmana"], // Grim Monolith
  ["ee6099b0-fb1f-42f1-b862-7708c6e36d05", "fastmana"], // Lion's Eye Diamond
  ["736892cb-a34b-4bb9-b56c-e26e3db207a2", "fastmana"], // Mana Vault
  ["ba284fe6-bb29-455c-8321-9714a0cdc05e", "fastmana"], // Mishra's Workshop
  ["7a43bd27-fdd8-41f0-9bc4-92568f3408f1", "fastmana"], // Mox Amber
  ["f3c5978a-70fa-431f-933b-b954bd0db0ea", "fastmana"], // Mox Diamond
  ["de2440de-e948-4811-903c-0bbe376ff64d", "fastmana"], // Mox Opal
  ["34187c71-6033-4058-aadc-2bc266f762be", "fastmana"], // Serra's Sanctum
  // Combo Pieces
  ["981b0e21-e5e6-4a1e-bfde-679d56623f7f", "combo"], // Ad Nauseam
  ["09ef446c-a13d-49d9-a94c-cd5f5a2d440b", "combo"], // Displacer Kitten
  ["1de1b591-a73f-4974-b507-8c63e07a0868", "combo"], // Thassa's Oracle
  ["27e0948b-9916-473b-8d8c-a51bdfbc7457", "combo"], // Underworld Breach
]);

export function gameChangerCategory(oracleId: string): string | undefined {
  const category = REVIEWED_GAME_CHANGERS.get(oracleId);
  return category && GAME_CHANGER_CATEGORIES[category];
}
