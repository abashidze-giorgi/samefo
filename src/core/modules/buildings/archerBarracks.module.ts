import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const archerBarracksModule: BuildingModuleDefinition = {
  id: 'archer_barracks',
  entityType: 'building',
  tier: 4,
  visualKind: 'archer_barracks',
  getParams: (params) => params.buildings.archer_barracks,
};
