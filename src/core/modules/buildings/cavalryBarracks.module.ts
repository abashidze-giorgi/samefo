import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const cavalryBarracksModule: BuildingModuleDefinition = {
  id: 'cavalry_barracks',
  entityType: 'building',
  tier: 4,
  visualKind: 'cavalry_barracks',
  getParams: (params) => params.buildings.cavalry_barracks,
};
