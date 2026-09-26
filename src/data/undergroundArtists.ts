/**
 * Curated Artists Follower Categorization Registry
 * 
 * - underground (< 5k followers)
 * - emerging (5k - 50k followers)
 * - established (50k+ followers)
 */
export type FollowerTier = 'underground' | 'emerging' | 'established';

export interface ArtistProfile {
  followerCount: number;
  tier: FollowerTier;
  label?: string;
}

export const ARTISTS_REGISTRY: Record<string, ArtistProfile> = {
  // Underground (< 5k)
  "petre inspirescu": { followerCount: 4200, tier: "underground", label: "[a:rpia:r]" },
  "rhadoo": { followerCount: 4800, tier: "underground", label: "[a:rpia:r]" },
  "raresh": { followerCount: 4950, tier: "underground", label: "Metereze" },
  "thomas melchior": { followerCount: 2300, tier: "underground", label: "Perlon" },
  "baby ford": { followerCount: 3800, tier: "underground", label: "PAL SL" },
  "zip": { followerCount: 2100, tier: "underground", label: "Perlon" },
  "margaret dygas": { followerCount: 4600, tier: "underground", label: "Perlon" },
  "akufen": { followerCount: 4100, tier: "underground", label: "Force Inc" },
  "scan 7": { followerCount: 2900, tier: "underground", label: "Underground Resistance" },
  "blake baxter": { followerCount: 3400, tier: "underground", label: "KMS" },
  "suburban knight": { followerCount: 3100, tier: "underground", label: "Transmat" },
  "drexciya": { followerCount: 4900, tier: "underground", label: "Tresor" },
  "porter ricks": { followerCount: 3100, tier: "underground", label: "Chain Reaction" },
  "cv313": { followerCount: 2400, tier: "underground", label: "echospace" },
  "deepchord": { followerCount: 4300, tier: "underground", label: "echospace" },
  "vainqueur": { followerCount: 1800, tier: "underground", label: "Chain Reaction" },
  "monolake": { followerCount: 4700, tier: "underground", label: "Chain Reaction" },
  "groove chronicles": { followerCount: 3200, tier: "underground", label: "DPR" },
  "el-b": { followerCount: 4600, tier: "underground", label: "Ghost Recordings" },
  "dem 2": { followerCount: 2800, tier: "underground", label: "Locked On" },
  "scott garcia": { followerCount: 3900, tier: "underground", label: "Connected" },
  "sticky": { followerCount: 4400, tier: "underground", label: "Public Demand" },
  "sleezy d": { followerCount: 1200, tier: "underground", label: "Trax Records" },
  "armando": { followerCount: 2900, tier: "underground", label: "Westbrook Records" },
  "fast eddie": { followerCount: 4500, tier: "underground", label: "DJ International" },
  "tyree": { followerCount: 4200, tier: "underground", label: "Underground" },

  // Emerging (5k - 50k)
  "robert hood": { followerCount: 38000, tier: "emerging", label: "M-Plant" },
  "mike dunn": { followerCount: 22000, tier: "emerging", label: "Defected / Westbrook" },
  "phuture": { followerCount: 19000, tier: "emerging", label: "Trax Records" },
  "dj pierre": { followerCount: 24000, tier: "emerging", label: "Trax" },
  "hardfloor": { followerCount: 17000, tier: "emerging", label: "Harthouse" },
  "basic channel": { followerCount: 32000, tier: "emerging", label: "Basic Channel" },
  "maurizio": { followerCount: 28000, tier: "emerging", label: "Maurizio" },
  "rhythm & sound": { followerCount: 35000, tier: "emerging", label: "Rhythm & Sound" },
  "wookie": { followerCount: 26000, tier: "emerging", label: "S2S Recordings" },
  "zed bias": { followerCount: 31000, tier: "emerging", label: "Locked On" },
  "double 99": { followerCount: 29000, tier: "emerging", label: "Satellite" },
  "ricardo villalobos": { followerCount: 48000, tier: "emerging", label: "Perlon / Playhouse" },
  "luciano": { followerCount: 45000, tier: "emerging", label: "Cadenza" },
  "rødhåd": { followerCount: 42000, tier: "emerging", label: "Dystopian" },
  "shed": { followerCount: 21000, tier: "emerging", label: "Ostgut Ton" },

  // Established (50k+)
  "jeff mills": { followerCount: 240000, tier: "established", label: "Purpose Maker / Axis" },
  "underground resistance": { followerCount: 95000, tier: "established", label: "UR" },
  "octave one": { followerCount: 82000, tier: "established", label: "430 West" },
  "model 500": { followerCount: 65000, tier: "established", label: "Metroplex" },
  "cybotron": { followerCount: 78000, tier: "established", label: "Fantasy" },
  "josh wink": { followerCount: 110000, tier: "established", label: "Ovum / Strictly Rhythm" },
  "808 state": { followerCount: 140000, tier: "established", label: "Creed / ZTT" },
  "mj cole": { followerCount: 88000, tier: "established", label: "Talkin' Loud" },
  "roy davis jr": { followerCount: 95000, tier: "established", label: "Strictly Rhythm" }
};

export function getArtistProfile(artistName: string): ArtistProfile | null {
  if (!artistName) return null;
  const clean = artistName.trim().toLowerCase();

  if (ARTISTS_REGISTRY[clean]) return ARTISTS_REGISTRY[clean];

  for (const [key, profile] of Object.entries(ARTISTS_REGISTRY)) {
    if (clean.includes(key) || key.includes(clean)) {
      return profile;
    }
  }

  return null;
}

export function getArtistTier(artistName: string): FollowerTier {
  const profile = getArtistProfile(artistName);
  if (profile) return profile.tier;
  // Unknown / unlisted underground cut defaults to underground tier
  return 'underground';
}

export function isUndergroundArtist(artistName: string): boolean {
  return getArtistTier(artistName) === 'underground';
}

export function getArtistFollowerCount(artistName: string): number | null {
  const profile = getArtistProfile(artistName);
  return profile ? profile.followerCount : null;
}
