import { BestiaryEntry, PowerupType } from '@/types/game';

export const POWERUP_DURATION_SEC = 10;

export const POWERUP_META: Record<
  PowerupType,
  { label: string; shortLabel: string; description: string; color: string }
> = {
  RAPID_FIRE: {
    label: 'Rapid Fire',
    shortLabel: 'RAPID',
    description:
      'Doubles cannon cadence with twin-offset high-velocity bolts for 10 seconds.',
    color: '#22E58A',
  },
  SHIELD: {
    label: 'Aegis Shield',
    shortLabel: 'SHIELD',
    description:
      'Projects an energy barrier that deflects and vaporizes enemy hazards on contact for 10 seconds.',
    color: '#38BDF8',
  },
  SPEED_BOOST: {
    label: 'Speed Boost',
    shortLabel: 'BOOST',
    description:
      'Amplifies interceptor thrust and maneuver speed by 55% for 10 seconds.',
    color: '#F5A623',
  },
};

export const BESTIARY_ENTRIES: BestiaryEntry[] = [
  {
    id: 'centipede',
    name: 'Myriad Centipede',
    classification: 'Articulated Swarm',
    points: '100 Head · 10 Segment',
    threatLevel: 'PRIMARY',
    behavior:
      'Traverses horizontally across the spore field, dropping one row whenever it meets a wall or mushroom. Splitting a middle segment spawns a new independent head.',
    tactic:
      'Target mid-body segments sparingly early on to avoid creating chaotic multi-head swarms, or clear vertical lanes before engaging.',
    accentColor: '#FF4D5E',
  },
  {
    id: 'mushroom',
    name: 'Spore Node',
    classification: 'Destructible Terrain',
    points: '1 Per Destroyed Node · 5 Per Wave Heal',
    threatLevel: 'HAZARD',
    behavior:
      'Absorbs four hits before disintegrating. Scorpion-corrupted nodes force Centipede heads into vertical dives, while hovering amber Volatile Crystal Pods detonate in radial plasma blasts that chain to nearby pods.',
    tactic:
      'Trigger Volatile Crystal Pods when Centipede chains pass nearby to ignite high-scoring chain-reaction reef blasts.',
    accentColor: '#94A3B8',
  },
  {
    id: 'spider',
    name: 'Vector Arachnid',
    classification: 'Zone Stalker',
    points: '300 / 600 / 900 Proximity',
    threatLevel: 'APEX',
    behavior:
      'Bounds erratically across the lower defense zone, consuming spore nodes in its path and crowding your interceptor.',
    tactic:
      'Eliminate at close range for 900 points, but maintain an escape corridor around nearby mushrooms.',
    accentColor: '#22E58A',
  },
  {
    id: 'flea',
    name: 'Dropper Flea',
    classification: 'Field Seeder',
    points: '200 (2 Hits)',
    threatLevel: 'HAZARD',
    behavior:
      'Deploys vertically whenever the lower defense zone runs low on spore nodes, seeding fresh obstacles behind it. Accelerates after its first hit.',
    tactic:
      'Keep a modest cluster of shield nodes in the upper defense rows to prevent constant Flea drops, or double-tap it quickly.',
    accentColor: '#38BDF8',
  },
  {
    id: 'scorpion',
    name: 'Hex Scorpion',
    classification: 'Spore Corruptor',
    points: '1000',
    threatLevel: 'APEX',
    behavior:
      'Sweeps rapidly across the mid-arena, overcharging every spore node it crosses into a high-speed dive trigger.',
    tactic:
      'Intercept early for a high-value 1,000-point bonus and a chance to drop a tactical power core.',
    accentColor: '#F5A623',
  },
  {
    id: 'boss',
    name: 'Apex Leviathans',
    classification: 'Every 5th Wave Boss Tier',
    points: '500 Segment · 5,000+ Core',
    threatLevel: 'APEX',
    behavior:
      'Rotates across Apex Carapace, Abyssal Hydra (fast crossfire + node regeneration), and Prism Leviathan (orbital armor + spiral barrage). Cycles between sweeping volleys, dive swoops, and vent phases.',
    tactic:
      'Shatter flanking armor nodes first—or strike the central Command Core directly when vulnerable during the Vent phase.',
    accentColor: '#FF4D6D',
  },
  {
    id: 'powerup',
    name: 'Tactical Cores',
    classification: '10-Second Field Upgrades',
    points: '50 Bonus on Pickup',
    threatLevel: 'SUPPORT',
    behavior:
      'Dropped randomly by destroyed enemies—higher odds from Centipede Heads, Spiders, Fleas, Scorpions, and Boss segments. Grants Rapid Fire, Aegis Shield, or Speed Boost for 10 seconds.',
    tactic:
      'Stack multiple cores simultaneously to combine high-cadence fire, defensive shielding, and boosted thruster agility.',
    accentColor: '#22E58A',
  },
];

export const CONTROL_BINDINGS = [
  {
    input: 'WASD / Arrow Keys',
    action: 'Maneuver Interceptor inside defense zone',
  },
  {
    input: 'Mouse / Pointer Move',
    action: 'Direct precision tracking inside defense zone',
  },
  {
    input: 'Space / Left Click',
    action: 'Fire (hold for rapid continuous pulse)',
  },
  {
    input: 'Shift / Right Click',
    action: 'Kinetic Dash (phase through nodes with brief i-frames)',
  },
  {
    input: 'Touch & Drag + Dash',
    action: 'Steer, auto-fire, and trigger thumb Dash on touchscreens',
  },
  {
    input: '1 / 2 / 3',
    action: 'Select Tactical Mod during between-wave draft',
  },
  {
    input: 'P / Escape',
    action: 'Pause or resume active wave',
  },
  {
    input: 'M',
    action: 'Mute or unmute synthesized audio',
  },
];
