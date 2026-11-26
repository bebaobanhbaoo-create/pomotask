/**
 * Virtual pets + card album: pets, cards and economy numbers.
 * The numbers were tuned with scripts/gacha-sim.mjs (keep both in step).
 */

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
export type PackKind = 'bronze' | 'silver' | 'gold';
export type PetId = 'tomi' | 'bong' | 'mochi' | 'lumi' | 'kai' | 'sora';
export type Pose = 'idle' | 'sleep' | 'happy' | 'focus' | 'sad' | 'eat';
export type Prop = 'none' | 'seed' | 'water' | 'keyboard' | 'flag' | 'tea' | 'kite' | 'stars' | 'rain' | 'clock' | 'gear' | 'book' | 'lantern' | 'moon' | 'sword' | 'fire' | 'flower' | 'petals' | 'cloud' | 'crown';

export const ECONOMY = {
  coins: {
    perMinute: 1,
    /** Extra coins per minute for the first minutes of each day (light users keep up). */
    firstMinutesBonus: 1,
    firstMinutes: 60,
    /** After this many minutes in a day, minutes earn half. */
    halfRateAfterMin: 480,
    /** Sessions shorter than this earn nothing. */
    minSessionMin: 10,
    /** Every 25 focused minutes in a day count as one pomodoro unit. */
    unitMinutes: 25,
    perUnit: 5,
    comboEvery4: 20,
    perTask: 3,
    taskCap: 10,
    dailyGoal: 40,
    quest: 15,
    streak3: 30,
  },
  packs: {
    bronze: { price: 120, cards: 3, guarantee: null, wish: 1 },
    silver: { price: 300, cards: 5, guarantee: 'rare', wish: 2 },
    gold: { price: 600, cards: 10, guarantee: 'epic', wish: 5 },
  } as Record<PackKind, { price: number; cards: number; guarantee: Rarity | null; wish: number }>,
  rates: { common: 0.714, rare: 0.23, epic: 0.05, legendary: 0.006 } as Record<Rarity, number>,
  newCardBias: 0.25,
  pity: { epic: 15, legendary: 90 },
  dust: {
    value: { common: 5, rare: 20, epic: 80, legendary: 300 } as Record<Rarity, number>,
    craft: { common: 40, rare: 120, epic: 600, legendary: 2400 } as Record<Rarity, number>,
    petCraftMult: 1.5,
  },
  fuse: 10,
  wishThreshold: 150,
  milestones: [
    { cards: 10, reward: { silver: 1 } },
    { cards: 20, reward: { dust: 300 } },
    { cards: 30, reward: { gold: 1 } },
  ] as { cards: number; reward: { silver?: number; gold?: number; dust?: number } }[],
  /** Buys 3 days of fullness so a trip doesn't cost the pet its form. */
  feederCost: 500,
  feederHours: 72,
};

export type Difficulty = 'easy' | 'normal' | 'harsh';

/**
 * Raising a pet. Feeding is what levels it up — and neglect takes levels back.
 * Food comes from finished pomodoros and spoils, so it cannot be hoarded.
 */
export interface CareRules {
  /** Fullness lost per hour while the pet is the active one. */
  hungerPerHour: number;
  /** Care points lost per hour once fullness is empty. */
  pointsPerHourStarving: number;
  /** One portion of food. */
  feedHunger: number;
  feedPoints: number;
  /** Portions a day that still give points (no catching up in one sitting). */
  dailyFeedCap: number;
  /** Points needed to reach form 2 and 3. */
  levelUp: [number, number, number];
  /** Falling under this takes the form away (a gap, so it cannot flicker). */
  levelDown: [number, number, number];
  /** Points lost for a day with no focus at all. */
  noFocusDayPenalty: number;
  /** Pets that are neither active nor on display run this much slower. */
  idleFactor: number;
  /** Extra hunger for a pet standing on the taskbar (1.5 = half again). */
  shownFactor: number;
  /** A pomodoro's food is gone after this long. */
  foodExpiryHours: number;
  /** Coins lost while the active pet is starving (0.2 = 20%). */
  starvingCoinPenalty: number;
  /** Fullness a pet starts with when it is unlocked. */
  startHunger: number;
  /** The pet sleeps between these hours: no hunger, no losses. */
  nightFrom: number;
  nightTo: number;
}

export const CARE: Record<Difficulty, CareRules> = {
  harsh: {
    hungerPerHour: 6,
    pointsPerHourStarving: 2,
    feedHunger: 40,
    feedPoints: 8,
    dailyFeedCap: 6,
    levelUp: [0, 150, 600],
    levelDown: [0, 120, 480],
    noFocusDayPenalty: 20,
    idleFactor: 1 / 3,
    shownFactor: 1.6,
    foodExpiryHours: 48,
    starvingCoinPenalty: 0.2,
    startHunger: 80,
    nightFrom: 22,
    nightTo: 8,
  },
  normal: {
    hungerPerHour: 4,
    pointsPerHourStarving: 1,
    feedHunger: 45,
    feedPoints: 10,
    dailyFeedCap: 8,
    levelUp: [0, 120, 480],
    levelDown: [0, 100, 440],
    noFocusDayPenalty: 10,
    idleFactor: 1 / 4,
    shownFactor: 1.35,
    foodExpiryHours: 72,
    starvingCoinPenalty: 0.1,
    startHunger: 90,
    nightFrom: 21,
    nightTo: 8,
  },
  easy: {
    hungerPerHour: 3,
    pointsPerHourStarving: 0.5,
    feedHunger: 50,
    feedPoints: 12,
    dailyFeedCap: 10,
    levelUp: [0, 100, 400],
    levelDown: [0, 80, 360],
    noFocusDayPenalty: 0,
    idleFactor: 0,
    shownFactor: 1,
    foodExpiryHours: 168,
    starvingCoinPenalty: 0,
    startHunger: 100,
    nightFrom: 20,
    nightTo: 9,
  },
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'Dễ', normal: 'Thường', harsh: 'Khắc nghiệt' };

export interface PetDef {
  id: PetId;
  name: string;
  title: string;
  rarity: Rarity | 'starter';
  /** Pet card drop weight relative to other cards of its rarity. */
  petCardWeight: number;
  forms: [string, string, string];
  personality: string;
  color: string;
}

export const PETS: PetDef[] = [
  { id: 'tomi', name: 'Tomi', title: 'Tinh linh Cà Chua', rarity: 'starter', petCardWeight: 1, forms: ['Mầm Tomi', 'Tomi Chiến Binh', 'Đại Tướng Cà Chua'], personality: 'Nhiệt huyết, hay cổ vũ bạn tập trung.', color: '#f05b4b' },
  { id: 'bong', name: 'Bông', title: 'Cừu Mây', rarity: 'common', petCardWeight: 0.6, forms: ['Bông', 'Bông Mây Mưa', 'Bông Cầu Vồng'], personality: 'Lười, dịu dàng, chuyên gia giờ nghỉ.', color: '#8fb3e8' },
  { id: 'mochi', name: 'Mochi', title: 'Mèo Thời Gian', rarity: 'common', petCardWeight: 0.4, forms: ['Mochi', 'Thợ Đồng Hồ', 'Mèo Chúa Thời Gian'], personality: 'Đúng giờ, hơi kiêu, giữ chuỗi ngày cho bạn.', color: '#f2a65a' },
  { id: 'lumi', name: 'Lumi', title: 'Cú Đêm Thủ Thư', rarity: 'rare', petCardWeight: 0.5, forms: ['Lumi', 'Học Giả Lumi', 'Cú Trăng'], personality: 'Điềm tĩnh, thông thái, mạnh nhất về đêm.', color: '#5b5fa8' },
  { id: 'kai', name: 'Kai', title: 'Cáo Lửa Kỷ Luật', rarity: 'epic', petCardWeight: 0.25, forms: ['Kai', 'Kiếm Sĩ Kai', 'Cửu Hỏa Kai'], personality: 'Kỷ luật, ít nói, bạn của chế độ nghiêm ngặt.', color: '#e8553d' },
  { id: 'sora', name: 'Sora', title: 'Rồng Mầm Ngọc', rarity: 'legendary', petCardWeight: 0.35, forms: ['Sora', 'Rồng Rừng Xanh', 'Thần Long Bốn Mùa'], personality: 'Hiền, chậm mà chắc, tượng trưng cho sự kiên trì.', color: '#2fae8a' },
];
export const PET_BY_ID = Object.fromEntries(PETS.map((p) => [p.id, p])) as Record<PetId, PetDef>;

export interface CardDef {
  id: string;
  pet: PetId;
  name: string;
  rarity: Rarity;
  /** Owning this card unlocks the pet. */
  isPet?: boolean;
  /** Owning this card unlocks the pet's special costume. */
  isSkin?: boolean;
  story: string;
  art: { stage: 0 | 1 | 2 | 3; pose: Pose; prop: Prop; bg: string };
}

const c = (pet: PetId, key: string, name: string, rarity: Rarity, art: CardDef['art'], story: string, extra: Partial<CardDef> = {}): CardDef => ({ id: `${pet}-${key}`, pet, name, rarity, art, story, ...extra });

export const CARDS: CardDef[] = [
  // Tomi (starter, owned from the start): 3 common, 2 rare, 1 epic
  c('tomi', 'seed', 'Hạt giống', 'common', { stage: 0, pose: 'sleep', prop: 'seed', bg: '#fde8e4' }, 'Một hạt giống nhỏ, mơ về ngày được tập trung.'),
  c('tomi', 'water', 'Tưới nước buổi sáng', 'common', { stage: 1, pose: 'happy', prop: 'water', bg: '#e4f4ea' }, 'Bắt đầu ngày mới bằng một bình nước mát.'),
  c('tomi', 'type', 'Gõ phím', 'common', { stage: 1, pose: 'focus', prop: 'keyboard', bg: '#eef0f6' }, 'Lạch cạch, lạch cạch… 25 phút trôi qua lúc nào không hay.'),
  c('tomi', 'warrior', 'Tomi Chiến Binh', 'rare', { stage: 2, pose: 'focus', prop: 'none', bg: '#fbe1dc' }, 'Băng đô đỏ, áo choàng ngắn, sẵn sàng đánh bại sự trì hoãn.'),
  c('tomi', 'cheer', 'Cổ vũ', 'rare', { stage: 2, pose: 'happy', prop: 'flag', bg: '#fff1d6' }, '"Cố lên! Chỉ một Pomodoro nữa thôi!"'),
  c('tomi', 'general', 'Đại Tướng Cà Chua', 'epic', { stage: 3, pose: 'happy', prop: 'crown', bg: '#f7d9d4' }, 'Vị tướng của vườn cà chua, chỉ huy cả đội quân tập trung.', { isSkin: true }),
  // Bông (common pet): 4 common, 3 rare (pet card), 1 epic
  c('bong', 'steam', 'Làn hơi', 'common', { stage: 0, pose: 'sleep', prop: 'none', bg: '#eef3fb' }, 'Một làn hơi ấm bay lên từ tách trà.'),
  c('bong', 'nap', 'Ngủ gật', 'common', { stage: 1, pose: 'sleep', prop: 'none', bg: '#e8eefb' }, 'Giờ nghỉ là để ngủ. Bông nói vậy.'),
  c('bong', 'tea', 'Uống trà', 'common', { stage: 1, pose: 'happy', prop: 'tea', bg: '#f3ece2' }, 'Trà hoa cúc, ấm và thơm. Nghỉ 5 phút nào.'),
  c('bong', 'kite', 'Thả diều', 'common', { stage: 1, pose: 'happy', prop: 'kite', bg: '#e3f1fb' }, 'Gió nhẹ, trời xanh, một chiếc diều đỏ.'),
  c('bong', 'pet', 'Bông', 'rare', { stage: 1, pose: 'idle', prop: 'none', bg: '#dfe9f8' }, 'Cừu Mây lười biếng nhưng luôn nhắc bạn nghỉ đúng giờ.', { isPet: true }),
  c('bong', 'rain', 'Bông Mây Mưa', 'rare', { stage: 2, pose: 'sad', prop: 'rain', bg: '#dde3ec' }, 'Khi bạn quên nghỉ, Bông hóa thành mây mưa.'),
  c('bong', 'meteor', 'Mưa sao băng', 'rare', { stage: 2, pose: 'happy', prop: 'stars', bg: '#2b3159' }, 'Ước một điều: mai cũng tập trung tốt như hôm nay.'),
  c('bong', 'rainbow', 'Bông Cầu Vồng', 'epic', { stage: 3, pose: 'happy', prop: 'none', bg: '#fdf0f6' }, 'Sau cơn mưa, Bông mang theo cả cầu vồng.', { isSkin: true }),
  // Mochi (common pet): 3 common, 3 rare (pet card), 2 epic
  c('mochi', 'kitten', 'Mèo con', 'common', { stage: 0, pose: 'idle', prop: 'none', bg: '#fdf0e2' }, 'Một chú mèo con tò mò về tiếng tích tắc.'),
  c('mochi', 'chase', 'Rượt kim đồng hồ', 'common', { stage: 1, pose: 'happy', prop: 'clock', bg: '#fbead5' }, 'Kim giây chạy, Mochi chạy theo.'),
  c('mochi', 'clocknap', 'Ngủ trên đồng hồ', 'common', { stage: 1, pose: 'sleep', prop: 'clock', bg: '#f1e7da' }, 'Chỗ ấm nhất nhà là trên chiếc đồng hồ cũ.'),
  c('mochi', 'pet', 'Mochi', 'rare', { stage: 1, pose: 'idle', prop: 'none', bg: '#fde3c8' }, 'Mèo Thời Gian. Đứt chuỗi ngày là Mochi dỗi đấy.', { isPet: true }),
  c('mochi', 'maker', 'Thợ Đồng Hồ', 'rare', { stage: 2, pose: 'focus', prop: 'gear', bg: '#efe2cf' }, 'Tạp dề da, kính lúp, và hàng trăm bánh răng.'),
  c('mochi', 'fix', 'Sửa bánh răng', 'rare', { stage: 2, pose: 'focus', prop: 'gear', bg: '#e7ddd0' }, 'Một bánh răng lỏng là cả ngày lệch giờ.'),
  c('mochi', 'lord', 'Mèo Chúa Thời Gian', 'epic', { stage: 3, pose: 'happy', prop: 'stars', bg: '#2c2448' }, 'Áo choàng sao và vòng số La Mã quanh người.', { isSkin: true }),
  c('mochi', 'stop', 'Dừng thời gian', 'epic', { stage: 3, pose: 'focus', prop: 'clock', bg: '#d9d3ea' }, 'Một khoảnh khắc mọi thứ đứng yên, chỉ còn bạn và công việc.'),
  // Lumi (rare pet): 3 common, 3 rare, 2 epic (pet card), 1 legendary
  c('lumi', 'egg', 'Trứng sao', 'common', { stage: 0, pose: 'sleep', prop: 'stars', bg: '#e6e7f6' }, 'Quả trứng lấp lánh như bầu trời đêm.'),
  c('lumi', 'read', 'Đọc sách', 'common', { stage: 1, pose: 'focus', prop: 'book', bg: '#ecebf7' }, 'Một chương nữa thôi… rồi một chương nữa.'),
  c('lumi', 'light', 'Thắp đèn', 'common', { stage: 1, pose: 'happy', prop: 'lantern', bg: '#2d2f55' }, 'Đèn lồng nhỏ sáng lên khi đêm xuống.'),
  c('lumi', 'scholar', 'Học Giả Lumi', 'rare', { stage: 2, pose: 'focus', prop: 'book', bg: '#dcdcf2' }, 'Kính tròn gọng vàng và chồng sách bay lơ lửng.'),
  c('lumi', 'library', 'Thư viện bay', 'rare', { stage: 2, pose: 'happy', prop: 'book', bg: '#e3dcef' }, 'Những cuốn sách tự bay về đúng kệ của mình.'),
  c('lumi', 'fireflies', 'Đêm đom đóm', 'rare', { stage: 2, pose: 'idle', prop: 'stars', bg: '#23284a' }, 'Đom đóm kéo đến nghe Lumi đọc sách.'),
  c('lumi', 'pet', 'Lumi', 'epic', { stage: 1, pose: 'idle', prop: 'lantern', bg: '#d6d7f0' }, 'Cú Đêm Thủ Thư, bạn đồng hành của những đêm làm việc.', { isPet: true }),
  c('lumi', 'moon', 'Cú Trăng', 'epic', { stage: 3, pose: 'idle', prop: 'moon', bg: '#1f2347' }, 'Vầng trăng khuyết phía sau đôi cánh chòm sao.'),
  c('lumi', 'galaxy', 'Lumi Pháp Sư Ngân Hà', 'legendary', { stage: 3, pose: 'happy', prop: 'stars', bg: '#171a3a' }, 'Truyền thuyết kể rằng Lumi đã đọc hết sách của cả dải ngân hà.', { isSkin: true }),
  // Kai (epic pet): 2 common, 3 rare, 3 epic (pet card), 1 legendary
  c('kai', 'cub', 'Cáo con', 'common', { stage: 0, pose: 'idle', prop: 'none', bg: '#fbe5df' }, 'Đuôi cáo con mới chỉ là một đốm lửa nhỏ.'),
  c('kai', 'zen', 'Thiền', 'common', { stage: 1, pose: 'sleep', prop: 'none', bg: '#efe7e1' }, 'Hít vào. Thở ra. Không xao nhãng.'),
  c('kai', 'wood', 'Luyện kiếm gỗ', 'rare', { stage: 1, pose: 'focus', prop: 'sword', bg: '#f1e2d4' }, 'Một nghìn nhát kiếm mỗi sáng.'),
  c('kai', 'sword', 'Kiếm Sĩ Kai', 'rare', { stage: 2, pose: 'focus', prop: 'sword', bg: '#f6d9cf' }, 'Hai đuôi lửa, một thanh kiếm, không một lần bỏ dở.'),
  c('kai', 'slash', 'Chém tan xao nhãng', 'rare', { stage: 2, pose: 'focus', prop: 'fire', bg: '#3a1f1f' }, 'Thông báo điện thoại? Một nhát là xong.'),
  c('kai', 'pet', 'Kai', 'epic', { stage: 1, pose: 'idle', prop: 'fire', bg: '#f8d3c6' }, 'Cáo Lửa Kỷ Luật. Bỏ dở Pomodoro là Kai lắc đầu.', { isPet: true }),
  c('kai', 'nine', 'Cửu Hỏa Kai', 'epic', { stage: 3, pose: 'focus', prop: 'fire', bg: '#2a1414' }, 'Đuôi lửa xòe như quạt, mặt nạ nửa mặt.'),
  c('kai', 'festival', 'Lễ hội đèn lửa', 'epic', { stage: 2, pose: 'happy', prop: 'lantern', bg: '#432020' }, 'Đêm hội, cả khu rừng sáng rực đèn lồng.'),
  c('kai', 'god', 'Kai Hỏa Thần', 'legendary', { stage: 3, pose: 'happy', prop: 'fire', bg: '#1f0d0d' }, 'Ngọn lửa của sự kỷ luật không bao giờ tắt.', { isSkin: true }),
  // Sora (legendary pet): 2 common, 3 rare, 3 epic, 2 legendary (pet card)
  c('sora', 'egg', 'Trứng lá', 'common', { stage: 0, pose: 'sleep', prop: 'flower', bg: '#e2f4ec' }, 'Quả trứng phủ lá non, ấm như nắng sớm.'),
  c('sora', 'branch', 'Ngủ trên cành', 'common', { stage: 1, pose: 'sleep', prop: 'none', bg: '#e6f2e2' }, 'Rồng nhỏ cũng cần ngủ trưa.'),
  c('sora', 'bloom', 'Nở hoa', 'rare', { stage: 1, pose: 'happy', prop: 'flower', bg: '#fbe9f1' }, 'Mỗi ngày bạn đạt mục tiêu, một bông hoa nở trên sừng.'),
  c('sora', 'fly', 'Bay qua mây', 'rare', { stage: 2, pose: 'happy', prop: 'cloud', bg: '#dff0fb' }, 'Đôi cánh lá đưa Sora lên cao hơn những đám mây.'),
  c('sora', 'shower', 'Tắm mưa', 'rare', { stage: 2, pose: 'happy', prop: 'rain', bg: '#dbe9e6' }, 'Mưa làm lá trên cánh xanh hơn.'),
  c('sora', 'forest', 'Rồng Rừng Xanh', 'epic', { stage: 2, pose: 'idle', prop: 'flower', bg: '#cfeadc' }, 'Nơi Sora đi qua, cây cỏ mọc theo.'),
  c('sora', 'sakura', 'Mưa hoa anh đào', 'epic', { stage: 2, pose: 'happy', prop: 'petals', bg: '#fbe0ea' }, 'Một buổi chiều xuân, cánh hoa rơi như mưa.'),
  c('sora', 'seasons', 'Thần Long Bốn Mùa', 'epic', { stage: 3, pose: 'idle', prop: 'petals', bg: '#e9e3c9' }, 'Đôi cánh đổi màu theo bốn mùa trong năm.'),
  c('sora', 'pet', 'Sora', 'legendary', { stage: 1, pose: 'idle', prop: 'flower', bg: '#c9ecdc' }, 'Rồng Mầm Ngọc. Chỉ những người kiên trì mới gặp được.', { isPet: true }),
  c('sora', 'worldtree', 'Sora Rồng Thế Giới Cây', 'legendary', { stage: 3, pose: 'happy', prop: 'flower', bg: '#183a2c' }, 'Một cây đại thụ mọc trên lưng rồng, che mát cả thế giới.', { isSkin: true }),
];
export const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x])) as Record<string, CardDef>;
export const PET_CARD = Object.fromEntries(CARDS.filter((x) => x.isPet).map((x) => [x.pet, x.id])) as Partial<Record<PetId, string>>;
export const SKIN_CARD = Object.fromEntries(CARDS.filter((x) => x.isSkin).map((x) => [x.pet, x.id])) as Record<PetId, string>;

export const RARITY_LABEL: Record<Rarity, string> = { common: 'Thường', rare: 'Hiếm', epic: 'Sử thi', legendary: 'Huyền thoại' };
export const PACK_LABEL: Record<PackKind, string> = { bronze: 'Gói Đồng', silver: 'Gói Bạc', gold: 'Gói Vàng' };
