import { ModId, TacticalModDefinition } from '@/types/game';

export const TACTICAL_MODS: Record<ModId, TacticalModDefinition> = {
  TWIN_SPLIT: {
    id: 'TWIN_SPLIT',
    name: 'Twin Split',
    category: 'ORDNANCE',
    maxRank: 3,
    summary:
      'Fires angled side plasma bolts alongside your main cannon (+1 pair / spread per rank).',
    accentColor: '#22E58A',
  },
  PIERCING_BOLTS: {
    id: 'PIERCING_BOLTS',
    name: 'Piercing Bolts',
    category: 'ORDNANCE',
    maxRank: 3,
    summary:
      'Plasma bolts punch through +1 additional swarm segment or spore node per rank.',
    accentColor: '#38BDF8',
  },
  CHAIN_ARC: {
    id: 'CHAIN_ARC',
    name: 'Voltaic Arc',
    category: 'ORDNANCE',
    maxRank: 3,
    summary:
      'Enemy kills discharge an electric vector arc into nearby hazards (+1 jump target per rank).',
    accentColor: '#FDE047',
  },
  DASH_SHOCKWAVE: {
    id: 'DASH_SHOCKWAVE',
    name: 'Dash Shockwave',
    category: 'MOBILITY',
    maxRank: 3,
    summary:
      'Initiating a Kinetic Dash releases an expanding pulse that shatters projectiles and damages foes.',
    accentColor: '#38BDF8',
  },
  CRYO_TRAIL: {
    id: 'CRYO_TRAIL',
    name: 'Cryo Wake',
    category: 'MOBILITY',
    maxRank: 3,
    summary:
      'Dashing deploys slowing cryo crystals in your wake and cuts Dash cooldown by 15% per rank.',
    accentColor: '#67E8F9',
  },
  AEGIS_CAPACITOR: {
    id: 'AEGIS_CAPACITOR',
    name: 'Aegis Capacitor',
    category: 'MOBILITY',
    maxRank: 3,
    summary:
      'Auto-generates a 4-second emergency shield periodically and extends Dash invulnerability.',
    accentColor: '#A78BFA',
  },
  SPORE_DETONATOR: {
    id: 'SPORE_DETONATOR',
    name: 'Spore Detonator',
    category: 'REEF TECH',
    maxRank: 3,
    summary:
      'Destroyed Spore Nodes erupt in a bioluminescent blast that damages nearby enemies.',
    accentColor: '#34D399',
  },
  MAGNET_CORE: {
    id: 'MAGNET_CORE',
    name: 'Reef Magnet',
    category: 'REEF TECH',
    maxRank: 3,
    summary:
      'Pulls dropped Power-up Cores across the defense zone and extends Overdrive & Core duration.',
    accentColor: '#F5A623',
  },
  AUTO_DRONE: {
    id: 'AUTO_DRONE',
    name: 'Orbit Sentinel',
    category: 'REEF TECH',
    maxRank: 3,
    summary:
      'Deploys an autonomous vector escort drone that fires tracking bolts at nearby threats.',
    accentColor: '#FB7185',
  },
};

export const TACTICAL_MOD_LIST: TacticalModDefinition[] =
  Object.values(TACTICAL_MODS);
